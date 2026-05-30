// Asset library helpers — thin wrapper around publisher_assets + the public
// `assets` Storage bucket.
//
// Server-only (uses service-role Supabase client). Never import from a
// client component.

import { createAdminClient } from './supabase'

export const ASSETS_BUCKET = 'assets'

// Cap the per-file upload size. Two ceilings coincide at 50 MB:
//   - Supabase Storage project default (free tier)
//   - What comfortably fits a 15-30s 1080p Reel, which is the realistic
//     creative size for IG ads
//
// Note we deliberately do NOT upload through the Vercel function (Hobby
// plan caps request bodies at 4.5 MB, Pro at ~50 MB) — the asset bytes
// go browser → Supabase directly via a signed upload URL. See
// requestUploadAction / registerUploadAction.
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

export type MediaType = 'image' | 'video'

export type Asset = {
  id: string
  storage_path: string
  public_url: string
  thumbnail_url: string | null
  media_type: MediaType
  filename: string | null
  mime_type: string | null
  size_bytes: number | null
  width: number | null
  height: number | null
  duration_seconds: number | null
  meta_video_id: string | null
  meta_video_status: 'uploading' | 'processing' | 'ready' | 'failed' | null
  // Cached hash returned from Meta's /act_{id}/adimages — once populated,
  // ad creatives reference the image via link_data.image_hash (bytes
  // Meta already owns) instead of link_data.picture (URL fetch).
  // Mirrors the meta_video_id pattern.
  meta_image_hash: string | null
  tags: string[]
  created_by: string | null
  created_at: string
}

// Infer image vs video from MIME. Returns null for anything we don't want
// to accept (PDFs, audio, etc.).
export function mediaTypeFromMime(mime: string): MediaType | null {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  return null
}

// Build a slug-safe storage path that won't collide. Timestamp prefix +
// the original filename, sanitised. The folder split (videos/ vs images/)
// is just for browseability in the Supabase dashboard — `storage_path` is
// stored verbatim in publisher_assets.
export function buildStoragePath(filename: string, mediaType: MediaType): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const safe = filename
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'asset'
  const folder = mediaType === 'video' ? 'videos' : 'images'
  return `${folder}/${stamp}-${safe}`
}

export async function listAssets(): Promise<Asset[]> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('publisher_assets')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`listAssets failed: ${error.message}`)
  return (data ?? []) as Asset[]
}

export async function countAssets(): Promise<number> {
  const supabase = createAdminClient()
  const { count, error } = await supabase
    .from('publisher_assets')
    .select('*', { count: 'exact', head: true })
  if (error) throw new Error(`countAssets failed: ${error.message}`)
  return count ?? 0
}

export async function getAsset(id: string): Promise<Asset | null> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('publisher_assets')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`getAsset failed: ${error.message}`)
  return (data as Asset | null) ?? null
}

// Issue a signed URL the browser can PUT bytes to directly. We never
// route the file through our Vercel function (Hobby plan body cap is
// 4.5 MB), and the bucket is service-role-write only, so this signed
// URL is the only way the client can land bytes in Storage.
export async function createUploadTicket(opts: {
  filename: string
  mimeType: string
  mediaType: MediaType
}): Promise<{
  storagePath: string
  uploadUrl: string
  token: string
  publicUrl: string
}> {
  const supabase = createAdminClient()
  const path = buildStoragePath(opts.filename, opts.mediaType)

  const { data, error } = await supabase.storage
    .from(ASSETS_BUCKET)
    .createSignedUploadUrl(path)
  if (error || !data) {
    throw new Error(`createSignedUploadUrl failed: ${error?.message ?? 'no data'}`)
  }

  const { data: publicData } = supabase.storage
    .from(ASSETS_BUCKET)
    .getPublicUrl(path)

  return {
    storagePath: path,
    // Supabase's `signedUrl` is the absolute URL; the browser PUTs the
    // file to it with the right Authorization header (built from token).
    uploadUrl: data.signedUrl,
    token: data.token,
    publicUrl: publicData.publicUrl,
  }
}

// After the browser finishes the PUT, this inserts the publisher_assets row.
// Verifies the Storage object actually exists first so a failed/partial
// upload doesn't leave us with a dangling DB row.
export async function registerUploadedAsset(opts: {
  storagePath: string
  filename: string
  mimeType: string
  mediaType: MediaType
  sizeBytes: number
  createdBy?: string | null
}): Promise<Asset> {
  const supabase = createAdminClient()

  // Confirm the upload actually happened — sanity check before insert.
  const { data: probe, error: probeErr } = await supabase.storage
    .from(ASSETS_BUCKET)
    .list(opts.storagePath.includes('/') ? opts.storagePath.split('/').slice(0, -1).join('/') : '', {
      search: opts.storagePath.split('/').pop(),
      limit: 1,
    })
  if (probeErr) throw new Error(`Storage probe failed: ${probeErr.message}`)
  if (!probe || probe.length === 0) {
    throw new Error('Upload not found in Storage — did the PUT succeed?')
  }

  const { data: publicData } = supabase.storage
    .from(ASSETS_BUCKET)
    .getPublicUrl(opts.storagePath)

  const { data, error: insertErr } = await supabase
    .from('publisher_assets')
    .insert({
      storage_path: opts.storagePath,
      public_url: publicData.publicUrl,
      media_type: opts.mediaType,
      filename: opts.filename,
      mime_type: opts.mimeType,
      size_bytes: opts.sizeBytes,
      created_by: opts.createdBy ?? null,
    })
    .select()
    .single()

  if (insertErr) {
    await supabase.storage.from(ASSETS_BUCKET).remove([opts.storagePath])
    throw new Error(`publisher_assets insert failed: ${insertErr.message}`)
  }
  return data as Asset
}

// Cache the Meta video id back onto the asset so subsequent launches
// reuse the same upload instead of re-uploading the bytes.
export async function setAssetMetaVideo(
  id: string,
  metaVideoId: string,
  status: 'uploading' | 'processing' | 'ready' | 'failed' = 'ready',
): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('publisher_assets')
    .update({ meta_video_id: metaVideoId, meta_video_status: status })
    .eq('id', id)
  if (error) throw new Error(`setAssetMetaVideo failed: ${error.message}`)
}

// Cache the Meta image_hash back onto the asset row so subsequent launches
// skip the /act_X/adimages re-upload. Mirrors setAssetMetaVideo +
// setAssetThumbnail.
export async function setAssetImageHash(id: string, hash: string): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('publisher_assets')
    .update({ meta_image_hash: hash })
    .eq('id', id)
  if (error) throw new Error(`setAssetImageHash failed: ${error.message}`)
}

export async function setAssetThumbnail(id: string, thumbnailUrl: string): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('publisher_assets')
    .update({ thumbnail_url: thumbnailUrl })
    .eq('id', id)
  if (error) throw new Error(`setAssetThumbnail failed: ${error.message}`)
}

export async function deleteAsset(id: string): Promise<void> {
  const supabase = createAdminClient()
  const asset = await getAsset(id)
  if (!asset) return // already gone

  const { error: removeErr } = await supabase.storage
    .from(ASSETS_BUCKET)
    .remove([asset.storage_path])
  if (removeErr) throw new Error(`Storage remove failed: ${removeErr.message}`)

  const { error: deleteErr } = await supabase
    .from('publisher_assets')
    .delete()
    .eq('id', id)
  if (deleteErr) throw new Error(`publisher_assets delete failed: ${deleteErr.message}`)
}

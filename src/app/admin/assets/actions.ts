'use server'

import { revalidatePath } from 'next/cache'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import {
  MAX_UPLOAD_BYTES,
  createUploadTicket,
  deleteAsset as deleteAssetRecord,
  mediaTypeFromMime,
  registerUploadedAsset,
} from '@/lib/assets'

type RequestUploadResult =
  | {
      ok: true
      storagePath: string
      uploadUrl: string
      token: string
      publicUrl: string
      mediaType: 'image' | 'video'
    }
  | { ok: false; error: string }

type ActionResult = { ok: true } | { ok: false; error: string }

async function requireUser(): Promise<string> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) throw new Error('Not authenticated')
  return email
}

// Step 1 — browser asks for a signed Supabase upload URL. The bytes
// then go browser → Supabase directly, bypassing our Vercel function
// (Hobby plan caps request bodies at 4.5 MB, our files can be up to 50 MB).
export async function requestUploadAction(opts: {
  filename: string
  mimeType: string
  size: number
}): Promise<RequestUploadResult> {
  try {
    await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }

  const mediaType = mediaTypeFromMime(opts.mimeType)
  if (!mediaType) {
    return {
      ok: false,
      error: `Unsupported file type: ${opts.mimeType || 'unknown'}. Only images and videos.`,
    }
  }
  if (!opts.filename) {
    return { ok: false, error: 'Missing filename' }
  }
  if (opts.size <= 0) {
    return { ok: false, error: 'Empty file' }
  }
  if (opts.size > MAX_UPLOAD_BYTES) {
    const mb = (opts.size / (1024 * 1024)).toFixed(1)
    return {
      ok: false,
      error: `File is ${mb} MB — limit is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`,
    }
  }

  try {
    const ticket = await createUploadTicket({
      filename: opts.filename,
      mimeType: opts.mimeType,
      mediaType,
    })
    return { ok: true, ...ticket, mediaType }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not prepare upload',
    }
  }
}

// Step 2 — after the browser PUTs successfully, we record the asset in
// publisher_assets. Separate from the request step so a network failure during
// upload doesn't leave a dangling DB row.
export async function registerUploadAction(opts: {
  storagePath: string
  filename: string
  mimeType: string
  size: number
}): Promise<ActionResult> {
  let createdBy: string
  try {
    createdBy = await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }

  const mediaType = mediaTypeFromMime(opts.mimeType)
  if (!mediaType) {
    return { ok: false, error: `Unsupported file type: ${opts.mimeType}` }
  }

  try {
    await registerUploadedAsset({
      storagePath: opts.storagePath,
      filename: opts.filename,
      mimeType: opts.mimeType,
      mediaType,
      sizeBytes: opts.size,
      createdBy,
    })
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to register asset',
    }
  }

  revalidatePath('/admin/assets')
  revalidatePath('/admin')
  return { ok: true }
}

export async function deleteAssetAction(id: string): Promise<ActionResult> {
  try {
    await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }
  try {
    await deleteAssetRecord(id)
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Delete failed',
    }
  }
  revalidatePath('/admin/assets')
  revalidatePath('/admin')
  return { ok: true }
}

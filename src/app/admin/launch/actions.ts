'use server'

import { revalidatePath } from 'next/cache'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import {
  getAsset,
  setAssetImageHash,
  setAssetMetaVideo,
  setAssetThumbnail,
} from '@/lib/assets'
import { insertCampaign } from '@/lib/campaigns'
import {
  MetaApiError,
  createAd,
  createAdSet,
  createCampaign,
  createImageAdCreative,
  createVideoAdCreative,
  defaultTargeting,
  getPreferredVideoThumbnail,
  metaAdsManagerCampaignUrl,
  pauseCampaignTree,
  uploadImageToMeta,
  uploadVideoToMeta,
  waitForVideoReady,
} from '@/lib/meta'
import {
  getBottomPerformers,
  getTopPerformers,
  type RankedAd,
} from '@/lib/performance'
import { createAdminClient } from '@/lib/supabase'
import { ASSETS_BUCKET } from '@/lib/assets'
import { fetchLandingMeta } from '@/lib/landing-page'
import { anthropic, DEFAULT_MODEL } from '@/lib/anthropic'
import { getAudience, type AudienceKey } from '@/lib/audiences'
import { getBrief } from '@/lib/settings'

export type LaunchedAd = {
  adId: string
  creativeId: string
  assetId: string
  assetFilename: string | null
  mediaType: 'image' | 'video'
}

export type LaunchResult =
  | {
      ok: true
      campaignId: string
      adSetId: string
      ads: LaunchedAd[]
      manageUrl: string
      name: string
      status: 'ACTIVE' | 'PAUSED'
    }
  | { ok: false; error: string }

export type PauseResult = { ok: true } | { ok: false; error: string }

// ─── AI landing-page analysis (the expert Meta-ads brain) ─────────

export type CopyVariant = {
  angle: string // e.g. "Parent angle", "Athlete angle"
  primaryText: string // ≤ 125 chars for full visibility
  headline: string | null // ≤ 27 chars, optional
}

export type RecommendedAssetFormat = {
  ratio: '9:16' | '1:1' | '4:5'
  kind: 'video' | 'image' | 'either'
  pixels: string // "1080×1920"
  placements: string[] // ["Reels", "Stories"]
  priority: 'must-have' | 'nice-to-have'
  reason: string
}

export type LandingAnalysis = {
  product: {
    name: string
    summary: string
    keyBenefits: string[]
  }
  audience: {
    persona: string
    ageMin: number
    ageMax: number
    interests: string[] // Meta interest names — used as suggestions in UI
    geoNotes: string | null
  }
  copyVariants: CopyVariant[]
  recommendedCta:
    | 'LEARN_MORE'
    | 'SIGN_UP'
    | 'SUBSCRIBE'
    | 'DOWNLOAD'
    | 'SHOP_NOW'
    | 'GET_OFFER'
    | 'BOOK_TRAVEL'
    | 'CONTACT_US'
  recommendedObjective:
    | 'OUTCOME_TRAFFIC'
    | 'OUTCOME_AWARENESS'
    | 'OUTCOME_ENGAGEMENT'
    | 'OUTCOME_LEADS'
  assetFormats: RecommendedAssetFormat[]
  sourceTitle: string | null
}

export type AnalysisResult =
  | { ok: true; analysis: LandingAnalysis }
  | { ok: false; error: string }

async function requireUser(): Promise<string> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) throw new Error('Not authenticated')
  return email
}

function trim(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

// Meta's /act_X/adimages endpoint accepts jpg / png / gif / bmp only.
// Anything else — most importantly image/webp — is rejected with
// subcode 1487411 "FileTypeNotSupported". Re-encode unsupported types
// to png on the fly so the asset library can stay format-agnostic.
//
// sharp is already on the dependency tree via Next.js (used for
// next/image), so this adds nothing to the bundle.
const META_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/bmp',
])

async function normaliseImageForMeta(opts: {
  bytes: Buffer
  mimeType: string
  filename: string
}): Promise<{ bytes: Buffer; mimeType: string; filename: string }> {
  if (META_IMAGE_MIMES.has(opts.mimeType.toLowerCase())) {
    return opts
  }
  // Lazy import — Next bundles sharp anyway, but skipping the require
  // for the common-case jpeg/png path keeps cold starts trim.
  const sharp = (await import('sharp')).default
  const pngBytes = await sharp(opts.bytes).png({ quality: 90 }).toBuffer()
  // Rewrite the filename's extension so Meta's UI shows .png — purely
  // cosmetic, but easier when debugging Ads Manager later.
  const baseName = opts.filename.replace(/\.[^.]+$/, '')
  return {
    bytes: pngBytes,
    mimeType: 'image/png',
    filename: `${baseName}.png`,
  }
}

// Reads the video bytes back out of Supabase Storage so we can hand them
// to Meta. Done lazily — only when the asset doesn't already have a
// cached meta_video_id.
async function downloadAssetBytes(storagePath: string): Promise<Buffer> {
  const supabase = createAdminClient()
  const { data, error } = await supabase.storage
    .from(ASSETS_BUCKET)
    .download(storagePath)
  if (error || !data) {
    throw new Error(`Storage download failed: ${error?.message ?? 'no data'}`)
  }
  const arrayBuffer = await data.arrayBuffer()
  return Buffer.from(arrayBuffer)
}

export async function launchCampaignAction(
  formData: FormData,
): Promise<LaunchResult> {
  let launchedBy: string
  try {
    launchedBy = await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }

  // Accept either a single assetId (legacy) or assetIds CSV (new
  // multi-select). All selected assets land in the same ad set as
  // separate ads — Meta auto-matches each creative to the placements
  // its aspect ratio fits.
  const assetIdsRaw = trim(formData.get('assetIds'))
  const legacyAssetId = trim(formData.get('assetId'))
  const assetIds = assetIdsRaw
    ? assetIdsRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : legacyAssetId
      ? [legacyAssetId]
      : []
  const audienceKey = trim(formData.get('audience'))
  const name = trim(formData.get('name'))
  const link = trim(formData.get('link'))
  const message = trim(formData.get('message'))
  const headline = trim(formData.get('headline')) || null
  const callToAction = trim(formData.get('callToAction')) || 'LEARN_MORE'
  const objectiveRaw = trim(formData.get('objective')) || 'OUTCOME_TRAFFIC'
  const validObjectives = [
    'OUTCOME_TRAFFIC',
    'OUTCOME_AWARENESS',
    'OUTCOME_ENGAGEMENT',
    'OUTCOME_LEADS',
    'OUTCOME_SALES',
  ] as const
  const objective = (validObjectives as readonly string[]).includes(objectiveRaw)
    ? (objectiveRaw as (typeof validObjectives)[number])
    : 'OUTCOME_TRAFFIC'
  const dailyBudgetNok = Number(trim(formData.get('dailyBudgetNok')))
  // Default to ACTIVE so launching the form actually starts spending —
  // the AI analyzer, audience preset, copy variants, and targeting
  // controls do the human review BEFORE Launch is clicked. User can opt
  // back into PAUSED on the form when they want to review in Ads Manager
  // first (rare).
  const goLive = trim(formData.get('goLive')) !== 'false'
  const launchStatus: 'ACTIVE' | 'PAUSED' = goLive ? 'ACTIVE' : 'PAUSED'

  // Targeting overrides from the form. CSVs of country ISO codes,
  // placement positions, and Meta interest IDs — empty/missing means
  // "use the defaults". Interest IDs == empty string means the user
  // explicitly disabled all interest targeting (broad).
  const countriesRaw = trim(formData.get('countries'))
  const positionsRaw = trim(formData.get('positions'))
  const interestIdsRaw = formData.get('interestIds')
  const countries = countriesRaw
    ? countriesRaw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : undefined
  const positions = positionsRaw
    ? positionsRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined
  // Treat missing field as "use defaults"; treat an empty string as
  // "user picked broad targeting on purpose" (different intent).
  const interestIds =
    typeof interestIdsRaw === 'string'
      ? interestIdsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined

  if (assetIds.length === 0) return { ok: false, error: 'Pick at least one asset.' }
  if (assetIds.length > 5) return { ok: false, error: 'Maximum 5 assets per launch.' }
  if (!audienceKey) return { ok: false, error: 'Pick an audience.' }
  const audience = getAudience(audienceKey)
  if (!audience) return { ok: false, error: `Unknown audience: ${audienceKey}` }
  if (!name) return { ok: false, error: 'Campaign name is required.' }
  if (!link) return { ok: false, error: 'Destination URL is required.' }
  if (!/^https?:\/\//i.test(link)) {
    return { ok: false, error: 'Destination URL must start with http:// or https://.' }
  }
  if (!message) return { ok: false, error: 'Ad copy is required.' }
  if (!Number.isFinite(dailyBudgetNok) || dailyBudgetNok < 20) {
    return { ok: false, error: 'Daily budget must be at least 20 NOK.' }
  }

  const assets = await Promise.all(assetIds.map((id) => getAsset(id)))
  const missing = assets.findIndex((a) => !a)
  if (missing >= 0) {
    return { ok: false, error: `Asset not found: ${assetIds[missing]}` }
  }

  // Tag the campaign + ad set with the audience so when these show up in
  // Meta Ads Manager it's obvious at a glance which audience they're for.
  const campaignName = `${name} · ${audience.label}`

  try {
    // Stage 1: campaign
    const campaign = await createCampaign({
      name: campaignName,
      objective,
      status: launchStatus,
    })

    // Stage 2: ad set. Budget is passed in minor units (öre). Audience
    // preset narrows the targeting age band — everything else (countries,
    // IG placements) stays at the global default.
    const adSet = await createAdSet({
      name: `${campaignName} – ad set`,
      campaignId: campaign.id,
      dailyBudgetMinorUnits: Math.round(dailyBudgetNok * 100),
      targeting: defaultTargeting({
        ageMin: audience.ageMin,
        ageMax: audience.ageMax,
        countries,
        positions,
        interestIds,
      }),
      status: launchStatus,
    })

    // Stage 3+4: one creative + one ad per selected asset, all in the
    // shared ad set. Meta's auto-placement matches each creative to the
    // placements its aspect ratio fits best (9:16 → Reels/Stories,
    // 1:1 → Feed/Explore, 4:5 → Feed). Same copy + CTA + URL across
    // every variant — we're testing creative, not message.
    const ads: LaunchedAd[] = []
    for (const a of assets) {
      const asset = a! // non-null guaranteed by the missing check above
      const creativeNameSuffix =
        asset.filename ? ` (${asset.filename})` : ''
      let creativeId: string

      if (asset.media_type === 'image') {
        // Prefer image_hash over the public_url fetch. Meta's URL-fetch
        // intermittently fails on .webp / Supabase-hosted assets (error
        // subcode 2446603 — "Invalid image in ad: Your ad contains
        // images that failed to load"). Uploading bytes once and
        // caching the hash on publisher_assets sidesteps it entirely.
        //
        // BUT — Meta's /adimages also rejects image/webp uploads
        // outright (subcode 1487411 "FileTypeNotSupported"). Convert
        // webp → png before upload so the whole asset library works,
        // regardless of source format.
        let imageHash = asset.meta_image_hash
        if (!imageHash) {
          const rawBytes = await downloadAssetBytes(asset.storage_path)
          const { bytes, mimeType, filename } = await normaliseImageForMeta({
            bytes: rawBytes,
            mimeType: asset.mime_type ?? 'image/jpeg',
            filename: asset.filename ?? 'image.jpg',
          })
          const upload = await uploadImageToMeta({
            bytes,
            filename,
            mimeType,
          })
          imageHash = upload.hash
          await setAssetImageHash(asset.id, imageHash)
        }
        const creative = await createImageAdCreative({
          name: `${campaignName} – creative${creativeNameSuffix}`,
          message,
          link,
          imageHash,
          // imageUrl kept as a defence-in-depth fallback — never the
          // primary path, but if a future code path drops the hash
          // somehow, this keeps the call structurally valid.
          imageUrl: asset.public_url,
          callToAction,
          headline: headline ?? undefined,
        })
        creativeId = creative.id
      } else {
        let videoId = asset.meta_video_id
        if (!videoId) {
          const bytes = await downloadAssetBytes(asset.storage_path)
          const upload = await uploadVideoToMeta({
            bytes,
            filename: asset.filename ?? 'video.mp4',
            mimeType: asset.mime_type ?? 'video/mp4',
            name: asset.filename ?? undefined,
          })
          videoId = upload.id
          await setAssetMetaVideo(asset.id, videoId, 'processing')
        }
        // Wait until Meta finishes processing — required before a
        // creative can reference the video or its thumbnails.
        await waitForVideoReady(videoId)
        await setAssetMetaVideo(asset.id, videoId, 'ready')

        // Meta auto-generates thumbnails post-processing; the creative
        // call requires one (subcode 1443226 if missing). Cache it on the
        // asset row so subsequent launches skip the fetch.
        let thumbnailUrl = asset.thumbnail_url
        if (!thumbnailUrl) {
          thumbnailUrl = await getPreferredVideoThumbnail(videoId)
          await setAssetThumbnail(asset.id, thumbnailUrl)
        }

        const creative = await createVideoAdCreative({
          name: `${campaignName} – creative${creativeNameSuffix}`,
          message,
          link,
          videoId,
          thumbnailUrl,
          callToAction,
        })
        creativeId = creative.id
      }

      const ad = await createAd({
        name: `${campaignName} – ad${creativeNameSuffix}`,
        adSetId: adSet.id,
        creativeId,
        status: launchStatus,
      })

      ads.push({
        adId: ad.id,
        creativeId,
        assetId: asset.id,
        assetFilename: asset.filename,
        mediaType: asset.media_type,
      })
    }

    // Stage 5: record locally so the performance/monitor pages can find it.
    await insertCampaign({
      external_id: campaign.id,
      name: campaignName,
      destination_url: link,
      launched_by: launchedBy,
    })

    revalidatePath('/admin/launch')
    revalidatePath('/admin')

    return {
      ok: true,
      campaignId: campaign.id,
      adSetId: adSet.id,
      ads,
      manageUrl: metaAdsManagerCampaignUrl(campaign.id),
      name: campaignName,
      status: launchStatus,
    }
  } catch (err) {
    if (err instanceof MetaApiError) {
      // Surface the structured Meta error so the UI can show the actual
      // field that tripped up, not just "Invalid parameter".
      const stage = err.request.path.includes('/campaigns')
        ? 'campaign create'
        : err.request.path.includes('/adsets')
          ? 'ad set create'
          : err.request.path.includes('/adcreatives')
            ? 'ad creative create'
            : err.request.path.includes('/ads')
              ? 'ad create'
              : err.request.path.includes('/advideos')
                ? 'video upload to Meta'
                : err.request.path.includes('/adimages')
                  ? 'image upload to Meta'
                  : 'Meta call'
      return {
        ok: false,
        error: `${stage} failed — ${err.message}`,
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Launch failed',
    }
  }
}

// One-click "I clicked Launch by mistake" undo. Flips the campaign + all
// its ad sets + all its ads to PAUSED in parallel. Surfaced on the launch
// success panel right after a Go-Live launch.
export async function pauseCampaignAction(campaignId: string): Promise<PauseResult> {
  try {
    await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }
  if (!campaignId) return { ok: false, error: 'Missing campaign id' }
  try {
    await pauseCampaignTree(campaignId)
    revalidatePath('/admin')
    revalidatePath('/admin/performance')
    return { ok: true }
  } catch (err) {
    if (err instanceof MetaApiError) {
      return { ok: false, error: `Pause failed — ${err.message}` }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Pause failed',
    }
  }
}

// Full landing-page analyser — the brain that makes the launcher an
// expert. Fetches the destination URL, then asks Claude (briefed as a
// senior Meta Ads strategist with your product's context) to return
// a structured plan: product summary, audience persona, 3 copy variants
// at different angles, recommended CTA + objective, and the exact asset
// formats the campaign needs to cover Instagram properly.
//
// Output is a starting point — the user always edits + reviews before
// the campaign is created.
export async function analyzeLandingPageAction(
  url: string,
  audienceKey?: AudienceKey,
  // 0–100. Biases how far the AI departs from past winners:
  //   0  = "lean heavily on winners' exact phrasing, mostly copy-with-twist"
  //   100 = "use winners only as tonal reference, structurally novel hooks"
  // Default 30 — mild bias toward novelty so we keep exploring new
  // angles rather than re-shipping the same 3 ads forever.
  noveltyPct: number = 30,
): Promise<AnalysisResult> {
  try {
    await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }

  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, error: 'Provide a valid http(s) URL first.' }
  }

  const audience = getAudience(audienceKey)
  if (!audience) {
    return {
      ok: false,
      error: 'Pick an audience first — the AI tailors copy + targeting around it.',
    }
  }

  // Clamp novelty into the documented range — guards the form passing
  // garbage values through (e.g. NaN from an empty string).
  const novelty = Number.isFinite(noveltyPct)
    ? Math.max(0, Math.min(100, Math.round(noveltyPct)))
    : 30

  const [meta, brief, topPerformers, bottomPerformers] = await Promise.all([
    fetchLandingMeta(url),
    getBrief().catch(() => null),
    // Performance memory — if the scoring cron hasn't run yet, these
    // resolve to empty arrays and the prompt blocks below collapse to
    // nothing. Safe to call before any scoring data exists.
    getTopPerformers(audience.key, 3).catch(() => [] as RankedAd[]),
    getBottomPerformers(audience.key, 3).catch(() => [] as RankedAd[]),
  ])
  if (!meta.title && !meta.description && !meta.bodyExcerpt) {
    return {
      ok: false,
      error: `Couldn't read ${url} (page unreachable or empty).`,
    }
  }

  const pageContext = [
    meta.title ? `Page title: ${meta.title}` : null,
    meta.description ? `Page description: ${meta.description}` : null,
    meta.bodyExcerpt ? `Page body (excerpt):\n${meta.bodyExcerpt}` : null,
  ]
    .filter(Boolean)
    .join('\n\n')

  // ─── Performance memory blocks ───────────────────────────────────
  //
  // Render each RankedAd as a one-liner the model can quote. Score is
  // bracketed so the LLM understands the relative ordering even
  // without knowing what the absolute numbers mean.

  const renderPerf = (ads: RankedAd[]): string =>
    ads
      .map((a, i) => {
        const score = Number(a.score).toFixed(2)
        const copy = (a.copy_text ?? '').replace(/\s+/g, ' ').trim()
        const head = a.headline ? ` | headline: "${a.headline}"` : ''
        return `${i + 1}. [score ${score}] "${copy}"${head}`
      })
      .join('\n')

  const winnersBlock =
    topPerformers.length > 0
      ? `\n\nWHAT'S WORKED BEFORE for this audience (apply the patterns — hook structure, rhythm, angle — do NOT copy verbatim):
${renderPerf(topPerformers)}
`
      : ''

  const losersBlock =
    bottomPerformers.length > 0
      ? `\n\nWHAT FLOPPED for this audience (avoid these structural patterns):
${renderPerf(bottomPerformers)}
`
      : ''

  // Bias instruction sits AFTER both data blocks so the model has the
  // examples loaded before reading how strictly to follow them.
  // We map the 0–100 scale onto three discrete bands rather than passing
  // the raw number through — LLMs handle qualitative guidance better
  // than literal percentages.
  const noveltyInstruction = (() => {
    if (topPerformers.length === 0 && bottomPerformers.length === 0) {
      // No performance data → novelty knob has nothing to bias against.
      // Just acknowledge we're starting fresh.
      return ''
    }
    if (novelty <= 25) {
      return `\nNOVELTY: ${novelty}% (LOW). Stay very close to the winning patterns above. Borrow hook structures, repeat winning rhythm. Each variant should feel like a sibling of the winners — same family, different sentence.`
    }
    if (novelty >= 75) {
      return `\nNOVELTY: ${novelty}% (HIGH). Treat the winners ONLY as tonal/voice reference. Build structurally novel hooks — different angles, different pacing, different opener types. Do NOT recycle the winners' phrasing.`
    }
    return `\nNOVELTY: ${novelty}% (MEDIUM). Borrow one element from the winners (a hook style, an angle, a closing beat) and combine it with something new. Avoid pure imitation, avoid pure invention.`
  })()

  // Brand brief = freeform guidance from Settings. Treated as binding
  // — every variant the AI returns must respect what's in here (tag
  // rules, voice, things to never say, partner accounts to mention).
  const briefBlock = brief
    ? `\n\nBINDING BRAND NOTES (from Settings — do not contradict):\n${brief}\n`
    : ''

  const system = `You are a senior Meta Ads strategist who has shipped
hundreds of Instagram campaigns for European D2C brands. You think in
hook → angle → audience → format → KPI. You're brutal about what works
and what doesn't on Instagram in 2026 (Reels-first, sound-on, captions
mandatory, no hero shots without people).

You work for the brand described below — treat it as the single source of
truth for what the product is, who it's for, which markets it serves and
how it should sound:

${process.env.BRAND_DESCRIPTION || '(No BRAND_DESCRIPTION set — add one to your environment so the AI knows your product, markets and brand voice.)'}

${audience.voicePrompt}

Use the audience above as the SOLE persona — do not hedge or
multi-target in the copy. age_min should be ${audience.ageMin},
age_max should be ${audience.ageMax} in the audience block of the JSON.
${briefBlock}${winnersBlock}${losersBlock}${noveltyInstruction}

Your job: given the landing-page URL the campaign points at, return a
complete launch plan as JSON.

HARD RULES:
- Primary text ≤ 125 characters (Instagram truncates above this).
- Headline ≤ 27 characters or null (skip if primary text reads tighter alone).
- 3 copy variants minimum. All in the SAME audience voice (above), but
  using DIFFERENT angles within that voice (e.g. aspiration, peer-proof,
  feature-led, scarcity, before/after) — never three rewrites of the
  same line, and never switch audiences between variants.
- Recommend exactly ONE primary asset format and 1–2 supporting formats.
  The primary should usually be 9:16 video unless the page is clearly
  not video-led. Supporting formats expand reach to Feed.
- Recommend the objective most likely to deliver. OUTCOME_TRAFFIC for
  landing-page visits, OUTCOME_LEADS only if the page is a form,
  OUTCOME_ENGAGEMENT only for top-of-funnel awareness with no clear CTA.
- Audience interests must be real Meta interest names you can find via
  Meta's interest search. 3–6 interests max.
- Be specific. A vague interest ("People who like shopping") is useless; a
  precise, relevant interest is useful.

Return ONLY a JSON object with this exact shape — no prose, no markdown,
no code fences:

{
  "product": {
    "name": "string",
    "summary": "1–2 sentences plain English",
    "keyBenefits": ["string", "string", "string"]
  },
  "audience": {
    "persona": "1 sentence describing who the ad should hit",
    "ageMin": 18,
    "ageMax": 55,
    "interests": ["Example interest", "Another interest"],
    "geoNotes": "string or null — any country-specific notes"
  },
  "copyVariants": [
    { "angle": "Angle A", "primaryText": "≤125 chars", "headline": "≤27 chars or null" },
    { "angle": "Angle B", "primaryText": "≤125 chars", "headline": "≤27 chars or null" },
    { "angle": "Angle C", "primaryText": "≤125 chars", "headline": "≤27 chars or null" }
  ],
  "recommendedCta": "LEARN_MORE | SIGN_UP | SUBSCRIBE | DOWNLOAD | SHOP_NOW | GET_OFFER | BOOK_TRAVEL | CONTACT_US",
  "recommendedObjective": "OUTCOME_TRAFFIC | OUTCOME_AWARENESS | OUTCOME_ENGAGEMENT | OUTCOME_LEADS",
  "assetFormats": [
    {
      "ratio": "9:16 | 1:1 | 4:5",
      "kind": "video | image | either",
      "pixels": "1080×1920",
      "placements": ["Reels", "Stories"],
      "priority": "must-have | nice-to-have",
      "reason": "1 sentence on why this format is needed"
    }
  ]
}`

  const userMessage = `Landing page URL: ${url}

${pageContext}

Produce the launch plan.`

  try {
    const resp = await anthropic().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 2000,
      system,
      messages: [{ role: 'user', content: userMessage }],
    })
    const text = resp.content
      .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const parsed = JSON.parse(extractJson(text))
    const analysis = normaliseAnalysis(parsed, { sourceTitle: meta.title })
    if (!analysis) {
      return { ok: false, error: 'AI returned malformed analysis — try again.' }
    }
    return { ok: true, analysis }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'AI analysis failed',
    }
  }
}

// Defensive coercion: trust the model's intent, validate the shape.
// Returns null if required fields are missing.
function normaliseAnalysis(
  raw: unknown,
  ctx: { sourceTitle: string | null },
): LandingAnalysis | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const product = o.product as Record<string, unknown> | undefined
  const audience = o.audience as Record<string, unknown> | undefined
  const copyVariants = Array.isArray(o.copyVariants) ? o.copyVariants : []
  const assetFormats = Array.isArray(o.assetFormats) ? o.assetFormats : []

  if (!product || !audience || copyVariants.length === 0 || assetFormats.length === 0) {
    return null
  }

  const variants: CopyVariant[] = copyVariants
    .map((v) => {
      if (!v || typeof v !== 'object') return null
      const vv = v as Record<string, unknown>
      const primaryText =
        typeof vv.primaryText === 'string' ? vv.primaryText.trim() : ''
      if (!primaryText) return null
      return {
        angle: typeof vv.angle === 'string' ? vv.angle.trim() : 'Variant',
        primaryText,
        headline:
          typeof vv.headline === 'string' && vv.headline.trim()
            ? vv.headline.trim()
            : null,
      }
    })
    .filter((v): v is CopyVariant => v !== null)

  if (variants.length === 0) return null

  const formats: RecommendedAssetFormat[] = assetFormats
    .map((f) => {
      if (!f || typeof f !== 'object') return null
      const ff = f as Record<string, unknown>
      const ratio = ff.ratio as RecommendedAssetFormat['ratio']
      if (!['9:16', '1:1', '4:5'].includes(ratio)) return null
      return {
        ratio,
        kind: (['video', 'image', 'either'].includes(ff.kind as string)
          ? ff.kind
          : 'either') as RecommendedAssetFormat['kind'],
        pixels: typeof ff.pixels === 'string' ? ff.pixels : '1080×1080',
        placements: Array.isArray(ff.placements)
          ? ff.placements.map((p) => String(p))
          : [],
        priority: ff.priority === 'must-have' ? 'must-have' : 'nice-to-have',
        reason: typeof ff.reason === 'string' ? ff.reason : '',
      }
    })
    .filter((f): f is RecommendedAssetFormat => f !== null)

  return {
    product: {
      name: typeof product.name === 'string' ? product.name : 'Untitled',
      summary: typeof product.summary === 'string' ? product.summary : '',
      keyBenefits: Array.isArray(product.keyBenefits)
        ? product.keyBenefits.map((b) => String(b))
        : [],
    },
    audience: {
      persona: typeof audience.persona === 'string' ? audience.persona : '',
      ageMin: typeof audience.ageMin === 'number' ? audience.ageMin : 18,
      ageMax: typeof audience.ageMax === 'number' ? audience.ageMax : 55,
      interests: Array.isArray(audience.interests)
        ? audience.interests.map((i) => String(i))
        : [],
      geoNotes:
        typeof audience.geoNotes === 'string' && audience.geoNotes.trim()
          ? audience.geoNotes.trim()
          : null,
    },
    copyVariants: variants,
    recommendedCta:
      typeof o.recommendedCta === 'string'
        ? (o.recommendedCta as LandingAnalysis['recommendedCta'])
        : 'LEARN_MORE',
    recommendedObjective:
      typeof o.recommendedObjective === 'string'
        ? (o.recommendedObjective as LandingAnalysis['recommendedObjective'])
        : 'OUTCOME_TRAFFIC',
    assetFormats: formats,
    sourceTitle: ctx.sourceTitle,
  }
}

// Claude is well-behaved with the "ONLY JSON" instruction but we still
// strip the most common stragglers (code fences, leading "Here's the…")
// so a stray fence doesn't crash JSON.parse.
function extractJson(s: string): string {
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) return fence[1].trim()
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start >= 0 && end > start) return s.slice(start, end + 1)
  return s
}

// Thin wrapper around Meta's Graph + Marketing API.
//
// We hit the Marketing API directly (no SDK) because the surface we use is
// small and Meta's official Node SDK lags behind their API releases. The
// access token is a long-lived user token issued by a dedicated Meta App
// scoped to a single ad account, so the app only ever touches that one
// account's resources.

const META_API_VERSION = 'v22.0'

export type MetaConfig = {
  accessToken: string
  adAccountId: string
  pageId: string
  instagramActorId: string
}

function metaConfig(): MetaConfig {
  const accessToken = process.env.META_ACCESS_TOKEN
  const adAccountId = process.env.META_AD_ACCOUNT_ID
  const pageId = process.env.META_PAGE_ID
  const instagramActorId = process.env.META_INSTAGRAM_ACTOR_ID
  if (!accessToken || !adAccountId) {
    throw new Error(
      'Meta not configured: set META_ACCESS_TOKEN and META_AD_ACCOUNT_ID',
    )
  }
  if (!pageId || !instagramActorId) {
    throw new Error(
      'Meta not configured: set META_PAGE_ID and META_INSTAGRAM_ACTOR_ID',
    )
  }
  return { accessToken, adAccountId, pageId, instagramActorId }
}

export type MetaConfigStatus = {
  configured: boolean
  reason?: string
}

export function getMetaConfigStatus(): MetaConfigStatus {
  try {
    metaConfig()
    return { configured: true }
  } catch (err) {
    return {
      configured: false,
      reason: err instanceof Error ? err.message : 'unknown',
    }
  }
}

export function metaGraphUrl(path: string): string {
  return `https://graph.facebook.com/${META_API_VERSION}${path.startsWith('/') ? path : '/' + path}`
}

// Build a `business.facebook.com` deep link to the campaign so the user
// can review it in Meta Ads Manager before unpausing.
export function metaAdsManagerCampaignUrl(campaignId: string): string {
  const { adAccountId } = metaConfig()
  return `https://business.facebook.com/adsmanager/manage/campaigns?act=${adAccountId}&selected_campaign_ids=${campaignId}`
}

export class MetaApiError extends Error {
  status: number
  body: unknown
  // Structured view of the Meta error object — peeled out so callers can
  // surface error_user_msg / subcode / fbtrace_id directly without
  // re-parsing the body.
  meta: {
    message: string
    userTitle: string | null
    userMsg: string | null
    code: number | null
    subcode: number | null
    fbtraceId: string | null
  }
  // What we sent that triggered the error. Useful for "why is this
  // parameter invalid?" debugging on the server logs.
  request: { path: string; method: string; body?: unknown }
  constructor(
    message: string,
    status: number,
    body: unknown,
    meta: MetaApiError['meta'],
    request: MetaApiError['request'],
  ) {
    super(message)
    this.name = 'MetaApiError'
    this.status = status
    this.body = body
    this.meta = meta
    this.request = request
  }
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

// Extract every useful field Meta gives us in an error response.
// `error_user_title` + `error_user_msg` are the user-facing, specific
// strings (e.g. "Invalid creative parameter — link_data.link must be
// reachable"), much more useful than the generic `message: "Invalid
// parameter"` that's the only thing surfaced by default.
function parseMetaError(body: unknown): MetaApiError['meta'] {
  const fallback = {
    message: 'Meta API error',
    userTitle: null,
    userMsg: null,
    code: null,
    subcode: null,
    fbtraceId: null,
  } as MetaApiError['meta']
  if (!body || typeof body !== 'object' || !('error' in body)) return fallback
  const err = (body as { error: unknown }).error
  if (!err || typeof err !== 'object') return fallback
  const e = err as Record<string, unknown>
  return {
    message: typeof e.message === 'string' ? e.message : fallback.message,
    userTitle: typeof e.error_user_title === 'string' ? e.error_user_title : null,
    userMsg: typeof e.error_user_msg === 'string' ? e.error_user_msg : null,
    code: typeof e.code === 'number' ? e.code : null,
    subcode: typeof e.error_subcode === 'number' ? e.error_subcode : null,
    fbtraceId: typeof e.fbtrace_id === 'string' ? e.fbtrace_id : null,
  }
}

// Build a one-line description for toasts. Always falls back to the
// generic `message` if Meta didn't include the user-facing fields.
function describeMetaError(meta: MetaApiError['meta']): string {
  const parts: string[] = []
  if (meta.userTitle && meta.userMsg) {
    parts.push(`${meta.userTitle}: ${meta.userMsg}`)
  } else if (meta.userMsg) {
    parts.push(meta.userMsg)
  } else {
    parts.push(meta.message)
  }
  if (meta.code !== null || meta.subcode !== null) {
    parts.push(
      `(${[
        meta.code !== null ? `code ${meta.code}` : null,
        meta.subcode !== null ? `subcode ${meta.subcode}` : null,
      ]
        .filter(Boolean)
        .join(', ')})`,
    )
  }
  if (meta.fbtraceId) parts.push(`[trace ${meta.fbtraceId}]`)
  return parts.join(' ')
}

// JSON POST/GET helper. Pass an object as `params` for query string,
// `body` (JSON-stringified automatically) for POST body. Always appends
// the access token.
async function metaFetch<T = unknown>(
  path: string,
  opts: {
    method?: 'GET' | 'POST' | 'DELETE'
    params?: Record<string, string | number | boolean>
    body?: Record<string, unknown>
  } = {},
): Promise<T> {
  const { accessToken } = metaConfig()
  const url = new URL(metaGraphUrl(path))
  if (opts.params) {
    for (const [k, v] of Object.entries(opts.params)) {
      url.searchParams.set(k, String(v))
    }
  }
  url.searchParams.set('access_token', accessToken)

  const init: RequestInit = {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
  }
  if (opts.body) init.body = JSON.stringify(opts.body)

  const res = await fetch(url, init)
  const body = await readJson(res)
  if (!res.ok) {
    const meta = parseMetaError(body)
    const message = describeMetaError(meta)
    // Always log the full Meta error + the body we sent — when a launch
    // fails it's the only way to figure out which field tripped it.
    console.error('[meta] request failed', {
      path,
      method: opts.method ?? 'GET',
      status: res.status,
      sent: opts.body,
      received: body,
    })
    throw new MetaApiError(message, res.status, body, meta, {
      path,
      method: opts.method ?? 'GET',
      body: opts.body,
    })
  }
  return body as T
}

// Multipart POST for video uploads. Meta's /act_X/advideos endpoint
// expects the file as a `source` field.
async function metaPostForm<T = unknown>(
  path: string,
  formData: FormData,
): Promise<T> {
  const { accessToken } = metaConfig()
  const url = new URL(metaGraphUrl(path))
  url.searchParams.set('access_token', accessToken)
  const res = await fetch(url, { method: 'POST', body: formData })
  const body = await readJson(res)
  if (!res.ok) {
    const meta = parseMetaError(body)
    const message = describeMetaError(meta)
    console.error('[meta] form POST failed', { path, status: res.status, received: body })
    throw new MetaApiError(message, res.status, body, meta, {
      path,
      method: 'POST',
    })
  }
  return body as T
}

// ─── Campaign / ad set / creative / ad creation ────────────────────

export type CampaignObjective =
  | 'OUTCOME_TRAFFIC'
  | 'OUTCOME_AWARENESS'
  | 'OUTCOME_ENGAGEMENT'
  | 'OUTCOME_LEADS'
  | 'OUTCOME_SALES'

export type EntityStatus = 'ACTIVE' | 'PAUSED'

export async function createCampaign(opts: {
  name: string
  objective: CampaignObjective
  status?: EntityStatus
}): Promise<{ id: string }> {
  const { adAccountId } = metaConfig()
  return metaFetch(`/act_${adAccountId}/campaigns`, {
    method: 'POST',
    body: {
      name: opts.name,
      objective: opts.objective,
      status: opts.status ?? 'PAUSED',
      // Required since 2020-ish even when not in a special category.
      special_ad_categories: [],
      buying_type: 'AUCTION',
      // Required since Meta's 2026 budget-sharing rollout: when the
      // campaign uses ad-set-level budgets (we put daily_budget on the
      // ad set, not the campaign), you MUST explicitly opt in or out of
      // budget sharing. We opt out — each ad set gets exactly the
      // budget we set, nothing reallocates behind our back. The user
      // can flip this on in Ads Manager if they later want Meta to
      // shuffle 20% of budget toward the best-performing ad set.
      is_adset_budget_sharing_enabled: false,
    },
  })
}

// Default targeting countries, read from the DEFAULT_TARGETING_COUNTRIES
// env var as a comma-separated list of ISO 3166-1 alpha-2 codes
// (e.g. "US,GB,NO"). Used when a launch doesn't specify its own list.
// Empty by default — set it to match the markets you advertise in.
export const DEFAULT_TARGETING_COUNTRIES: readonly string[] = (
  process.env.DEFAULT_TARGETING_COUNTRIES || ''
)
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean)

export const COUNTRY_LABELS: Record<string, string> = {
  NO: 'Norway', SE: 'Sweden', FI: 'Finland', DK: 'Denmark',
  US: 'USA', CA: 'Canada',
  CZ: 'Czechia', SK: 'Slovakia', LV: 'Latvia',
  CH: 'Switzerland', DE: 'Germany', AT: 'Austria',
}

// Catalog of placements we expose in the UI. Keyed by the Meta API
// position name so the form can pass these values straight through.
// Grouped by publisher_platform — Meta requires us to enable the
// platform AND list the positions inside it.
export type PlacementGroup = 'instagram' | 'facebook'
export type PlacementOption = {
  group: PlacementGroup
  position: string // value sent to instagram_positions or facebook_positions
  label: string
}

export const PLACEMENT_OPTIONS: PlacementOption[] = [
  // Instagram (our primary surface — most ads should live here)
  { group: 'instagram', position: 'reels',  label: 'Instagram Reels'    },
  { group: 'instagram', position: 'stream', label: 'Instagram Feed'     },
  { group: 'instagram', position: 'story',  label: 'Instagram Stories'  },
  { group: 'instagram', position: 'explore',label: 'Instagram Explore'  },
  // Facebook (optional — disabled by default)
  { group: 'facebook',  position: 'feed',   label: 'Facebook Feed'      },
  { group: 'facebook',  position: 'story',  label: 'Facebook Stories'   },
  { group: 'facebook',  position: 'facebook_reels', label: 'Facebook Reels' },
]

export const DEFAULT_PLACEMENT_POSITIONS = ['reels', 'stream', 'story', 'explore']

// Build a Meta-shaped placements block. Accepts the simple position
// names from the UI (e.g. ["reels", "stream", "feed"]) and splits them
// back into the instagram_positions / facebook_positions arrays Meta
// expects, automatically toggling publisher_platforms based on what
// was selected.
export function buildPlacements(positions: string[]): {
  publisher_platforms: string[]
  instagram_positions?: string[]
  facebook_positions?: string[]
} {
  const set = new Set(positions)
  const insta = PLACEMENT_OPTIONS
    .filter((p) => p.group === 'instagram' && set.has(p.position))
    .map((p) => p.position)
  const fb = PLACEMENT_OPTIONS
    .filter((p) => p.group === 'facebook' && set.has(p.position))
    .map((p) => p.position)
  const platforms: string[] = []
  if (insta.length) platforms.push('instagram')
  if (fb.length) platforms.push('facebook')

  // Meta rejects an empty publisher_platforms array — if the user
  // deselected everything, fall back to the IG default so we don't
  // brick the launch.
  if (platforms.length === 0) {
    return {
      publisher_platforms: ['instagram'],
      instagram_positions: DEFAULT_PLACEMENT_POSITIONS,
    }
  }
  return {
    publisher_platforms: platforms,
    ...(insta.length ? { instagram_positions: insta } : {}),
    ...(fb.length ? { facebook_positions: fb } : {}),
  }
}

// Example interest IDs to attach as an explicit signal layer on top of the
// country + age filter. We use `flexible_spec` so additional interests can
// be OR'd in without restructuring the targeting shape. Look IDs up via
// GET /search?type=adinterest&q=<term>.
//
// Keep the default list short — over-constraining a fresh ad set with
// narrow interests extends the learning phase. Start broad, add specificity
// once you have data.
//
// ⚠️ DSA carve-out: for ad sets targeting under-18 in the EU/EEA, Meta
// strips ALL interest targeting from that age slice — only age, gender,
// and location are honoured. The 18+ portion still benefits.
//
// Empty by default so the template stays brand-agnostic; override via the
// DEFAULT_INTEREST_IDS env var or per-launch.
export const EXAMPLE_INTEREST_IDS: readonly string[] = []

// Catalogue of Meta interest options surfaced as toggles in the launcher
// UI. Each entry can be toggled per launch — selected entries get OR'd into
// flexible_spec.interests, so adding more BROADENS the audience (people
// interested in ANY of them match).
//
// Populate this with the interests relevant to your product — look IDs up
// via GET /search?type=adinterest&q=<term>. Left empty so the template
// stays brand-agnostic. Example shape:
//   { id: '<meta-interest-id>', label: 'Your interest', audienceSizeNote: '~10M' }
export type InterestOption = {
  id: string
  label: string
  audienceSizeNote: string
}
export const INTEREST_OPTIONS: InterestOption[] = []
// Default interest IDs attached to a launch when none are specified. Read
// from the DEFAULT_INTEREST_IDS env var (comma-separated Meta interest
// IDs); falls back to EXAMPLE_INTEREST_IDS (empty) when unset.
export const DEFAULT_INTEREST_IDS: readonly string[] = (() => {
  const fromEnv = (process.env.DEFAULT_INTEREST_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  return fromEnv.length > 0 ? fromEnv : EXAMPLE_INTEREST_IDS
})()

// Default targeting: your configured countries, Instagram only, plus any
// default interest signal. Caller can override the age band (driven by the
// audience preset) and the countries + placements (driven by the form's
// targeting controls).
export function defaultTargeting(opts?: {
  ageMin?: number
  ageMax?: number
  countries?: string[]
  positions?: string[]
  interestIds?: readonly string[]
}) {
  const countries =
    opts?.countries && opts.countries.length > 0
      ? opts.countries
      : [...DEFAULT_TARGETING_COUNTRIES]
  const placements = buildPlacements(opts?.positions ?? DEFAULT_PLACEMENT_POSITIONS)
  const interestIds = opts?.interestIds ?? DEFAULT_INTEREST_IDS
  const interestLayer =
    interestIds.length > 0
      ? {
          flexible_spec: [{ interests: interestIds.map((id) => ({ id })) }],
          // Meta now requires this flag whenever flexible_spec is set —
          // without it the API rejects with subcode 1870227 "Advantage
          // audience flag required". We set 0 (strict targeting) because
          // the point of adding the interest is to stay inside the
          // interests we specify rather than letting Meta expand the
          // audience on its own. Flip to 1 if a future test shows Meta's
          // Advantage+ expansion finds high-intent users outside the spec.
          targeting_automation: { advantage_audience: 0 },
        }
      : {}
  return {
    geo_locations: { countries },
    age_min: opts?.ageMin ?? 18,
    age_max: opts?.ageMax ?? 55,
    ...placements,
    ...interestLayer,
  }
}

export async function createAdSet(opts: {
  name: string
  campaignId: string
  dailyBudgetMinorUnits: number // NOK cents (öre)
  targeting?: Record<string, unknown>
  status?: EntityStatus
}): Promise<{ id: string }> {
  const { adAccountId } = metaConfig()
  return metaFetch(`/act_${adAccountId}/adsets`, {
    method: 'POST',
    body: {
      name: opts.name,
      campaign_id: opts.campaignId,
      status: opts.status ?? 'PAUSED',
      daily_budget: opts.dailyBudgetMinorUnits,
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      targeting: opts.targeting ?? defaultTargeting(),
    },
  })
}

// Image creative — Meta downloads the picture from the public URL we pass
// (`imageUrl`) OR — preferred — references bytes Meta already owns by
// `imageHash`. Passing the hash is the only reliable way to make .webp
// files and Supabase-hosted assets land in creatives without subcode
// 2446603 ("Invalid image in ad: Your ad contains images that failed to
// load"). See uploadImageToMeta below for the upload step.
//
// `headline` maps to link_data.name and only shows on Feed-style placements.
export async function createImageAdCreative(opts: {
  name: string
  message: string
  link: string
  // Pass at least one of imageHash / imageUrl. Hash always wins when both
  // are present.
  imageHash?: string
  imageUrl?: string
  callToAction?: string
  headline?: string
}): Promise<{ id: string }> {
  const { adAccountId, pageId, instagramActorId } = metaConfig()
  if (!opts.imageHash && !opts.imageUrl) {
    throw new Error('createImageAdCreative: imageHash or imageUrl required')
  }
  const linkData: Record<string, unknown> = {
    message: opts.message,
    link: opts.link,
    call_to_action: {
      type: opts.callToAction ?? 'LEARN_MORE',
      value: { link: opts.link },
    },
  }
  // image_hash takes precedence — Meta owns the bytes, so it never has to
  // round-trip our CDN to validate the creative. Falls back to picture
  // (URL fetch) only when no hash is cached yet.
  if (opts.imageHash) linkData.image_hash = opts.imageHash
  else if (opts.imageUrl) linkData.picture = opts.imageUrl
  if (opts.headline) linkData.name = opts.headline
  return metaFetch(`/act_${adAccountId}/adcreatives`, {
    method: 'POST',
    body: {
      name: opts.name,
      object_story_spec: {
        page_id: pageId,
        // `instagram_actor_id` was deprecated; v18+ uses `instagram_user_id`.
        instagram_user_id: instagramActorId,
        link_data: linkData,
      },
    },
  })
}

// Video creative — requires a video_id obtained from /act_X/advideos.
// Meta also requires a thumbnail (image_url or image_hash) under video_data
// per subcode 1443226 — without it, ad creative create returns code 100.
export async function createVideoAdCreative(opts: {
  name: string
  message: string
  link: string
  videoId: string
  thumbnailUrl: string
  callToAction?: string
}): Promise<{ id: string }> {
  const { adAccountId, pageId, instagramActorId } = metaConfig()
  return metaFetch(`/act_${adAccountId}/adcreatives`, {
    method: 'POST',
    body: {
      name: opts.name,
      object_story_spec: {
        page_id: pageId,
        // `instagram_actor_id` was deprecated; v18+ uses `instagram_user_id`.
        instagram_user_id: instagramActorId,
        video_data: {
          video_id: opts.videoId,
          image_url: opts.thumbnailUrl,
          message: opts.message,
          call_to_action: {
            type: opts.callToAction ?? 'LEARN_MORE',
            value: { link: opts.link },
          },
        },
      },
    },
  })
}

export async function createAd(opts: {
  name: string
  adSetId: string
  creativeId: string
  status?: EntityStatus
}): Promise<{ id: string }> {
  const { adAccountId } = metaConfig()
  return metaFetch(`/act_${adAccountId}/ads`, {
    method: 'POST',
    body: {
      name: opts.name,
      adset_id: opts.adSetId,
      creative: { creative_id: opts.creativeId },
      status: opts.status ?? 'PAUSED',
    },
  })
}

// Flip a campaign + all its child ad sets + ads to PAUSED. Used by the
// success panel's "Pause campaign" button — gives the user a one-click
// undo after a launch went live.
export async function pauseCampaignTree(campaignId: string): Promise<void> {
  const setIds = await metaFetch<{ data: { id: string }[] }>(`/${campaignId}/adsets`, {
    params: { fields: 'id', limit: 100 },
  }).then((r) => (r.data ?? []).map((s) => s.id))
  const adIds = await metaFetch<{ data: { id: string }[] }>(`/${campaignId}/ads`, {
    params: { fields: 'id', limit: 100 },
  }).then((r) => (r.data ?? []).map((a) => a.id))

  await Promise.all([
    ...adIds.map((id) =>
      metaFetch(`/${id}`, { method: 'POST', body: { status: 'PAUSED' } }),
    ),
    ...setIds.map((id) =>
      metaFetch(`/${id}`, { method: 'POST', body: { status: 'PAUSED' } }),
    ),
    metaFetch(`/${campaignId}`, { method: 'POST', body: { status: 'PAUSED' } }),
  ])
}

// ─── Video upload to Meta ──────────────────────────────────────────

// Uploads a video file into Meta's ad video library and returns the
// numeric video_id. The video then enters async processing — we poll
// `pollVideoStatus` until it's `ready` before using it in a creative.
export async function uploadVideoToMeta(opts: {
  bytes: Buffer | Uint8Array
  filename: string
  mimeType: string
  name?: string
}): Promise<{ id: string }> {
  const { adAccountId } = metaConfig()
  const fd = new FormData()
  const blob = new Blob([new Uint8Array(opts.bytes)], { type: opts.mimeType })
  fd.append('source', blob, opts.filename)
  if (opts.name) fd.append('name', opts.name)
  return metaPostForm(`/act_${adAccountId}/advideos`, fd)
}

// ─── Image upload to Meta ──────────────────────────────────────────
//
// Pushes raw image bytes into Meta's ad image library and returns the
// returned hash. Subsequent ad creatives reference the bytes via
// `link_data.image_hash` instead of `link_data.picture` (URL fetch),
// which sidesteps subcode 2446603 ("Invalid image in ad: Your ad
// contains images that failed to load") that fires on .webp and
// occasionally on Supabase-hosted assets.
//
// Meta's response shape is:
//   { images: { "<filename-as-key>": { hash, url } } }
// — keyed by the form-field name we used for the upload, NOT the
// original filename. We use a stable "source" field name across all
// uploads so we always know which key to look up.
export async function uploadImageToMeta(opts: {
  bytes: Buffer | Uint8Array
  filename: string
  mimeType: string
}): Promise<{ hash: string }> {
  const { adAccountId } = metaConfig()
  const fd = new FormData()
  const blob = new Blob([new Uint8Array(opts.bytes)], { type: opts.mimeType })
  // Meta keys the response by the FORM FIELD name (not the file's
  // filename). Using a fixed field name makes the lookup deterministic.
  fd.append('source', blob, opts.filename)
  const res = await metaPostForm<{
    images?: Record<string, { hash?: string; url?: string }>
  }>(`/act_${adAccountId}/adimages`, fd)
  // Find the first uploaded image's hash — Meta always returns exactly
  // one entry since we POST exactly one file.
  const entries = Object.values(res.images ?? {})
  const hash = entries[0]?.hash
  if (!hash) {
    throw new Error(`Meta /adimages returned no hash: ${JSON.stringify(res)}`)
  }
  return { hash }
}

export type MetaVideoStatus = 'uploading' | 'processing' | 'ready' | 'error'

export async function getVideoStatus(videoId: string): Promise<MetaVideoStatus> {
  const res = await metaFetch<{ status: { video_status: MetaVideoStatus } }>(
    `/${videoId}`,
    { params: { fields: 'status' } },
  )
  return res.status?.video_status ?? 'processing'
}

// Block until the video is `ready` or a max wait elapses. Meta's video
// processing usually takes 30s-2min; we give up after ~5min.
export async function waitForVideoReady(
  videoId: string,
  opts: { maxWaitMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const maxWaitMs = opts.maxWaitMs ?? 5 * 60_000
  const intervalMs = opts.intervalMs ?? 5_000
  const deadline = Date.now() + maxWaitMs
  while (Date.now() < deadline) {
    const status = await getVideoStatus(videoId)
    if (status === 'ready') return
    if (status === 'error') throw new Error(`Video ${videoId} failed processing`)
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  throw new Error(`Video ${videoId} not ready after ${maxWaitMs}ms`)
}

// Fetch the preferred auto-generated thumbnail for a processed video.
// Meta creates ~10 thumbnails per video at different time offsets; one is
// flagged `is_preferred`. Falls back to the first if none is preferred.
// Only safe to call after waitForVideoReady — thumbnails appear post-processing.
export async function getPreferredVideoThumbnail(videoId: string): Promise<string> {
  const res = await metaFetch<{
    data: { uri: string; is_preferred?: boolean }[]
  }>(`/${videoId}/thumbnails`)
  const thumbs = res.data ?? []
  if (thumbs.length === 0) {
    throw new Error(`No thumbnails available for video ${videoId}`)
  }
  return (thumbs.find((t) => t.is_preferred) ?? thumbs[0]).uri
}

// ─── Insights / performance reads ────────────────────────────────
//
// Every visit to /admin/performance fires these calls — each is a clean
// successful Marketing API GET that counts toward Meta's "sufficient
// successful Ads API calls" criterion. Don't cache the responses — we
// want the volume.

export type InsightsRow = {
  spend: string | null
  impressions: string | null
  clicks: string | null
  reach: string | null
  ctr: string | null
  cpc: string | null
  date_start: string | null
  date_stop: string | null
  // Derived from Meta's `actions` / `action_values` arrays. Null when no
  // conversion of that type has fired yet in the window.
  purchases: number | null
  purchaseValueNok: number | null
  roas: number | null
}

export type AdInsightsRow = InsightsRow & {
  adId: string
  adName: string | null
}

export type CampaignSnapshot = {
  id: string
  name: string | null
  status: string | null
  effective_status: string | null
  daily_budget: string | null
}

const INSIGHTS_FIELDS =
  'spend,impressions,clicks,reach,ctr,cpc,actions,action_values,date_start,date_stop'

// Pull purchase count + value out of Meta's untyped actions/action_values
// arrays. Meta uses both `purchase` and `omni_purchase` depending on which
// pixel/CAPI surface the event came from — we sum both, capped to whichever
// is bigger (the omni rollup already includes the others; preferring it).
type MetaAction = { action_type: string; value: string }

function pickAction(arr: MetaAction[] | undefined, types: string[]): number | null {
  if (!arr) return null
  const matches = arr.filter((a) => types.includes(a.action_type))
  if (matches.length === 0) return null
  return Math.max(...matches.map((a) => Number(a.value) || 0))
}

type RawInsightsRow = Omit<InsightsRow, 'purchases' | 'purchaseValueNok' | 'roas'> & {
  actions?: MetaAction[]
  action_values?: MetaAction[]
}

function shapeInsights(raw: RawInsightsRow): InsightsRow {
  const purchases = pickAction(raw.actions, ['purchase', 'omni_purchase'])
  const purchaseValueNok = pickAction(raw.action_values, ['purchase', 'omni_purchase'])
  const spendN = Number(raw.spend ?? '0')
  const roas =
    purchaseValueNok !== null && spendN > 0 ? purchaseValueNok / spendN : null
  return {
    spend: raw.spend,
    impressions: raw.impressions,
    clicks: raw.clicks,
    reach: raw.reach,
    ctr: raw.ctr,
    cpc: raw.cpc,
    date_start: raw.date_start,
    date_stop: raw.date_stop,
    purchases,
    purchaseValueNok,
    roas,
  }
}

// ISO YYYY-MM-DD in account's timezone — used for explicit time_range
// queries below. Meta's `last_30d` / `last_7d` presets *exclude* today's
// in-flight day from the rollup; for a fresh account where today is the
// only day with data, the preset returns empty. Always passing an
// explicit { since, until: today } range fixes that.
function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}
function daysAgoIso(days: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

// Last-N-days account-level rollup, INCLUDING today. One row.
export async function getAdAccountInsights(days: 7 | 14 | 30 = 30): Promise<InsightsRow | null> {
  const { adAccountId } = metaConfig()
  const res = await metaFetch<{ data: RawInsightsRow[] }>(
    `/act_${adAccountId}/insights`,
    {
      params: {
        fields: INSIGHTS_FIELDS,
        time_range: JSON.stringify({ since: daysAgoIso(days - 1), until: todayIso() }),
      },
    },
  )
  const row = res.data?.[0]
  return row ? shapeInsights(row) : null
}

export async function getCampaignInsights(
  campaignId: string,
  days: 7 | 14 | 30 = 30,
): Promise<InsightsRow | null> {
  const res = await metaFetch<{ data: RawInsightsRow[] }>(
    `/${campaignId}/insights`,
    {
      params: {
        fields: INSIGHTS_FIELDS,
        time_range: JSON.stringify({ since: daysAgoIso(days - 1), until: todayIso() }),
      },
    },
  )
  const row = res.data?.[0]
  return row ? shapeInsights(row) : null
}

// Per-ad breakdown for a campaign. The launcher names each ad as
// `"{campaignName} – ad ({assetFilename})"` so callers can parse the
// filename out of `adName` to link rows back to publisher_assets.
export async function getCampaignAdInsights(
  campaignId: string,
  days: 7 | 14 | 30 = 30,
): Promise<AdInsightsRow[]> {
  const res = await metaFetch<{
    data: (RawInsightsRow & { ad_id: string; ad_name?: string })[]
  }>(`/${campaignId}/insights`, {
    params: {
      fields: 'ad_id,ad_name,' + INSIGHTS_FIELDS,
      level: 'ad',
      time_range: JSON.stringify({ since: daysAgoIso(days - 1), until: todayIso() }),
    },
  })
  return (res.data ?? []).map((r) => ({
    ...shapeInsights(r),
    adId: r.ad_id,
    adName: r.ad_name ?? null,
  }))
}

// ─── Account-wide ad listing (for the scoring cron) ───────────────
//
// Lists every ACTIVE ad on the ad account along with the bits the cron
// needs to score + audience-tag it: ad name, creative copy snapshot, ad
// set id. Paginated under the hood — Meta returns ~25 per page, we
// follow `paging.next` until exhausted.

export type ActiveAd = {
  id: string
  name: string | null
  adsetId: string | null
  // Copy snapshot from the creative — message + headline (name) from
  // link_data, OR message from video_data. Null when neither shape is
  // present (rare — should only happen for non-link/non-video creatives).
  copyText: string | null
  headline: string | null
}

type RawAd = {
  id: string
  name?: string
  adset_id?: string
  creative?: {
    object_story_spec?: {
      link_data?: { message?: string; name?: string }
      video_data?: { message?: string; title?: string }
    }
  }
}

function extractAdCopy(ad: RawAd): { copyText: string | null; headline: string | null } {
  const link = ad.creative?.object_story_spec?.link_data
  const video = ad.creative?.object_story_spec?.video_data
  if (link?.message) {
    return { copyText: link.message, headline: link.name ?? null }
  }
  if (video?.message) {
    return { copyText: video.message, headline: video.title ?? null }
  }
  return { copyText: null, headline: null }
}

export async function listActiveAds(): Promise<ActiveAd[]> {
  const { adAccountId } = metaConfig()
  const out: ActiveAd[] = []
  let path: string | null = `/act_${adAccountId}/ads`
  let params: Record<string, string | number | boolean> | undefined = {
    fields: 'id,name,adset_id,creative{object_story_spec}',
    // Meta accepts a JSON-stringified array for this filter. ACTIVE
    // covers the ads currently spending; we deliberately skip PAUSED
    // (already off — no need to score) and DISAPPROVED/etc (Meta gives
    // them an effective_status that excludes them from ACTIVE).
    effective_status: JSON.stringify(['ACTIVE']),
    limit: 50,
  }
  // Cap pages at 20 (1000 ads) — way more than the app will ever have,
  // but a defensive ceiling so a bad cursor can't infinite-loop the cron.
  for (let i = 0; i < 20 && path; i++) {
    const res: { data?: RawAd[]; paging?: { next?: string } } = await metaFetch(path, { params })
    for (const r of res.data ?? []) {
      const copy = extractAdCopy(r)
      out.push({
        id: r.id,
        name: r.name ?? null,
        adsetId: r.adset_id ?? null,
        copyText: copy.copyText,
        headline: copy.headline,
      })
    }
    // Once we have a `next` URL, Meta has baked the cursor + access
    // token into it. Switch to absolute-URL mode: blank out our params
    // and strip the prefix so metaGraphUrl doesn't double the version.
    const next = res.paging?.next
    if (!next) break
    // Use the absolute URL directly. metaFetch always appends the access
    // token, so it's safe even though Meta's next URL already has one.
    path = next.replace(`https://graph.facebook.com/${META_API_VERSION}`, '')
    params = undefined
  }
  return out
}

// Per-ad insights for the last N days (defaults to 7, matching the
// scoring cron). Includes the action arrays so the cron can derive
// landing-page-view rate and purchase rate.
export async function getAdInsights(adId: string, days: 7 | 14 | 30 = 7): Promise<{
  raw: RawInsightsRow & {
    actions?: MetaAction[]
    action_values?: MetaAction[]
  }
  shaped: InsightsRow
} | null> {
  const res = await metaFetch<{
    data: (RawInsightsRow & {
      actions?: MetaAction[]
      action_values?: MetaAction[]
    })[]
  }>(`/${adId}/insights`, {
    params: {
      fields: INSIGHTS_FIELDS,
      time_range: JSON.stringify({ since: daysAgoIso(days - 1), until: todayIso() }),
    },
  })
  const row = res.data?.[0]
  if (!row) return null
  return { raw: row, shaped: shapeInsights(row) }
}

export async function getCampaignSnapshot(campaignId: string): Promise<CampaignSnapshot> {
  const res = await metaFetch<CampaignSnapshot>(`/${campaignId}`, {
    params: { fields: 'id,name,status,effective_status,daily_budget' },
  })
  return res
}

// Has the ad account ever successfully published an ad? When `HAS_NEVER_CREATED_ADGROUP`
// is in the capabilities list, Meta gates /adcreatives with subcode 1487194 and the
// launcher's auto-publish flow can't work. The capability disappears the moment any ad
// (manual or API) is created on the account. Returns null on transient errors so the
// caller can decide how to render uncertainty without crashing.
export async function getLauncherGateStatus(): Promise<{
  gated: boolean
  amountSpent: string
  accountStatus: number | null
} | null> {
  try {
    const { adAccountId } = metaConfig()
    const res = await metaFetch<{
      capabilities?: string[]
      amount_spent?: string
      account_status?: number
    }>(`/act_${adAccountId}`, {
      params: { fields: 'capabilities,amount_spent,account_status' },
    })
    return {
      gated: (res.capabilities ?? []).includes('HAS_NEVER_CREATED_ADGROUP'),
      amountSpent: res.amount_spent ?? '0',
      accountStatus: res.account_status ?? null,
    }
  } catch {
    return null
  }
}

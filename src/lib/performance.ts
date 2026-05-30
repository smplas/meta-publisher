// Performance Memory Loop — the layer that turns yesterday's ad results
// into tomorrow's better copy.
//
// Flow:
//   1. /api/cron/score-ads runs every ~6h, lists every ACTIVE ad on the
//      Meta ad account, fetches insights, computes a single normalised
//      score per ad, and upserts one row per (ad_id, calendar day) into
//      publisher_ad_performance.
//   2. When the user clicks "Analyse landing page" on the launcher, the
//      analyser pulls the top + bottom performers for the picked audience
//      and injects them into Claude's system prompt — "do more of this",
//      "don't do this".
//
// Score formula lives below in scoreAd(). It's deliberately simple:
// purchase_rate >> lpv_rate >> ctr. We don't try to compute a
// theoretically perfect score — we just need a consistent ranking so the
// AI knows which past ads to learn from.

import { createAdminClient } from './supabase'

// ─── Scoring ────────────────────────────────────────────────────────

// Minimum impressions before we trust the rate metrics. Below this an
// ad is still in Meta's learning phase and the numbers are noise — score
// stays at 0 so the analyser doesn't accidentally learn from a fluke.
const MIN_IMPRESSIONS = 100

export type ScoreInputs = {
  ctr: number | null         // % (Meta returns e.g. 1.2 for 1.2%)
  lpvRate: number | null     // % — landing page views / link clicks
  purchaseRate: number | null // % — purchases / landing page views
  impressions: number | null
}

// Compute a single ranking score. Higher = better.
//
// Tiers (best signal first):
//   - purchaseRate>0: ctr × lpvRate × purchaseRate × 10000
//     The 10000 multiplier just keeps the numbers in a human-readable
//     range; rates are tiny percentages and would otherwise produce
//     things like 0.0000023 which is hard to eyeball.
//   - lpvRate>0:      ctr × lpvRate × 100
//     We have funnel-depth data but no conversions yet — still a much
//     stronger signal than CTR alone (an ad with a clickbaity hook but
//     a bounce-back-to-feed landing page should rank low).
//   - else:           ctr (fallback)
//     New ad, no funnel data yet. CTR is all we have.
//
// Returns 0 when impressions < MIN_IMPRESSIONS — too little data to score.
export function scoreAd(inputs: ScoreInputs): number {
  const impressions = inputs.impressions ?? 0
  if (impressions < MIN_IMPRESSIONS) return 0
  const ctr = inputs.ctr ?? 0
  const lpvRate = inputs.lpvRate ?? 0
  const purchaseRate = inputs.purchaseRate ?? 0
  if (purchaseRate > 0) return ctr * lpvRate * purchaseRate * 10000
  if (lpvRate > 0) return ctr * lpvRate * 100
  return ctr
}

// ─── Persistence ────────────────────────────────────────────────────

export type PerformanceSnapshot = {
  ad_id: string
  audience: string | null
  copy_text: string | null
  headline: string | null
  ctr: number | null
  cpc: number | null
  lpv_rate: number | null
  purchase_rate: number | null
  score: number
  // Optional — when omitted, defaults to now() server-side. We pass
  // it explicitly from the cron so that "what date does this snapshot
  // belong to" stays predictable across timezones.
  snapshot_at?: string
}

// Upsert one snapshot for (ad_id, snapshot_date). The primary key on
// the table is (ad_id, snapshot_date) where snapshot_date is generated
// from snapshot_at — so re-running the cron the same day cleanly
// overwrites the previous row instead of stacking duplicates.
export async function upsertAdPerformance(row: PerformanceSnapshot): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('publisher_ad_performance')
    .upsert(
      {
        ad_id: row.ad_id,
        audience: row.audience,
        copy_text: row.copy_text,
        headline: row.headline,
        ctr: row.ctr,
        cpc: row.cpc,
        lpv_rate: row.lpv_rate,
        purchase_rate: row.purchase_rate,
        score: row.score,
        // snapshot_at defaults to now() server-side when omitted.
        ...(row.snapshot_at ? { snapshot_at: row.snapshot_at } : {}),
      },
      // Match the table's composite PK. snapshot_date is a generated
      // column derived from snapshot_at — Postgres handles the
      // conflict resolution natively.
      { onConflict: 'ad_id,snapshot_date' },
    )
  if (error) throw new Error(`upsertAdPerformance failed: ${error.message}`)
}

// ─── Read helpers for the analyser ─────────────────────────────────

export type RankedAd = {
  ad_id: string
  audience: string | null
  copy_text: string | null
  headline: string | null
  ctr: number | null
  cpc: number | null
  lpv_rate: number | null
  purchase_rate: number | null
  score: number
  snapshot_at: string
}

// Fetch top performers for an audience over the last 30 days.
// "Top" = highest score among each ad's MOST RECENT snapshot in window
// (so a winner from 25 days ago that has since cratered ranks low —
// what the analyser cares about is what's working RIGHT NOW).
//
// Postgres-side we keep this simple: pull last-30-day rows for the
// audience ordered by score desc, then dedupe by ad_id in JS keeping
// the first occurrence (which, post-sort, is the highest-scoring
// snapshot per ad). Volume here is tiny (the app is single-tenant,
// dozens of ads max), so the in-memory dedupe is fine.
async function fetchRanked(opts: {
  audience: string
  direction: 'top' | 'bottom'
  limit: number
}): Promise<RankedAd[]> {
  const supabase = createAdminClient()
  const sinceIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  let query = supabase
    .from('publisher_ad_performance')
    .select(
      'ad_id,audience,copy_text,headline,ctr,cpc,lpv_rate,purchase_rate,score,snapshot_at',
    )
    .eq('audience', opts.audience)
    .gte('snapshot_at', sinceIso)
  if (opts.direction === 'bottom') {
    // Bottom = WORST performers worth learning from. Score=0 means
    // "not enough data" — exclude. Of the remainder we want the
    // smallest scores first.
    query = query.gt('score', 0).order('score', { ascending: true })
  } else {
    query = query.order('score', { ascending: false })
  }
  // Pull more rows than we need so the in-memory dedupe has room to
  // collapse multiple snapshots per ad.
  const { data, error } = await query.limit(opts.limit * 8)
  if (error) throw new Error(`fetchRanked failed: ${error.message}`)
  const rows = (data ?? []) as RankedAd[]
  // Dedupe by ad_id keeping the first occurrence (post-sort = the
  // top/bottom ranked snapshot for that ad).
  const seen = new Set<string>()
  const out: RankedAd[] = []
  for (const r of rows) {
    if (seen.has(r.ad_id)) continue
    seen.add(r.ad_id)
    out.push(r)
    if (out.length >= opts.limit) break
  }
  return out
}

export async function getTopPerformers(
  audience: string,
  limit = 3,
): Promise<RankedAd[]> {
  return fetchRanked({ audience, direction: 'top', limit })
}

export async function getBottomPerformers(
  audience: string,
  limit = 3,
): Promise<RankedAd[]> {
  return fetchRanked({ audience, direction: 'bottom', limit })
}

// ─── Audience-from-ad-name parser ──────────────────────────────────
//
// The launcher names each campaign as `"<base name> · <audience.label>"`
// (see launchCampaignAction). Ad names inherit the campaign name plus
// suffixes — so any ad whose name contains " · <label>" maps back to that
// audience preset.
//
// Returns null when no known audience label matches — typically ads
// launched manually in Ads Manager or ads predating the convention.

import { AUDIENCE_PRESETS, type AudienceKey } from './audiences'

export function audienceFromAdName(name: string | null | undefined): AudienceKey | null {
  if (!name) return null
  for (const key of Object.keys(AUDIENCE_PRESETS) as AudienceKey[]) {
    const label = AUDIENCE_PRESETS[key].label
    // Look for the literal label with the surrounding " · " separator
    // the launcher uses — guards against label substrings (e.g. one
    // audience label being a prefix of another in the future).
    if (name.includes(`· ${label}`)) return key
    // Fallback: bare label match for hand-typed campaign names.
    if (name.includes(label)) return key
  }
  return null
}

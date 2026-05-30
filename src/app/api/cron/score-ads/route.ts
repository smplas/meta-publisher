// Cron: score every ACTIVE ad and upsert one row per ad per day into
// publisher_ad_performance. Drives the Performance Memory Loop — the
// /admin/launch analyser pulls top/bottom performers per audience and
// biases AI-drafted copy toward what's actually worked.
//
// Schedule: every 6 hours (4×/day). Configured via vercel.json. The
// volume is tiny — at most ~1 + 2N Marketing API calls per run where N
// = ACTIVE-ad count, well under Meta rate limits.
//
// Auth: requires `Authorization: Bearer ${CRON_SECRET}` header. Vercel
// Cron sends this automatically when configured with `headers` on the
// cron entry, or set on Vercel Project Settings → Cron Jobs.
//
// Manual trigger for testing:
//   curl -H "Authorization: Bearer $CRON_SECRET" \
//     https://your-app.example.com/api/cron/score-ads -X POST

import { NextRequest, NextResponse } from 'next/server'
import {
  MetaApiError,
  getAdInsights,
  listActiveAds,
  type ActiveAd,
} from '@/lib/meta'
import {
  audienceFromAdName,
  scoreAd,
  upsertAdPerformance,
} from '@/lib/performance'

// Long-running — listing N ads + 1 insights call each can easily exceed
// the default 10s budget.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type MetaAction = { action_type: string; value: string }

// Sum the values for any of `types` — used because Meta sometimes
// reports the same event under multiple action_type names (e.g.
// `purchase` AND `omni_purchase`). Picks the MAX (omni rollups already
// include child events; preferring the bigger of the two avoids
// double-counting).
function pickActionMax(arr: MetaAction[] | undefined, types: string[]): number {
  if (!arr) return 0
  const matches = arr.filter((a) => types.includes(a.action_type))
  if (matches.length === 0) return 0
  return Math.max(...matches.map((a) => Number(a.value) || 0))
}

type ScoredAdResult = {
  ad_id: string
  audience: string | null
  score: number
}

type SkippedAdResult = {
  ad_id: string
  reason: string
}

type ErrorAdResult = {
  ad_id: string
  message: string
}

async function scoreOneAd(ad: ActiveAd): Promise<
  | { kind: 'scored'; result: ScoredAdResult }
  | { kind: 'skipped'; result: SkippedAdResult }
  | { kind: 'error'; result: ErrorAdResult }
> {
  try {
    const insights = await getAdInsights(ad.id, 7)
    if (!insights) {
      // Ad is ACTIVE but Meta has no insights row yet — campaign hasn't
      // had a chance to deliver. Skip (don't write a 0-score row for
      // it, which would pollute the bottom-performers query).
      return {
        kind: 'skipped',
        result: { ad_id: ad.id, reason: 'no insights yet' },
      }
    }

    const raw = insights.raw
    const impressions = Number(raw.impressions ?? 0)
    const clicks = Number(raw.clicks ?? 0)
    const ctr = raw.ctr !== null ? Number(raw.ctr) : null
    const cpc = raw.cpc !== null ? Number(raw.cpc) : null

    // Landing-page views = denominator for funnel-depth scoring.
    // Meta exposes both `landing_page_view` and `omni_landing_page_view`
    // — same dedupe logic as purchases.
    const lpv = pickActionMax(raw.actions, [
      'landing_page_view',
      'omni_landing_page_view',
    ])
    const purchases = pickActionMax(raw.actions, ['purchase', 'omni_purchase'])

    const lpvRate = clicks > 0 ? (lpv / clicks) * 100 : null
    const purchaseRate = lpv > 0 ? (purchases / lpv) * 100 : null

    const score = scoreAd({
      ctr,
      lpvRate,
      purchaseRate,
      impressions,
    })

    const audience = audienceFromAdName(ad.name)

    await upsertAdPerformance({
      ad_id: ad.id,
      audience,
      copy_text: ad.copyText,
      headline: ad.headline,
      ctr,
      cpc,
      lpv_rate: lpvRate,
      purchase_rate: purchaseRate,
      score,
    })

    return { kind: 'scored', result: { ad_id: ad.id, audience, score } }
  } catch (err) {
    const message =
      err instanceof MetaApiError
        ? `Meta API: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'unknown error'
    console.error('[cron/score-ads] failed for ad', ad.id, message)
    return { kind: 'error', result: { ad_id: ad.id, message } }
  }
}

export async function POST(req: NextRequest) {
  // Vercel Cron sends the secret as `Authorization: Bearer ${CRON_SECRET}`.
  // We also accept it as a custom `x-cron-secret` header for manual
  // testing convenience.
  const expected = process.env.CRON_SECRET
  if (!expected) {
    return NextResponse.json(
      { error: 'CRON_SECRET not configured' },
      { status: 500 },
    )
  }
  const auth = req.headers.get('authorization') ?? ''
  const xCron = req.headers.get('x-cron-secret') ?? ''
  const bearer = auth.toLowerCase().startsWith('bearer ')
    ? auth.slice(7)
    : auth
  if (bearer !== expected && xCron !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let ads: ActiveAd[]
  try {
    ads = await listActiveAds()
  } catch (err) {
    const message =
      err instanceof MetaApiError
        ? `Meta API: ${err.message}`
        : err instanceof Error
          ? err.message
          : 'unknown error'
    return NextResponse.json(
      { error: `Failed to list ads: ${message}` },
      { status: 500 },
    )
  }

  const scored: ScoredAdResult[] = []
  const skipped: SkippedAdResult[] = []
  const errors: ErrorAdResult[] = []

  // Sequential is fine — listActiveAds returns ~dozens of rows at most
  // and Meta rate-limits per app, not per concurrent call. Going
  // serial keeps the error log readable too.
  for (const ad of ads) {
    const r = await scoreOneAd(ad)
    if (r.kind === 'scored') scored.push(r.result)
    else if (r.kind === 'skipped') skipped.push(r.result)
    else errors.push(r.result)
  }

  return NextResponse.json({
    ok: true,
    total: ads.length,
    scored: scored.length,
    skipped: skipped.length,
    errors,
    // Sample for manual debugging — full list is on the server logs.
    sample: scored.slice(0, 5),
  })
}

// Vercel Cron defaults to GET. Mirror POST so either method works
// regardless of how the schedule is configured.
export async function GET(req: NextRequest) {
  return POST(req)
}

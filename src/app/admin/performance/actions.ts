'use server'

import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { anthropic, DEFAULT_MODEL } from '@/lib/anthropic'
import { getBrief } from '@/lib/settings'
import {
  getCampaignAdInsights,
  getCampaignInsights,
  getCampaignSnapshot,
  type AdInsightsRow,
  type InsightsRow,
  type CampaignSnapshot,
} from '@/lib/meta'

export type Recommendation = {
  priority: 'high' | 'medium' | 'low'
  action: string
  rationale: string
}

export type RecommendResult =
  | { ok: true; recommendations: Recommendation[]; campaignName: string }
  | { ok: false; error: string }

async function requireUser(): Promise<string> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) throw new Error('Not authenticated')
  return email
}

// Ask Claude to read the live performance data + the brand brief and return
// a prioritized list of actions the operator should take next. Runs on
// demand (button click) rather than on every page load — keeps the page
// fast and keeps Anthropic spend tied to real intent.
export async function recommendCampaignActionsAction(
  campaignId: string,
): Promise<RecommendResult> {
  try {
    await requireUser()
  } catch {
    return { ok: false, error: 'Not authenticated' }
  }
  if (!campaignId) return { ok: false, error: 'Missing campaign id' }

  let snapshot: CampaignSnapshot
  let campaign: InsightsRow | null
  let ads: AdInsightsRow[]
  try {
    ;[snapshot, campaign, ads] = await Promise.all([
      getCampaignSnapshot(campaignId),
      getCampaignInsights(campaignId, 30),
      getCampaignAdInsights(campaignId, 30),
    ])
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not fetch Meta data',
    }
  }

  const brief = await getBrief()

  const totalSpend = Number(campaign?.spend ?? '0')
  const totalImpressions = Number(campaign?.impressions ?? '0')
  // Bail early when there's nothing to react to — Claude can't say anything
  // useful about a brand-new campaign with zero impressions.
  if (totalImpressions < 10) {
    return {
      ok: false,
      error: `Campaign has only ${totalImpressions} impressions so far — let it run a few more hours, then try again.`,
    }
  }

  const adRows = ads
    .map((a) => {
      const spend = Number(a.spend ?? '0')
      const impr = Number(a.impressions ?? '0')
      const clicks = Number(a.clicks ?? '0')
      const ctr = impr > 0 ? (clicks / impr) * 100 : 0
      const cpc = clicks > 0 ? spend / clicks : null
      return {
        name: a.adName ?? a.adId,
        spend: spend.toFixed(2),
        impr,
        clicks,
        ctr: ctr.toFixed(2) + '%',
        cpc: cpc ? cpc.toFixed(2) : '—',
        purchases: a.purchases ?? 0,
        purchaseValueNok: a.purchaseValueNok ?? 0,
        roas: a.roas?.toFixed(2) ?? '—',
      }
    })
    .sort((a, b) => Number(b.spend) - Number(a.spend))

  const system = `You are a senior Meta Ads strategist for the following brand: ${process.env.BRAND_DESCRIPTION || 'a digital product (set BRAND_DESCRIPTION in your environment)'}. You're reviewing live campaign performance and returning concrete, prioritized actions the operator should take next.

What you optimize for, in order:
1. Scale winners — assets with above-average CTR and acceptable CPC should get more budget.
2. Cut losers — assets that have spent meaningfully without converting should be paused, NOT iterated on. Iteration comes after cutting.
3. Identify patterns — does video out-perform image? Does 9:16 out-perform 1:1? Which audience or copy angle is winning? Name the pattern explicitly.
4. Watch for fatigue — high frequency + declining CTR means the creative is burning out.

Output rules:
- Return STRICT JSON, no markdown fences, no commentary.
- Schema: { "recommendations": [ { "priority": "high" | "medium" | "low", "action": "...", "rationale": "..." } ] }
- 2 to 5 items, ordered by priority.
- "action" is one short imperative sentence ("Pause Asset.png — it's spent kr 0.37 with 0 clicks.").
- "rationale" is one sentence of why, citing a specific number from the data.
- Don't recommend things outside our control (don't say "improve product", "redo creative", "build new landing page"). Stay inside what the operator can do TODAY in Ads Manager or the launcher: pause an ad, raise/lower a budget, duplicate a winning ad set with a different audience.
- If there are too few conversions to judge ROAS (typical in first 24h), say so once and base recommendations on CTR and engagement instead.

BINDING BRAND NOTES (from Settings — do not contradict):
${brief ?? '(no brand brief set)'}`

  const userMessage = `Campaign: ${snapshot.name ?? campaignId}
Status: ${snapshot.effective_status ?? snapshot.status ?? 'unknown'}
Window: last 30 days (most data likely from the last 1-2 days for a new campaign).

Rollup:
  spend: kr ${totalSpend.toFixed(2)}
  impressions: ${totalImpressions}
  clicks: ${campaign?.clicks ?? 0}
  ctr: ${campaign?.ctr ?? '0'}%
  cpc: ${campaign?.cpc ?? '—'} NOK
  purchases: ${campaign?.purchases ?? 0}
  purchase value: ${campaign?.purchaseValueNok ?? 0} NOK
  ROAS: ${campaign?.roas?.toFixed(2) ?? '—'}

Per-ad performance (sorted by spend desc):
${adRows.map((a) => `  - ${a.name}: spend kr ${a.spend} · ${a.impr} impr · ${a.clicks} clicks · CTR ${a.ctr} · CPC ${a.cpc} · ${a.purchases} purchases · ROAS ${a.roas}`).join('\n')}

Produce the recommendation list.`

  try {
    const resp = await anthropic().messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 1200,
      system,
      messages: [{ role: 'user', content: userMessage }],
    })
    const text = resp.content
      .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const parsed = JSON.parse(extractJson(text))
    const recs = normaliseRecommendations(parsed)
    if (!recs) {
      return { ok: false, error: 'AI returned malformed recommendations — try again.' }
    }
    return { ok: true, recommendations: recs, campaignName: snapshot.name ?? 'campaign' }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'AI recommendations failed',
    }
  }
}

// Strip ```json fences if the model included them despite the instructions.
function extractJson(raw: string): string {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
  return fenced ? fenced[1].trim() : trimmed
}

function normaliseRecommendations(raw: unknown): Recommendation[] | null {
  if (!raw || typeof raw !== 'object') return null
  const list = (raw as { recommendations?: unknown }).recommendations
  if (!Array.isArray(list)) return null
  const out: Recommendation[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const i = item as Record<string, unknown>
    const priority = i.priority
    const action = typeof i.action === 'string' ? i.action.trim() : ''
    const rationale = typeof i.rationale === 'string' ? i.rationale.trim() : ''
    if (!action || !rationale) continue
    if (priority !== 'high' && priority !== 'medium' && priority !== 'low') continue
    out.push({ priority, action, rationale })
  }
  return out.length > 0 ? out : null
}

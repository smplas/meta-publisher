import { PageHeader } from '@/components/admin/PageHeader'
import { AiPill } from '@/components/admin/AiPill'
import { listAssets } from '@/lib/assets'
import { listCampaigns } from '@/lib/campaigns'
import {
  COUNTRY_LABELS,
  DEFAULT_INTEREST_IDS,
  DEFAULT_TARGETING_COUNTRIES,
  INTEREST_OPTIONS,
  getMetaConfigStatus,
  metaAdsManagerCampaignUrl,
} from '@/lib/meta'
import { audienceKeys, type AudienceKey } from '@/lib/audiences'
import { getTopPerformers, type RankedAd } from '@/lib/performance'
import { LaunchForm } from './LaunchForm'
import type { PerformersByAudience } from './PerformanceMemoryPanel'

export const dynamic = 'force-dynamic'

export default async function LaunchPage() {
  const meta = getMetaConfigStatus()
  const [assets, campaigns, performersByAudience] = await Promise.all([
    listAssets(),
    listCampaigns(),
    // Eagerly fetch top performers for every audience preset — the
    // PerformanceMemoryPanel inside the launcher swaps slices as the
    // user toggles between audience presets, no extra round-trips
    // needed. Volume is tiny (≤6 rows total).
    loadPerformersByAudience(),
  ])
  const countries = DEFAULT_TARGETING_COUNTRIES.map((code) => ({
    code,
    label: COUNTRY_LABELS[code] ?? code,
  }))

  return (
    <div>
      <PageHeader
        eyebrow="Strategy"
        title="Launch"
        subtitle="Pick an audience, the assets, and the copy that ships — the AI drafts variants from what's actually worked. Push the campaign live in one click."
        right={<AiPill />}
      />

      {!meta.configured ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
          <p className="text-sm text-gray-500">
            Meta isn&apos;t configured: {meta.reason}
          </p>
        </div>
      ) : (
        <LaunchForm
          assets={assets}
          countries={countries}
          interestOptions={INTEREST_OPTIONS}
          defaultInterestIds={[...DEFAULT_INTEREST_IDS]}
          performersByAudience={performersByAudience}
        />
      )}

      {campaigns.length > 0 && (
        <section className="mt-10">
          <header className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-gray-900 text-sm">Recent launches</h2>
            <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
              {campaigns.length} total
            </span>
          </header>
          <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-100">
            {campaigns.slice(0, 10).map((c) => (
              <div key={c.id} className="px-5 py-3 flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{c.name}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5 font-mono">
                    {new Date(c.launched_at).toLocaleString('en-GB')} ·{' '}
                    {c.launched_by ?? 'unknown'}
                  </p>
                </div>
                {c.destination_url && (
                  <a
                    href={c.destination_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] font-mono uppercase tracking-wider text-gray-500 hover:text-gray-900 truncate max-w-xs"
                  >
                    {c.destination_url.replace(/^https?:\/\//, '')} →
                  </a>
                )}
                <a
                  href={metaAdsManagerCampaignUrl(c.external_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[10px] font-mono uppercase tracking-wider text-gray-900 hover:text-gray-700"
                >
                  Ads Manager →
                </a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// Resolve all audience top-3s in parallel, tolerating per-audience
// failures so a missing migration / empty table can't gate the launcher.
async function loadPerformersByAudience(): Promise<PerformersByAudience> {
  const keys = audienceKeys()
  const settled = await Promise.all(
    keys.map(async (key) => {
      try {
        const rows = await getTopPerformers(key, 3)
        return [key, rows] as const
      } catch {
        return [key, [] as RankedAd[]] as const
      }
    }),
  )
  const out: PerformersByAudience = {}
  for (const [key, rows] of settled) {
    out[key as AudienceKey] = rows
  }
  return out
}

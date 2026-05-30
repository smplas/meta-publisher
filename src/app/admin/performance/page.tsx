import { PageHeader } from '@/components/admin/PageHeader'
import { AiPill } from '@/components/admin/AiPill'
import { listCampaigns } from '@/lib/campaigns'
import { listAssets, type Asset } from '@/lib/assets'
import {
  getAdAccountInsights,
  getCampaignAdInsights,
  getCampaignInsights,
  getCampaignSnapshot,
  metaAdsManagerCampaignUrl,
  type AdInsightsRow,
  type CampaignSnapshot,
  type InsightsRow,
} from '@/lib/meta'
import { RecommendationsPanel } from './RecommendationsPanel'

// Don't cache — every visit should fire the underlying Marketing API
// reads. Each successful GET counts toward Meta's "sufficient API call
// volume" threshold for the Marketing API Access Tier upgrade.
export const dynamic = 'force-dynamic'
export const revalidate = 0

type CampaignWithData = {
  campaign: Awaited<ReturnType<typeof listCampaigns>>[number]
  snapshot: CampaignSnapshot | null
  rollup: InsightsRow | null
  ads: (AdInsightsRow & { asset: Asset | null })[]
  error: string | null
}

export default async function PerformancePage() {
  const [campaigns, assets] = await Promise.all([listCampaigns(), listAssets()])
  const assetsByFilename = new Map<string, Asset>()
  for (const a of assets) if (a.filename) assetsByFilename.set(a.filename, a)

  // Account-level rollup + per-campaign snapshot + per-campaign rollup +
  // per-ad breakdown — all in parallel. Each call is a clean GET that
  // also counts toward our Marketing API call quota.
  const [accountInsights, perCampaign] = await Promise.all([
    safeFetch(() => getAdAccountInsights(30)),
    Promise.all(
      campaigns.map(async (c): Promise<CampaignWithData> => {
        const [snap, rollup, adsRaw] = await Promise.all([
          safeFetch(() => getCampaignSnapshot(c.external_id)),
          safeFetch(() => getCampaignInsights(c.external_id, 30)),
          safeFetch(() => getCampaignAdInsights(c.external_id, 30)),
        ])
        const ads = adsRaw.ok
          ? adsRaw.value
              .map((a) => ({
                ...a,
                asset: linkAdToAsset(a.adName, assetsByFilename),
              }))
              .sort(
                (a, b) => Number(b.spend ?? '0') - Number(a.spend ?? '0'),
              )
          : []
        return {
          campaign: c,
          snapshot: snap.ok ? snap.value : null,
          rollup: rollup.ok ? rollup.value : null,
          ads,
          error: snap.ok && rollup.ok && adsRaw.ok ? null : 'partial data',
        }
      }),
    ),
  ])

  // Flat list of every ad across every campaign, sorted by spend desc.
  // The fastest signal for "which asset is winning" — independent of which
  // campaign or ad set it lives in.
  const allAds = perCampaign
    .flatMap((c) => c.ads.map((a) => ({ ...a, campaignName: c.snapshot?.name ?? c.campaign.name })))
    .sort((a, b) => Number(b.spend ?? '0') - Number(a.spend ?? '0'))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Strategy"
        title="Performance"
        subtitle="Live Meta + Instagram metrics — last 30 days, including today. Refreshes on every visit."
        right={<AiPill />}
      />

      <AccountRollup data={accountInsights.ok ? accountInsights.value : null} />

      <PerAdTable rows={allAds} />

      <CampaignsTable rows={perCampaign} />
    </div>
  )
}

// Resolve a Meta ad name back to the publisher_assets row. The launcher names ads
// as `"{campaign} – ad ({filename})"`, so we look for the parenthesised
// filename. Falls back to null if there's no match (manual ads, renamed,
// etc.) and the UI shows a generic icon instead of a thumbnail.
function linkAdToAsset(
  adName: string | null,
  assetsByFilename: Map<string, Asset>,
): Asset | null {
  if (!adName) return null
  const match = adName.match(/\(([^)]+)\)\s*$/)
  if (!match) return null
  return assetsByFilename.get(match[1]) ?? null
}

function AccountRollup({ data }: { data: InsightsRow | null }) {
  // Eight headline metrics, rendered as a single tight grid of stat
  // cards. The 4-up layout matches the visual rhythm of the PerAdTable
  // header below — same border, same border radius, same spacing.
  const cells = [
    { label: 'Spend', value: formatNOK(data?.spend), suffix: 'NOK' },
    { label: 'Impressions', value: formatNumber(data?.impressions) },
    { label: 'Clicks', value: formatNumber(data?.clicks) },
    { label: 'CTR', value: formatPercent(data?.ctr) },
    { label: 'Purchases', value: formatCount(data?.purchases) },
    {
      label: 'Purchase value',
      value: formatNOK(data?.purchaseValueNok),
      suffix: 'NOK',
    },
    { label: 'ROAS', value: data?.roas != null ? data.roas.toFixed(2) : '—' },
    { label: 'Reach', value: formatNumber(data?.reach) },
  ]
  return (
    <div>
      <header className="mb-3 flex items-baseline justify-between">
        <h3 className="font-medium uppercase text-xs tracking-wider text-gray-500">
          Ad account
        </h3>
        <span className="font-mono text-[10px] uppercase tracking-wider text-gray-400">
          last 30 days · incl. today
        </span>
      </header>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {cells.map((c) => (
          <div
            key={c.label}
            className="bg-white rounded-xl border border-gray-100 px-4 py-3"
          >
            <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500 mb-1">
              {c.label}
            </p>
            <p className="text-xl font-medium text-gray-900 tabular-nums leading-tight">
              {c.value}
              {c.suffix && (
                <span className="ml-1 text-[10px] text-gray-500 font-normal">
                  {c.suffix}
                </span>
              )}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

function PerAdTable({
  rows,
}: {
  rows: (AdInsightsRow & { asset: Asset | null; campaignName: string })[]
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100">
      <header className="p-6 pb-4 flex items-baseline justify-between">
        <h2 className="font-semibold text-gray-900 text-sm">
          Ads by performance ({rows.length})
        </h2>
        <p className="text-xs text-gray-500 font-mono uppercase tracking-wider">
          sorted by spend
        </p>
      </header>
      {rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-gray-500">
          No ads in any campaign yet. Launch one from{' '}
          <a href="/admin/launch" className="underline">/admin/launch</a>.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-wider text-gray-500 border-t border-b border-gray-100">
                <th className="px-6 py-3">Asset</th>
                <th className="px-3 py-3 text-right">Spend</th>
                <th className="px-3 py-3 text-right">Impr</th>
                <th className="px-3 py-3 text-right">Clicks</th>
                <th className="px-3 py-3 text-right">CTR</th>
                <th className="px-3 py-3 text-right">CPC</th>
                <th className="px-3 py-3 text-right">Purch</th>
                <th className="px-3 py-3 text-right">ROAS</th>
                <th className="px-6 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const best = i === 0 && Number(r.spend ?? '0') > 0
                return (
                  <tr key={r.adId} className="border-b border-gray-100 last:border-b-0">
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AssetThumb asset={r.asset} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate font-medium text-gray-900 max-w-[20rem]">
                              {r.asset?.filename ?? r.adName ?? r.adId}
                            </p>
                            {best && (
                              <span className="font-mono uppercase tracking-wider text-[9px] px-1.5 py-0.5 rounded-full bg-lime text-gray-900">
                                Top
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-gray-500 truncate max-w-[20rem]">
                            {r.campaignName}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNOK(r.spend)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNumber(r.impressions)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNumber(r.clicks)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatPercent(r.ctr)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNOK(r.cpc)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCount(r.purchases)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {r.roas != null ? r.roas.toFixed(2) : '—'}
                    </td>
                    <td className="px-6 py-3"></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function AssetThumb({ asset }: { asset: Asset | null }) {
  if (!asset) {
    return (
      <div className="w-10 h-10 rounded bg-gray-100 flex items-center justify-center shrink-0 text-gray-400 text-[10px] font-mono">
        ?
      </div>
    )
  }
  if (asset.media_type === 'image') {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={asset.public_url}
        alt={asset.filename ?? ''}
        className="w-10 h-10 rounded object-cover shrink-0 bg-white"
      />
    )
  }
  return asset.thumbnail_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={asset.thumbnail_url}
      alt={asset.filename ?? ''}
      className="w-10 h-10 rounded object-cover shrink-0 bg-black"
    />
  ) : (
    <video
      src={asset.public_url}
      muted
      playsInline
      className="w-10 h-10 rounded object-cover shrink-0 bg-black"
    />
  )
}

function CampaignsTable({ rows }: { rows: CampaignWithData[] }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100">
      <header className="p-6 pb-4 flex items-baseline justify-between">
        <h2 className="font-semibold text-gray-900 text-sm">
          Campaigns ({rows.length})
        </h2>
        <p className="text-xs text-gray-500 font-mono uppercase tracking-wider">
          last 30 days incl. today
        </p>
      </header>
      {rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-gray-500">
          No campaigns in publisher_campaigns yet. Launch one from{' '}
          <a href="/admin/launch" className="underline">/admin/launch</a>.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-mono uppercase tracking-wider text-gray-500 border-t border-b border-gray-100">
                <th className="px-6 py-3">Campaign</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Spend</th>
                <th className="px-3 py-3 text-right">Impr</th>
                <th className="px-3 py-3 text-right">Clicks</th>
                <th className="px-3 py-3 text-right">CTR</th>
                <th className="px-3 py-3 text-right">Purch</th>
                <th className="px-3 py-3 text-right">ROAS</th>
                <th className="px-6 py-3 text-right">AI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const status = row.snapshot?.effective_status ?? row.snapshot?.status
                const r = row.rollup
                return (
                  <tr key={row.campaign.id} className="border-b border-gray-100 last:border-b-0">
                    <td className="px-6 py-3">
                      <div className="font-medium text-gray-900 truncate max-w-xs">
                        {row.snapshot?.name ?? row.campaign.name}
                      </div>
                      <a
                        href={metaAdsManagerCampaignUrl(row.campaign.external_id)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-mono uppercase tracking-wider text-gray-500 hover:text-gray-900"
                      >
                        Ads Manager →
                      </a>
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={status} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNOK(r?.spend)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNumber(r?.impressions)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNumber(r?.clicks)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatPercent(r?.ctr)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCount(r?.purchases)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {r?.roas != null ? r.roas.toFixed(2) : '—'}
                    </td>
                    <td className="px-6 py-3 text-right">
                      <RecommendationsPanel
                        campaignId={row.campaign.external_id}
                        campaignName={row.snapshot?.name ?? row.campaign.name}
                        impressions={Number(r?.impressions ?? '0')}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-xs text-gray-400">—</span>
  const ok = status === 'ACTIVE'
  const paused = status === 'PAUSED'
  return (
    <span
      className={`inline-block text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-full ${
        ok
          ? 'bg-lime text-gray-900'
          : paused
            ? 'bg-gray-100 text-gray-600'
            : 'bg-pink text-gray-900'
      }`}
    >
      {status}
    </span>
  )
}

function formatNOK(value: string | number | null | undefined): string {
  if (value == null || value === '' || value === '0' || value === 0) return '—'
  const n = typeof value === 'number' ? value : Number(value)
  if (Number.isNaN(n) || n === 0) return '—'
  return n.toLocaleString('no-NO', { maximumFractionDigits: 2 })
}

function formatNumber(value: string | null | undefined): string {
  if (!value || value === '0') return '—'
  const n = Number(value)
  if (Number.isNaN(n)) return '—'
  return n.toLocaleString('no-NO')
}

function formatPercent(value: string | null | undefined): string {
  if (!value) return '—'
  const n = Number(value)
  if (Number.isNaN(n) || n === 0) return '—'
  return `${n.toFixed(2)}%`
}

function formatCount(value: number | null | undefined): string {
  if (value == null || value === 0) return '—'
  return value.toLocaleString('no-NO')
}

type SafeResult<T> = { ok: true; value: T } | { ok: false; error: string }

async function safeFetch<T>(fn: () => Promise<T>): Promise<SafeResult<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'fetch failed',
    }
  }
}

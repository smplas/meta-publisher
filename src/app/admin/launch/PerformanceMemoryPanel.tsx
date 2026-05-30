'use client'

// Past-winner chips that sit inside Step 3 (Pick copy) and inform the
// next batch of AI-drafted copy.
//
// Architecture: the parent server component (LaunchPage) eagerly fetches
// the top 3 performers for EVERY audience preset and passes the result
// in as `performersByAudience`. We pick the slice that matches the
// currently-selected audience here, so the chips reflect what's working
// for the persona the user just chose.
//
// Clicking a chip emits `onUse(copyText)` — the parent fills the launch
// form's primary text field. The user can then edit before launching.

import type { RankedAd } from '@/lib/performance'
import type { AudienceKey } from '@/lib/audiences'

export type PerformersByAudience = Partial<Record<AudienceKey, RankedAd[]>>

export function PerformanceMemoryPanel({
  audience,
  performersByAudience,
  onUse,
}: {
  audience: AudienceKey | ''
  performersByAudience: PerformersByAudience
  onUse: (copyText: string) => void
}) {
  const performers = audience ? performersByAudience[audience] ?? [] : []

  if (!audience) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50/50 px-4 py-3 text-xs text-gray-500">
        Pick an audience above to see what&apos;s working for them.
      </div>
    )
  }

  if (performers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-gray-200 px-4 py-3 text-xs text-gray-500">
        No performance history yet — winners appear here after the scoring
        cron runs against at least one ad with 100+ impressions for this
        audience.
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
          Past winners · click to reuse
        </p>
        <span className="font-mono text-[10px] uppercase tracking-wider text-gray-400">
          last 30 days
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-3">
        {performers.map((p) => {
          const copy = (p.copy_text ?? '').trim()
          if (!copy) return null
          const truncated = copy.length > 90 ? `${copy.slice(0, 88)}…` : copy
          return (
            <li key={p.ad_id}>
              <button
                type="button"
                onClick={() => onUse(copy)}
                className="group block h-full w-full rounded-lg border border-gray-100 bg-gray-50 p-3 text-left transition-colors hover:border-lime hover:bg-lime/30"
              >
                <p className="text-xs text-gray-900 leading-snug">{truncated}</p>
                <div className="mt-2 flex items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-gray-500">
                  <span>CTR {formatPct(p.ctr)}</span>
                  <span className="text-gray-300">·</span>
                  <span>CPC {formatNok(p.cpc)}</span>
                  <span className="ml-auto text-gray-400 transition-colors group-hover:text-gray-900">
                    Use →
                  </span>
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function formatPct(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(2)}%`
}

function formatNok(value: number | null): string {
  if (value == null || !Number.isFinite(value) || value === 0) return '—'
  return value.toLocaleString('no-NO', { maximumFractionDigits: 2 })
}

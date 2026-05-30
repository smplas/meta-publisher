import type { ReactNode } from 'react'

// Shared admin page header. Enforces consistent vertical rhythm
// across every /admin route — pt-2 pb-6 below the toolbar gap, eyebrow
// in mono uppercase, title in editorial italic, subtitle in plain
// sans capped at max-w-prose so long descriptions don't sprawl.
//
// Optional right slot for counts, filters, AI pills, etc.
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow?: string
  title: string
  subtitle?: ReactNode
  right?: ReactNode
}) {
  return (
    <div className="mb-8 pt-2 pb-6 flex items-end justify-between gap-6 border-b border-gray-100">
      <div className="min-w-0">
        {eyebrow && (
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-gray-500 mb-2">
            {eyebrow}
          </p>
        )}
        <h1 className="font-editorial italic text-4xl md:text-5xl text-gray-900 leading-[0.95] tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-gray-600 mt-3 max-w-prose">{subtitle}</p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  )
}

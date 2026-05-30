'use client'

import { useState } from 'react'

export function CopyableCode({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  const onClick = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // best-effort — silently fail on browsers without clipboard access
    }
  }

  return (
    <div className="flex items-center gap-2 bg-gray-50 rounded-md px-2 py-1 text-xs">
      <code className="flex-1 font-mono text-gray-900 break-all">{value}</code>
      <button
        type="button"
        onClick={onClick}
        className="shrink-0 px-2 py-0.5 rounded border border-gray-200 text-[10px] font-mono uppercase tracking-wider text-gray-700 hover:bg-gray-100 transition-colors"
      >
        {copied ? 'Copied' : label ?? 'Copy'}
      </button>
    </div>
  )
}

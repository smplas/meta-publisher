'use client'

import Link from 'next/link'
import { useSession } from 'next-auth/react'

const ALLOWED_DOMAINS = (process.env.NEXT_PUBLIC_ALLOWED_EMAIL_DOMAINS || '')
  .split(',')
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean)

// Meta Publisher wordmark — placeholder text-based mark. Swap to an SVG when
// the client provides a real logo file.
const Wordmark = () => (
  <span className="font-editorial italic text-[18px] text-gray-900 leading-none tracking-tight">
    Meta Publisher
  </span>
)

export default function AdminToolbar() {
  const { data: session } = useSession()

  if (!session?.user?.email) return null

  const domain = session.user.email.split('@')[1]
  if (!ALLOWED_DOMAINS.includes(domain)) return null

  return (
    <div className="fixed top-0 left-0 right-0 h-10 bg-offwhite/95 backdrop-blur z-50 flex items-center px-4 text-xs border-b border-gray-200">
      <div className="flex items-center gap-3">
        <Link href="/admin" className="flex items-center gap-2.5 text-gray-900">
          <Wordmark />
          <span className="font-mono uppercase tracking-[0.18em] text-[10px] text-gray-400 hidden sm:inline">
            Funnel
          </span>
        </Link>
      </div>

      <div className="flex-1" />

      <div className="flex items-center gap-1">
        <Link
          href="/admin"
          className="px-3 py-1 rounded-full hover:bg-black/5 transition-colors text-gray-600 hover:text-gray-900 font-mono uppercase tracking-wider text-[10px]"
        >
          Overview
        </Link>
        <Link
          href="/admin/launch"
          className="px-3 py-1 rounded-full hover:bg-black/5 transition-colors text-gray-600 hover:text-gray-900 font-mono uppercase tracking-wider text-[10px]"
        >
          Launch
        </Link>
      </div>
    </div>
  )
}

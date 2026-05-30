'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import Image from 'next/image'
import { useSidebar } from './SidebarContext'
import { AiPill } from './admin/AiPill'

type NavItem = {
  href: string
  label: string
  icon: 'grid' | 'rocket' | 'chart' | 'image' | 'gear'
  ai?: boolean
}

// Group navigation by intent:
//   - Analyze: look at the state of the account (Overview, Performance)
//   - Compose: change the state of the account (Launch, Assets, Settings)
//
// Putting Launch next to Assets + Settings reflects how a real workflow
// runs — you queue assets, eyeball the brief, then push a launch. The
// Analyze surfaces stay together so checking metrics or alerts feels
// like a single mode.
const analyzeItems: NavItem[] = [
  { href: '/admin', label: 'Overview', icon: 'grid' },
  { href: '/admin/performance', label: 'Performance', icon: 'chart', ai: true },
]

const composeItems: NavItem[] = [
  { href: '/admin/launch', label: 'Launch', icon: 'rocket', ai: true },
  { href: '/admin/assets', label: 'Assets', icon: 'image' },
  { href: '/admin/settings', label: 'Settings', icon: 'gear' },
]

function NavIcon({ type }: { type: NavItem['icon'] }) {
  switch (type) {
    case 'grid':
      return (
        <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
        </svg>
      )
    case 'rocket':
      return (
        <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.59 14.37a6 6 0 01-5.84 7.38v-4.8m5.84-2.58a14.98 14.98 0 006.16-12.12A14.98 14.98 0 009.63 8.41m5.96 5.96a14.926 14.926 0 01-5.841 2.58m-.119-8.54a6 6 0 00-7.381 5.84h4.8m2.581-5.84a14.927 14.927 0 00-2.58 5.841m2.699 2.7c-.103.021-.207.041-.311.06a15.09 15.09 0 01-2.448-2.448 14.9 14.9 0 01.06-.312m-2.24 2.39a4.493 4.493 0 00-1.757 4.306 4.493 4.493 0 004.306-1.758M16.5 9a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z" />
        </svg>
      )
    case 'chart':
      return (
        <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
        </svg>
      )
    case 'image':
      return (
        <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
        </svg>
      )
    case 'gear':
      return (
        <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
        </svg>
      )
  }
}

export default function AdminSidebar() {
  const pathname = usePathname()
  const { data: session } = useSession()
  const { collapsed, toggle } = useSidebar()

  const allItems = [...analyzeItems, ...composeItems]
  const allHrefs = allItems.map((i) => i.href)
  // Match the longest matching href so /admin/launch beats /admin when
  // the user is on /admin/launch.
  const activeHref = allHrefs
    .filter((href) => pathname === href || pathname.startsWith(href + '/'))
    .sort((a, b) => b.length - a.length)[0]
  const isActive = (href: string) => href === activeHref

  return (
    <aside
      className={`fixed left-0 top-10 bottom-0 bg-gray-950 text-gray-400 flex flex-col z-40 transition-all duration-200 ${
        collapsed ? 'w-14' : 'w-60'
      }`}
    >
      {/* Header strip — Meta Publisher wordmark + collapse toggle */}
      <div
        className={`px-3 py-3 flex items-center ${
          collapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        {!collapsed && (
          <Link
            href="/admin"
            className="font-editorial italic text-base text-white leading-none tracking-tight hover:opacity-80 transition-opacity"
          >
            Meta Publisher
          </Link>
        )}
        <button
          onClick={toggle}
          className="text-gray-500 hover:text-white transition-colors cursor-pointer"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <svg
            className={`w-4 h-4 transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M18.75 19.5l-7.5-7.5 7.5-7.5m-6 15L5.25 12l7.5-7.5" />
          </svg>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-2 px-2">
        <NavSection label="Analyze" items={analyzeItems} collapsed={collapsed} isActive={isActive} />
        <NavSection label="Compose" items={composeItems} collapsed={collapsed} isActive={isActive} />
      </nav>

      {/* User */}
      {session?.user && (
        <div className="px-2 py-3 border-t border-white/10">
          <div className={`flex items-center gap-2.5 px-2 ${collapsed ? 'justify-center' : ''}`}>
            {session.user.image ? (
              <Image
                src={session.user.image}
                alt={session.user.name || ''}
                width={24}
                height={24}
                className="rounded-full flex-shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-xs text-white flex-shrink-0">
                {session.user.name?.[0] || '?'}
              </div>
            )}
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-white truncate">{session.user.name}</p>
                </div>
                <button
                  onClick={() => signOut({ callbackUrl: '/login' })}
                  className="text-gray-600 hover:text-gray-400 transition-colors flex-shrink-0 cursor-pointer"
                  title="Sign out"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  )
}

function NavSection({
  label,
  items,
  collapsed,
  isActive,
}: {
  label: string
  items: NavItem[]
  collapsed: boolean
  isActive: (href: string) => boolean
}) {
  return (
    <div className="mb-5">
      {!collapsed && (
        <div className="px-2 mb-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-gray-600">
          {label}
        </div>
      )}
      {items.map((item) => {
        const active = isActive(item.href)
        return (
          <Link
            key={item.href}
            href={item.href}
            title={collapsed ? item.label : undefined}
            className={`relative flex items-center gap-2.5 px-2 py-1.5 rounded-md text-sm transition-colors mb-0.5 ${
              collapsed ? 'justify-center' : ''
            } ${
              active
                ? "font-semibold bg-white/[0.07] text-white before:content-[''] before:absolute before:left-[-8px] before:top-1/2 before:-translate-y-1/2 before:w-[3px] before:h-5 before:rounded-r-full before:bg-lime-bright"
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <NavIcon type={item.icon} />
            {!collapsed && (
              <span className="flex-1 flex items-center justify-between min-w-0">
                <span>{item.label}</span>
                {item.ai && <AiPill size="xs" tone="mute" />}
              </span>
            )}
          </Link>
        )
      })}
    </div>
  )
}

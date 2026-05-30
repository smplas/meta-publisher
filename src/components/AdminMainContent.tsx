'use client'

import { useSidebar } from './SidebarContext'

export function AdminMainContent({ children }: { children: React.ReactNode }) {
  const { collapsed } = useSidebar()

  return (
    <main
      className={`min-h-screen pt-10 transition-all duration-200 ${
        collapsed ? 'ml-14' : 'ml-60'
      }`}
    >
      <div className="px-6 py-8">{children}</div>
    </main>
  )
}

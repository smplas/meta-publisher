import type { Metadata } from 'next'
import AdminSidebar from '@/components/AdminSidebar'
import AdminToolbar from '@/components/AdminToolbar'
import { ToastProvider } from '@/components/Toast'
import SessionProvider from '@/components/SessionProvider'
import { SidebarProvider } from '@/components/SidebarContext'
import { AdminMainContent } from '@/components/AdminMainContent'

export const metadata: Metadata = {
  title: 'Meta Publisher',
  robots: 'noindex, nofollow',
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SessionProvider>
      <SidebarProvider>
        <div className="min-h-screen bg-gray-50">
          <AdminToolbar />
          <AdminSidebar />
          <ToastProvider>
            <AdminMainContent>{children}</AdminMainContent>
          </ToastProvider>
        </div>
      </SidebarProvider>
    </SessionProvider>
  )
}

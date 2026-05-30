import { PageHeader } from '@/components/admin/PageHeader'
import { AiPill } from '@/components/admin/AiPill'

export default function SettingsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Setup"
        title="Settings"
        subtitle="Brand brief, default placements, Meta connection. The brief gets prepended to every AI prompt — get it right once, every campaign benefits."
        right={<AiPill />}
      />

      <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
        <p className="text-sm text-gray-500">
          Brief auto-draft (from example.com) + editor lands in PR 3.
          For now, edit env vars directly.
        </p>
      </div>
    </div>
  )
}

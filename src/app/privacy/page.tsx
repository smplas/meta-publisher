// Public privacy policy page.
//
// Meta requires every Marketing-API app to point at a privacy policy URL
// before flipping from Development to Live. This page sits OUTSIDE the
// /admin auth gate (proxy.ts only matches /admin/:path*) so Meta's review
// tooling and any public visitor can read it.
//
// This is a GENERIC PLACEHOLDER that ships with the template — replace it
// with your own policy describing what your deployment actually does with
// data before you go live.

import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'Privacy policy for this internal Meta ad-management tool.',
}

const UPDATED = '2026-01-01'

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-white py-16 px-6">
      <div className="max-w-2xl mx-auto">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-gray-500 mb-2">
          Privacy
        </p>
        <h1 className="font-editorial italic text-4xl md:text-5xl text-gray-900 leading-[0.95] tracking-tight">
          Privacy policy.
        </h1>
        <p className="text-sm text-gray-500 mt-3">Last updated {UPDATED}</p>

        <Section title="About this page">
          <p>
            This is a placeholder privacy policy that ships with the
            open-source Meta Publisher template.{' '}
            <strong>Replace it with your own policy before going live.</strong>{' '}
            Meta requires every Marketing-API app to link a privacy policy
            before it can move from Development to Live.
          </p>
        </Section>

        <Section title="What this app does">
          <p>
            Meta Publisher is an internal admin tool used by an authorised
            team to launch and manage advertising campaigns on Meta
            (Instagram and Facebook). It is not a consumer product and has no
            public sign-up.
          </p>
        </Section>

        <Section title="Data it stores">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              Authorised user accounts (name, email and profile picture from
              Google sign-in), used only to gate access and attribute actions.
            </li>
            <li>
              Campaign and asset records (ad copy, images, videos and campaign
              metadata) in your own Supabase project.
            </li>
            <li>
              Standard server request logs from your hosting provider.
            </li>
          </ul>
        </Section>

        <Section title="Third-party processors">
          <p>
            Depending on how you configure it, this app sends data to: Meta
            (Marketing API / Conversions API), Google (OAuth sign-in),
            Supabase (database + storage), Anthropic (AI ad-copy generation),
            and optionally Stripe (purchase webhooks). Enable only what you
            need and document each processor here.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Replace this section with your organisation&apos;s contact address
            for privacy questions and data-deletion requests.
          </p>
        </Section>
      </div>
    </main>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-semibold text-gray-900 text-sm uppercase tracking-wider mb-3">
        {title}
      </h2>
      <div className="space-y-3 text-sm text-gray-700 leading-relaxed">
        {children}
      </div>
    </section>
  )
}

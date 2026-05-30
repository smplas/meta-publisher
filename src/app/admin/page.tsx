import Link from 'next/link'
import { PageHeader } from '@/components/admin/PageHeader'
import { CopyableCode } from '@/components/admin/CopyableCode'
import { getMetaConfigStatus, getLauncherGateStatus } from '@/lib/meta'
import { countAssets } from '@/lib/assets'
import { getBrief } from '@/lib/settings'

export const dynamic = 'force-dynamic'
// `revalidate = 0` + `cache: 'no-store'` on the fetch below so the pixel
// check runs FRESH on every admin load. The 60s revalidate this used to
// have meant that once the page rendered with "not yet installed", the
// checklist could keep showing the stale answer for far longer than 60s
// (Vercel's CDN-layer cache can outlive the Next hint). The landing page is
// fast and lightweight — hitting it once per admin page load is fine.
export const revalidate = 0

// Overview / setup status. Shows what's wired up and what's still pending.
// Will evolve into a real dashboard once campaigns are running.

type Step = {
  label: string
  done: boolean
  detail: string
  cta?: { href: string; label: string; external?: boolean }
  copyables?: { label: string; value: string }[]
}

// Hit example.com/landing and look for the Pixel id in the rendered
// HTML. Returns null if the page is unreachable so a transient failure
// doesn't break the admin page.
async function isPixelLiveOnLanding(pixelId: string): Promise<boolean | null> {
  try {
    const res = await fetch('https://example.com/landing', {
      headers: { 'User-Agent': 'MetaPublisherAdminCheck/1.0' },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const html = await res.text()
    return html.includes(pixelId)
  } catch {
    return null
  }
}

async function getSetupSteps(): Promise<Step[]> {
  const meta = getMetaConfigStatus()
  const pixelId = process.env.META_PIXEL_ID
  const stripeSecret = process.env.STRIPE_WEBHOOK_SECRET

  let assetCount = 0
  let brief: string | null = null
  try {
    ;[assetCount, brief] = await Promise.all([
      countAssets(),
      getBrief(),
    ])
  } catch {
    // Supabase may not be reachable in some preview deploys — treat as 0.
  }

  const [pixelOnLanding, gate] = await Promise.all([
    pixelId ? isPixelLiveOnLanding(pixelId) : Promise.resolve(false),
    meta.configured ? getLauncherGateStatus() : Promise.resolve(null),
  ])

  return [
    {
      label: 'Anthropic API key',
      done: !!process.env.ANTHROPIC_API_KEY,
      detail: 'Required for brief auto-draft, ad-copy generation, and the analyst chat.',
    },
    {
      label: 'Supabase project',
      done: !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      detail: 'Stores campaigns, assets, alerts, and the brand brief.',
    },
    {
      label: 'Meta access token + ad account',
      done: meta.configured,
      detail: meta.reason ?? 'Connected to Meta Marketing API.',
    },
    {
      label: 'Meta Pixel created',
      done: !!pixelId,
      detail: pixelId
        ? `Pixel id ${pixelId} attached to the ad account.`
        : 'Set META_PIXEL_ID once you create the pixel in Events Manager.',
    },
    {
      label: 'Pixel installed on example.com/landing',
      done: pixelOnLanding === true,
      detail:
        pixelOnLanding === true
          ? 'Pixel id detected in the landing page HTML.'
          : pixelOnLanding === false
            ? 'The pixel id is not present in the live page yet. Add the Meta Pixel to your landing page, then re-check.'
            : "Couldn't reach example.com/landing to check — retry shortly.",
    },
    {
      label: 'Stripe → CAPI webhook secret set',
      done: !!stripeSecret,
      detail: stripeSecret
        ? 'STRIPE_WEBHOOK_SECRET is set. Stripe checkout completions will forward to Meta Conversions API as Purchase events.'
        : 'Create a webhook in Stripe pointing at our endpoint, subscribe it to checkout.session.completed, then save the signing secret (whsec_…) as STRIPE_WEBHOOK_SECRET on Vercel.',
      cta: stripeSecret
        ? undefined
        : { href: 'https://dashboard.stripe.com/webhooks/create', label: 'Create webhook in Stripe →', external: true },
      copyables: stripeSecret
        ? undefined
        : [
            { label: 'Copy URL', value: 'https://your-app.example.com/api/stripe/webhook' },
            { label: 'Copy event', value: 'checkout.session.completed' },
          ],
    },
    {
      label: 'Brand brief written',
      done: !!brief,
      detail: brief
        ? `Brief is ${brief.length} chars — injected into every AI launch prompt.`
        : 'Auto-drafted from example.com, then edited by hand. Used in every AI prompt.',
      cta: { href: '/admin/settings', label: 'Open settings →' },
    },
    {
      label: 'Assets uploaded',
      done: assetCount > 0,
      detail:
        assetCount > 0
          ? `${assetCount} asset${assetCount === 1 ? '' : 's'} in the library.`
          : 'Video reels and images that the launcher attaches to ad creatives.',
      cta: { href: '/admin/assets', label: 'Open library →' },
    },
    {
      label: 'Launcher auto-publish unblocked',
      done: gate !== null && !gate.gated,
      detail:
        gate === null
          ? "Couldn't check Meta — try refreshing in a minute."
          : gate.gated
            ? `Ad account has HAS_NEVER_CREATED_ADGROUP — Meta blocks /adcreatives until the first ad is published. Spent so far: ${gate.amountSpent} (in account currency minor units). Publish one ad manually in Ads Manager and this lights up.`
            : `Ad account has published before — /adcreatives is open. Spent so far: ${gate.amountSpent}. If the launcher is still pivoted to handoff mode, it's safe to revert.`,
    },
  ]
}

export default async function AdminOverview() {
  const steps = await getSetupSteps()
  const remaining = steps.filter((s) => !s.done).length

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Overview"
        subtitle="Your control surface for the Meta + Instagram ad pipeline. Launch from here, watch performance, and manage video assets and brand briefs."
      />

      <div className="bg-white rounded-2xl border border-gray-100 mb-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="font-medium text-gray-900 text-xl">Setup checklist</h2>
          <span className="font-mono text-[10px] uppercase tracking-wider text-gray-500">
            {remaining === 0 ? 'All done' : `${remaining} pending`}
          </span>
        </div>
        <ul className="divide-y divide-gray-100">
          {steps.map((s) => (
            <li key={s.label} className="flex items-start gap-3 px-6 py-3">
              <div
                className={`mt-[3px] w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 ${
                  s.done ? 'bg-lime' : 'bg-gray-100'
                }`}
              >
                {s.done && (
                  <svg className="w-2.5 h-2.5 text-gray-900" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <p
                    className={`text-sm font-medium ${
                      s.done ? 'text-gray-500 line-through' : 'text-gray-900'
                    }`}
                  >
                    {s.label}
                  </p>
                  {s.cta && !s.done && (
                    s.cta.external ? (
                      <a
                        href={s.cta.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-mono uppercase tracking-wider text-gray-900 hover:text-gray-700 transition-colors"
                      >
                        {s.cta.label}
                      </a>
                    ) : (
                      <Link
                        href={s.cta.href}
                        className="text-[10px] font-mono uppercase tracking-wider text-gray-900 hover:text-gray-700 transition-colors"
                      >
                        {s.cta.label}
                      </Link>
                    )
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{s.detail}</p>
                {s.copyables && !s.done && (
                  <div className="mt-1.5 space-y-1">
                    {s.copyables.map((c) => (
                      <CopyableCode key={c.label} value={c.value} label={c.label} />
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-xs text-gray-400">
        The launcher and performance pages wake up once Meta credentials and
        the brand brief are in place.
      </p>
    </div>
  )
}

// Stripe webhook → Meta Conversions API bridge.
//
// Stripe POSTs here when a Payment Link checkout completes. We verify
// the signature, extract the customer email + value, and fire a Purchase
// event to Meta CAPI so it shows up in the ad account as a conversion.
//
// Configure in Stripe Dashboard:
//   - Endpoint URL: https://your-app.example.com/api/stripe/webhook
//   - Events: checkout.session.completed
//   - Copy the signing secret into STRIPE_WEBHOOK_SECRET (.env.local + Vercel)
//
// Idempotency: Stripe retries failed deliveries. Meta dedupes events
// with the same event_id (we use the Stripe event id), so multiple
// deliveries don't double-count.

import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { hashPii, sendCapiEvents, type CapiEvent } from '@/lib/meta-capi'

// Route handlers in Next.js 16 buffer the body by default, but Stripe
// signature verification needs the raw text — so we read it directly.
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) {
    return NextResponse.json(
      { error: 'STRIPE_WEBHOOK_SECRET not configured' },
      { status: 500 },
    )
  }

  const signature = req.headers.get('stripe-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature' }, { status: 400 })
  }

  // Read the raw body for signature verification.
  const rawBody = await req.text()

  let event: Stripe.Event
  try {
    // Stripe's static helper — verifies the HMAC and parses the JSON.
    event = Stripe.webhooks.constructEvent(rawBody, signature, secret)
  } catch (err) {
    return NextResponse.json(
      { error: `Signature verification failed: ${err instanceof Error ? err.message : err}` },
      { status: 400 },
    )
  }

  // Only act on the events we care about. Stripe will retry if we 200,
  // so unrecognised events still get acknowledged with a 200 noop.
  if (event.type !== 'checkout.session.completed') {
    return NextResponse.json({ ok: true, skipped: event.type })
  }

  const session = event.data.object as Stripe.Checkout.Session
  // Defensive: only count actually-paid checkouts.
  if (session.payment_status !== 'paid') {
    return NextResponse.json({ ok: true, skipped: `status=${session.payment_status}` })
  }

  // Currency is lowercase from Stripe, uppercase for Meta.
  const currency = (session.currency ?? 'nok').toUpperCase()
  // amount_total is in minor units (öre for NOK, cents for USD/EUR).
  const value =
    typeof session.amount_total === 'number'
      ? session.amount_total / 100
      : 0

  // Identifiers Meta uses to match this conversion back to an ad click.
  // Email is the strongest signal; we also pass through anything the
  // browser stashed in client_reference_id (see
  // docs/example.com-pixel-install.md — the landing page stamps the
  // _fbp cookie onto Stripe links for first-party deduplication).
  const email = session.customer_details?.email ?? null
  const phone = session.customer_details?.phone ?? null
  const country = session.customer_details?.address?.country ?? null
  const firstName = session.customer_details?.name?.split(' ')[0] ?? null
  const lastName =
    session.customer_details?.name?.split(' ').slice(1).join(' ') ?? null

  const fbp = session.client_reference_id ?? undefined

  const capiEvent: CapiEvent = {
    event_name: 'Purchase',
    event_time: session.created ?? Math.floor(Date.now() / 1000),
    // Use the Stripe event id as the dedupe key — guaranteed unique per
    // checkout, and stable across Stripe's retries.
    event_id: event.id,
    action_source: 'website',
    event_source_url: session.success_url ?? 'https://example.com/landing',
    user_data: {
      em: [hashPii(email)].filter(Boolean) as string[],
      ph: [hashPii(phone)].filter(Boolean) as string[],
      fn: [hashPii(firstName)].filter(Boolean) as string[],
      ln: [hashPii(lastName)].filter(Boolean) as string[],
      country: [hashPii(country)].filter(Boolean) as string[],
      fbp,
    },
    custom_data: {
      currency,
      value,
      content_ids: session.payment_link
        ? [String(session.payment_link)]
        : undefined,
      content_type: 'product',
    },
  }

  const result = await sendCapiEvents([capiEvent])
  if (result.error) {
    // Log + return 500 so Stripe retries.
    console.error('CAPI error:', result.error)
    return NextResponse.json(
      { error: 'CAPI rejected the event', detail: result.error },
      { status: 500 },
    )
  }

  return NextResponse.json({
    ok: true,
    event_id: event.id,
    capi_received: result.events_received,
  })
}

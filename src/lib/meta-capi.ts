// Meta Conversions API — server-side event sender.
//
// Why we need this on top of the browser Pixel:
//   - iOS/Safari ITP blocks third-party cookies → ~30-40% of Pixel events
//     get lost. CAPI is unaffected.
//   - Ad blockers kill the Pixel JS entirely. CAPI runs server-side.
//   - For Purchase events especially, Stripe lives on a separate domain
//     (buy.stripe.com) so the Pixel can't fire there — only the
//     webhook can confirm the sale.
//
// Best practice is to fire Pixel AND CAPI for the same event, with a
// shared `event_id`, so Meta dedupes them and counts as one. The
// `InitiateCheckout` fires from the browser; `Purchase` fires from the
// Stripe webhook.
//
// docs: https://developers.facebook.com/docs/marketing-api/conversions-api

import crypto from 'node:crypto'
import { metaGraphUrl } from './meta'

export type CapiEvent = {
  event_name: string // 'Purchase' | 'InitiateCheckout' | 'Lead' | ...
  event_time: number // unix seconds
  event_id?: string // dedupe key (must match the Pixel event_id)
  event_source_url?: string // page URL the user was on
  action_source:
    | 'website'
    | 'email'
    | 'app'
    | 'phone_call'
    | 'chat'
    | 'physical_store'
    | 'system_generated'
    | 'business_messaging'
    | 'other'
  user_data: {
    em?: string[] // hashed email(s)
    ph?: string[] // hashed phone(s)
    fn?: string[] // hashed first name
    ln?: string[] // hashed last name
    ct?: string[] // hashed city
    country?: string[] // hashed ISO country
    fbp?: string // _fbp cookie value (unhashed)
    fbc?: string // _fbc cookie value (unhashed) — built from fbclid
    client_ip_address?: string
    client_user_agent?: string
    external_id?: string[] // hashed customer id
  }
  custom_data?: {
    currency?: string
    value?: number
    content_ids?: string[]
    content_type?: string
    content_name?: string
    num_items?: number
    [k: string]: unknown
  }
}

type CapiResponse = {
  events_received?: number
  messages?: string[]
  fbtrace_id?: string
  error?: { message: string; code: number; fbtrace_id?: string }
}

function pixelConfig() {
  const pixelId = process.env.META_PIXEL_ID
  const accessToken = process.env.META_ACCESS_TOKEN
  if (!pixelId || !accessToken) {
    throw new Error(
      'CAPI not configured: set META_PIXEL_ID and META_ACCESS_TOKEN',
    )
  }
  return { pixelId, accessToken }
}

// Hash a PII string the way Meta requires: SHA-256 of the lowercased,
// trimmed value. Returns hex. Already-hashed values pass through
// untouched (64-char lowercase hex).
export function hashPii(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim().toLowerCase()
  if (!trimmed) return null
  if (/^[a-f0-9]{64}$/.test(trimmed)) return trimmed
  return crypto.createHash('sha256').update(trimmed).digest('hex')
}

// Send one or more events to the Pixel's events endpoint.
export async function sendCapiEvents(events: CapiEvent[]): Promise<CapiResponse> {
  const { pixelId, accessToken } = pixelConfig()
  const url = new URL(metaGraphUrl(`/${pixelId}/events`))
  url.searchParams.set('access_token', accessToken)

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: events }),
  })
  return (await res.json()) as CapiResponse
}

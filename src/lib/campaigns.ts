// publisher_campaigns CRUD — thin wrapper around the registry of campaigns we've
// pushed to Meta. Server-only (service-role Supabase).

import { createAdminClient } from './supabase'

export type Campaign = {
  id: string
  external_id: string // Meta campaign id
  name: string
  destination_url: string | null
  utm_campaign: string | null
  launched_at: string
  launched_by: string | null
  last_check_at: string | null
  last_check_snapshot: unknown | null
  last_check_status: 'healthy' | 'warning' | 'broken' | 'unknown' | null
  archived: boolean
}

export async function insertCampaign(row: {
  external_id: string
  name: string
  destination_url?: string | null
  utm_campaign?: string | null
  launched_by?: string | null
}): Promise<Campaign> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('publisher_campaigns')
    .insert({
      external_id: row.external_id,
      name: row.name,
      destination_url: row.destination_url ?? null,
      utm_campaign: row.utm_campaign ?? null,
      launched_by: row.launched_by ?? null,
    })
    .select()
    .single()
  if (error) throw new Error(`publisher_campaigns insert failed: ${error.message}`)
  return data as Campaign
}

export async function listCampaigns(): Promise<Campaign[]> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('publisher_campaigns')
    .select('*')
    .order('launched_at', { ascending: false })
  if (error) throw new Error(`listCampaigns failed: ${error.message}`)
  return (data ?? []) as Campaign[]
}

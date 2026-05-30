// Read/write helpers around the singleton publisher_settings row.
//
// Today this holds the brand brief — a freeform text block that gets
// injected into every AI prompt the launcher runs. Future settings
// (default placements, Meta IDs, etc.) sit on the same row.

import { createAdminClient } from './supabase'

export type Settings = {
  id: string
  brief: string | null
  brief_updated_at: string | null
  website_url: string | null
}

// Returns the singleton settings row, or null if the table is empty
// (shouldn't happen — the migration seeds it — but defensive).
export async function getSettings(): Promise<Settings | null> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('publisher_settings')
    .select('id,brief,brief_updated_at,website_url')
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`getSettings failed: ${error.message}`)
  return (data as Settings | null) ?? null
}

// Convenience — returns just the brief text, or null if unset. Used by
// the AI prompts so every AI call knows the brand context, tag rules,
// voice guidance, etc.
export async function getBrief(): Promise<string | null> {
  const s = await getSettings()
  const brief = s?.brief?.trim()
  return brief ? brief : null
}

export async function updateBrief(brief: string): Promise<void> {
  const supabase = createAdminClient()
  const current = await getSettings()
  if (!current) throw new Error('No publisher_settings row to update')
  const { error } = await supabase
    .from('publisher_settings')
    .update({ brief, brief_updated_at: new Date().toISOString() })
    .eq('id', current.id)
  if (error) throw new Error(`updateBrief failed: ${error.message}`)
}

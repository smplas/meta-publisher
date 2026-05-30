-- Meta Publisher Funnel — initial schema.
--
-- Single-tenant: this entire Supabase project IS Meta Publisher. No client_id,
-- no multi-tenant scaffolding. If we later host another client, that's
-- another Supabase project, not another row.
--
-- Tables:
--   publisher_settings         singleton row holding the brand brief + Meta IDs
--   publisher_assets           images and videos for ad creatives
--   publisher_campaigns        registry of campaigns we've launched into Meta
--   publisher_campaign_alerts  monitor history (going-dark, ad-disapproved, etc.)
--
-- All tables have RLS enabled with a service-role-only policy. The app
-- talks via createAdminClient (service role) — never directly from the
-- browser. That keeps the threat model simple.

-- ─── Settings (singleton) ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS publisher_settings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief           text,
  brief_updated_at timestamptz,
  default_placements jsonb NOT NULL DEFAULT '["instagram_reels","instagram_feed","instagram_stories"]'::jsonb,
  default_currency text NOT NULL DEFAULT 'NOK',
  -- Stored here too (mirrored from env vars at runtime) so the UI can
  -- show what's configured and the brief auto-drafter knows the website.
  website_url     text DEFAULT 'https://example.com',
  meta_ad_account_id text,
  meta_page_id    text,
  meta_instagram_actor_id text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE publisher_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON publisher_settings
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Seed the singleton row so callers can always do `.single()`.
INSERT INTO publisher_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

-- ─── Assets (images + videos) ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS publisher_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_path    text NOT NULL UNIQUE,
  public_url      text NOT NULL,
  thumbnail_url   text,
  media_type      text NOT NULL CHECK (media_type IN ('image','video')),
  filename        text,
  mime_type       text,
  size_bytes      bigint,
  width           integer,
  height          integer,
  duration_seconds numeric,
  -- Meta video uploads are async — once we hand the file to Meta we get
  -- a video_id back, then we poll for processing status. Cached here so
  -- subsequent ad creatives can reuse it without re-uploading.
  meta_video_id   text,
  meta_video_status text CHECK (meta_video_status IN ('uploading','processing','ready','failed')),
  tags            text[] DEFAULT '{}',
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publisher_assets_media_type_idx ON publisher_assets(media_type);
CREATE INDEX IF NOT EXISTS publisher_assets_created_at_idx ON publisher_assets(created_at DESC);

ALTER TABLE publisher_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON publisher_assets
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ─── Campaigns ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS publisher_campaigns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id     text NOT NULL UNIQUE,
  name            text NOT NULL,
  destination_url text,
  utm_campaign    text,
  launched_at     timestamptz NOT NULL DEFAULT now(),
  launched_by     text,
  -- Snapshot from the latest campaign-monitor run.
  last_check_at   timestamptz,
  last_check_snapshot jsonb,
  last_check_status text CHECK (last_check_status IN ('healthy','warning','broken','unknown')),
  archived        boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS publisher_campaigns_archived_idx ON publisher_campaigns(archived);
CREATE INDEX IF NOT EXISTS publisher_campaigns_utm_campaign_idx ON publisher_campaigns(utm_campaign);

ALTER TABLE publisher_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON publisher_campaigns
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ─── Campaign alerts ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS publisher_campaign_alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id     uuid NOT NULL REFERENCES publisher_campaigns(id) ON DELETE CASCADE,
  kind            text NOT NULL,
  severity        text NOT NULL CHECK (severity IN ('info','warning','critical')),
  summary         text NOT NULL,
  details         jsonb,
  snapshot        jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publisher_campaign_alerts_campaign_id_idx ON publisher_campaign_alerts(campaign_id);
CREATE INDEX IF NOT EXISTS publisher_campaign_alerts_created_at_idx ON publisher_campaign_alerts(created_at DESC);

ALTER TABLE publisher_campaign_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON publisher_campaign_alerts
  FOR ALL TO service_role USING (true) WITH CHECK (true);

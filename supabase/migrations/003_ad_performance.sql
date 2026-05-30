-- Per-ad performance snapshots — the memory loop that feeds the
-- analyser. The cron at /api/cron/score-ads runs every ~6h, pulls
-- insights for every ACTIVE ad, computes a single normalised score,
-- and upserts one row per (ad_id, calendar day). The analyser later
-- pulls top/bottom performers per audience to bias the next batch of
-- AI-drafted copy toward what's already working.
--
-- One row per ad per day is enough — within-day Meta numbers don't
-- move fast enough to warrant finer granularity, and capping at one
-- row/day means a single ad cron-scored 4x just overwrites the same row.
--
-- score formula (see src/lib/performance.ts):
--   purchaseRate>0: ctr * lpvRate * purchaseRate * 10000
--   lpvRate>0:      ctr * lpvRate * 100
--   else:           ctr (fallback)
--   <100 impressions → 0 (avoid noise from undertested ads)

CREATE TABLE IF NOT EXISTS publisher_ad_performance (
  ad_id          text        NOT NULL,
  snapshot_at    timestamptz NOT NULL DEFAULT now(),
  snapshot_date  date        NOT NULL GENERATED ALWAYS AS ((snapshot_at AT TIME ZONE 'UTC')::date) STORED,
  -- Audience parsed from the ad name (the launcher tags every ad with
  -- the audience label). Null when the ad pre-dates that convention.
  audience       text,
  -- Snapshot of the creative text so future analysis can quote it
  -- directly without re-fetching from Meta.
  copy_text      text,
  headline       text,
  -- Raw metrics that fed the score, kept for debugging + UI display.
  ctr            numeric,
  cpc            numeric,
  lpv_rate       numeric,
  purchase_rate  numeric,
  -- Normalised single-number score. Higher = better.
  score          numeric NOT NULL,
  PRIMARY KEY (ad_id, snapshot_date)
);

ALTER TABLE publisher_ad_performance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service role full access" ON publisher_ad_performance
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Top/bottom performer queries always filter by audience + sort by score.
CREATE INDEX IF NOT EXISTS idx_publisher_ad_performance_audience_score
  ON publisher_ad_performance(audience, score DESC);

-- Recency filter — "last 30 days of snapshots" is a common slice.
CREATE INDEX IF NOT EXISTS idx_publisher_ad_performance_snapshot_at
  ON publisher_ad_performance(snapshot_at DESC);

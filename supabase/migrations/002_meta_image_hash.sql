-- Cache the Meta-side image_hash so each image asset only uploads once.
--
-- Why: passing public_url straight to `link_data.picture` works for jpg/png
-- on a well-behaved CDN, but Meta intermittently rejects with error
-- subcode 2446603 ("Invalid image in ad: Your ad contains images that
-- failed to load") for .webp files and Supabase-hosted assets. Solution:
-- POST the bytes once to /act_{id}/adimages, store the returned hash on
-- the asset row, and reuse it on every subsequent launch via
-- `link_data.image_hash`. Mirrors the meta_video_id flow.

ALTER TABLE publisher_assets ADD COLUMN IF NOT EXISTS meta_image_hash text;

CREATE INDEX IF NOT EXISTS idx_publisher_assets_meta_image_hash
  ON publisher_assets(meta_image_hash)
  WHERE meta_image_hash IS NOT NULL;

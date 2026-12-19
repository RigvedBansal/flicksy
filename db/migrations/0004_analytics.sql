-- Founder analytics (Flicksy-Analytics.md, DECISIONS.md D-020). Additive only; see INFRASTRUCTURE.md for rollback.
--
-- Rooms stay the source of truth while they exist. When a room closes, its outcome is folded into
-- non-identifying daily counts (app.daily_metrics) and its temporary measurement state is deleted with it.

-- Where the host arrived from: an allowlisted homepage tag, set once at creation and never overwritten.
-- Rooms created before this migration have no recorded source.
ALTER TABLE app.rooms ADD COLUMN IF NOT EXISTS source text;
UPDATE app.rooms SET source = 'unmeasured' WHERE source IS NULL;
ALTER TABLE app.rooms ALTER COLUMN source SET DEFAULT 'direct';
ALTER TABLE app.rooms ALTER COLUMN source SET NOT NULL;
ALTER TABLE app.rooms ADD CONSTRAINT rooms_source_chk
  CHECK (source IN ('ig', 'warm', 'partner', 'next', 'direct', 'unmeasured'));

-- Best-effort room-level client signals (share controls used, low-pool warning seen, suggestion taken).
-- Allowlisted boolean keys only. Deleted with the room.
ALTER TABLE app.rooms ADD COLUMN IF NOT EXISTS signals jsonb NOT NULL DEFAULT '{}';
-- Set once the room's outcome has been added to app.daily_metrics. Never counted twice.
ALTER TABLE app.rooms ADD COLUMN IF NOT EXISTS aggregated_at bigint;
CREATE INDEX IF NOT EXISTS rooms_unaggregated_idx ON app.rooms (created_at) WHERE aggregated_at IS NULL;

-- Optional, self-reported "Last time you used Flicksy, were you…" (feature-flagged). One per confirmed room.
ALTER TABLE app.decisions ADD COLUMN IF NOT EXISTS prior_use text
  CHECK (prior_use IS NULL OR prior_use IN ('first', 'guest', 'same_group', 'other', 'skip'));

-- Daily, non-identifying counts. One row per local (Asia/Kolkata) creation day, traffic class,
-- breakdown dimension and metric. No room, member, film or invite identifiers.
CREATE TABLE IF NOT EXISTS app.daily_metrics (
  day date NOT NULL,
  traffic text NOT NULL,
  dim text NOT NULL,
  key text NOT NULL,
  metric text NOT NULL,
  value bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, traffic, dim, key, metric)
);
ALTER TABLE app.daily_metrics ENABLE ROW LEVEL SECURITY;

-- Bookkeeping: when reliable tracking began, last aggregation, last error (no payloads).
CREATE TABLE IF NOT EXISTS app.analytics_meta (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at bigint NOT NULL
);
ALTER TABLE app.analytics_meta ENABLE ROW LEVEL SECURITY;

INSERT INTO app.analytics_meta (key, value, updated_at)
VALUES ('coverage_start', (floor(extract(epoch FROM clock_timestamp()) * 1000))::bigint::text,
        (floor(extract(epoch FROM clock_timestamp()) * 1000))::bigint)
ON CONFLICT (key) DO NOTHING;

-- Home page views used to be stored as one row each. Fold them into daily counts and drop the rows.
INSERT INTO app.daily_metrics (day, traffic, dim, key, metric, value)
SELECT (to_timestamp(at / 1000.0) AT TIME ZONE 'Asia/Kolkata')::date, traffic, 'traffic', 'unmeasured', 'home_view', count(*)
FROM app.events WHERE type = 'home_view' AND room_ref IS NULL
GROUP BY 1, 2
ON CONFLICT (day, traffic, dim, key, metric) DO UPDATE SET value = app.daily_metrics.value + EXCLUDED.value;
DELETE FROM app.events WHERE room_ref IS NULL;

-- Fixed-window rate limits. The key is a one-way hash of (bucket, client address); addresses are never stored.
-- Rows older than a day are deleted by the daily cleanup.
CREATE TABLE app.rate_limits (
  key text NOT NULL,
  window_start bigint NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
ALTER TABLE app.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE INDEX rooms_expires_at_idx ON app.rooms (expires_at);
CREATE INDEX events_at_idx ON app.events (at);

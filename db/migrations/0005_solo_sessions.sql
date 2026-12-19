-- Single-screen pilot: Quick Pick and Movie Battle (DECISIONS.md D-024). Additive only; see
-- INFRASTRUCTURE.md for rollback.
--
-- One short-lived row per single-screen session, only so each transition (entry, start, first matchup,
-- champion, confirmation, playback answer, just for fun) is counted once however often a tab retries or
-- reloads. The reference is a one-way hash of a random id the tab made for that session. It isn't linked
-- to a person, a browser, a room or another session, and a replay gets a new one. The row holds the mode,
-- traffic class, two server timestamps and true/false marks. No titles, film ids, search text, bracket
-- history, votes or names. Counts go to app.daily_metrics (dim 'mode') as they happen. Rows are deleted
-- 24 hours after the session's two hours are up, on the same schedule as rooms.
CREATE TABLE IF NOT EXISTS app.solo_sessions (
  ref text PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('quick', 'battle')),
  traffic text NOT NULL,
  entered_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  replay boolean NOT NULL DEFAULT false,
  marks jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS solo_sessions_expires_idx ON app.solo_sessions (expires_at);
ALTER TABLE app.solo_sessions ENABLE ROW LEVEL SECURITY;

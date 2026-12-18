-- Flicksy initial schema. Times are milliseconds since epoch (bigint), taken from the database clock.
CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE app.rooms (
  id text PRIMARY KEY,
  invite_token text NOT NULL UNIQUE,
  host_member_id text,
  phase text NOT NULL CHECK (phase IN ('lobby','voting','reveal','recovery','decided','closed')),
  settings jsonb NOT NULL,
  seed text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  current_round integer NOT NULL DEFAULT 0,
  revision integer NOT NULL DEFAULT 1,
  catalog_version text NOT NULL,
  traffic text NOT NULL,
  experiment text NOT NULL,
  recovery_reason text CHECK (recovery_reason IS NULL OR recovery_reason IN ('no_match','host_rejected')),
  rounds_since_filter_change integer NOT NULL DEFAULT 0,
  next_invite text
);
CREATE INDEX rooms_expires_idx ON app.rooms (expires_at);

CREATE TABLE app.members (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES app.rooms(id) ON DELETE CASCADE,
  credential_digest text NOT NULL UNIQUE,
  join_key text,
  label text NOT NULL,
  seat integer NOT NULL,
  status text NOT NULL CHECK (status IN ('active','withdrawn','removed')),
  joined_at bigint NOT NULL,
  last_active_at bigint NOT NULL,
  browser_ref text,
  UNIQUE (room_id, join_key),
  UNIQUE (room_id, seat)
);
CREATE INDEX members_room_idx ON app.members (room_id);

CREATE TABLE app.rounds (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES app.rooms(id) ON DELETE CASCADE,
  number integer NOT NULL,
  roster jsonb NOT NULL,
  movie_ids jsonb NOT NULL,
  movies jsonb NOT NULL,
  settings jsonb NOT NULL,
  ranking_version text NOT NULL,
  started_at bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('voting','revealed','no_match','superseded')),
  result jsonb,
  revealed_at bigint,
  excluded jsonb NOT NULL DEFAULT '[]',
  UNIQUE (room_id, number)
);

CREATE TABLE app.ballots (
  round_id text NOT NULL REFERENCES app.rounds(id) ON DELETE CASCADE,
  member_id text NOT NULL REFERENCES app.members(id) ON DELETE CASCADE,
  submitted_at bigint NOT NULL,
  PRIMARY KEY (round_id, member_id)
);

-- One current reaction per member per movie per round. choice NULL means cleared by Undo.
CREATE TABLE app.reactions (
  round_id text NOT NULL REFERENCES app.rounds(id) ON DELETE CASCADE,
  member_id text NOT NULL REFERENCES app.members(id) ON DELETE CASCADE,
  movie_id text NOT NULL,
  choice text CHECK (choice IS NULL OR choice IN ('no','fine','want','seen')),
  client_seq bigint NOT NULL,
  client_action_id text NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (round_id, member_id, movie_id)
);

-- One confirmed decision per room (primary key on room_id).
CREATE TABLE app.decisions (
  room_id text PRIMARY KEY REFERENCES app.rooms(id) ON DELETE CASCADE,
  round_id text NOT NULL,
  movie_id text NOT NULL,
  movie jsonb NOT NULL,
  confirmed_by text NOT NULL,
  confirmed_at bigint NOT NULL,
  want integer NOT NULL,
  fine integer NOT NULL,
  roster_size integer NOT NULL,
  everyone_open boolean NOT NULL,
  followup text CHECK (followup IS NULL OR followup IN ('yes','no','later')),
  followup_reason text,
  followup_at bigint
);

-- Measurement events. Never holds names, invite tokens, raw votes or credentials.
CREATE TABLE app.events (
  id text PRIMARY KEY,
  type text NOT NULL,
  at bigint NOT NULL,
  room_ref text,
  member_ref text,
  browser_ref text,
  traffic text NOT NULL,
  experiment text NOT NULL,
  catalog_version text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX events_type_at_idx ON app.events (type, at);

-- Defence in depth on Supabase: lock tables against the public Data API roles.
ALTER TABLE app.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.events ENABLE ROW LEVEL SECURITY;

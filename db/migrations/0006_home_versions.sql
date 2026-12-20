-- Homepage versions (DECISIONS.md D-026). Additive only; see INFRASTRUCTURE.md for rollback.
--
-- The homepage shows one of up to three versions, each leading with one way to pick (three films, a
-- Movie Battle or a private vote). A room or single-screen session started from it remembers which
-- version led there, so outcomes can be compared per version. The value is one of three fixed words,
-- the same for everyone who saw that version: it identifies nobody. Rooms started any other way (a
-- fresh room, an old link, a forced ?v= version) keep it empty. Deleted with the row.
ALTER TABLE app.rooms ADD COLUMN IF NOT EXISTS home text
  CHECK (home IS NULL OR home IN ('quick', 'battle', 'room'));
ALTER TABLE app.solo_sessions ADD COLUMN IF NOT EXISTS home text
  CHECK (home IS NULL OR home IN ('quick', 'battle', 'room'));

-- Which deck policy dealt each round (Flicksy-Next.md §3, DECISIONS.md D-018).
-- 'a' = original seeded sample, 'b' = discovery baseline, 'c' = B plus offline semantic fit.
-- Older rounds were all dealt by policy A.
ALTER TABLE app.rounds ADD COLUMN IF NOT EXISTS deck_policy text NOT NULL DEFAULT 'a';
ALTER TABLE app.rounds ADD COLUMN IF NOT EXISTS rescue boolean NOT NULL DEFAULT false;

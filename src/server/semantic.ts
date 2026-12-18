/**
 * Offline semantic index for deck policy C (Flicksy-Next.md §4, DECISIONS.md D-018).
 *
 * Built by `npm run semantic:build` from *permitted* descriptors only: Flicksy's own blurbs for
 * hand-picked films, plus our own genre, mood and tag fields. TMDB synopses are never embedded:
 * TMDB's terms bar using their content with AI systems (D-014). The model runs offline, never in
 * the browser or on a Vercel request. A missing, unreadable or mismatched index makes C behave
 * exactly like B.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Mood } from "@/lib/types";

export const DESCRIPTOR_VERSION = "d1";

export interface SemanticEntry {
  /** Relative mood fit within the catalogue, 0..1 (rank percentile, not a cosine). */
  moods: Partial<Record<Mood, number>>;
  /** Nearest neighbours by descriptor similarity, most similar first. */
  neighbours: string[];
}

export interface SemanticIndex {
  model: string;
  modelRevision: string;
  descriptorVersion: string;
  catalogVersion: string;
  builtAt: string;
  films: Record<string, SemanticEntry>;
}

export const semanticOf = (idx: SemanticIndex, id: string): SemanticEntry | null => idx.films[id] ?? null;

/** Validates an index against the running catalogue. Returns null (→ fall back to B) on any mismatch. */
export function acceptIndex(raw: unknown, catalogVersion: string): SemanticIndex | null {
  const idx = raw as SemanticIndex | null;
  if (!idx || typeof idx !== "object" || typeof idx.films !== "object") return null;
  if (idx.descriptorVersion !== DESCRIPTOR_VERSION) return null;
  if (idx.catalogVersion !== catalogVersion) return null;
  return idx;
}

let cached: { key: string; idx: SemanticIndex | null } | null = null;

export function loadSemanticIndex(catalogVersion: string, demo: boolean): SemanticIndex | null {
  const key = `${catalogVersion}:${demo}`;
  if (cached?.key === key) return cached.idx;
  const file = path.resolve(
    process.cwd(),
    demo ? "catalog/semantic-demo.json" : "catalog/real/semantic.json",
  );
  let idx: SemanticIndex | null = null;
  if (existsSync(file)) {
    try {
      idx = acceptIndex(JSON.parse(readFileSync(file, "utf8")), catalogVersion);
    } catch {
      idx = null;
    }
  }
  cached = { key, idx };
  return idx;
}

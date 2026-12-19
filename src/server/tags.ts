/**
 * Reviewed viewing-experience tags for deck policy E (Flicksy-Recs-Today.md stage 3, D-022).
 *
 * Written offline on Rigved's Mac by `npm run tags:enrich`, which asks a local Ollama model to
 * classify *permitted* descriptors only: Flicksy's own blurbs and our own genre and mood fields.
 * TMDB synopses and titles are never sent to any model (TMDB terms, D-014), so on the real
 * catalogue only the hand-picked films can be tagged.
 *
 * At serving time the app reads only the compact, validated artifact bundled with the build. No
 * request ever calls a model, and a missing, empty, stale or invalid artifact makes E run as D.
 */
import type { Catalog } from "./catalog";
import realTags from "../../catalog/real/tags.json";
import demoTags from "../../catalog/tags-demo.json";

export const TAG_FORMAT = "flicksy-tags/1";
/** Bump when the attribute vocabulary below changes. */
export const TAG_SCHEMA_VERSION = "s1";

export const TONES = ["playful", "warm", "chaotic", "tense", "dark", "reflective"] as const;
export const PACES = ["slow", "moderate", "fast", "unknown"] as const;
export const HUMOURS = ["situational", "slapstick", "absurd", "dry", "dark", "raunchy", "none"] as const;
export const ATTENTIONS = ["light", "moderate", "demanding", "unknown"] as const;
export const DYNAMICS = ["friends", "family", "romance", "rivals", "strangers", "solo"] as const;
export const STAKES = ["everyday", "escalating", "high", "unknown"] as const;

export interface FilmTags {
  tone: (typeof TONES)[number][];
  pace: (typeof PACES)[number];
  humour: (typeof HUMOURS)[number][];
  attention: (typeof ATTENTIONS)[number];
  dynamics: (typeof DYNAMICS)[number][];
  stakes: (typeof STAKES)[number];
}

export interface TagManifest {
  format: string;
  schemaVersion: string;
  promptVersion: string;
  model: string | null;
  modelDigest: string | null;
  catalogVersion: string;
  builtAt: string;
  coverage: { tagged: number; permitted: number; catalogue: number };
}

export interface TagIndex {
  manifest: TagManifest;
  films: Record<string, FilmTags>;
}

const FIELDS = ["tone", "pace", "humour", "attention", "dynamics", "stakes"] as const;

function list<T extends string>(v: unknown, allowed: readonly T[], max: number): T[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  if (!v.every((x) => typeof x === "string" && (allowed as readonly string[]).includes(x))) return null;
  if (new Set(v).size !== v.length) return null;
  return v as T[];
}
function one<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/**
 * Strict check of one film's tags. Rejects extra keys, invented labels, more than two items per list,
 * duplicates and "none" mixed with a humour type. With `withId`, the object must also carry exactly
 * that id (the model's raw answer); artifact entries carry no id.
 */
export function validateTags(raw: unknown, withId?: string): FilmTags | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const expected = withId === undefined ? FIELDS : (["id", ...FIELDS] as const);
  const keys = Object.keys(o);
  if (keys.length !== expected.length || !expected.every((k) => k in o)) return null;
  if (withId !== undefined && o.id !== withId) return null;
  const tone = list(o.tone, TONES, 2);
  const pace = one(o.pace, PACES);
  const humour = list(o.humour, HUMOURS, 2);
  const attention = one(o.attention, ATTENTIONS);
  const dynamics = list(o.dynamics, DYNAMICS, 2);
  const stakes = one(o.stakes, STAKES);
  if (!tone || !pace || !humour || !attention || !dynamics || !stakes) return null;
  if (humour.includes("none") && humour.length > 1) return null;
  return { tone, pace, humour, attention, dynamics, stakes };
}

/** True when every field is unknown or empty: the model said it couldn't tell. */
export const isAllUnknown = (t: FilmTags) =>
  !t.tone.length &&
  t.pace === "unknown" &&
  !t.humour.length &&
  t.attention === "unknown" &&
  !t.dynamics.length &&
  t.stakes === "unknown";

/**
 * Accepts an artifact only if it was built for this catalogue version and schema, every id is a
 * film in the catalogue and every entry is valid. Anything else → null (E runs as D).
 */
export function acceptTagIndex(raw: unknown, catalog: Pick<Catalog, "version" | "byId">): TagIndex | null {
  const idx = raw as TagIndex | null;
  if (!idx || typeof idx !== "object" || !idx.manifest || typeof idx.films !== "object" || !idx.films)
    return null;
  const m = idx.manifest;
  if (m.format !== TAG_FORMAT || m.schemaVersion !== TAG_SCHEMA_VERSION) return null;
  if (m.catalogVersion !== catalog.version) return null;
  const films: Record<string, FilmTags> = {};
  for (const [id, t] of Object.entries(idx.films)) {
    if (!catalog.byId.has(id)) return null;
    const ok = validateTags(t);
    if (!ok) return null;
    if (!isAllUnknown(ok)) films[id] = ok;
  }
  if (!Object.keys(films).length) return null;
  return { manifest: m, films };
}

export const tagsOf = (idx: TagIndex, id: string): FilmTags | null => idx.films[id] ?? null;

let cached: { key: string; idx: TagIndex | null } | null = null;

/** The bundled artifact for the running catalogue, or null. Never touches the filesystem. */
export function loadTagIndex(catalog: Catalog): TagIndex | null {
  const key = `${catalog.version}:${catalog.demo}`;
  if (cached?.key === key) return cached.idx;
  const idx = acceptTagIndex(catalog.demo ? demoTags : realTags, catalog);
  cached = { key, idx };
  return idx;
}

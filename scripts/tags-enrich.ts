/**
 * Local tone tagging for deck policy E (Flicksy-Recs-Today.md stage 3, D-022). Runs on this Mac only.
 *
 *   npm run tags:enrich -- --catalog demo --sample 6     # one request, then 6 films, fictional catalogue
 *   npm run tags:enrich -- --catalog real --sample 30    # at most 30 permitted real films
 *   npm run tags:enrich -- --catalog real                # resume the rest
 *   npm run tags:enrich -- --catalog real --dry-run      # count what would be sent, call nothing
 *
 * Needs a local Ollama daemon on 127.0.0.1:11434 with the model already downloaded:
 *   OLLAMA_NO_CLOUD=1 OLLAMA_HOST=127.0.0.1:11434 ollama serve
 *
 * Inputs are permitted descriptors only: on the real catalogue, the hand-picked films' own blurbs
 * and our own genre, mood and tag fields. TMDB synopses and titles are never sent (D-014), so
 * TMDB-described films are skipped. Answers are cached in .cache/tags/ (git-ignored) by film id,
 * descriptor hash, model digest, prompt and schema version, so an interrupted run resumes and only
 * changed films are redone. The compact artifact (labels only) replaces catalog/real/tags.json or
 * catalog/tags-demo.json atomically. The app reads it at build time and never calls a model.
 * Prints counts and timings only, never titles or descriptions.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Movie } from "../src/lib/types";
import {
  isAllUnknown,
  TAG_FORMAT,
  TAG_SCHEMA_VERSION,
  type FilmTags,
  type TagIndex,
} from "../src/server/tags";
import {
  cacheKey,
  classify,
  daemonVersion,
  DEFAULT_HOST,
  descriptorFor,
  findLocalModel,
  isLoopback,
  PROMPT_VERSION,
} from "./lib/tagger";
import realCatalog from "../catalog/real/catalog.json";
import demoCatalog from "../catalog/demo-catalog.json";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const has = (k: string) => args.includes(`--${k}`);
const DEMO = opt("catalog", "demo") === "demo";
const MODEL = opt("model", "llama3.2:latest");
const SAMPLE = has("sample") ? Number(opt("sample", "6")) : null;
const LIMIT = Number(opt("limit", "100000"));
const HOST = process.env.OLLAMA_HOST
  ? process.env.OLLAMA_HOST.startsWith("http")
    ? process.env.OLLAMA_HOST
    : `http://${process.env.OLLAMA_HOST}`
  : DEFAULT_HOST;

const cat = (DEMO ? demoCatalog : realCatalog) as { version: string; movies: Movie[] };
const OUT = path.resolve(DEMO ? "catalog/tags-demo.json" : "catalog/real/tags.json");
const CACHE = path.resolve(".cache/tags", `${cat.version}.jsonl`);

/** Hand-picked films have original descriptions; scripted ones carry TMDB synopses (D-015). */
function permitted(): Movie[] {
  if (DEMO) return cat.movies;
  const csv = readFileSync(path.resolve("catalog/real/selection.csv"), "utf8").split("\n").slice(1);
  const ids = new Set(csv.map((l) => l.split(",")[0]).filter(Boolean));
  return cat.movies.filter((m) => ids.has(m.id));
}

/** A sample alternates languages so both are checked; order within a language is stable. */
function ordered(films: Movie[]): Movie[] {
  const byLang = new Map<string, Movie[]>();
  for (const m of [...films].sort((a, b) => a.id.localeCompare(b.id)))
    byLang.set(m.language ?? "", [...(byLang.get(m.language ?? "") ?? []), m]);
  const lists = [...byLang.values()];
  const out: Movie[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

interface CacheRow {
  key: string;
  id: string;
  tags: FilmTags | null;
  invalid: number;
  error: string | null;
  seconds: number;
}
const readCache = (): Map<string, CacheRow> => {
  const out = new Map<string, CacheRow>();
  if (!existsSync(CACHE)) return out;
  for (const line of readFileSync(CACHE, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as CacheRow;
      out.set(r.key, r);
    } catch {
      /* a half-written last line after an interruption is ignored */
    }
  }
  return out;
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};

async function main() {
  if (!isLoopback(HOST)) {
    console.error("OLLAMA_HOST is not a loopback address. Refusing: tagging must stay on this Mac.");
    process.exit(2);
  }
  const films = ordered(permitted());
  console.log(
    `${DEMO ? "Demo" : "Real"} catalogue ${cat.version}: ${cat.movies.length} films, ${films.length} with permitted descriptors.`,
  );
  if (has("dry-run")) {
    console.log(
      `Dry run: would classify up to ${Math.min(SAMPLE ?? films.length, LIMIT)} films. Nothing sent.`,
    );
    return;
  }
  const version = await daemonVersion(HOST);
  if (!version) {
    console.error(
      "No Ollama daemon on 127.0.0.1:11434. Deck policy D works without it.\n" +
        "To tag later: install Ollama (brew install ollama), then run\n" +
        "  OLLAMA_NO_CLOUD=1 OLLAMA_HOST=127.0.0.1:11434 ollama serve\n" +
        "and rerun this command.",
    );
    process.exit(3);
  }
  const model = await findLocalModel(HOST, MODEL);
  if (typeof model === "string") {
    console.error(model);
    process.exit(4);
  }
  console.log(
    `Ollama ${version} on loopback. Model ${model.name}, digest ${model.digest.slice(0, 19)}, ${(model.size / 1e9).toFixed(1)} GB, local.`,
  );

  mkdirSync(path.dirname(CACHE), { recursive: true });
  const cache = readCache();
  const todo = films.slice(0, Math.min(SAMPLE ?? films.length, LIMIT));
  let done = 0;
  const runTimes: number[] = [];
  for (const m of todo) {
    const d = descriptorFor(m);
    const key = cacheKey(d, model.digest);
    if (cache.has(key)) continue;
    const r = await classify(HOST, model.name, d);
    const row: CacheRow = {
      key,
      id: m.id,
      tags: r.tags,
      invalid: r.invalid,
      error: r.error,
      seconds: r.seconds,
    };
    appendFileSync(CACHE, JSON.stringify(row) + "\n");
    cache.set(key, row);
    runTimes.push(r.seconds);
    done++;
    process.stdout.write(`\r${done} classified this run`);
  }
  if (done) process.stdout.write("\n");

  // Summarise every permitted film's current answer, then write the artifact from valid labels only.
  const current = films
    .map((m) => cache.get(cacheKey(descriptorFor(m), model.digest)))
    .filter((r): r is CacheRow => !!r);
  const valid = current.filter((r) => r.tags);
  const unknown = valid.filter((r) => isAllUnknown(r.tags!));
  const secs = current.map((r) => r.seconds);
  console.log(
    `Answers for ${current.length} of ${films.length} permitted films: ${valid.length} valid, ` +
      `${current.length - valid.length} invalid after one retry, ${unknown.length} all-unknown. ` +
      `Median ${median(secs).toFixed(1)} s per film; the remaining ${films.length - current.length} would take about ` +
      `${Math.round(((films.length - current.length) * median(secs.length ? secs : runTimes)) / 60)} min.`,
  );
  const tagged: Record<string, FilmTags> = {};
  for (const r of valid) if (!isAllUnknown(r.tags!)) tagged[r.id] = r.tags!;
  const artifact: TagIndex = {
    manifest: {
      format: TAG_FORMAT,
      schemaVersion: TAG_SCHEMA_VERSION,
      promptVersion: PROMPT_VERSION,
      model: model.name,
      modelDigest: model.digest,
      catalogVersion: cat.version,
      builtAt: new Date().toISOString(),
      coverage: { tagged: Object.keys(tagged).length, permitted: films.length, catalogue: cat.movies.length },
    },
    films: Object.fromEntries(Object.entries(tagged).sort(([a], [b]) => a.localeCompare(b))),
  };
  const tmp = `${OUT}.tmp`;
  writeFileSync(tmp, JSON.stringify(artifact, null, 2) + "\n");
  renameSync(tmp, OUT);
  console.log(
    `Wrote ${path.relative(process.cwd(), OUT)}: ${artifact.manifest.coverage.tagged} films tagged ` +
      `(${((100 * artifact.manifest.coverage.tagged) / cat.movies.length).toFixed(1)}% of the catalogue).`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

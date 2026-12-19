/**
 * Offline semantic index for deck policy C (Flicksy-Next.md §4).
 *
 *   npm i --no-save @huggingface/transformers    # once; downloads nothing until the build runs
 *   npm run semantic:build                       # downloads intfloat/multilingual-e5-small (~120 MB) once
 *
 * Descriptors use only text we may process with a model: Flicksy's own blurbs (hand-picked films)
 * and our own genre, mood and tag fields. TMDB synopses are excluded (D-014). Writes
 * catalog/real/semantic.json (or catalog/semantic-demo.json with --demo) with relative mood fit and
 * nearest neighbours, keyed to the catalogue version. Prints counts only.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MOODS, type Mood, type Movie } from "../src/lib/types";
import { DESCRIPTOR_VERSION, type SemanticIndex } from "../src/server/semantic";

const MODEL = "Xenova/multilingual-e5-small"; // ONNX export of intfloat/multilingual-e5-small (MIT licence)
const REVISION = "main";
const demo = process.argv.includes("--demo");
const CATALOG = demo ? "catalog/demo-catalog.json" : "catalog/real/catalog.json";
const OUT = path.resolve(demo ? "catalog/semantic-demo.json" : "catalog/real/semantic.json");

/** Reviewed example descriptions per mood: tone, pacing, stakes, humour style. Our own words. */
const MOOD_EXAMPLES: Record<Mood, string[]> = {
  laugh: [
    "a chaotic group comedy where friends make escalating bad decisions, easy to follow",
    "light, silly and fast, with running jokes and an ensemble that keeps bickering",
  ],
  thrill: [
    "tense and fast, with high stakes and a clock running out",
    "a twisty chase where nobody can be trusted",
  ],
  feelgood: [
    "warm and hopeful, about friendship or family, leaves you smiling",
    "gentle, kind and uplifting",
  ],
  think: [
    "slow and reflective, raises a hard question and leaves it open",
    "an absorbing drama about choices",
  ],
  scare: ["dread builds in a dark house, jump scares and something unseen", "creepy, bleak and frightening"],
};

/** Our descriptor: own blurb only for hand-picked films, never TMDB's synopsis. */
function descriptor(m: Movie): string {
  const own = !m.id.startsWith("tmdb-");
  const parts = [m.genres.join(", "), m.tags.join(", "), m.moods.map((x) => MOODS[x]).join(", ")];
  if (own) parts.push(m.blurb);
  return parts.filter(Boolean).join(". ");
}

async function main() {
  let pipeline: (
    task: string,
    model: string,
    o: object,
  ) => Promise<(t: string[], o: object) => Promise<{ tolist(): number[][] }>>;
  try {
    // Optional dependency: only installed on a developer machine for this experiment.
    ({ pipeline } = await import(/* webpackIgnore: true */ "@huggingface/transformers" as string));
  } catch {
    console.error(
      "Install the runtime first: npm i --no-save @huggingface/transformers. C falls back to B until then.",
    );
    process.exit(2);
  }
  const cat = JSON.parse(readFileSync(CATALOG, "utf8")) as { version: string; movies: Movie[] };
  const embed = await pipeline("feature-extraction", MODEL, { revision: REVISION, dtype: "q8" });
  const vec = async (texts: string[]) => (await embed(texts, { pooling: "mean", normalize: true })).tolist();

  // e5 asks for a prefix; "query: " for symmetric similarity on both sides.
  const films: number[][] = [];
  for (let i = 0; i < cat.movies.length; i += 32) {
    films.push(...(await vec(cat.movies.slice(i, i + 32).map((m) => `query: ${descriptor(m)}`))));
    process.stdout.write(`\r${Math.min(i + 32, cat.movies.length)}/${cat.movies.length}`);
  }
  process.stdout.write("\n");
  const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  const moodVec: Record<string, number[][]> = {};
  for (const [mood, ex] of Object.entries(MOOD_EXAMPLES))
    moodVec[mood] = await vec(ex.map((t) => `query: ${t}`));

  // Relative mood fit: percentile of the best example similarity within the catalogue (not a cosine).
  const moodScores: Record<string, number[]> = {};
  for (const mood of Object.keys(MOODS)) {
    const raw = films.map((f) => Math.max(...moodVec[mood].map((e) => dot(f, e))));
    const order = raw.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const pct = new Array(raw.length);
    order.forEach(([, i], r) => (pct[i] = r / Math.max(1, raw.length - 1)));
    moodScores[mood] = pct;
  }
  const out: SemanticIndex = {
    model: MODEL,
    modelRevision: REVISION,
    descriptorVersion: DESCRIPTOR_VERSION,
    catalogVersion: cat.version,
    builtAt: new Date().toISOString(),
    films: {},
  };
  cat.movies.forEach((m, i) => {
    const sims = films
      .map((f, j) => [j, dot(films[i], f)] as const)
      .filter(([j]) => j !== i)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
    out.films[m.id] = {
      moods: Object.fromEntries(
        Object.keys(MOODS).map((k) => [k, Math.round(moodScores[k][i] * 1000) / 1000]),
      ),
      neighbours: sims.map(([j]) => cat.movies[j].id),
    };
  });
  writeFileSync(OUT, JSON.stringify(out) + "\n");
  console.log(
    `Wrote ${Object.keys(out.films).length} entries for ${cat.version} to ${path.relative(process.cwd(), OUT)}.`,
  );
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

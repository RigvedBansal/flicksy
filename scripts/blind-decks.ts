/**
 * Blinded deck review for humans (Flicksy-Next.md §7).
 *
 *   npm run decks:blind                  # A vs B on 12 preset scenarios
 *   npm run decks:blind -- --pair b,c    # B vs C
 *
 * Writes reports/blind-<pair>.html (two shuffled, unlabelled lists per scenario, each list in its
 * dealt order) and a separate reports/blind-<pair>-key.json. Open the HTML, mark each film Seen /
 * Would refuse / Fine / Excited, pick the list that would make you start a film (or Tie), then
 * check the key. reports/ is git-ignored. Claude does not open these files: they hold TMDB titles.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type Movie, type RoomSettings } from "../src/lib/types";
import { buildDeckDetailed, type DeckPolicy } from "../src/server/deck";
import { computeSignals, type RawSignal } from "../src/server/signals";
import catalogFile from "../catalog/real/catalog.json";
import signalsFile from "../catalog/real/signals.json";

const i = process.argv.indexOf("--pair");
const pair = (i >= 0 ? process.argv[i + 1] : "a,b").split(",") as [DeckPolicy, DeckPolicy];
const movies = (catalogFile as { movies: Movie[] }).movies;
const signals = computeSignals(movies, (signalsFile as { films: Record<string, RawSignal> }).films);
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });
const SCENARIOS: [string, RoomSettings][] = [
  ["Anything", s({})],
  ["English, anything", s({ languages: ["en"] })],
  ["Hindi, anything", s({ languages: ["hi"] })],
  ["English comedy", s({ languages: ["en"], genres: ["comedy"], mood: "laugh" })],
  ["Hindi comedy", s({ languages: ["hi"], genres: ["comedy"], mood: "laugh" })],
  ["Hindi comedy, up to 2 h", s({ languages: ["hi"], genres: ["comedy"], mood: "laugh", maxRuntime: 120 })],
  ["Feel-good, no horror", s({ mood: "feelgood", avoidGenres: ["horror"] })],
  ["Thriller, no horror", s({ genres: ["thriller"], mood: "thrill", avoidGenres: ["horror"] })],
  ["Make me think", s({ mood: "think" })],
  ["English, up to 2 h", s({ languages: ["en"], maxRuntime: 120 })],
  ["Hindi, 2015 onwards", s({ languages: ["hi"], eras: ["new"] })],
  ["Scare me", s({ mood: "scare" })],
];
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const key: Record<string, { left: DeckPolicy; right: DeckPolicy }> = {};
let html = `<!doctype html><meta charset="utf-8"><title>Flicksy blinded decks</title>
<style>body{font:15px system-ui;margin:24px;max-width:1000px}section{margin:28px 0}.p{display:grid;grid-template-columns:1fr 1fr;gap:24px}
ol{padding-left:20px}li{margin:4px 0}small{color:#666}select{margin-left:6px}</style>
<h1>Which list would make your group start a film?</h1><p>Mark each film, then pick a list per scenario. Lists are shuffled and unlabelled; the key is in a separate file.</p>`;
SCENARIOS.forEach(([name, st], n) => {
  const seed = `blind-${n}:1`;
  const decks = pair.map(
    (p) => buildDeckDetailed(movies, st, seed, new Set(), Date.now(), 10, { policy: p, signals }).deck,
  );
  const flip = (n * 7 + 3) % 2 === 1;
  key[name] = { left: flip ? pair[1] : pair[0], right: flip ? pair[0] : pair[1] };
  const [L, R] = flip ? [decks[1], decks[0]] : decks;
  const list = (d: Movie[]) =>
    `<ol>${d.map((m) => `<li>${esc(m.title)} <small>${m.year ?? ""} · ${m.genres.join(", ")} · ${m.runtime ?? "?"} min</small><select><option>–</option><option>Seen</option><option>Would refuse</option><option>Fine</option><option>Excited</option></select></li>`).join("")}</ol>`;
  html += `<section><h2>${n + 1}. ${esc(name)}</h2><div class="p"><div><h3>List 1</h3>${list(L)}</div><div><h3>List 2</h3>${list(R)}</div></div>
  <p>Pick: <select><option>–</option><option>List 1</option><option>List 2</option><option>Tie</option></select></p></section>`;
});
mkdirSync("reports", { recursive: true });
writeFileSync(`reports/blind-${pair.join("")}.html`, html);
writeFileSync(`reports/blind-${pair.join("")}-key.json`, JSON.stringify(key, null, 2));
console.log(`Wrote reports/blind-${pair.join("")}.html and its key (${SCENARIOS.length} scenarios).`);

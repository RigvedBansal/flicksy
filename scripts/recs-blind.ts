/**
 * Blind taste test of two deck variants (Flicksy-Recs-Today.md stage 4).
 *
 *   npm run recs:blind                         # A (policy b) vs B (policy d), real catalogue
 *   npm run recs:blind -- --pair d,e           # B vs C
 *   npm run recs:blind -- --seed room-7:1      # another room
 *   npm run recs:blind -- --catalog demo       # fictional films, for checking the page itself
 *
 * Writes one self-contained page to reports/ (git-ignored, never served by the app). For each
 * scenario it deals both variants' decks for the same room, shuffles their union and shows every
 * film once, with identical copy and no hint of where it came from. Testers mark Want, Fine,
 * Seen it or No; several people can take turns. "Reveal" rebuilds each deck from the same answers
 * with the real rule (any No or Seen removes a film, most Wants wins, ties go to deck order) and
 * shows which swaps helped. Answers live only in the open page: nothing is stored, sent or exported.
 *
 * Claude never opens the real-catalogue page (TMDB titles, D-014). This script prints counts only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_SETTINGS, type Movie, type RoomSettings } from "../src/lib/types";
import { buildDeckDetailed, type DeckPolicy } from "../src/server/deck";
import { computeSignals, type RawSignal } from "../src/server/signals";
import { acceptTagIndex } from "../src/server/tags";
import realCatalog from "../catalog/real/catalog.json";
import demoCatalog from "../catalog/demo-catalog.json";
import signalsFile from "../catalog/real/signals.json";
import realTags from "../catalog/real/tags.json";
import demoTags from "../catalog/tags-demo.json";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const DEMO = opt("catalog", "real") === "demo";
const pair = opt("pair", "b,d").split(",") as [DeckPolicy, DeckPolicy];
const SEED = opt("seed", "room-0:1");
const NOW = Date.parse("2026-12-19T12:00:00Z");

const cat = (DEMO ? demoCatalog : realCatalog) as { version: string; movies: Movie[] };
const signals = computeSignals(
  cat.movies,
  DEMO ? {} : (signalsFile as { films: Record<string, RawSignal> }).films,
);
const tags = acceptTagIndex(DEMO ? demoTags : realTags, {
  version: cat.version,
  byId: new Map(cat.movies.map((m) => [m.id, m])),
});
const s = (o: Partial<RoomSettings>): RoomSettings => ({ ...DEFAULT_SETTINGS, ...o });
const SCENARIOS: { name: string; settings: RoomSettings; group: number }[] = DEMO
  ? [
      { name: "Comedy night, 5 people", settings: s({ genres: ["comedy"], mood: "laugh" }), group: 5 },
      { name: "Anything, 3 people", settings: s({}), group: 3 },
    ]
  : [
      {
        name: "English comedy after exams, 5 people",
        settings: s({ languages: ["en"], genres: ["comedy"], mood: "laugh" }),
        group: 5,
      },
      {
        name: "Hindi comedy, any length, 5 people",
        settings: s({ languages: ["hi"], genres: ["comedy"], mood: "laugh" }),
        group: 5,
      },
    ];

/** Seeded shuffle so the page is reproducible for the same seed. */
function shuffle<T>(xs: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rand = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const data = SCENARIOS.map((sc, n) => {
  const decks = pair.map(
    (p) =>
      buildDeckDetailed(cat.movies, sc.settings, SEED, new Set(), NOW, 10, {
        policy: p,
        signals,
        groupSize: sc.group,
        tags,
      }).deck,
  );
  const union = new Map<string, Movie>();
  decks.flat().forEach((m) => union.set(m.id, m));
  const cards = shuffle([...union.values()], `${SEED}:${n}`).map((m) => ({
    id: m.id,
    title: m.title,
    year: m.year,
    language: m.language === "hi" ? "Hindi" : m.language === "en" ? "English" : (m.language ?? ""),
    runtime: m.runtime,
    tags: m.tags,
    blurb: m.blurb,
  }));
  return { name: sc.name, cards, decks: decks.map((d) => d.map((m) => m.id)) };
});

const LABELS: Record<string, string> = {
  a: "original",
  b: "A, current",
  c: "semantic",
  d: "B, new",
  e: "C, B + tags",
};
const payload = JSON.stringify({
  pair,
  labels: pair.map((p) => LABELS[p] ?? p),
  seed: SEED,
  demo: DEMO,
  scenarios: data,
}).replace(/</g, "\\u003c");
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Flicksy blind deck test</title>
<style>
:root{color-scheme:dark;--bg:#17161a;--fg:#f4efe6;--dim:#a7a19a;--lime:#c8f560;--card:#232127}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:20px}
h1{font-size:22px}h2{font-size:18px;margin-top:32px}
.card{background:var(--card);border-radius:12px;padding:14px;margin:12px 0}
.meta{color:var(--dim);font-size:14px}.blurb{margin:6px 0 10px}
.row{display:flex;gap:8px;flex-wrap:wrap}
button{font:inherit;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid #444;background:#2d2b31;color:var(--fg);cursor:pointer}
button[aria-pressed=true]{background:var(--lime);color:#111;border-color:var(--lime)}
button.primary{background:var(--lime);color:#111;font-weight:600}
button:focus-visible{outline:3px solid var(--lime);outline-offset:2px}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #333;padding:6px;text-align:left;vertical-align:top}
.note{color:var(--dim);font-size:14px}.win{color:var(--lime);font-weight:600}
</style></head><body><main>
<h1>Which deck would get your group to press play?</h1>
<p class="note">${DEMO ? "<strong>DEMO: fictional films.</strong> " : ""}Each scenario mixes two decks for the same room. Films that appear in both are shown once. Mark every card as you would in Flicksy, then hand over for the next person or reveal. Nothing is saved or sent: close the tab and the answers are gone. Please don't look at the page source before revealing.</p>
<p id="who" class="note" aria-live="polite"></p>
<div id="app"></div>
<div class="row" style="margin:24px 0">
<button id="next">Next person</button>
<button id="reveal" class="primary">Reveal and compare</button>
</div>
<div id="result" aria-live="polite"></div>
</main>
<script>
const D = ${payload};
const CHOICES = [["want","Want this"],["fine","Fine by me"],["seen","Seen it, skip"],["no","No"]];
const done = [];       // finished testers: Map(scenario:id -> choice)
let current = new Map();
const app = document.getElementById("app");
function render() {
  document.getElementById("who").textContent = "Person " + (done.length + 1) + (done.length ? " (" + done.length + " finished)" : "");
  app.textContent = "";
  D.scenarios.forEach((sc, n) => {
    const h = document.createElement("h2"); h.textContent = (n + 1) + ". " + sc.name + " · " + sc.cards.length + " films"; app.append(h);
    sc.cards.forEach((c) => {
      const el = document.createElement("div"); el.className = "card";
      const t = document.createElement("strong"); t.textContent = c.title; el.append(t);
      const m = document.createElement("div"); m.className = "meta";
      m.textContent = [c.year, c.language, c.runtime ? c.runtime + " min" : "", ...(c.tags || [])].filter(Boolean).join(" · ");
      el.append(m);
      const b = document.createElement("div"); b.className = "blurb"; b.textContent = c.blurb; el.append(b);
      const row = document.createElement("div"); row.className = "row"; row.setAttribute("role", "group"); row.setAttribute("aria-label", "Your vote for " + c.title);
      CHOICES.forEach(([k, label]) => {
        const btn = document.createElement("button"); btn.textContent = label;
        const key = n + ":" + c.id;
        btn.setAttribute("aria-pressed", String(current.get(key) === k));
        btn.onclick = () => { current.set(key, k); row.querySelectorAll("button").forEach((x, i) => x.setAttribute("aria-pressed", String(CHOICES[i][0] === k))); };
        row.append(btn);
      });
      el.append(row); app.append(el);
    });
  });
}
function missing() { let n = 0; D.scenarios.forEach((sc, i) => sc.cards.forEach((c) => { if (!current.has(i + ":" + c.id)) n++; })); return n; }
document.getElementById("next").onclick = () => {
  const m = missing(); if (m) { alert(m + " cards still need a vote."); return; }
  done.push(current); current = new Map(); render(); window.scrollTo(0, 0);
};
// The real rule (src/server/ranking.ts): any No or Seen removes a film; most Wants first; ties by deck order.
function rank(deck, n, people) {
  const rows = deck.map((id, order) => {
    const cs = people.map((p) => p.get(n + ":" + id));
    return { id, order, want: cs.filter((c) => c === "want").length, fine: cs.filter((c) => c === "fine").length,
             no: cs.filter((c) => c === "no").length, seen: cs.filter((c) => c === "seen").length };
  });
  const ok = rows.filter((r) => !r.no && !r.seen).sort((a, b) => b.want - a.want || a.order - b.order);
  return { rows, ok, seenBlocked: rows.filter((r) => r.seen).length, noBlocked: rows.filter((r) => r.no).length };
}
document.getElementById("reveal").onclick = () => {
  const people = [...done];
  if (missing() === 0) people.push(current);
  if (!people.length) { alert("Vote on every card first."); return; }
  const out = document.getElementById("result"); out.textContent = "";
  const intro = document.createElement("p"); intro.className = "note";
  intro.textContent = people.length + " " + (people.length === 1 ? "person" : "people") + " · List 1 = " + D.labels[0] + " (policy " + D.pair[0] + "), List 2 = " + D.labels[1] + " (policy " + D.pair[1] + ") · seed " + D.seed;
  out.append(intro);
  D.scenarios.forEach((sc, n) => {
    const h = document.createElement("h2"); h.textContent = sc.name; out.append(h);
    const title = (id) => sc.cards.find((c) => c.id === id).title;
    const res = sc.decks.map((d) => rank(d, n, people));
    const t = document.createElement("table");
    t.innerHTML = "<tr><th></th><th>List 1: " + D.labels[0] + "</th><th>List 2: " + D.labels[1] + "</th></tr>";
    const line = (label, f) => { const tr = document.createElement("tr"); const th = document.createElement("th"); th.textContent = label; tr.append(th);
      res.forEach((r) => { const td = document.createElement("td"); td.textContent = f(r); tr.append(td); }); t.append(tr); };
    line("Pick", (r) => r.ok.length ? title(r.ok[0].id) + " (" + r.ok[0].want + " want" + (r.ok[0].want ? "" : ", everyone open") + ")" : "No match");
    line("Also eligible", (r) => r.ok.slice(1, 3).map((x) => title(x.id)).join(", ") || "–");
    line("Eligible films", (r) => r.ok.length + " of " + r.rows.length);
    line("With at least one Want, no blocks", (r) => String(r.ok.filter((x) => x.want > 0).length));
    line("Blocked by Seen", (r) => String(r.seenBlocked));
    line("Blocked by No", (r) => String(r.noBlocked));
    out.append(t);
    const only = (a, b) => sc.decks[a].filter((id) => !sc.decks[b].includes(id));
    const verdict = (id) => { const r = rank([id], n, people).rows[0]; return r.no ? "blocked by No" : r.seen ? "blocked by Seen" : r.want ? r.want + " want, no blocks: helped" : "everyone fine"; };
    [[0, 1], [1, 0]].forEach(([a, b]) => {
      const p = document.createElement("p"); p.className = "note";
      const ids = only(a, b);
      p.textContent = "Only in list " + (a + 1) + ": " + (ids.length ? ids.map((id) => title(id) + " (" + verdict(id) + ")").join("; ") : "none");
      out.append(p);
    });
  });
};
render();
</script></body></html>`;

mkdirSync("reports", { recursive: true });
const file = `reports/recs-blind${DEMO ? "-demo" : ""}-${pair.join("")}.html`;
writeFileSync(file, html);
console.log(
  `Wrote ${file}: ${data.map((d) => `${d.name} → ${d.cards.length} films (${d.decks[0].length} + ${d.decks[1].length} dealt)`).join("; ")}. Open it in a browser; nothing is saved.`,
);

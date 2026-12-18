/**
 * Draws original abstract posters for the fictional demo films, so demo rooms and tests look like the
 * real product without using anyone's artwork. Films d35 and d36 keep no poster, and one film points
 * at a missing file: these are the "missing poster" fixtures.
 *   npx tsx scripts/demo-posters.ts
 */
import fs from "node:fs";

const catalogPath = "catalog/demo-catalog.json";
const cat = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const KEEP_MISSING = new Set(["d35", "d36"]);

const PALETTES = [
  ["#1b1f3b", "#ff7a59", "#ffd166"],
  ["#0f2e2a", "#2ec4b6", "#e9f5db"],
  ["#2b1330", "#ff5d8f", "#ffd6e0"],
  ["#14213d", "#fca311", "#e5e5e5"],
  ["#22111a", "#d7ff3b", "#f4efe4"],
  ["#102a43", "#7cc8ff", "#f0f4f8"],
  ["#3a1c0b", "#ffb347", "#fff1d6"],
  ["#0b1d14", "#7ee081", "#f1ffe7"],
  ["#2a0f0f", "#ff4d4d", "#ffe3e3"],
  ["#1d1a2f", "#c3a6ff", "#f4efe4"],
];

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function wrap(title: string, max = 14): string[] {
  const words = title.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

function poster(m: { id: string; title: string; year: number | null }): string {
  const r = rng(m.id);
  const [bg, a, b] = PALETTES[Math.floor(r() * PALETTES.length)];
  const kind = Math.floor(r() * 4);
  let art = "";
  if (kind === 0) {
    const cy = 260 + r() * 120;
    art =
      `<circle cx="250" cy="${cy}" r="${120 + r() * 60}" fill="${a}"/>` +
      Array.from(
        { length: 6 },
        (_, i) => `<rect x="0" y="${cy + 20 + i * 22}" width="500" height="${8 + i * 2}" fill="${bg}"/>`,
      ).join("");
  } else if (kind === 1) {
    art = Array.from(
      { length: 9 },
      (_, i) =>
        `<rect x="${-40 + i * 64}" y="0" width="30" height="750" fill="${i % 2 ? a : b}" opacity="${0.25 + r() * 0.6}" transform="rotate(${18} 250 375)"/>`,
    ).join("");
  } else if (kind === 2) {
    art = `<polygon points="250,${90 + r() * 60} ${430 + r() * 40},540 ${30 + r() * 40},540" fill="${a}"/><circle cx="${150 + r() * 200}" cy="${160 + r() * 80}" r="${28 + r() * 20}" fill="${b}"/>`;
  } else {
    art = Array.from(
      { length: 7 },
      (_, i) =>
        `<circle cx="250" cy="330" r="${220 - i * 30}" fill="none" stroke="${i % 2 ? a : b}" stroke-width="${10 + r() * 10}"/>`,
    ).join("");
  }
  const lines = wrap(m.title.toUpperCase());
  const size = lines.some((l) => l.length > 11) ? 44 : 56;
  const text = lines
    .map(
      (l, i) =>
        `<text x="40" y="${640 - (lines.length - 1 - i) * (size + 6)}" font-family="Georgia, 'Times New Roman', serif" font-size="${size}" font-weight="700" fill="${b}" letter-spacing="1">${esc(l)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 750" width="500" height="750">
<rect width="500" height="750" fill="${bg}"/>${art}
<rect y="470" width="500" height="280" fill="url(#f)"/>
<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}" stop-opacity="0"/><stop offset="0.6" stop-color="${bg}"/></linearGradient></defs>
${text}
<text x="40" y="700" font-family="Menlo, monospace" font-size="16" fill="${b}" opacity="0.7" letter-spacing="4">A FLICKSY DEMO FILM · ${m.year ?? ""}</text>
</svg>`;
}

let n = 0;
for (const m of cat.movies) {
  if (KEEP_MISSING.has(m.id) || m.poster === "/posters/does-not-exist.svg") continue;
  fs.writeFileSync(`public/posters/${m.id}.svg`, poster(m));
  m.poster = `/posters/${m.id}.svg`;
  n++;
}
fs.writeFileSync(catalogPath, JSON.stringify(cat, null, 2) + "\n");
console.log(`wrote ${n} demo posters`);

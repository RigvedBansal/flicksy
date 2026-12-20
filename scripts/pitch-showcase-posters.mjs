// Writes pitch/.cache/showcase-posters.json: the showcase films (pitch/showcase-catalog.json) with their
// real TMDB poster paths copied from the catalogue, for the poster edition of the friends' PDF.
// Git-ignored, and it prints counts only: Claude never sees the posters (D-014). Then:
//   FLICKSY_CATALOG=pitch/.cache/showcase-posters.json  (server)
//   PITCH_SCREENS_OUT=pitch/.cache/screens node scripts/pitch-screens.mjs
import fs from "node:fs";

const showcase = JSON.parse(fs.readFileSync("pitch/showcase-catalog.json", "utf8"));
const real = JSON.parse(fs.readFileSync("catalog/real/catalog.json", "utf8")).movies;
// India streaming data (D-025), so the result screen shows real "Open …" buttons. Counts only.
const providers = JSON.parse(fs.readFileSync("catalog/real/providers.json", "utf8"));
const norm = (t) =>
  t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
let placed = 0;
let streaming = 0;
for (const m of showcase.movies) {
  const hit = real.find(
    (r) =>
      r.year === m.year &&
      r.poster &&
      (norm(r.title) === norm(m.title) || norm(r.title).startsWith(norm(m.title) + " ")),
  );
  if (hit) {
    m.poster = hit.poster;
    placed++;
    const p = providers.checkedAt && providers.films[hit.id];
    if (p) {
      m.availability = [
        ...(p.s ?? []).map((service) => ({ service, kind: "subscription", checkedAt: providers.checkedAt })),
        ...(p.r ?? []).map((service) => ({ service, kind: "rent", checkedAt: providers.checkedAt })),
      ];
      streaming++;
    }
  }
}
fs.mkdirSync("pitch/.cache", { recursive: true });
fs.writeFileSync(
  "pitch/.cache/showcase-posters.json",
  JSON.stringify({ ...showcase, version: showcase.version + "-posters" }, null, 2),
);
console.log(
  `showcase posters: ${placed}/${showcase.movies.length} placed, ${streaming} with streaming data → pitch/.cache/showcase-posters.json`,
);

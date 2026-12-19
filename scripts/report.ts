/**
 * The founder dashboard's readout in the terminal (same numbers as /admin/analytics).
 *   npm run report                       last 7 complete days, live (pilot) rooms
 *   npm run report -- --range 30d        today | 7d | 30d | week | all
 *   npm run report -- --internal         include your own test rooms
 *   npm run report -- --csv              aggregate-only CSV
 * Point DATABASE_URL at the database to report on (local by default via .env.local).
 */
import { connect } from "../src/server/db";
import { loadDashboard, parseRange, pct, toCsv, type Rate } from "../src/server/dashboard";

const args = process.argv.slice(2);
const val = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = connect(url, 1);
const rate = (r: Rate) => (r.d ? `${pct(r)}% (${r.n} of ${r.d})` : "—");

loadDashboard(sql, { range: parseRange(val("range")), includeInternal: args.includes("--internal") })
  .then((d) => {
    if (args.includes("--csv")) return void process.stdout.write(toCsv(d));
    const lines = [
      `Flicksy · ${d.window.label} (${d.window.from} to ${d.window.to}, India time)${d.includeInternal ? " · including test rooms" : ""}`,
      "",
      `Confirmed movie nights   ${d.confirmed}${d.priorConfirmed === null ? "" : ` (previous period ${d.priorConfirmed})`}`,
      `Funnel                   ${d.funnel.map((s) => s.count).join(" → ")}  (created → guest → started → 2+ voted → film eligible → confirmed)`,
      `Decision rate            ${rate(d.decision)}`,
      `Decided within 3 min     ${rate(d.fast)}`,
      `Qualified participations ${d.participations}`,
      `Playback Yes             ${rate(d.playback.ofConfirmed)} of confirmed; ${rate(d.playback.ofAnswered)} of answers`,
      `Median to confirmation   ${d.medianConfirmSeconds === null ? "—" : `${d.medianConfirmSeconds} s`}`,
      `First-round no match     ${rate(d.recs.noMatch)}; confirmed after retry ${rate(d.recs.recoveredOnRetry)}`,
      `Titles hit by Seen       ${rate(d.recs.seenAffected)}`,
      ...d.solo
        .filter((m) => m.entries + m.replays > 0)
        .map(
          (m) =>
            `${`${m.label} (one screen)`.padEnd(25)}${m.entries} entered, ${m.replays} replays, ${m.starts} started${
              m.key === "battle" ? `; champion ${rate(m.champion)}` : ""
            }; chose ${rate(m.confirmed)}, within 3 min of entry ${rate(m.fast)}`,
        ),
      "",
      "Sources (created / started / confirmed):",
      ...d.sources.map((s) => `  ${s.label.padEnd(18)} ${s.created} / ${s.started} / ${s.confirmed}`),
      "",
      "Readout:",
      ...d.summary.map((l) => `  · ${l}`),
      "",
      d.provisional
        ? `Provisional: ${d.openRooms} room(s) still open.`
        : "All rooms in this period are closed.",
      d.stale ? "Warning: closed rooms are waiting to be counted." : "",
    ];
    console.log(lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"));
  })
  .finally(() => sql.end());

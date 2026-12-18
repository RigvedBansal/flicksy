/**
 * Measurement summary from our own database.
 *   npm run report                               last 7 days, internal + pilot traffic
 *   npm run report -- --days 30 --traffic pilot
 *   npm run report -- --json
 * Point DATABASE_URL at the database to report on (local by default via .env.local).
 */
import { connect } from "../src/server/db";
import { buildReport, formatReport } from "../src/server/report";

const args = process.argv.slice(2);
const val = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const days = Number(val("days") ?? 7);
const traffic = (val("traffic") ?? "internal,pilot").split(",");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = connect(url, 1);
const to = Date.now();
buildReport(sql, { traffic, from: to - days * 86_400_000, to })
  .then((r) => console.log(args.includes("--json") ? JSON.stringify(r, null, 2) : formatReport(r)))
  .finally(() => sql.end());

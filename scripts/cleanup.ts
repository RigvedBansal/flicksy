/** Runs the daily cleanup once against DATABASE_URL. Usage: npm run db:cleanup */
import { connect } from "../src/server/db";
import { cleanup } from "../src/server/maintenance";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = connect(url, 1);
cleanup(sql, Date.now())
  .then((r) => console.log(r))
  .finally(() => sql.end());

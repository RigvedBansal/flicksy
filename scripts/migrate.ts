// Applies db/migrations/*.sql in order. Usage: npm run db:migrate [-- --reset]
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { connect } from "../src/server/db";

export async function migrate(url: string, opts: { reset?: boolean; quiet?: boolean } = {}) {
  const sql = connect(url, 1);
  try {
    if (opts.reset) await sql.unsafe("DROP SCHEMA IF EXISTS app CASCADE");
    await sql.unsafe("CREATE SCHEMA IF NOT EXISTS app");
    await sql.unsafe(
      "CREATE TABLE IF NOT EXISTS app.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const dir = path.join(process.cwd(), "db", "migrations");
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    const done = new Set((await sql`SELECT name FROM app.schema_migrations`).map((r) => r.name as string));
    for (const f of files) {
      if (done.has(f)) continue;
      const body = readFileSync(path.join(dir, f), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`INSERT INTO app.schema_migrations (name) VALUES (${f})`;
      });
      if (!opts.quiet) console.log(`applied ${f}`);
    }
    if (!opts.quiet) console.log("database up to date");
  } finally {
    await sql.end();
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]));
if (isMain) {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.error("Set DATABASE_URL (see .env.example)");
    process.exit(1);
  }
  migrate(url, { reset: process.argv.includes("--reset") }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

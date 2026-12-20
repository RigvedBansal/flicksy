/**
 * Shared TMDB access for offline catalogue scripts. The credential is read from
 * ~/.config/flicksy/secrets.env and never printed. TMDB is a curation aid only (D-008).
 */
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function credential(): { header?: string; query?: string } {
  // CI (the weekly provider refresh) passes the credential as an environment variable.
  if (process.env.TMDB_READ_TOKEN) return { header: `Bearer ${process.env.TMDB_READ_TOKEN}` };
  if (process.env.TMDB_API_KEY) return { query: `api_key=${encodeURIComponent(process.env.TMDB_API_KEY)}` };
  const file = path.join(os.homedir(), ".config/flicksy/secrets.env");
  const env: Record<string, string> = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  }
  if (env.TMDB_READ_TOKEN) return { header: `Bearer ${env.TMDB_READ_TOKEN}` };
  if (env.TMDB_API_KEY) return { query: `api_key=${encodeURIComponent(env.TMDB_API_KEY)}` };
  throw new Error("No TMDB credential. Run: sh scripts/set-tmdb-token.sh");
}

let cred: { header?: string; query?: string } | null = null;

export async function tmdb<T>(p: string, params: Record<string, string>): Promise<T> {
  cred ??= credential();
  const qs = new URLSearchParams(params).toString();
  const url = `https://api.themoviedb.org/3${p}?${qs}${cred.query ? `&${cred.query}` : ""}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, { headers: cred.header ? { Authorization: cred.header } : {} });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB ${p} answered ${res.status}`);
    return (await res.json()) as T;
  }
  throw new Error(`TMDB ${p} kept failing`);
}

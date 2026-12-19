import { createHash } from "node:crypto";
import type postgres from "postgres";
import { RoomError } from "./rooms";

/**
 * Generous per-address limits. A whole hostel can share one public address behind campus NAT,
 * so these only stop floods, not busy nights.
 */
export const LIMITS = {
  create: { max: 40, windowMs: 10 * 60_000 },
  join: { max: 150, windowMs: 10 * 60_000 },
  write: { max: 3000, windowMs: 10 * 60_000 },
  // Owner sign-in attempts: slows passphrase guessing to a crawl.
  login: { max: 8, windowMs: 15 * 60_000 },
} as const;
export type Bucket = keyof typeof LIMITS;

/** Client address from the platform's forwarding header. Hashed immediately, never stored. */
export function clientAddress(headers: Headers): string {
  return (
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "local"
  );
}

export async function rateLimit(sql: postgres.Sql, bucket: Bucket, address: string, now = Date.now()) {
  const { max, windowMs } = LIMITS[bucket];
  const windowStart = now - (now % windowMs);
  const key = createHash("sha256").update(`flicksy-rl:${bucket}:${address}`).digest("hex").slice(0, 32);
  // Explicit transaction: like every other write, so it gets its own connection and is never pipelined
  // with other queries through the Supabase transaction pooler (a pipelined upsert left connections stuck
  // mid-transaction on staging, 18 Dec 2026).
  const count = await sql.begin(async (tx) => {
    const [row] = await tx`
      INSERT INTO app.rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
      ON CONFLICT (key, window_start) DO UPDATE SET count = app.rate_limits.count + 1
      RETURNING count`;
    return row.count as number;
  });
  if (count > max) {
    throw new RoomError(
      429,
      "rate_limited",
      "Too many requests from this network. Wait a few minutes and try again.",
    );
  }
}

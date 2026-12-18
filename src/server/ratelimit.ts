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
  const [row] = await sql`
    INSERT INTO app.rate_limits (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = app.rate_limits.count + 1
    RETURNING count`;
  if ((row.count as number) > max) {
    throw new RoomError(
      429,
      "rate_limited",
      "Too many requests from this network. Wait a few minutes and try again.",
    );
  }
}

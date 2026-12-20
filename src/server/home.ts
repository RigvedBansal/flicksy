import { randomInt } from "node:crypto";
import type postgres from "postgres";
import { HOME_VERSIONS, parseHomeVersion, type HomeVersion } from "@/lib/home";
import { analyticsEnabled, istDay } from "./analytics";

/**
 * Homepage versions (DECISIONS.md D-026). A version exists for each way to pick that is switched on;
 * private rooms are always on. With only rooms on there is nothing to compare and the original
 * homepage shows.
 */
export function homeVersions(flags: { quick: boolean; battle: boolean }): HomeVersion[] {
  return HOME_VERSIONS.filter((v) => v === "room" || flags[v]);
}

export interface HomeChoice {
  version: HomeVersion;
  /** False when ?v= forced the version: such visits are left out of the comparison. */
  counted: boolean;
}

/**
 * One version per page load, uniformly at random, so every reload can differ. `?v=` shows a given
 * version (for checking or sharing one), and that visit doesn't count. Null when there's only one.
 */
export function pickHomeVersion(
  flags: { quick: boolean; battle: boolean },
  forced?: unknown,
  rng: (n: number) => number = randomInt,
): HomeChoice | null {
  const versions = homeVersions(flags);
  if (versions.length < 2) return null;
  const f = parseHomeVersion(forced);
  if (f && versions.includes(f)) return { version: f, counted: false };
  return { version: versions[rng(versions.length)], counted: true };
}

export type HomeMetric = "view" | "tap_quick" | "tap_battle" | "tap_room";
export const HOME_METRICS: readonly string[] = ["view", "tap_quick", "tap_battle", "tap_room"];

/** A daily count for one homepage version (dim "home"). No identifier of any kind is stored. */
export async function countHome(
  sql: postgres.Sql | postgres.TransactionSql,
  metric: string,
  traffic: string,
  version: HomeVersion,
  now: number,
) {
  if (!analyticsEnabled()) return;
  await sql`
    INSERT INTO app.daily_metrics (day, traffic, dim, key, metric, value)
    VALUES (${istDay(now)}, ${traffic}, 'home', ${version}, ${metric}, 1)
    ON CONFLICT (day, traffic, dim, key, metric) DO UPDATE SET value = app.daily_metrics.value + 1`;
}

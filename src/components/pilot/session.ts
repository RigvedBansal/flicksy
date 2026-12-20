"use client";

import { SERVICES, normalizeSettings, type RoomSettings } from "@/lib/types";
import { isSafeProviderLink } from "@/lib/watch";
import { HOME_PARAM, parseHomeVersion, type HomeVersion } from "@/lib/home";
import {
  FILM_ID_RE,
  SESSION_RE,
  SESSION_TTL_MS,
  type PilotFilm,
  type PilotMode,
  type Playback,
  type SoloEvent,
} from "@/lib/pilot";

/**
 * Per-tab state for the single-screen modes (DECISIONS.md D-024). One sessionStorage entry per mode:
 * it survives a reload in this tab and goes when the tab closes. Display data of the films on screen
 * only: no credentials, no room secrets, no catalogue dump, no history across sessions. When storage
 * is unavailable (private mode, quota), the same snapshot lives in memory for this page.
 */
const memory = new Map<string, string>();

function storage(): Storage | null {
  try {
    const s = window.sessionStorage;
    const k = "fk_probe";
    s.setItem(k, "1");
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

export const snapKey = (mode: PilotMode) => `fk_pilot_${mode}`;

export function readSnapshot(key: string): unknown {
  try {
    const raw = storage()?.getItem(key) ?? memory.get(key) ?? null;
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeSnapshot(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    storage()?.setItem(key, raw);
  } catch {
    /* memory copy still holds it for this page */
  }
}

export function clearSnapshot(key: string) {
  memory.delete(key);
  try {
    storage()?.removeItem(key);
  } catch {
    /* ignore */
  }
}

export interface SessionBase {
  v: 1;
  session: string;
  createdAt: number;
  expiresAt: number;
  replay: boolean;
  settings: RoomSettings;
}

export function newBase(settings: RoomSettings, replay: boolean, now = Date.now()): SessionBase {
  return {
    v: 1,
    session: crypto.randomUUID(),
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    replay,
    settings: normalizeSettings(settings),
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const isNumOrNull = (x: unknown) => x === null || (typeof x === "number" && Number.isFinite(x));

/** The shared part of a snapshot, or null when it is malformed, from another version or expired. */
export function validBase(x: unknown, now = Date.now()): SessionBase | null {
  if (!isObj(x) || x.v !== 1) return null;
  if (!isStr(x.session) || !SESSION_RE.test(x.session)) return null;
  if (typeof x.createdAt !== "number" || typeof x.expiresAt !== "number") return null;
  if (x.expiresAt <= now || x.expiresAt - x.createdAt > SESSION_TTL_MS || x.createdAt > now + 60_000)
    return null;
  if (!isObj(x.settings)) return null;
  return {
    v: 1,
    session: x.session,
    createdAt: x.createdAt,
    expiresAt: x.expiresAt,
    replay: x.replay === true,
    settings: normalizeSettings(x.settings as Partial<RoomSettings>),
  };
}

/**
 * Where-to-watch options must be safe links on a known service. A snapshot saved before D-025 held a
 * single link or null; it is upgraded to an empty list so the screen falls back to "Copy movie title".
 */
function isWatch(x: Record<string, unknown>): boolean {
  if (x.watch === null || (isObj(x.watch) && !Array.isArray(x.watch))) {
    x.watch = [];
    return true;
  }
  return (
    Array.isArray(x.watch) &&
    x.watch.every(
      (o) =>
        isObj(o) &&
        isStr(o.service) &&
        o.service in SERVICES &&
        isStr(o.name) &&
        (o.kind === "subscription" || o.kind === "rent") &&
        isStr(o.url) &&
        isStr(o.checkedAt) &&
        isSafeProviderLink(o.service, o.url),
    )
  );
}

export function validFilm(x: unknown): x is PilotFilm {
  return (
    isObj(x) &&
    isStr(x.id) &&
    FILM_ID_RE.test(x.id) &&
    isStr(x.title) &&
    isNumOrNull(x.year) &&
    isNumOrNull(x.runtime) &&
    (x.language === null || isStr(x.language)) &&
    Array.isArray(x.genres) &&
    isStr(x.blurb) &&
    (x.poster === null || isStr(x.poster)) &&
    isStr(x.reason) &&
    isWatch(x)
  );
}

export const validIds = (x: unknown, max: number): x is string[] =>
  Array.isArray(x) && x.length <= max && x.every((i) => isStr(i) && FILM_ID_RE.test(i));

export const validPlayback = (x: unknown): x is Playback | null =>
  x === null || x === "yes" || x === "no" || x === "later";

// ---------------------------------------------------------------------------
// Measurement: anonymous transition counts, in order, never blocking play
// ---------------------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve();

/**
 * Reports one transition for this session. Calls are sent one after another, so "start" never overtakes
 * "entry". Fire and forget: a failed or blocked write changes nothing on screen.
 */
/**
 * The homepage version that opened this mode (D-026), read once from ?home= and then removed from the
 * address, so a reload or a copied link doesn't carry it.
 */
export function homeFromUrl(): HomeVersion | undefined {
  try {
    const url = new URL(window.location.href);
    const v = parseHomeVersion(url.searchParams.get(HOME_PARAM));
    if (url.searchParams.has(HOME_PARAM)) {
      url.searchParams.delete(HOME_PARAM);
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    return v ?? undefined;
  } catch {
    return undefined;
  }
}

export function soloEvent(
  session: string,
  mode: PilotMode,
  event: SoloEvent,
  extra: { replay?: boolean; answer?: Playback; home?: HomeVersion } = {},
) {
  queue = queue
    .then(() =>
      fetch("/api/pilot/event", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session, mode, event, ...extra }),
        keepalive: true,
      }),
    )
    .catch(() => {});
}

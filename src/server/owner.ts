import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Owner access to the founder dashboard (D-020).
 *
 * FLICKSY_ADMIN_KEY is a long passphrase kept only in server environment variables. The owner types it
 * once on /admin/login. The server then sets an http-only, same-site cookie holding an expiry and an
 * HMAC of it under the key. Nothing secret reaches the browser bundle, a URL or a log. Changing the key
 * signs every session out. With no key configured the admin area answers 404: there is no public fallback.
 */

export const OWNER_COOKIE = "fk_owner";
const SESSION_DAYS = 30;
const MIN_KEY_LENGTH = 24;

const key = () => {
  const k = process.env.FLICKSY_ADMIN_KEY?.trim() ?? "";
  return k.length >= MIN_KEY_LENGTH ? k : null;
};

export const ownerConfigured = () => key() !== null;

const sign = (k: string, exp: number) =>
  createHmac("sha256", k).update(`flicksy-owner:${exp}`).digest("base64url");

const same = (a: string, b: string) => {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
};

/** True only for a correct passphrase. Constant time, and false whenever no key is configured. */
export function checkPassphrase(input: unknown): boolean {
  const k = key();
  return !!k && typeof input === "string" && input.length <= 200 && same(input.trim(), k);
}

export function newSession(now = Date.now()) {
  const k = key();
  if (!k) throw new Error("Owner access is not configured.");
  const exp = now + SESSION_DAYS * 86_400_000;
  return { value: `${exp}.${sign(k, exp)}`, maxAge: SESSION_DAYS * 86_400 };
}

/** Verifies the owner cookie's signature and expiry. */
export function isOwnerSession(value: string | undefined, now = Date.now()): boolean {
  const k = key();
  if (!k || !value) return false;
  const [expRaw, mac] = value.split(".");
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < now || !mac) return false;
  return same(mac, sign(k, exp));
}

/** The fictional demo view needs no session on preview and local builds; production requires the owner. */
export const demoOpen = () => process.env.VERCEL_ENV !== "production";

/** Headers for every admin response: never cached, never indexed. */
export const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

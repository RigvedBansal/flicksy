import type { NextRequest } from "next/server";
import { getCatalog } from "./catalog";
import { isOwnerSession, OWNER_COOKIE } from "./owner";

/**
 * The single-screen pilot (DECISIONS.md D-024). Two independent server switches, both off unless set:
 * FLICKSY_QUICK_PICK=on and FLICKSY_BATTLE=on. With both off the homepage is the existing one and the
 * new pages and API answer 404. Room links are never affected.
 */
export const quickPickOn = () => process.env.FLICKSY_QUICK_PICK === "on";
export const battleOn = () => process.env.FLICKSY_BATTLE === "on";

export interface PilotFlags {
  quick: boolean;
  battle: boolean;
}
export const pilotFlags = (): PilotFlags => ({ quick: quickPickOn(), battle: battleOn() });

/** The traffic class a measurement from this request belongs to, exactly as for homepage counts. */
export function trafficOf(req: NextRequest): string {
  if (getCatalog().demo) return "demo";
  if (req.headers.get("x-flicksy-test") === "1") return "test";
  if (isOwnerSession(req.cookies.get(OWNER_COOKIE)?.value)) return "internal";
  return process.env.FLICKSY_TRAFFIC || "internal";
}

import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { getCatalog } from "@/server/catalog";
import { checkWrite, INVITE_RE, readJson } from "@/server/http";
import { countTraffic, parseSource, setRoomSignal, type RoomSignal } from "@/server/analytics";
import { countHome } from "@/server/home";
import { parseHomeVersion } from "@/lib/home";
import { isOwnerSession, OWNER_COOKIE } from "@/server/owner";
import { clientAddress, rateLimit } from "@/server/ratelimit";

export const dynamic = "force-dynamic";

/** Room-level signals a browser may report, and the room flag each sets (once per room). */
const ROOM_SIGNAL_OF: Record<string, (props: Record<string, unknown>) => RoomSignal | null> = {
  invite_share: (p) =>
    p.method === "whatsapp"
      ? "share_whatsapp"
      : p.method === "copy"
        ? "share_copy"
        : p.method === "share"
          ? "share_native"
          : null,
  pool_warning: () => "pool_warning",
  suggestion: () => "suggestion",
};

/**
 * Best-effort client signals the server can't see by itself (D-020):
 * - home_view / start_tap: a daily counter per homepage source. No identifier of any kind is stored.
 *   A home_view that names a homepage version (D-026) also counts a view of that version.
 * - home_tap: a tap on one way to pick (quick / battle / room), counted per homepage version.
 * - invite_share / pool_warning / suggestion: a true/false flag on the room, deleted with it.
 * Anything else is ignored. Always answers 204, so it never breaks the page and reveals nothing.
 */
export async function POST(req: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  if (checkWrite(req)) return done;
  try {
    const sql = getSql();
    await rateLimit(sql, "write", clientAddress(req.headers));
    const body = (await readJson(req)) as Record<string, unknown>;
    const type = body.type;
    const props = (body.props ?? {}) as Record<string, unknown>;
    const now = Date.now();
    const traffic = getCatalog().demo
      ? "demo"
      : req.headers.get("x-flicksy-test") === "1"
        ? "test"
        : isOwnerSession(req.cookies.get(OWNER_COOKIE)?.value)
          ? "internal"
          : process.env.FLICKSY_TRAFFIC || "internal";
    const version = parseHomeVersion(props.v);
    if (type === "home_view" || type === "start_tap") {
      await countTraffic(sql, type, traffic, parseSource(props.src), now);
      if (type === "home_view" && version) await countHome(sql, "view", traffic, version, now);
    } else if (type === "home_tap") {
      const mode = parseHomeVersion(props.mode);
      if (version && mode) await countHome(sql, `tap_${mode}`, traffic, version, now);
    } else if (typeof type === "string" && type in ROOM_SIGNAL_OF) {
      const signal = ROOM_SIGNAL_OF[type](props);
      if (signal && typeof body.invite === "string" && INVITE_RE.test(body.invite)) {
        await setRoomSignal(sql, body.invite, signal, now);
      }
    }
  } catch {
    /* measurement never fails the page */
  }
  return done;
}

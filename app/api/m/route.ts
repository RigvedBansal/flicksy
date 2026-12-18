import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { getCatalog } from "@/server/catalog";
import { checkWrite, INVITE_RE, readJson } from "@/server/http";
import { CLIENT_EVENTS, record, type EventType } from "@/server/measure";
import { clientAddress, rateLimit } from "@/server/ratelimit";

export const dynamic = "force-dynamic";

/**
 * Tiny, privacy-safe signals the server can't see by itself: a home page view, an invite opened,
 * a share button pressed. Only allowlisted types and prop values are stored. An invite token is used
 * to find the room's hashed reference and is never stored. Always answers 204, so it never
 * breaks the page and reveals nothing.
 */
export async function POST(req: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  if (checkWrite(req)) return done;
  try {
    const sql = getSql();
    await rateLimit(sql, "write", clientAddress(req.headers));
    const body = (await readJson(req)) as Record<string, unknown>;
    const type = body.type as EventType;
    const allowed = typeof type === "string" ? CLIENT_EVENTS[type] : undefined;
    if (!allowed) return done;
    const props: Record<string, string> = {};
    const raw = (body.props ?? {}) as Record<string, unknown>;
    for (const [k, values] of Object.entries(allowed)) {
      if (typeof raw[k] === "string" && values.includes(raw[k] as string)) props[k] = raw[k] as string;
    }
    const catalog = getCatalog();
    const testTraffic = req.headers.get("x-flicksy-test") === "1";
    let room = {
      id: "", // no room: home page views
      traffic: catalog.demo ? "demo" : testTraffic ? "test" : process.env.FLICKSY_TRAFFIC || "internal",
      experiment: process.env.FLICKSY_EXPERIMENT || "baseline-v1",
      catalog_version: catalog.version,
    };
    if (typeof body.invite === "string" && INVITE_RE.test(body.invite)) {
      const [r] = await sql`SELECT id, traffic, experiment, catalog_version FROM app.rooms
                            WHERE invite_token = ${body.invite}`;
      if (!r) return done;
      room = r as typeof room;
    } else if (type !== "home_view") {
      return done;
    }
    await record(sql, room, type, randomUUID(), Date.now(), { props });
  } catch {
    /* measurement never fails the page */
  }
  return done;
}

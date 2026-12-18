import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { roomCookies } from "@/server/http";
import { activeRoomFor } from "@/server/rooms";

export const dynamic = "force-dynamic";

/** "Return to room" from the home page: redirects to this browser's current room, or home. */
export async function GET(req: NextRequest) {
  let invite: string | null = null;
  try {
    invite = await activeRoomFor(getSql(), roomCookies(req.cookies.getAll()));
  } catch {
    invite = null;
  }
  // A relative Location keeps the browser on the host it used, so its room cookie still applies.
  return new NextResponse(null, {
    status: 303,
    headers: { location: invite ? `/r/${invite}` : "/", "cache-control": "no-store" },
  });
}

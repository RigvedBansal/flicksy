import { after, NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { createRoom } from "@/server/rooms";
import { checkWrite, errorResponse, readJson, setCredential } from "@/server/http";
import { maybeCleanup } from "@/server/maintenance";
import { isOwnerSession, OWNER_COOKIE } from "@/server/owner";
import { clientAddress, rateLimit } from "@/server/ratelimit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const blocked = checkWrite(req);
  if (blocked) return blocked;
  try {
    await rateLimit(getSql(), "create", clientAddress(req.headers));
    const body = await readJson(req);
    // Automated test runs mark themselves so they never count as pilot traffic.
    const testTraffic = req.headers.get("x-flicksy-test") === "1";
    // Rooms the signed-in owner starts are internal test rooms (an explicit sign-in, not device tracking).
    const owner = isOwnerSession(req.cookies.get(OWNER_COOKIE)?.value);
    const { invite, roomId, credential } = await createRoom(getSql(), {
      ...(body as object),
      testTraffic,
      owner,
    });
    const res = NextResponse.json({ invite }, { status: 201 });
    setCredential(res, req, roomId, credential);
    // Keeps the 24-hour deletion promise even before the daily cron is set up. Runs after the response.
    after(() => maybeCleanup(getSql()).catch(() => {}));
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

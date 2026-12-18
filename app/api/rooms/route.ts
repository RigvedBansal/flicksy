import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { createRoom } from "@/server/rooms";
import { checkWrite, errorResponse, readJson, setCredential } from "@/server/http";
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
    const { invite, roomId, credential } = await createRoom(getSql(), { ...(body as object), testTraffic });
    const res = NextResponse.json({ invite }, { status: 201 });
    setCredential(res, req, roomId, credential);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

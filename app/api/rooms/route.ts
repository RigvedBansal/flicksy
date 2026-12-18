import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { createRoom } from "@/server/rooms";
import { checkWrite, errorResponse, readJson, setCredential } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const blocked = checkWrite(req);
  if (blocked) return blocked;
  try {
    const body = await readJson(req);
    const { invite, roomId, credential } = await createRoom(getSql(), body);
    const res = NextResponse.json({ invite }, { status: 201 });
    setCredential(res, req, roomId, credential);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

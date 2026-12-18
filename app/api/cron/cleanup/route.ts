import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getSql } from "@/server/db";
import { cleanup } from "@/server/maintenance";

export const dynamic = "force-dynamic";

/**
 * Daily cleanup, called by Vercel Cron (vercel.json, 03:00 India time). Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; without a configured secret the job refuses to run.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await cleanup(getSql(), Date.now());
  console.log("[flicksy] cleanup", JSON.stringify(result));
  return NextResponse.json(result);
}

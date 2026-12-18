import { NextResponse, type NextRequest } from "next/server";
import { getCatalog } from "@/server/catalog";
import { describeLimit } from "@/server/deck";
import { parseSettings } from "@/server/settings";

export const dynamic = "force-dynamic";

/** How many catalogue films a set of filters allows, for the live count while choosing. No personal data. */
export function GET(req: NextRequest) {
  let raw: unknown = {};
  try {
    raw = JSON.parse(req.nextUrl.searchParams.get("s") ?? "{}");
  } catch {
    return NextResponse.json({ message: "Those filters aren't valid." }, { status: 400 });
  }
  const settings = parseSettings(raw);
  if (!settings) return NextResponse.json({ message: "Those filters aren't valid." }, { status: 400 });
  const limit = describeLimit(getCatalog().movies, settings, new Set(), Date.now());
  return NextResponse.json(limit, { headers: { "cache-control": "private, max-age=60" } });
}

import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { loadDashboard, parseRange, toCsv } from "@/server/dashboard";
import { isOwnerSession, ownerConfigured, OWNER_COOKIE, PRIVATE_HEADERS } from "@/server/owner";

export const dynamic = "force-dynamic";

/** Aggregate-only CSV of the dashboard, behind the same owner session as the page. */
export async function GET(req: NextRequest) {
  if (!ownerConfigured() || !isOwnerSession(req.cookies.get(OWNER_COOKIE)?.value)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: PRIVATE_HEADERS });
  }
  const range = parseRange(req.nextUrl.searchParams.get("range"));
  const includeInternal = req.nextUrl.searchParams.get("internal") === "1";
  const d = await loadDashboard(getSql(), { range, includeInternal });
  return new NextResponse(toCsv(d), {
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="flicksy-${d.window.from}-to-${d.window.to}.csv"`,
    },
  });
}

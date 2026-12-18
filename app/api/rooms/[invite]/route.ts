import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { getSnapshot } from "@/server/rooms";
import { credentialReader, errorResponse, INVITE_RE, publicOrigin } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ invite: string }> }) {
  const { invite } = await ctx.params;
  if (!INVITE_RE.test(invite)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    return NextResponse.json(await getSnapshot(getSql(), invite, credentialReader(req), publicOrigin(req)));
  } catch (e) {
    return errorResponse(e);
  }
}

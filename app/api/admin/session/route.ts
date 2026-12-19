import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import { checkWrite, errorResponse, readJson } from "@/server/http";
import { checkPassphrase, newSession, ownerConfigured, OWNER_COOKIE, PRIVATE_HEADERS } from "@/server/owner";
import { clientAddress, rateLimit } from "@/server/ratelimit";

export const dynamic = "force-dynamic";

const secure = (req: NextRequest) =>
  (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")).startsWith("https");

/** Owner sign-in: the passphrase in a JSON body (never a URL), rate limited, answered with a session cookie. */
export async function POST(req: NextRequest) {
  if (!ownerConfigured())
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: PRIVATE_HEADERS });
  const blocked = checkWrite(req);
  if (blocked) return blocked;
  try {
    await rateLimit(getSql(), "login", clientAddress(req.headers));
    const body = await readJson(req);
    if (!checkPassphrase(body.passphrase)) {
      return NextResponse.json(
        { error: "bad_passphrase", message: "That passphrase isn't right." },
        { status: 401, headers: PRIVATE_HEADERS },
      );
    }
    const s = newSession();
    const res = NextResponse.json({ ok: true }, { headers: PRIVATE_HEADERS });
    res.cookies.set(OWNER_COOKIE, s.value, {
      httpOnly: true,
      sameSite: "strict",
      secure: secure(req),
      path: "/",
      maxAge: s.maxAge,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

/** Sign out. */
export async function DELETE(req: NextRequest) {
  const blocked = checkWrite(req);
  if (blocked) return blocked;
  const res = NextResponse.json({ ok: true }, { headers: PRIVATE_HEADERS });
  res.cookies.set(OWNER_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: secure(req),
    path: "/",
    maxAge: 0,
  });
  return res;
}

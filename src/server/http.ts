import { NextResponse, type NextRequest } from "next/server";
import { RoomError, type CredentialReader } from "./rooms";

export const INVITE_RE = /^[A-Za-z0-9_-]{10,64}$/;
const COOKIE_PREFIX = "fk_";
const COOKIE_MAX_AGE = 60 * 60 * 6; // a little longer than a room lives

export const cookieName = (roomId: string) => COOKIE_PREFIX + roomId.replace(/-/g, "");

/** Room credentials this browser holds, read from the existing per-room cookies. */
export function roomCookies(
  all: { name: string; value: string }[],
): { roomId: string; credential: string }[] {
  return all
    .filter(
      (c) => c.name.startsWith(COOKIE_PREFIX) && /^[0-9a-f]{32}$/.test(c.name.slice(COOKIE_PREFIX.length)),
    )
    .map((c) => {
      const h = c.name.slice(COOKIE_PREFIX.length);
      return {
        roomId: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`,
        credential: c.value,
      };
    });
}

export function credentialReader(req: NextRequest): CredentialReader {
  return (roomId) => req.cookies.get(cookieName(roomId))?.value;
}

export function setCredential(res: NextResponse, req: NextRequest, roomId: string, credential: string) {
  res.cookies.set(cookieName(roomId), credential, {
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(req).startsWith("https://"),
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

/** The origin phones should use for invite links. */
export function publicOrigin(req: NextRequest): string {
  const configured = process.env.FLICKSY_PUBLIC_ORIGIN?.trim();
  if (configured) return configured.replace(/\/$/, "");
  return requestOrigin(req);
}

function requestOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  return `${proto}://${host}`;
}

/** Rejects cross-site writes: JSON body required, and Origin (when sent) must match this host. */
export function checkWrite(req: NextRequest): NextResponse | null {
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "bad_request", message: "Expected JSON." }, { status: 415 });
  }
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    try {
      if (new URL(origin).host !== host) throw new Error();
    } catch {
      return NextResponse.json(
        { error: "forbidden", message: "Cross-site request blocked." },
        { status: 403 },
      );
    }
  }
  return null;
}

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof RoomError) {
    return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
  }
  console.error("[flicksy] unexpected error", e instanceof Error ? e.message : e);
  return NextResponse.json(
    { error: "server_error", message: "Something went wrong. Try again." },
    { status: 500 },
  );
}

import { clientAddress, rateLimit } from "@/server/ratelimit";
import { NextResponse, type NextRequest } from "next/server";
import { getSql } from "@/server/db";
import * as rooms from "@/server/rooms";
import {
  checkWrite,
  credentialReader,
  errorResponse,
  INVITE_RE,
  publicOrigin,
  readJson,
  setCredential,
} from "@/server/http";

export const dynamic = "force-dynamic";

type Handler = (
  sql: ReturnType<typeof getSql>,
  invite: string,
  cred: rooms.CredentialReader,
  body: Record<string, unknown>,
) => Promise<unknown>;

const ACTIONS: Record<string, Handler> = {
  join: (s, i, c, b) => rooms.joinRoom(s, i, c, b),
  leave: (s, i, c) => rooms.leaveRoom(s, i, c),
  rename: (s, i, c, b) => rooms.renameMember(s, i, c, b),
  settings: (s, i, c, b) => rooms.updateSettings(s, i, c, b.settings),
  start: (s, i, c, b) => rooms.startRound(s, i, c, b),
  react: (s, i, c, b) => rooms.react(s, i, c, b as unknown as rooms.ReactInput),
  submit: (s, i, c, b) => rooms.submitBallot(s, i, c, b),
  confirm: (s, i, c, b) => rooms.confirmMovie(s, i, c, b),
  reject: (s, i, c) => rooms.rejectResults(s, i, c),
  close: (s, i, c) => rooms.closeRoom(s, i, c),
  exclude: (s, i, c, b) => rooms.excludeMember(s, i, c, b),
  followup: (s, i, c, b) => rooms.recordFollowup(s, i, c, b),
  prior_use: (s, i, c, b) => rooms.recordPriorUse(s, i, c, b),
  provider: (s, i, c) => rooms.recordProviderClick(s, i, c),
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ invite: string; action: string }> }) {
  const { invite, action } = await ctx.params;
  const handler = ACTIONS[action];
  if ((!handler && action !== "fresh") || !INVITE_RE.test(invite))
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  const blocked = checkWrite(req);
  if (blocked) return blocked;

  const sql = getSql();
  let cred = credentialReader(req);
  let newCredential: { roomId: string; credential: string } | null = null;
  try {
    await rateLimit(
      sql,
      action === "join" ? "join" : action === "fresh" ? "create" : "write",
      clientAddress(req.headers),
    );
    const body = await readJson(req);
    if (action === "fresh") {
      const f = await rooms.freshRoom(sql, invite, cred, body);
      const res = NextResponse.json({ invite: f.invite });
      if (f.credential) setCredential(res, req, f.roomId, f.credential);
      return res;
    }
    const out = await handler!(sql, invite, cred, body);
    if (action === "join") {
      const j = out as { roomId: string; credential: string | null };
      if (j.credential) {
        newCredential = { roomId: j.roomId, credential: j.credential };
        const fresh = j.credential;
        cred = (roomId) => (roomId === j.roomId ? fresh : undefined);
      }
    }
    // Reactions return only the caller's own choices to keep fast taps light.
    const payload =
      action === "react" ? out : { snapshot: await rooms.getSnapshot(sql, invite, cred, publicOrigin(req)) };
    const res = NextResponse.json(payload);
    if (newCredential) setCredential(res, req, newCredential.roomId, newCredential.credential);
    return res;
  } catch (e) {
    // After a conflict, hand back the latest safe snapshot so the client can recover.
    const res = errorResponse(e);
    if (e instanceof rooms.RoomError && e.status === 409) {
      try {
        const snapshot = await rooms.getSnapshot(sql, invite, cred, publicOrigin(req));
        const body = await res.json();
        return NextResponse.json({ ...body, snapshot }, { status: 409 });
      } catch {
        /* fall through */
      }
    }
    return res;
  }
}

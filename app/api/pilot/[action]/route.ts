import { randomUUID } from "node:crypto";
import { HOME_VERSIONS } from "@/lib/home";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { seededOrder } from "@/lib/bracket";
import {
  FIELD_SIZE,
  FILM_ID_RE,
  MAX_QUERY,
  QUICK_SIZE,
  SESSION_RE,
  SOLO_EVENTS,
  type FieldFilm,
  type PilotFilm,
} from "@/lib/pilot";
import type { Movie } from "@/lib/types";
import { getCatalog } from "@/server/catalog";
import { getSql } from "@/server/db";
import { checkWrite, readJson } from "@/server/http";
import {
  checkField,
  conflictsFor,
  pickContext,
  reasonsFor,
  searchFilms,
  selectFilms,
  toPilotFilm,
  type Selection,
} from "@/server/picks";
import { battleOn, quickPickOn, trafficOf } from "@/server/pilot";
import { clientAddress, rateLimit } from "@/server/ratelimit";
import { RoomError } from "@/server/rooms";
import { parseSettings } from "@/server/settings";
import { recordSolo } from "@/server/solo";

export const dynamic = "force-dynamic";

/**
 * The single-screen pilot's API (DECISIONS.md D-024). POST only, so search text never sits in a URL
 * or a request log. Each action answers 404 while its mode's switch is off.
 *
 * - pick:   Quick Pick. The next visible set of up to three films.
 * - search: Movie Battle. Catalogue titles for a nomination, with any clash with the settings.
 * - deal:   Movie Battle. Wildcards for the empty spots.
 * - check:  Movie Battle. Clashes between the current field and changed settings.
 * - start:  Movie Battle. Checks the eight films, shuffles them once and freezes their display data.
 * - event:  Both. One anonymous transition count; always 204, even when it can't be stored.
 */

const id = z.string().regex(FILM_ID_RE);
const seed = z.string().min(1).max(80);
const SCHEMAS = {
  pick: z.object({
    settings: z.unknown(),
    seen: z.array(id).max(5000).default([]),
    current: z.array(id).max(QUICK_SIZE).default([]),
    replace: z.union([
      z.literal("all"),
      z
        .array(
          z
            .number()
            .int()
            .min(0)
            .max(QUICK_SIZE - 1),
        )
        .max(1),
    ]),
    seed,
  }),
  search: z.object({ settings: z.unknown(), q: z.string().max(MAX_QUERY) }),
  deal: z.object({
    settings: z.unknown(),
    slots: z.array(id.nullable()).length(FIELD_SIZE),
    dismissed: z.array(id).max(500).default([]),
    seed,
  }),
  check: z.object({ settings: z.unknown(), ids: z.array(id).max(FIELD_SIZE) }),
  start: z.object({
    settings: z.unknown(),
    entries: z
      .array(z.object({ id, origin: z.enum(["nominee", "wildcard"]), kept: z.boolean() }))
      .length(FIELD_SIZE),
  }),
  event: z.object({
    session: z.string().regex(SESSION_RE),
    mode: z.enum(["quick", "battle"]),
    event: z.enum(SOLO_EVENTS),
    replay: z.boolean().optional(),
    answer: z.enum(["yes", "no", "later"]).optional(),
    home: z.enum(HOME_VERSIONS).optional(),
  }),
} as const;
type Action = keyof typeof SCHEMAS;

const bad = (message: string, status = 400) =>
  NextResponse.json({ error: "bad_request", message }, { status });
const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });

function enabled(action: Action, body: Record<string, unknown>): boolean {
  if (action === "pick") return quickPickOn();
  if (action === "event") {
    // An event for a switched-off mode isn't there. Junk gets the usual 204 while either mode is on.
    if (body.mode === "quick") return quickPickOn();
    if (body.mode === "battle") return battleOn();
    return quickPickOn() || battleOn();
  }
  return battleOn();
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  if (!(action in SCHEMAS)) return notFound();
  const raw = await readJson(req);
  if (!enabled(action as Action, raw)) return notFound();
  const blocked = checkWrite(req);
  if (action === "event") {
    const done = new NextResponse(null, { status: 204 });
    if (blocked) return done;
    const r = SCHEMAS.event.safeParse(raw);
    if (!r.success) return done;
    try {
      const sql = getSql();
      await rateLimit(sql, "write", clientAddress(req.headers));
      await recordSolo(sql, { ...r.data, traffic: trafficOf(req), now: Date.now() });
    } catch {
      /* measurement never interrupts play */
    }
    return done;
  }
  if (blocked) return blocked;
  try {
    await rateLimit(getSql(), "write", clientAddress(req.headers));
  } catch (e) {
    // Too many requests is a real answer. A database hiccup is not a reason to stop a one-screen game,
    // which needs only the bundled catalogue.
    if (e instanceof RoomError)
      return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
  }
  const parsed = SCHEMAS[action as Action].safeParse(raw);
  if (!parsed.success) return bad("That request isn't valid.");
  const body = parsed.data as Record<string, unknown>;
  const settings = parseSettings(body.settings ?? {});
  if (!settings) return bad("Those settings aren't valid.");
  const now = Date.now();
  const catalog = getCatalog();
  const pc = pickContext(catalog, now);
  const byId = new Map(catalog.movies.map((m) => [m.id, m]));
  const known = (ids: string[]) => ids.map((x) => byId.get(x)).filter((m): m is Movie => !!m);

  if (action === "pick") {
    const b = body as z.infer<typeof SCHEMAS.pick>;
    const current = known(b.current);
    const exclude = new Set([...b.seen, ...b.current]);
    let cards: Movie[];
    let changed = 0;
    let sel: Selection;
    if (b.replace === "all") {
      sel = selectFilms(pc, settings, b.seed, QUICK_SIZE, exclude);
      changed = sel.films.length;
      // A partial refresh changes as many cards as it can, from the left, and keeps the rest in place.
      cards = [...sel.films, ...current.slice(sel.films.length)].slice(0, QUICK_SIZE);
    } else {
      const slot = b.replace[0] ?? 0;
      if (slot >= current.length) return bad("That card isn't on screen any more.");
      const stay = current.filter((_, i) => i !== slot);
      sel = selectFilms(pc, settings, b.seed, 1, exclude, stay);
      changed = sel.films.length;
      cards = current.map((m, i) => (i === slot && sel.films[0] ? sel.films[0] : m));
    }
    const reasons = reasonsFor(cards, settings, pc);
    return NextResponse.json({
      cards: cards.map((m) => toPilotFilm(m, reasons.get(m.id)!, now)) satisfies PilotFilm[],
      changed,
      eligible: sel.eligible,
      left: sel.left,
    });
  }

  if (action === "search") {
    const b = body as z.infer<typeof SCHEMAS.search>;
    return NextResponse.json({ hits: searchFilms(pc, b.q, settings) });
  }

  if (action === "deal") {
    const b = body as z.infer<typeof SCHEMAS.deal>;
    const inField = known(b.slots.filter((x): x is string => !!x));
    const empty = b.slots.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
    const exclude = new Set([...b.slots.filter((x): x is string => !!x), ...b.dismissed]);
    const sel = selectFilms(pc, settings, b.seed, empty.length, exclude, inField);
    return NextResponse.json({
      dealt: sel.films.map((m, k) => ({
        slot: empty[k],
        film: {
          id: m.id,
          title: m.title,
          year: m.year,
          language: m.language,
          runtime: m.runtime,
          poster: m.poster,
          conflicts: [],
        },
      })),
      eligible: sel.eligible,
      left: sel.left,
      short: empty.length - sel.films.length,
    });
  }

  if (action === "check") {
    const b = body as z.infer<typeof SCHEMAS.check>;
    return NextResponse.json({
      conflicts: Object.fromEntries(known(b.ids).map((m) => [m.id, conflictsFor(m, settings, now)])),
      missing: b.ids.filter((x) => !byId.has(x)),
    });
  }

  // start
  const b = body as z.infer<typeof SCHEMAS.start>;
  const checked = checkField(pc, settings, b.entries);
  if ("error" in checked) return bad(checked.error, 409);
  const gameSeed = randomUUID();
  const order = seededOrder(FIELD_SIZE, gameSeed);
  const reasons = reasonsFor(checked.films, settings, pc);
  const field: FieldFilm[] = order.map((i) => ({
    ...toPilotFilm(checked.films[i], reasons.get(checked.films[i].id)!, now),
    origin: b.entries[i].origin,
  }));
  return NextResponse.json({ seed: gameSeed, field });
}

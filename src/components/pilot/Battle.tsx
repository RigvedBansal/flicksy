"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";
import {
  coinSide,
  matchLabel,
  MATCHES,
  pathOf,
  replay,
  tryAction,
  type Action,
  type Bracket,
  type Match,
  type MatchId,
  type PathStep,
  type Side,
} from "@/lib/bracket";
import {
  FIELD_SIZE,
  MIN_QUERY,
  MAX_QUERY,
  metaLine,
  pairReasons,
  type FieldFilm,
  type Playback,
  type SearchHit,
} from "@/lib/pilot";
import { postJson } from "@/lib/client";
import { Icon, Poster, posterUrl, Thumb, useToast } from "../ui";
import {
  Chosen,
  Credit,
  FilmSheet,
  PilotTop,
  SettingsButton,
  SettingsSheet,
  useFocusOnChange,
} from "./parts";
import { readSnapshot, snapKey, soloEvent, writeSnapshot, homeFromUrl } from "./session";
import { newBattle, validBattle, type BattleSnap, type Spot } from "./battle-state";

const KEY = snapKey("battle");
const FLASH_MS = 420;
const COIN_MS = 1100;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface DealReply {
  dealt: { slot: number; film: SearchHit }[];
  eligible: number;
  left: number;
  short: number;
}

/**
 * Movie Battle (DECISIONS.md D-024): one screen, eight films, a knockout the group argues out loud.
 * The lineup is built here, frozen and shuffled once by the server at Start, then played locally
 * through the bracket reducer. Every screen rebuilds from the per-tab snapshot after a reload.
 */
export default function Battle({
  demo,
  servicesAvailable,
  quick,
}: {
  demo: boolean;
  servicesAvailable: boolean;
  quick: boolean;
}) {
  const [init] = useState(() => {
    const restored = validBattle(readSnapshot(KEY));
    return { snap: restored ?? newBattle(DEFAULT_SETTINGS, false), isNew: !restored };
  });
  const [snap, setSnap] = useState<BattleSnap>(init.snap);
  const snapRef = useRef<BattleSnap>(init.snap);

  const commit = useCallback((s: BattleSnap) => {
    snapRef.current = s;
    setSnap(s);
    writeSnapshot(KEY, s);
  }, []);

  useEffect(() => {
    writeSnapshot(KEY, init.snap);
    if (init.isNew) soloEvent(init.snap.session, "battle", "entry", { replay: false, home: homeFromUrl() });
  }, [init]);

  const restart = (replayed: boolean) => {
    const prev = snapRef.current;
    const s = newBattle(prev.settings, replayed);
    commit(s);
    soloEvent(s.session, "battle", "entry", { replay: replayed });
  };

  return snap.game ? (
    <Game
      snap={snap}
      snapRef={snapRef}
      commit={commit}
      demo={demo}
      quick={quick}
      restart={restart}
      servicesAvailable={servicesAvailable}
    />
  ) : (
    <Lineup
      snap={snap}
      snapRef={snapRef}
      commit={commit}
      demo={demo}
      quick={quick}
      servicesAvailable={servicesAvailable}
    />
  );
}

interface Shared {
  snap: BattleSnap;
  snapRef: React.RefObject<BattleSnap>;
  commit: (s: BattleSnap) => void;
  demo: boolean;
  quick: boolean;
}

/* ----------------------------------------------------------------------------------------------
 * Building the lineup
 * -------------------------------------------------------------------------------------------- */

function Lineup({
  snap,
  snapRef,
  commit,
  demo,
  quick,
  servicesAvailable,
}: Shared & { servicesAvailable: boolean }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<"deal" | "start" | "check" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [short, setShort] = useState<{ open: number } | null>(null);
  const [sheet, setSheet] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searchSeq = useRef(0);
  const reqSeq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const spots = snap.spots;
  const filled = spots.filter(Boolean).length;
  const open = FIELD_SIZE - filled;
  const unresolved = spots.filter((p) => p && p.conflicts.length > 0 && !p.kept).length;
  const inLineup = new Set(spots.filter(Boolean).map((p) => p!.id));

  const runSearch = async (term: string) => {
    const my = ++searchSeq.current;
    const r = await postJson<{ hits: SearchHit[] }>("/api/pilot/search", {
      settings: snapRef.current.settings,
      q: term,
    });
    if (my !== searchSeq.current) return;
    setSearching(false);
    if (!r.ok) {
      setHits([]);
      setError(r.status === 0 ? "Can't reach Flicksy. Check the connection and try again." : r.message);
      return;
    }
    setError(null);
    setHits(r.data.hits);
  };

  const onQuery = (v: string) => {
    setQ(v);
    clearTimeout(timer.current);
    const term = v.trim();
    if (term.length < MIN_QUERY) {
      searchSeq.current++;
      setHits(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(() => void runSearch(term), 220);
  };

  const add = (h: SearchHit) => {
    const s = snapRef.current;
    if (s.spots.some((p) => p?.id === h.id)) {
      setStatus(`${h.title} is already in the lineup.`);
      return;
    }
    const i = s.spots.findIndex((p) => p === null);
    if (i < 0) {
      setStatus(`The lineup is full. Remove a film to add ${h.title}.`);
      return;
    }
    const next = [...s.spots];
    // Adding a film whose clash is on screen is a choice, so it counts as kept.
    next[i] = { ...h, origin: "nominee", kept: h.conflicts.length > 0 };
    commit({ ...s, spots: next, dismissed: s.dismissed.filter((x) => x !== h.id) });
    const left = next.filter((p) => !p).length;
    setStatus(
      `Added ${h.title}. ${left === 0 ? "The lineup is full." : `${left} ${left === 1 ? "spot" : "spots"} left.`}`,
    );
    setShort(null);
    setQ("");
    setHits(null);
    searchSeq.current++;
    input.current?.focus();
  };

  const remove = (i: number) => {
    const s = snapRef.current;
    const p = s.spots[i];
    if (!p) return;
    const next = [...s.spots];
    next[i] = null;
    commit({
      ...s,
      spots: next,
      dismissed: s.dismissed.includes(p.id) ? s.dismissed : [...s.dismissed, p.id],
    });
    setStatus(`Removed ${p.title}.`);
  };

  const keep = (i: number) => {
    const s = snapRef.current;
    const p = s.spots[i];
    if (!p) return;
    const next = [...s.spots];
    next[i] = { ...p, kept: true };
    commit({ ...s, spots: next });
    setStatus(`Keeping ${p.title}.`);
  };

  const deal = async () => {
    const s = snapRef.current;
    const my = ++reqSeq.current;
    setBusy("deal");
    setError(null);
    const r = await postJson<DealReply>("/api/pilot/deal", {
      settings: s.settings,
      slots: s.spots.map((p) => p?.id ?? null),
      dismissed: s.dismissed,
      seed: `${s.session}:${s.n}`,
    });
    if (my !== reqSeq.current) return;
    setBusy(null);
    const latest = snapRef.current;
    if (latest.session !== s.session || latest.game) return;
    if (!r.ok) {
      setError(r.status === 0 ? "Can't reach Flicksy. Check the connection and try again." : r.message);
      return;
    }
    const next = [...latest.spots];
    let n = 0;
    for (const d of r.data.dealt) {
      if (next[d.slot] || next.some((p) => p?.id === d.film.id)) continue;
      next[d.slot] = { ...d.film, origin: "wildcard", kept: false };
      n++;
    }
    commit({ ...latest, spots: next, n: latest.n + 1 });
    const stillOpen = next.filter((p) => !p).length;
    setShort(stillOpen > 0 ? { open: stillOpen } : null);
    setStatus(n ? `Dealt ${n} ${n === 1 ? "wildcard" : "wildcards"}.` : "");
  };

  const applySettings = async (settings: RoomSettings) => {
    setSheet(false);
    const s = snapRef.current;
    const ids = s.spots.filter(Boolean).map((p) => p!.id);
    // Earlier "keep" choices were made against the old settings.
    commit({ ...s, settings, spots: s.spots.map((p) => p && { ...p, kept: false }) });
    setShort(null);
    if (q.trim().length >= MIN_QUERY) onQuery(q);
    if (!ids.length) return;
    const my = ++reqSeq.current;
    setBusy("check");
    const r = await postJson<{ conflicts: Record<string, string[]>; missing: string[] }>("/api/pilot/check", {
      settings,
      ids,
    });
    if (my !== reqSeq.current) return;
    setBusy(null);
    const latest = snapRef.current;
    if (!r.ok) {
      setError(r.status === 0 ? "Can't reach Flicksy. Check the connection and try again." : r.message);
      return;
    }
    const spotsNext = latest.spots.map((p) => {
      if (!p) return p;
      if (r.data.missing.includes(p.id))
        return { ...p, conflicts: ["No longer in the catalogue"], kept: false };
      return { ...p, conflicts: r.data.conflicts[p.id] ?? p.conflicts, kept: false };
    });
    commit({ ...latest, spots: spotsNext });
    const clashes = spotsNext.filter((p) => p && p.conflicts.length).length;
    setStatus(
      clashes
        ? `${clashes} ${clashes === 1 ? "film doesn't" : "films don't"} fit the new settings. Keep or remove ${clashes === 1 ? "it" : "each one"}.`
        : "Settings changed. Every film still fits.",
    );
  };

  const start = async () => {
    const s = snapRef.current;
    if (s.spots.some((p) => !p)) return;
    const my = ++reqSeq.current;
    setBusy("start");
    setError(null);
    const r = await postJson<{ seed: string; field: FieldFilm[] }>("/api/pilot/start", {
      settings: s.settings,
      entries: s.spots.map((p) => ({ id: p!.id, origin: p!.origin, kept: p!.kept })),
    });
    if (my !== reqSeq.current) return;
    setBusy(null);
    const latest = snapRef.current;
    if (latest.session !== s.session || latest.game) return;
    if (!r.ok) {
      setError(r.status === 0 ? "Can't reach Flicksy. Check the connection and try again." : r.message);
      return;
    }
    if (!latest.sent.start) soloEvent(latest.session, "battle", "start");
    commit({
      ...latest,
      game: { seed: r.data.seed, field: r.data.field, log: [] },
      sent: { ...latest.sent, start: true },
    });
  };

  let cta: ReactNode;
  if (open === 0) {
    cta = (
      <button className="btn primary" onClick={start} disabled={busy !== null || unresolved > 0}>
        {busy === "start" ? "Shuffling the draw…" : "Start the battle"}
      </button>
    );
  } else {
    cta = (
      <button className="btn primary" onClick={deal} disabled={busy !== null}>
        {busy === "deal"
          ? "Dealing…"
          : filled === 0
            ? `Deal all ${FIELD_SIZE}`
            : `Fill remaining spots (${open})`}
      </button>
    );
  }

  return (
    <main className="wide pilot battle-build">
      <PilotTop demo={demo} />
      <header className="bb-head">
        <h1>What&apos;s everyone backing?</h1>
        <p className="lede">One film each. Flicksy deals the rest, then it&apos;s a knockout.</p>
        <SettingsButton value={snap.settings} onClick={() => setSheet(true)} />
      </header>

      <div className="bb-search" role="search">
        <label htmlFor="bb-q" className="bb-label">
          Add a film
        </label>
        <input
          id="bb-q"
          ref={input}
          type="search"
          inputMode="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_QUERY}
          placeholder="Search by title or year"
          value={q}
          onChange={(e) => onQuery(e.target.value)}
          aria-describedby="bb-q-status"
        />
        <p id="bb-q-status" className="sr-only" aria-live="polite">
          {searching
            ? "Searching"
            : hits
              ? `${hits.length} ${hits.length === 1 ? "film" : "films"} found`
              : ""}
        </p>
        {hits && (
          <ul className="bb-hits" aria-label="Search results">
            {hits.length === 0 && !searching && <li className="bb-none">No films match “{q.trim()}”.</li>}
            {hits.map((h) => {
              const already = inLineup.has(h.id);
              return (
                <li key={h.id}>
                  <button
                    className="bb-hit"
                    onClick={() => add(h)}
                    disabled={already}
                    aria-label={
                      already ? `${h.title}, already in the lineup` : `Add ${h.title}, ${metaLine(h)}`
                    }
                  >
                    <Thumb src={h.poster} title={h.title} year={h.year} />
                    <span className="bb-hit-text">
                      <span className="bb-title">{h.title}</span>
                      <span className="meta">{metaLine(h)}</span>
                      {h.conflicts.length > 0 && <span className="warn-text">{h.conflicts.join(". ")}</span>}
                    </span>
                    <span className="bb-add" aria-hidden="true">
                      {already ? "In" : "Add"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <section className="bb-lineup" aria-labelledby="bb-lineup-h">
        <div className="bb-lineup-head">
          <h2 id="bb-lineup-h">The lineup</h2>
          <p className="meta">
            {filled} of {FIELD_SIZE}
          </p>
        </div>
        <ul className="bb-spots">
          {spots.map((p, i) =>
            p ? (
              <SpotRow
                key={p.id}
                spot={p}
                onRemove={() => remove(i)}
                onKeep={() => keep(i)}
                disabled={busy !== null}
              />
            ) : (
              <li key={`open-${i}`} className="bb-spot empty">
                <span className="bb-slot" aria-hidden="true" />
                <span className="meta">Open spot</span>
              </li>
            ),
          )}
        </ul>
      </section>

      {short && open > 0 && (
        <div className="bb-short" role="status">
          <p>
            That&apos;s every film that fits these settings, so {short.open}{" "}
            {short.open === 1 ? "spot is" : "spots are"} still open. A battle needs {FIELD_SIZE}. Add your
            own, change the settings
            {quick ? ", or get three ideas instead" : ""}.
          </p>
          <div className="row">
            <button className="btn ghost small" onClick={() => setSheet(true)}>
              Change settings
            </button>
            {quick && (
              <Link className="btn ghost small" href="/pick">
                Show us 3 films
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="bb-bar">
        <p className="bb-status" role="status" aria-live="polite">
          {error ? (
            <span className="error">{error}</span>
          ) : open === 0 && unresolved > 0 ? (
            <span className="warn-text">
              Keep or remove the {unresolved === 1 ? "film that doesn't" : `${unresolved} films that don't`}{" "}
              fit.
            </span>
          ) : (
            status
          )}
        </p>
        {cta}
      </div>

      <SettingsSheet
        open={sheet}
        value={snap.settings}
        servicesAvailable={servicesAvailable}
        onClose={() => setSheet(false)}
        onApply={(v) => void applySettings(v)}
      />
      <Credit demo={demo} />
    </main>
  );
}

function SpotRow({
  spot,
  onRemove,
  onKeep,
  disabled,
}: {
  spot: Spot;
  onRemove: () => void;
  onKeep: () => void;
  disabled: boolean;
}) {
  const clash = spot.conflicts.length > 0;
  return (
    <li className={`bb-spot${clash && !spot.kept ? " clash" : ""}`}>
      <Thumb src={spot.poster} title={spot.title} year={spot.year} />
      <div className="bb-spot-text">
        <p className="bb-title">{spot.title}</p>
        <p className="meta">
          {metaLine(spot)}
          {spot.origin === "wildcard" && <span className="bb-wild"> · Wildcard</span>}
        </p>
        {clash && (
          <p className="warn-text">
            {spot.kept ? "Kept, though: " : "Doesn't fit: "}
            {spot.conflicts.join(". ")}
          </p>
        )}
        {clash && !spot.kept && (
          <div className="row bb-resolve">
            <button className="chip" onClick={onKeep} disabled={disabled}>
              Keep it
            </button>
            <button className="chip" onClick={onRemove} disabled={disabled}>
              Remove
            </button>
          </div>
        )}
      </div>
      <button className="bb-x" onClick={onRemove} disabled={disabled} aria-label={`Remove ${spot.title}`}>
        <Icon name="close" />
      </button>
    </li>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Playing the bracket
 * -------------------------------------------------------------------------------------------- */

function Game({
  snap,
  snapRef,
  commit,
  demo,
  quick,
  restart,
  servicesAvailable,
}: Shared & { restart: (replayed: boolean) => void; servicesAvailable: boolean }) {
  const g = snap.game!;
  const ids = g.field.map((f) => f.id);
  const { bracket } = replay(ids, g.seed, g.log);
  const byId = new Map(g.field.map((f) => [f.id, f]));
  const [details, setDetails] = useState<FieldFilm | null>(null);
  const [flash, setFlash] = useState<{ m: MatchId; side: Side } | null>(null);
  const [coin, setCoin] = useState<MatchId | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const act = useCallback(
    (a: Action) => {
      const s = snapRef.current;
      if (!s.game || s.outcome) return;
      const sIds = s.game.field.map((f) => f.id);
      const log = tryAction(sIds, s.game.seed, s.game.log, a);
      if (!log) return; // stale or repeated: the bracket has already moved on
      const b = replay(sIds, s.game.seed, log).bracket;
      const sent = { ...s.sent };
      if (b.decisions >= 1 && !sent.first) {
        sent.first = true;
        soloEvent(s.session, "battle", "first_match");
      }
      if (b.current === null && !sent.end) {
        sent.end = true;
        soloEvent(s.session, "battle", b.champion ? "champion" : "empty");
      }
      commit({ ...s, game: { ...s.game, log }, sent });
    },
    [commit, snapRef],
  );

  const pick = (m: MatchId, side: Side) => {
    if (flash || coin) return;
    if (reducedMotion()) return act({ t: "pick", m, side });
    setFlash({ m, side });
    timer.current = setTimeout(() => {
      setFlash(null);
      act({ t: "pick", m, side });
    }, FLASH_MS);
  };

  const flip = (m: MatchId) => {
    if (flash || coin) return;
    if (reducedMotion()) return act({ t: "coin", m });
    setCoin(m);
    timer.current = setTimeout(() => {
      setCoin(null);
      act({ t: "coin", m });
    }, COIN_MS);
  };

  const undo = () => {
    const s = snapRef.current;
    if (!s.game || s.outcome || !s.game.log.length || flash || coin) return;
    commit({ ...s, game: { ...s.game, log: s.game.log.slice(0, -1) } });
  };

  const editLineup = () => {
    const s = snapRef.current;
    if (!s.game || s.game.log.length) return;
    // Back to building, same eight films. A new Start reshuffles; nothing has been decided yet.
    const spots: Spot[] = s.game.field.map((f) => ({
      id: f.id,
      title: f.title,
      year: f.year,
      language: f.language,
      runtime: f.runtime,
      poster: f.poster,
      origin: f.origin,
      conflicts: [],
      kept: false,
    }));
    commit({ ...s, game: null, spots });
  };

  const headingKey = `${bracket.current ?? "end"}:${snap.outcome ?? ""}`;
  const headingRef = useFocusOnChange(headingKey);
  const title = (id: string | null | undefined) => (id ? (byId.get(id)?.title ?? "") : "");

  if (bracket.current === null) {
    return (
      <main className="wide pilot battle-end">
        <PilotTop demo={demo} />
        {bracket.champion ? (
          <Champion
            snap={snap}
            servicesAvailable={servicesAvailable}
            bracket={bracket}
            byId={byId}
            headingRef={headingRef}
            onUndo={snap.outcome ? null : undo}
            onOutcome={(o) => {
              const s = snapRef.current;
              if (s.outcome) return;
              soloEvent(s.session, "battle", o === "confirmed" ? "confirm" : "fun");
              commit({ ...s, outcome: o });
            }}
            onPlayback={(p) => {
              const s = snapRef.current;
              if (s.outcome !== "confirmed" || s.playback === p) return;
              soloEvent(s.session, "battle", "playback", { answer: p });
              commit({ ...s, playback: p });
            }}
            onAgain={() => restart(true)}
          />
        ) : (
          <section className="battle-empty" aria-labelledby="be-h">
            <h1 id="be-h" ref={headingRef} tabIndex={-1}>
              Nothing landed this time
            </h1>
            <p className="lede">Every film was ruled out, so there&apos;s no champion. Try a fresh lineup.</p>
            <div className="stack">
              <button className="btn primary" onClick={() => restart(true)}>
                Play again
              </button>
              {quick && (
                <Link className="btn ghost" href="/pick">
                  Show us 3 films
                </Link>
              )}
              <button className="btn link" onClick={undo}>
                <Icon name="undo" /> Undo the last rule-out
              </button>
            </div>
          </section>
        )}
        <Credit demo={demo} />
      </main>
    );
  }

  const m = bracket.matches[bracket.current];
  const last = g.log[g.log.length - 1];
  const notice = last ? describeLast(last, bracket, title) : null;

  return (
    <main className="wide pilot battle-play">
      <PilotTop demo={demo} />
      <header className="bp-head">
        <h1 ref={headingRef} tabIndex={-1} key={m.id} className="bp-round">
          {matchLabel(m)}
        </h1>
        <Track bracket={bracket} />
      </header>
      {g.log.length === 0 && (
        <p className="bp-cue">Everyone make your case. Vote out loud, then tap the winner.</p>
      )}

      <Bout
        key={m.id}
        match={m}
        byId={byId}
        flash={flash?.m === m.id ? flash.side : null}
        busy={!!flash || !!coin}
        onPick={(side) => pick(m.id, side)}
        onOut={(side) => act({ t: "out", m: m.id, side })}
        onSend={() => act({ t: "send", m: m.id })}
        onDrop={() => act({ t: "drop", m: m.id })}
        onDetails={(f) => setDetails(f)}
      />

      <div className="bp-bar">
        <p className="bp-notice" role="status" aria-live="polite">
          {coin ? "Flipping the coin…" : notice}
        </p>
        <div className="bp-tools">
          {g.log.length > 0 ? (
            <button className="btn ghost small" onClick={undo} disabled={!!flash || !!coin}>
              <Icon name="undo" /> Undo
            </button>
          ) : (
            <button className="btn ghost small" onClick={editLineup}>
              Edit lineup
            </button>
          )}
          {m.status === "open" && (
            <button className="btn ghost small" onClick={() => flip(m.id)} disabled={!!flash || !!coin}>
              Flip a coin
            </button>
          )}
        </div>
      </div>

      {coin && (
        <div className="coin-toss" aria-hidden="true">
          <span className="coin" data-side={coinSide(g.seed, m.id, m.sides[0]!, m.sides[1]!)} />
        </div>
      )}
      <FilmSheet film={details} onClose={() => setDetails(null)} />
    </main>
  );
}

function describeLast(a: Action, b: Bracket, title: (id: string | null | undefined) => string): string {
  const m = b.matches[a.m];
  if (a.t === "pick") return `${title(m.winner)} goes through.`;
  if (a.t === "coin") {
    const loser = m.sides[m.coin === 0 ? 1 : 0];
    return `The coin picked ${title(m.winner)} over ${title(loser)}.`;
  }
  if (a.t === "out") return `${title(m.sides[a.side])} is ruled out.`;
  if (a.t === "send") return `${title(m.winner)} goes through unopposed.`;
  return "Nothing goes through from that match.";
}

/** Seven ticks grouped by round. Done in paper, the current match in lime. */
function Track({ bracket }: { bracket: Bracket }) {
  const groups: MatchId[][] = [MATCHES.slice(0, 4), MATCHES.slice(4, 6), MATCHES.slice(6)];
  const done = MATCHES.filter((id) => ["done", "skipped"].includes(bracket.matches[id].status)).length;
  return (
    <div className="bp-track" role="img" aria-label={`${done} of 7 matches settled`}>
      {groups.map((g, i) => (
        <span key={i} className="bp-track-group">
          {g.map((id) => {
            const st = bracket.matches[id].status;
            const cls = id === bracket.current ? "now" : st === "done" || st === "skipped" ? "done" : "";
            return <span key={id} className={`bp-tick ${cls}`} />;
          })}
        </span>
      ))}
    </div>
  );
}

function Bout({
  match: m,
  byId,
  flash,
  busy,
  onPick,
  onOut,
  onSend,
  onDrop,
  onDetails,
}: {
  match: Match;
  byId: Map<string, FieldFilm>;
  flash: Side | null;
  busy: boolean;
  onPick: (side: Side) => void;
  onOut: (side: Side) => void;
  onSend: () => void;
  onDrop: () => void;
  onDetails: (f: FieldFilm) => void;
}) {
  const lone = m.status === "lone";
  const a = typeof m.sides[0] === "string" ? byId.get(m.sides[0]) : undefined;
  const z = typeof m.sides[1] === "string" ? byId.get(m.sides[1]) : undefined;
  // In a head-to-head each film's reason is about the other one.
  const reasons = a && z ? pairReasons(a, z) : [a?.reason, z?.reason];
  const stay: Side | null = lone ? (m.sides[0] && !m.out[0] ? 0 : 1) : null;
  const stayFilm = stay !== null ? byId.get(m.sides[stay] as string) : null;
  const otherOut = stay !== null && m.out[stay === 0 ? 1 : 0];

  const corner = (side: Side) => {
    const id = m.sides[side];
    const f = typeof id === "string" ? byId.get(id) : null;
    if (!f) {
      return (
        <div className="corner empty">
          <div className="corner-art">
            <span>No opponent</span>
          </div>
        </div>
      );
    }
    const out = m.out[side];
    const cls = [
      "corner",
      out ? "out" : "",
      flash === side ? "won" : "",
      flash !== null && flash !== side ? "lost" : "",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <div className={cls}>
        <button className="corner-art" onClick={() => onDetails(f)} aria-label={`Details for ${f.title}`}>
          <Poster src={f.poster} title={f.title} year={f.year} size="w342" eager />
          {out && <span className="stamp">Ruled out</span>}
        </button>
        <h2 className={`corner-title${f.title.length > 28 ? " long" : ""}`}>{f.title}</h2>
        <p className="meta">{metaLine(f)}</p>
        <p className="reason-line">{reasons[side]}</p>
        {!lone && (
          <div className="corner-actions">
            <button
              className="btn paper"
              onClick={() => onPick(side)}
              disabled={busy}
              aria-label={`${f.title} wins`}
            >
              This one wins
            </button>
            <button
              className="btn link small"
              onClick={() => onOut(side)}
              disabled={busy}
              aria-label={`Rule out ${f.title}`}
            >
              Rule it out
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="bout-wrap" aria-label="This match">
      <div className={`bout${lone ? " lone" : ""}`}>
        {corner(0)}
        <span className="bout-vs" aria-hidden="true">
          vs
        </span>
        {corner(1)}
      </div>
      {lone && stayFilm && (
        <div className="lone-ask" role="group" aria-labelledby="lone-q">
          <p id="lone-q">
            {otherOut ? (
              <>
                Send <strong>{stayFilm.title}</strong> through, or rule it out too?
              </>
            ) : (
              <>
                <strong>{stayFilm.title}</strong> has no opponent here. Send it through?
              </>
            )}
          </p>
          <div className="row">
            <button className="btn paper" onClick={onSend} aria-label={`Send ${stayFilm.title} through`}>
              Send it through
            </button>
            <button className="btn ghost" onClick={onDrop} aria-label={`Rule out ${stayFilm.title}`}>
              {otherOut ? "Rule it out too" : "Rule it out"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------------------------------------
 * The champion
 * -------------------------------------------------------------------------------------------- */

const ROUND_WORD = ["quarter-final", "semi-final", "final"] as const;

function stepText(p: PathStep, title: (id: string | null) => string): string {
  const round = ROUND_WORD[p.round];
  switch (p.how) {
    case "pick":
      return `Beat ${title(p.opponent)}`;
    case "coin":
      return `Beat ${title(p.opponent)} on a coin flip`;
    case "walkover":
      return `Through when ${title(p.opponent)} was ruled out`;
    case "bye":
      return round === "final" ? "Reached the final unopposed" : "No opponent left, sent through";
  }
}

function Champion({
  snap,
  bracket,
  byId,
  headingRef,
  onUndo,
  onOutcome,
  onPlayback,
  onAgain,
  servicesAvailable,
}: {
  snap: BattleSnap;
  servicesAvailable: boolean;
  bracket: Bracket;
  byId: Map<string, FieldFilm>;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onUndo: (() => void) | null;
  onOutcome: (o: "confirmed" | "fun") => void;
  onPlayback: (p: Playback) => void;
  onAgain: () => void;
}) {
  const champ = byId.get(bracket.champion as string)!;
  const path = pathOf(bracket, champ.id);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const title = (id: string | null) => (id ? (byId.get(id)?.title ?? "") : "");

  const share = async () => {
    const text = `Our movie night champion was ${champ.title}. What wins yours?`;
    const url = `${window.location.origin}/?from=share`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Movie night champion", text, url });
      } catch {
        /* cancelled */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.show("Copied. Paste it anywhere");
    } catch {
      /* the result is on screen */
    }
  };

  const shareBtn = (
    <button className="btn ghost" onClick={share}>
      <Icon name="share" /> Share the result
    </button>
  );

  if (snap.outcome === "confirmed") {
    return (
      <>
        <Chosen
          film={champ}
          heading="You're watching tonight's champion"
          playback={snap.playback}
          onWatch={() => soloEvent(snap.session, "battle", "provider")}
          servicesChecked={servicesAvailable}
          onPlayback={onPlayback}
        >
          <div className="stack chosen-more">
            {shareBtn}
            <button className="btn link" onClick={onAgain}>
              Play again
            </button>
          </div>
        </Chosen>
        {toast.el}
      </>
    );
  }

  const wildcardWon = champ.origin === "wildcard";
  return (
    <section className="champ" aria-labelledby="champ-title">
      <Ambient poster={champ.poster} />
      <div className="champ-art">
        <span className="champ-frame" aria-hidden="true" />
        <Poster src={champ.poster} title={champ.title} year={champ.year} eager />
      </div>
      <div className="champ-copy">
        <p className="champ-kicker">Tonight&apos;s champion</p>
        <h1
          id="champ-title"
          ref={headingRef}
          tabIndex={-1}
          className={`champ-title${champ.title.length > 28 ? " long" : ""}`}
        >
          <span>{champ.title}</span>
        </h1>
        <p className="meta champ-meta">{metaLine(champ)}</p>
        <ol className="champ-path" aria-label="Path to the title">
          {path.map((p, i) => (
            <li key={p.match} style={{ "--i": i } as React.CSSProperties}>
              <span className="cp-round">{ROUND_WORD[p.round].replace(/^./, (c) => c.toUpperCase())}</span>
              <span className="cp-how">{stepText(p, title)}</span>
            </li>
          ))}
        </ol>
        {wildcardWon && <p className="champ-wild">Started as a wildcard Flicksy dealt.</p>}

        <div className="champ-actions">
          {snap.outcome === "fun" ? (
            <>
              <p className="hint">Played for fun. Nothing was counted as watched.</p>
              <button className="btn primary" onClick={onAgain}>
                Play again
              </button>
              {shareBtn}
            </>
          ) : (
            <>
              <button className="btn primary" onClick={() => onOutcome("confirmed")}>
                We&apos;re watching this
              </button>
              <div className="champ-secondary">
                <button className="btn ghost" onClick={() => onOutcome("fun")}>
                  Just played for fun
                </button>
                <button className="btn ghost" onClick={onAgain}>
                  Play again
                </button>
              </div>
              <div className="champ-tertiary">
                {onUndo && (
                  <button className="btn link small" onClick={onUndo}>
                    <Icon name="undo" /> Undo the final
                  </button>
                )}
                <button className="btn link small" onClick={share}>
                  <Icon name="share" /> Share
                </button>
              </div>
            </>
          )}
        </div>

        <button className="btn link bracket-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Hide the bracket" : "See the whole bracket"}
        </button>
        {open && <BracketView bracket={bracket} byId={byId} champion={champ.id} />}
      </div>
      {toast.el}
    </section>
  );
}

function BracketView({
  bracket,
  byId,
  champion,
}: {
  bracket: Bracket;
  byId: Map<string, FieldFilm>;
  champion: string;
}) {
  const rounds: [string, MatchId[]][] = [
    ["Quarter-finals", ["qf1", "qf2", "qf3", "qf4"]],
    ["Semi-finals", ["sf1", "sf2"]],
    ["Final", ["final"]],
  ];
  return (
    <div className="bracket" role="list" aria-label="The whole bracket">
      {rounds.map(([name, ids]) => (
        <div key={name} className="bracket-round" role="listitem">
          <h3>{name}</h3>
          <ul>
            {ids.map((id) => {
              const m = bracket.matches[id];
              if (m.status === "skipped") {
                return (
                  <li key={id} className="bm skipped">
                    <span className="meta">No films left in this match</span>
                  </li>
                );
              }
              return (
                <li key={id} className="bm">
                  {([0, 1] as const).map((side) => {
                    const fid = m.sides[side];
                    if (typeof fid !== "string") {
                      return (
                        <span key={side} className="bm-film gap">
                          No opponent
                        </span>
                      );
                    }
                    const won = m.winner === fid;
                    const cls = [
                      "bm-film",
                      won ? "won" : "lost",
                      won && fid === champion ? "path" : "",
                      m.out[side] ? "out" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    return (
                      <span key={side} className={cls}>
                        {byId.get(fid)?.title}
                        {m.out[side] && <span className="bm-note"> ruled out</span>}
                        {won && m.how === "coin" && <span className="bm-note"> coin flip</span>}
                      </span>
                    );
                  })}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Ambient({ poster }: { poster: string | null }) {
  const art = posterUrl(poster, "w185");
  if (!art) return null;
  return (
    <div className="ambient" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} alt="" />
    </div>
  );
}

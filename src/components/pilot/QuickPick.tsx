"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";
import { metaLine, QUICK_SIZE, type PilotFilm, type Playback } from "@/lib/pilot";
import { postJson } from "@/lib/client";
import { Poster } from "../ui";
import { Chosen, FilmSheet, PilotTop, SettingsButton, SettingsSheet, useFocusOnChange } from "./parts";
import {
  newBase,
  readSnapshot,
  snapKey,
  soloEvent,
  validBase,
  validFilm,
  validIds,
  validPlayback,
  writeSnapshot,
  type SessionBase,
} from "./session";

const KEY = snapKey("quick");

interface QuickSnap extends SessionBase {
  kind: "quick";
  /** Every film shown in this session. Never offered again, whatever the settings. */
  seen: string[];
  cards: PilotFilm[];
  /** The set before the last swap or refresh, for one Undo. Cleared by a settings change. */
  undo: PilotFilm[] | null;
  /** Request counter: part of each request's seed. */
  n: number;
  started: boolean;
  chosen: string | null;
  playback: Playback | null;
  /** Unseen films left after the last answer. Null before the first. */
  left: number | null;
  eligible: number | null;
}

interface PickReply {
  cards: PilotFilm[];
  changed: number;
  eligible: number;
  left: number;
}

type Notice = { text: string; tone: "info" | "out" } | null;

function validQuick(x: unknown): QuickSnap | null {
  const base = validBase(x);
  if (!base) return null;
  const s = x as Record<string, unknown>;
  if (s.kind !== "quick" || !validIds(s.seen, 5000) || !Array.isArray(s.cards) || s.cards.length > QUICK_SIZE)
    return null;
  if (!s.cards.every(validFilm)) return null;
  if (s.undo !== null && !(Array.isArray(s.undo) && s.undo.length <= QUICK_SIZE && s.undo.every(validFilm)))
    return null;
  const cards = s.cards as PilotFilm[];
  if (s.chosen !== null && !(typeof s.chosen === "string" && cards.some((c) => c.id === s.chosen)))
    return null;
  if (!validPlayback(s.playback) || typeof s.n !== "number") return null;
  return {
    ...base,
    kind: "quick",
    seen: s.seen as string[],
    cards,
    undo: (s.undo as PilotFilm[] | null) ?? null,
    n: s.n,
    started: s.started === true,
    chosen: (s.chosen as string | null) ?? null,
    playback: (s.playback as Playback | null) ?? null,
    left: typeof s.left === "number" ? s.left : null,
    eligible: typeof s.eligible === "number" ? s.eligible : null,
  };
}

function newQuick(settings: RoomSettings, replay: boolean): QuickSnap {
  return {
    ...newBase(settings, replay),
    kind: "quick",
    seen: [],
    cards: [],
    undo: null,
    n: 0,
    started: false,
    chosen: null,
    playback: null,
    left: null,
    eligible: null,
  };
}

const COUNT_WORDS = ["Nothing", "Just one", "Two", "Three"];
const filmsWord = (n: number) => (n === 1 ? "film" : "films");

/**
 * Quick Pick (D-024): three films on one screen for the room to talk about. One tap from the homepage
 * deals them with the normal starting settings. Swap one, ask for three more, undo the last change,
 * or tap "We're watching this" on the one the room settles on.
 */
export default function QuickPick({
  demo,
  servicesAvailable,
  battle,
}: {
  demo: boolean;
  servicesAvailable: boolean;
  battle: boolean;
}) {
  // Rendered in the browser only (see QuickPickPage), so the tab's snapshot can be read up front.
  const [init] = useState(() => {
    const restored = validQuick(readSnapshot(KEY));
    const snap = restored ?? newQuick(DEFAULT_SETTINGS, false);
    return { snap, isNew: !restored, deal: !snap.cards.length && !snap.chosen };
  });
  const [snap, setSnap] = useState<QuickSnap>(init.snap);
  const snapRef = useRef<QuickSnap>(init.snap);
  const [busy, setBusy] = useState<"all" | number | null>(init.deal ? "all" : null);
  const [notice, setNotice] = useState<Notice>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [details, setDetails] = useState<PilotFilm | null>(null);
  const seq = useRef(0);

  const commit = useCallback((s: QuickSnap) => {
    snapRef.current = s;
    setSnap(s);
    writeSnapshot(KEY, s);
  }, []);

  /** Asks for the next set. Callers mark the screen busy first; only the latest answer may land. */
  const request = useCallback(
    async (
      s: QuickSnap,
      replace: "all" | number,
      mode: "swap" | "more" | "fresh" | "settings",
      fallback?: QuickSnap,
    ) => {
      const my = ++seq.current;
      const r = await postJson<PickReply>("/api/pilot/pick", {
        settings: s.settings,
        seen: s.seen,
        current: mode === "fresh" || mode === "settings" ? [] : s.cards.map((c) => c.id),
        replace: replace === "all" ? "all" : [replace],
        seed: `${s.session}:${s.n}`,
      });
      if (my !== seq.current) return;
      setBusy(null);
      const latest = snapRef.current;
      if (latest.session !== s.session) return;
      if (!r.ok) {
        setError(r.status === 0 ? "Can't reach Flicksy. Check the connection and try again." : r.message);
        if (fallback) commit(fallback);
        return;
      }
      setError(null);
      const d = r.data;
      const base = { ...s, n: s.n + 1, left: d.left, eligible: d.eligible };
      if (d.changed === 0) {
        // Nothing fresh: keep what's on screen (and, after a settings change, the settings that made it).
        if (mode === "settings" && fallback) {
          commit({ ...fallback, n: s.n + 1 });
          setNotice({
            tone: "out",
            text:
              d.eligible === 0
                ? "No films fit those settings, so your earlier ones are still on."
                : "Every film that fits those settings has been on screen already, so your earlier settings are still on.",
          });
          return;
        }
        commit(mode === "fresh" ? { ...base, cards: [] } : base);
        if (mode !== "fresh")
          setNotice({
            tone: "out",
            text: `That's every film that fits these settings. Change the settings, or start over to see films again.`,
          });
        return;
      }
      const fresh = d.cards.filter((c) => !s.cards.some((x) => x.id === c.id));
      const next: QuickSnap = {
        ...base,
        cards: d.cards,
        seen: [...s.seen, ...fresh.map((c) => c.id).filter((id) => !s.seen.includes(id))],
        undo: mode === "swap" || mode === "more" ? s.cards : null,
        started: true,
      };
      if (!s.started) soloEvent(s.session, "quick", "start");
      commit(next);
      if (mode === "swap")
        setNotice({ tone: "info", text: `Swapped in ${fresh[0]?.title ?? "a new film"}.` });
      else if (mode === "more" && d.changed < s.cards.length)
        setNotice({
          tone: "info",
          text: `Only ${d.changed} new ${filmsWord(d.changed)} left, so ${d.changed} of ${s.cards.length} changed.`,
        });
      else setNotice(null);
    },
    [commit],
  );

  const run = (
    s: QuickSnap,
    replace: "all" | number,
    mode: Parameters<typeof request>[2],
    fb?: QuickSnap,
  ) => {
    setBusy(replace);
    void request(s, replace, mode, fb);
  };

  const begin = (settings: RoomSettings, replay: boolean) => {
    const s = newQuick(settings, replay);
    commit(s);
    setNotice(null);
    setError(null);
    soloEvent(s.session, "quick", "entry", { replay });
    run(s, "all", "fresh");
  };

  useEffect(() => {
    writeSnapshot(KEY, init.snap);
    if (init.isNew) soloEvent(init.snap.session, "quick", "entry", { replay: false });
    if (!init.deal) return;
    // Deal the first three once mounted. The timer also drops the duplicate run of a dev double mount.
    const t = setTimeout(() => void request(init.snap, "all", "fresh"), 0);
    return () => clearTimeout(t);
  }, [init, request]);

  const headingKey = snap ? `${snap.session}:${snap.chosen ?? ""}` : "";
  const headingRef = useFocusOnChange(headingKey);

  const chosen = snap.chosen ? snap.cards.find((c) => c.id === snap.chosen)! : null;
  if (chosen) {
    return (
      <main className="wide pilot">
        <PilotTop demo={demo} />
        <Chosen
          film={chosen}
          heading="You're watching"
          playback={snap.playback}
          onPlayback={(p) => {
            if (snap.playback === p) return;
            commit({ ...snap, playback: p });
            soloEvent(snap.session, "quick", "playback", { answer: p });
          }}
        >
          <div className="chosen-more">
            <button className="btn ghost" onClick={() => begin(snap.settings, true)}>
              Pick something else
            </button>
            {battle && (
              <Link className="btn link" href="/battle">
                Try Movie Battle
              </Link>
            )}
          </div>
        </Chosen>
        <Credit demo={demo} />
      </main>
    );
  }

  const cards = snap.cards;
  const disabled = busy !== null;
  const shownNotice: Notice =
    notice ??
    (snap.left === 0 && cards.length > 0
      ? {
          tone: "out",
          text: "That's every film that fits these settings. Change the settings, or start over to see films again.",
        }
      : null);
  const empty = !cards.length && busy === null && snap.eligible !== null;
  const outOfFilms = snap.left === 0;

  const swap = (i: number) => {
    if (disabled) return;
    run(snap, i, "swap");
  };
  const more = () => {
    if (disabled) return;
    run(snap, "all", "more");
  };
  const undo = () => {
    if (disabled || !snap.undo) return;
    commit({ ...snap, cards: snap.undo, undo: null });
    setNotice({ tone: "info", text: "Back to the films you had before." });
  };
  const choose = (f: PilotFilm) => {
    if (disabled || snap.chosen) return;
    setDetails(null);
    commit({ ...snap, chosen: f.id });
    soloEvent(snap.session, "quick", "confirm");
  };
  const applySettings = (s: RoomSettings) => {
    setSheet(false);
    const prev = snap;
    const next: QuickSnap = { ...snap, settings: s, undo: null };
    commit(next);
    run(next, "all", "settings", prev);
  };

  return (
    <main className="wide pilot">
      <PilotTop demo={demo} />
      <header className="qp-head">
        <h1 ref={headingRef} tabIndex={-1}>
          {cards.length === 0
            ? busy !== null
              ? "Finding three films…"
              : "Nothing to show yet"
            : `${COUNT_WORDS[cards.length]} to talk about`}
        </h1>
        <SettingsButton value={snap.settings} onClick={() => setSheet(true)} />
      </header>

      {empty ? (
        <div className="qp-empty">
          <p>
            {snap.eligible === 0
              ? "No films fit these settings."
              : "Every film that fits these settings has been on screen already."}
          </p>
          <div className="btn-row">
            <button className="btn paper" onClick={() => setSheet(true)}>
              Change settings
            </button>
            {snap.eligible !== 0 && (
              <button className="btn ghost" onClick={() => begin(snap.settings, true)}>
                Start over
              </button>
            )}
          </div>
        </div>
      ) : (
        <ol className={`qp-cards n${Math.max(cards.length, 1)}`} aria-busy={disabled}>
          {cards.map((f, i) => (
            <li key={f.id} className={`qp-card${busy === i ? " swapping" : ""}`}>
              <button
                className="qp-art"
                onClick={() => setDetails(f)}
                aria-label={`Details for ${f.title}`}
                tabIndex={-1}
              >
                <Poster src={f.poster} title={f.title} year={f.year} size="w342" eager={i < 3} />
              </button>
              <div className="qp-body">
                <h2>
                  <button className="qp-title" onClick={() => setDetails(f)}>
                    {f.title}
                  </button>
                </h2>
                <p className="meta">{metaLine(f)}</p>
                <p className="reason-line">{f.reason}</p>
              </div>
              <div className="qp-actions">
                <button
                  className="btn paper small"
                  disabled={disabled}
                  onClick={() => choose(f)}
                  aria-label={`We're watching this: ${f.title}`}
                >
                  We&apos;re watching this
                </button>
                <button
                  className="btn ghost small"
                  disabled={disabled}
                  onClick={() => swap(i)}
                  aria-label={`Seen it · swap ${f.title}`}
                >
                  Seen it · swap
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      {cards.length > 0 && (
        <div className="qp-bar">
          <div className="qp-note" aria-live="polite">
            {error ? (
              <p className="error">{error}</p>
            ) : shownNotice ? (
              <p className={shownNotice.tone === "out" ? "warn-text" : "hint"}>{shownNotice.text}</p>
            ) : busy !== null ? (
              <p className="hint">Finding films…</p>
            ) : null}
            {shownNotice?.tone === "out" && (
              <div className="row">
                <button className="btn link" onClick={() => setSheet(true)}>
                  Change settings
                </button>
                <button className="btn link" onClick={() => begin(snap.settings, true)}>
                  Start over
                </button>
              </div>
            )}
          </div>
          <div className="qp-bar-actions">
            {snap.undo && (
              <button className="btn ghost small" onClick={undo} disabled={disabled}>
                Undo
              </button>
            )}
            <button className="btn small qp-more" onClick={more} disabled={disabled || outOfFilms}>
              {busy === "all" ? "Dealing…" : "Three more"}
            </button>
          </div>
        </div>
      )}

      <SettingsSheet
        open={sheet}
        value={snap.settings}
        servicesAvailable={servicesAvailable}
        onClose={() => setSheet(false)}
        onApply={applySettings}
      />
      <FilmSheet
        film={details}
        onClose={() => setDetails(null)}
        actions={
          details && (
            <div className="btn-row">
              <button
                className="btn ghost"
                disabled={disabled}
                onClick={() => {
                  const i = cards.findIndex((c) => c.id === details.id);
                  setDetails(null);
                  if (i >= 0) swap(i);
                }}
              >
                Seen it · swap
              </button>
              <button className="btn paper" disabled={disabled} onClick={() => choose(details)}>
                We&apos;re watching this
              </button>
            </div>
          )
        }
      />
      <Credit demo={demo} />
    </main>
  );
}

export function Credit({ demo }: { demo: boolean }) {
  if (demo) return <p className="credit pilot-credit">Demo films: fictional titles for testing.</p>;
  return (
    <p className="credit pilot-credit">
      Film details and posters from{" "}
      <a href="https://www.themoviedb.org" rel="noopener noreferrer" target="_blank">
        TMDB
      </a>
      . This product uses the TMDB API but is not endorsed, certified, or otherwise approved by TMDB.
    </p>
  );
}

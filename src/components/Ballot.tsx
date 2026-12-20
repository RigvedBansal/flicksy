"use client";

import { StreamingLine } from "./Watch";
import { watchOptions } from "@/lib/watch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LANGUAGES, type Choice, type Movie, type RoomSnapshot } from "@/lib/types";
import { buzz, postJson } from "@/lib/client";
import { Icon, Poster, Thumb, posterUrl } from "./ui";

type Round = NonNullable<RoomSnapshot["round"]>;
type Pending = { choice: Choice | null; seq: number; actionId: string; failed: boolean };
type Via = "swipes" | "taps" | "keys";
export type BallotStats = { swipes: number; taps: number; keys: number; undos: number };

const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * One poster card at a time. Swipe right for Want, left for No, or use the buttons or arrow keys.
 * Every vote is saved immediately and bound to the film on screen, so fast taps can't land on the
 * wrong film. Unsaved votes survive a reload and can be retried.
 */
export default function Ballot({
  invite,
  round,
  now,
  onSubmit,
}: {
  invite: string;
  round: Round;
  /** Server time from the latest snapshot, for judging whether streaming data is still fresh. */
  now: number;
  onSubmit: (stats: BallotStats) => Promise<{ ok: boolean; message?: string }>;
}) {
  const storeKey = `fk_pending_${invite}_${round.number}`;
  // Per-film acknowledgements from our own taps, newest sequence wins. They override the snapshot.
  const [acked, setAcked] = useState<Record<string, { choice: Choice | null; seq: number }>>({});
  const server = useMemo(() => {
    const out: Record<string, Choice | null> = { ...round.myChoices };
    for (const [id, a] of Object.entries(acked)) out[id] = a.choice;
    return out;
  }, [round.myChoices, acked]);
  // Restore unsent taps from a previous page load; they are offered for retry.
  const [pending, setPending] = useState<Record<string, Pending>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) || "{}") as Record<string, Pending>;
      return Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, { ...v, failed: false }]));
    } catch {
      return {};
    }
  });
  const [cursor, setCursor] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{ movie: Movie; choice: Choice; key: number } | null>(null);
  const [open, setOpen] = useState(false);
  const lastSeq = useRef(0);
  const stats = useRef<BallotStats>({ swipes: 0, taps: 0, keys: 0, undos: 0 });
  const movies = round.movies;

  useEffect(() => {
    if (Object.keys(pending).length) localStorage.setItem(storeKey, JSON.stringify(pending));
    else localStorage.removeItem(storeKey);
  }, [pending, storeKey]);

  const effective = useMemo(() => {
    const out: Record<string, Choice | null> = { ...server };
    for (const [id, p] of Object.entries(pending)) out[id] = p.choice;
    return out;
  }, [server, pending]);

  const firstOpen = movies.findIndex((m) => !effective[m.id]);
  const index = cursor ?? (firstOpen === -1 ? movies.length : firstOpen);
  const answered = movies.filter((m) => effective[m.id]).length;
  const failedCount = Object.values(pending).filter((p) => p.failed).length;
  const sendingCount = Object.keys(pending).length - failedCount;

  const send = useCallback(
    async (movieId: string, p: Pending) => {
      const r = await postJson<{ movieId: string; choice: Choice | null; seq: number }>(
        `/api/rooms/${invite}/react`,
        { round: round.number, movieId, choice: p.choice, seq: p.seq, actionId: p.actionId },
      );
      if (r.ok) {
        const { choice, seq } = r.data;
        setAcked((cur) =>
          cur[movieId] && cur[movieId].seq > seq ? cur : { ...cur, [movieId]: { choice, seq } },
        );
        setPending((cur) => {
          if (cur[movieId]?.actionId !== p.actionId) return cur; // a newer tap is in flight
          const next = { ...cur };
          delete next[movieId];
          return next;
        });
      } else if (r.status === 0 || r.status >= 500 || r.status === 429) {
        setPending((cur) =>
          cur[movieId]?.actionId === p.actionId ? { ...cur, [movieId]: { ...p, failed: true } } : cur,
        );
      } else {
        // Rejected for good (round over, already submitted): drop it and show why.
        setPending((cur) => {
          const next = { ...cur };
          delete next[movieId];
          return next;
        });
        setError(r.message);
      }
    },
    [invite, round.number],
  );

  // Resend taps restored from a previous page load once. Duplicates are ignored by the server.
  const resent = useRef(false);
  useEffect(() => {
    if (resent.current) return;
    const t = setTimeout(() => {
      resent.current = true;
      for (const [id, p] of Object.entries(pending)) void send(id, p);
    }, 0);
    return () => clearTimeout(t);
  }, [pending, send]);

  function record(movieId: string, choice: Choice | null) {
    const seq = Math.max(lastSeq.current + 1, Date.now());
    lastSeq.current = seq;
    const p: Pending = { choice, seq, actionId: crypto.randomUUID(), failed: false };
    setPending((cur) => ({ ...cur, [movieId]: p }));
    setError(null);
    void send(movieId, p);
  }

  const choose = (choice: Choice, via: Via) => {
    const movie = movies[index];
    if (!movie) return;
    stats.current[via]++;
    record(movie.id, choice);
    buzz(choice === "want" ? [6, 40, 10] : 8);
    if (!prefersReducedMotion()) setLeaving({ movie, choice, key: Date.now() });
    setOpen(false);
    setCursor(index + 1 >= movies.length ? movies.length : null);
  };

  function undo() {
    const prev = Math.min(index, movies.length) - 1;
    if (prev < 0) return;
    stats.current.undos++;
    record(movies[prev].id, null);
    setLeaving(null);
    setCursor(prev);
  }

  function retryAll() {
    for (const [id, p] of Object.entries(pending)) {
      const fresh = { ...p, failed: false };
      setPending((cur) => ({ ...cur, [id]: fresh }));
      void send(id, fresh);
    }
  }

  async function finish() {
    setSubmitting(true);
    const r = await onSubmit({ ...stats.current });
    if (!r.ok) setError(r.message ?? "Couldn't submit. Try again.");
    setSubmitting(false);
  }

  // Leaving card animation clean-up.
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), 320);
    return () => clearTimeout(t);
  }, [leaving]);

  // Keyboard: ← No, → Want, ↓ Fine, S Seen, Z / Backspace Undo.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const map: Record<string, Choice> = {
        ArrowLeft: "no",
        ArrowRight: "want",
        ArrowDown: "fine",
        s: "seen",
        S: "seen",
      };
      if (map[e.key] && index < movies.length) {
        e.preventDefault();
        choose(map[e.key], "keys");
      } else if (e.key === "z" || e.key === "Z" || e.key === "Backspace") {
        e.preventDefault();
        undo();
      }
    };
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const movie = movies[index];
  const next = movies[index + 1];
  const afterNext = movies[index + 2];
  const allDone = answered === movies.length && Object.keys(pending).length === 0;
  const total = movies.length;
  const word = NUM[total] ?? String(total);

  return (
    <section className="ballot" aria-label="Your private ballot">
      {afterNext?.poster && <link rel="preload" as="image" href={posterUrl(afterNext.poster)!} />}
      <div className="ballot-top">
        <div className="spread meta">
          <strong style={{ color: "var(--paper)" }}>
            {Math.min(index + 1, total)} of {total}
          </strong>
          {failedCount > 0 ? (
            <button className="btn link error" onClick={retryAll} style={{ minHeight: 28 }}>
              {failedCount} not saved · Retry
            </button>
          ) : (
            <span className={`save-state ${sendingCount > 0 ? "saving" : ""}`}>
              {sendingCount > 0 ? "Saving" : answered > 0 ? "Saved · votes hidden" : "Your votes are hidden"}
            </span>
          )}
        </div>
        <div className="ticks" aria-hidden="true">
          {movies.map((m, i) => (
            <i key={m.id} className={effective[m.id] ? "on" : i === index ? "here" : ""} />
          ))}
        </div>
      </div>

      {movie ? (
        <>
          <div className="deck">
            {next && <Card movie={next} now={now} className="behind" />}
            <SwipeCard
              key={movie.id}
              movie={movie}
              now={now}
              open={open}
              onToggle={() => setOpen((o) => !o)}
              onSwipe={(c) => choose(c, "swipes")}
            />
            {leaving && (
              <Card
                key={leaving.key}
                movie={leaving.movie}
                now={now}
                className={`leaving out-${leaving.choice}`}
              />
            )}
          </div>
          <div className="votes">
            {index === 0 && (
              <p className="explain">
                <b>No</b> is a veto. Seen it but happy to rewatch? Pick Fine or Want.
              </p>
            )}
            <div className="vote3" role="group" aria-label={`Your vote for ${movie.title}`}>
              <button className="vote no" onClick={() => choose("no", "taps")}>
                <span className="g" aria-hidden="true">
                  ✕
                </span>
                No
              </button>
              <button className="vote fine" onClick={() => choose("fine", "taps")}>
                <span className="g" aria-hidden="true">
                  ✓
                </span>
                Fine by me
              </button>
              <button className="vote want" onClick={() => choose("want", "taps")}>
                <span className="g" aria-hidden="true">
                  ♥
                </span>
                Want this
              </button>
            </div>
            <div className="vote-sub">
              <button className="btn link" onClick={undo} disabled={index === 0}>
                <Icon name="undo" /> Undo
              </button>
              <p className="keys" aria-hidden="true">
                <span>
                  <kbd>←</kbd>No
                </span>
                <span>
                  <kbd>↓</kbd>Fine
                </span>
                <span>
                  <kbd>→</kbd>Want
                </span>
              </p>
              <button className="btn link" onClick={() => choose("seen", "taps")}>
                <Icon name="eye" /> Seen it, skip
              </button>
            </div>
          </div>
        </>
      ) : (
        <DoneDeck
          movies={movies}
          choices={effective}
          word={word}
          busy={submitting}
          sending={sendingCount > 0}
          canFinish={allDone}
          onFinish={finish}
          onUndo={undo}
        />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Facts({ movie }: { movie: Movie }) {
  const lang = movie.language
    ? (LANGUAGES[movie.language as keyof typeof LANGUAGES] ?? movie.language)
    : null;
  const rt = movie.runtime ? `${Math.floor(movie.runtime / 60)} h ${movie.runtime % 60} min` : null;
  return (
    <p className="facts">
      {[movie.year, lang, rt].filter(Boolean).map((x) => (
        <span key={String(x)}>{x}</span>
      ))}
    </p>
  );
}

function CardBody({
  movie,
  now,
  open,
  onToggle,
}: {
  movie: Movie;
  now: number;
  open?: boolean;
  onToggle?: () => void;
}) {
  return (
    <>
      <div className="art">
        <Poster src={movie.poster} title={movie.title} year={movie.year} eager />
      </div>
      <div className="shade" />
      <div className="info">
        <h2>{movie.title}</h2>
        <Facts movie={movie} />
        <StreamingLine options={watchOptions(movie.availability, movie.title, now)} />
        {movie.tags.length > 0 && (
          <div className="tags">
            {movie.tags.slice(0, 2).map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        )}
        {onToggle ? (
          <button className="blurb" onClick={onToggle} aria-expanded={open} data-noswipe>
            {movie.blurb}
          </button>
        ) : (
          <p className="blurb">{movie.blurb}</p>
        )}
      </div>
    </>
  );
}

function Card({ movie, now, className }: { movie: Movie; now: number; className: string }) {
  return (
    <div className={`card ${className}`} aria-hidden="true">
      <CardBody movie={movie} now={now} />
    </div>
  );
}

/**
 * The top card follows a horizontal drag. Vertical movement is left to the page (touch-action: pan-y),
 * and a vote needs a clear, deliberate swipe, so a scroll or a wobble never votes by accident.
 */
function SwipeCard({
  movie,
  now,
  open,
  onToggle,
  onSwipe,
}: {
  movie: Movie;
  now: number;
  open: boolean;
  onToggle: () => void;
  onSwipe: (c: Choice) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; t: number; id: number; active: boolean } | null>(null);

  const paint = (dx: number) => {
    const n = el.current;
    if (!n) return;
    n.style.transform = dx ? `translateX(${dx}px) rotate(${dx / 18}deg)` : "";
    const w = n.offsetWidth || 360;
    const p = Math.min(1, Math.abs(dx) / (w * 0.28));
    n.querySelector<HTMLElement>(".stamp.want")!.style.opacity = dx > 0 ? String(p) : "0";
    n.querySelector<HTMLElement>(".stamp.no")!.style.opacity = dx < 0 ? String(p) : "0";
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-noswipe]")) return;
    drag.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, active: false };
    el.current?.classList.remove("settle");
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null; // a scroll, not a swipe
        return;
      }
      if (Math.abs(dx) < 10) return;
      d.active = true;
      el.current?.setPointerCapture(e.pointerId);
      el.current?.classList.add("dragging");
    }
    paint(dx);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.active) return;
    el.current?.classList.remove("dragging");
    const dx = e.clientX - d.x;
    const w = el.current?.offsetWidth || 360;
    const v = Math.abs(dx) / Math.max(1, performance.now() - d.t);
    const far = Math.abs(dx) > Math.min(120, w * 0.3);
    const flick = Math.abs(dx) > 60 && v > 0.6;
    if (e.type !== "pointercancel" && (far || flick)) {
      paint(0);
      onSwipe(dx > 0 ? "want" : "no");
    } else {
      el.current?.classList.add("settle");
      paint(0);
    }
  };

  return (
    <div
      ref={el}
      className={`card current ${open ? "open" : ""}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      role="article"
      aria-label={movie.title}
    >
      <span className="stamp want" aria-hidden="true">
        Want
      </span>
      <span className="stamp no" aria-hidden="true">
        No
      </span>
      <CardBody movie={movie} now={now} open={open} onToggle={onToggle} />
    </div>
  );
}

function DoneDeck({
  movies,
  choices,
  word,
  busy,
  sending,
  canFinish,
  onFinish,
  onUndo,
}: {
  movies: Movie[];
  choices: Record<string, Choice | null>;
  word: string;
  busy: boolean;
  sending: boolean;
  canFinish: boolean;
  onFinish: () => void;
  onUndo: () => void;
}) {
  const wants = movies.filter((m) => choices[m.id] === "want");
  const count = (c: Choice) => movies.filter((m) => choices[m.id] === c).length;
  return (
    <div className="done-deck">
      <div className="screen-head">
        <p className="eyebrow lime">Only you can see this</p>
        <h2>That&apos;s all {word}.</h2>
        <p className="meta">
          {count("want")} want · {count("fine")} fine · {count("no")} no
          {count("seen") ? ` · ${count("seen")} seen` : ""}
        </p>
      </div>
      {wants.length > 0 && (
        <div className="thumbs" aria-label="Films you want">
          {wants.map((m) => (
            <Thumb key={m.id} src={m.poster} title={m.title} />
          ))}
        </div>
      )}
      <div className="stack">
        <button className="btn primary" onClick={onFinish} disabled={!canFinish || busy}>
          {busy ? "Sending…" : sending ? "Saving…" : "Finish voting"}
        </button>
        <p className="hint center">Once you finish, your votes are locked. Nobody sees who voted what.</p>
        <button className="btn link" onClick={onUndo} style={{ justifySelf: "center" }}>
          <Icon name="undo" /> Undo last vote
        </button>
      </div>
    </div>
  );
}

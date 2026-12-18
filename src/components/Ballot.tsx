"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LANGUAGES, type Choice, type RoomSnapshot } from "@/lib/types";
import { postJson } from "@/lib/client";

type Round = NonNullable<RoomSnapshot["round"]>;
type Pending = { choice: Choice | null; seq: number; actionId: string; failed: boolean };

const LABELS: Record<Choice, string> = {
  no: "No",
  fine: "Fine by me",
  want: "Want this",
  seen: "Seen it, skip",
};

/**
 * One card at a time. Every tap is saved immediately and bound to the movie on screen, so fast
 * taps can't land on the wrong film. Unsaved taps survive a reload and can be retried.
 */
export default function Ballot({
  invite,
  round,
  onSubmit,
}: {
  invite: string;
  round: Round;
  onSubmit: () => Promise<{ ok: boolean; message?: string }>;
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
  const lastSeq = useRef(0);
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
        {
          round: round.number,
          movieId,
          choice: p.choice,
          seq: p.seq,
          actionId: p.actionId,
        },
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

  function choose(choice: Choice) {
    const movie = movies[index];
    if (!movie) return;
    record(movie.id, choice);
    setCursor(index + 1 >= movies.length ? movies.length : null);
  }

  function undo() {
    const prev = Math.min(index, movies.length) - 1;
    if (prev < 0) return;
    record(movies[prev].id, null);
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
    const r = await onSubmit();
    if (!r.ok) setError(r.message ?? "Couldn't submit. Try again.");
    setSubmitting(false);
  }

  const movie = movies[index];
  const allDone = answered === movies.length && Object.keys(pending).length === 0;
  const nextPoster = movies[index + 1]?.poster;

  return (
    <section className="ballot" aria-label="Your private ballot">
      {/* Preload only the next poster; a slow image never blocks a vote. */}
      {nextPoster && <link rel="preload" as="image" href={nextPoster} />}
      <div className="progress">
        <span>
          <strong>
            {Math.min(index + 1, movies.length)} of {movies.length}
          </strong>
        </span>
        <span>Your votes are hidden</span>
      </div>
      <div className="bar" aria-hidden="true">
        <i style={{ width: `${(answered / movies.length) * 100}%` }} />
      </div>
      {failedCount > 0 && (
        <div className="notice" role="alert">
          <span className="error">
            {failedCount} vote{failedCount === 1 ? "" : "s"} didn&apos;t save.
          </span>
          <button className="btn small" onClick={retryAll}>
            Retry
          </button>
        </div>
      )}
      {movie ? (
        <>
          <article className="film" key={movie.id} aria-label={movie.title}>
            <Poster title={movie.title} src={movie.poster} year={movie.year} />
            <div>
              <h2>{movie.title}</h2>
              <p className="meta">
                {[
                  movie.year,
                  movie.language
                    ? (LANGUAGES[movie.language as keyof typeof LANGUAGES] ?? movie.language)
                    : null,
                  movie.runtime ? `${movie.runtime} min` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="tags">
              {movie.tags.slice(0, 2).map((t) => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
            <p className="blurb">{movie.blurb}</p>
          </article>
          <div className="votes">
            {index === 0 && (
              <p className="explain">
                No means you won&apos;t watch it. Happy to rewatch? Pick Fine or Want.
              </p>
            )}
            <div className="vote3" role="group" aria-label={`Your vote for ${movie.title}`}>
              <button className="vote no" onClick={() => choose("no")}>
                {LABELS.no}
              </button>
              <button className="vote fine" onClick={() => choose("fine")}>
                {LABELS.fine}
              </button>
              <button className="vote want" onClick={() => choose("want")}>
                {LABELS.want}
              </button>
            </div>
            <div className="vote-sub">
              <button className="btn link" onClick={undo} disabled={index === 0}>
                Undo
              </button>
              <button className="btn small ghost" onClick={() => choose("seen")}>
                {LABELS.seen}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="votes">
          <div className="notice">
            <h2>That&apos;s all {movies.length}.</h2>
            <p className="meta">Change your mind? Use Undo. Once you finish, your votes are locked.</p>
          </div>
          <button className="btn primary" onClick={finish} disabled={!allDone || submitting}>
            {submitting ? "Sending…" : sendingCount > 0 ? "Saving…" : "Finish voting"}
          </button>
          <button className="btn link" onClick={undo}>
            Undo
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Poster when we have one; an intentional text card when we don't or it fails to load. */
function Poster({ title, src, year }: { title: string; src: string | null; year: number | null }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="poster" src={src} alt="" onError={() => setFailed(true)} decoding="async" />;
  }
  return (
    <div className="textcard" aria-hidden="true">
      <span className="label">{year ?? "Film"}</span>
      <span className="big">{title}</span>
    </div>
  );
}

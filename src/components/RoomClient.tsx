"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { RoomSnapshot } from "@/lib/types";
import { describeResult } from "@/lib/describe";
import { useRoom } from "./useRoom";
import Ballot from "./Ballot";

const PHASE_ANNOUNCE: Record<RoomSnapshot["phase"], string> = {
  lobby: "Waiting for everyone to join.",
  voting: "Voting has started.",
  reveal: "Results are in.",
  recovery: "No film worked for everyone.",
  decided: "The film is confirmed.",
  expired: "This room closed.",
  closed: "This room closed.",
};

export default function RoomClient({ invite }: { invite: string }) {
  const { snap, loadError, offline, act } = useRoom(invite);
  const [announce, setAnnounce] = useState("");
  const lastPhase = useRef<string | null>(null);

  useEffect(() => {
    if (snap && snap.phase !== lastPhase.current) {
      if (lastPhase.current !== null) setAnnounce(PHASE_ANNOUNCE[snap.phase]);
      lastPhase.current = snap.phase;
    }
  }, [snap]);

  if (loadError?.status === 404) {
    return (
      <main>
        <h1>This link doesn&apos;t work</h1>
        <p>Check you copied the whole link, or start your own movie night.</p>
        <Link href="/">Start a movie night</Link>
      </main>
    );
  }
  if (!snap) return <main aria-busy="true">Loading room…</main>;

  return (
    <main>
      <div aria-live="polite" className="sr-only" style={{ position: "absolute", left: -9999 }}>
        {announce}
      </div>
      <p className="muted">Flicksy {snap.demo && <span className="demo">DEMO · fictional films</span>}</p>
      {offline && (
        <p className="error" role="status">
          Reconnecting…
        </p>
      )}
      <Phase snap={snap} invite={invite} act={act} />
    </main>
  );
}

type Act = ReturnType<typeof useRoom>["act"];

function Phase({ snap, invite, act }: { snap: RoomSnapshot; invite: string; act: Act }) {
  if (snap.phase === "expired" || snap.phase === "closed") {
    return (
      <>
        <h1>This room closed. Start another?</h1>
        <Link href="/">Start a movie night</Link>
      </>
    );
  }
  if (snap.removedNotice) {
    return (
      <>
        <h1>The group carried on without you</h1>
        <p>You were away for a while, so the host continued this round without your votes.</p>
        <Link href="/">Start a movie night</Link>
      </>
    );
  }
  if (!snap.me) return <JoinView snap={snap} act={act} invite={invite} />;

  switch (snap.phase) {
    case "lobby":
      return <Lobby snap={snap} act={act} />;
    case "voting":
      return <Voting snap={snap} act={act} invite={invite} />;
    case "reveal":
      return <Reveal snap={snap} act={act} />;
    case "recovery":
      return <Recovery snap={snap} act={act} />;
    case "decided":
      return <Decided snap={snap} />;
  }
}

function useAction(act: Act) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: string, body?: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await act(action, body);
    if (!r.ok) setError(r.message);
    setBusy(false);
    return r;
  };
  const errorEl = error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
  return { busy, run, errorEl };
}

function JoinView({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const [label, setLabel] = useState("");
  const { busy, run, errorEl } = useAction(act);
  if (snap.joinBlocked === "started") {
    return (
      <>
        <h1>Voting has started</h1>
        <p>Ask your friends for the next room.</p>
        <Link href="/">Start your own movie night</Link>
      </>
    );
  }
  if (snap.joinBlocked === "finished") {
    return (
      <>
        <h1>This room already finished</h1>
        <Link href="/">Start a movie night</Link>
      </>
    );
  }
  if (snap.joinBlocked === "full") {
    return (
      <>
        <h1>This room is full</h1>
        <p>Six people is the limit. Ask the host to start another room.</p>
      </>
    );
  }
  const joinKeyName = `fk_jk_${invite}`;
  const join = () => {
    let key = localStorage.getItem(joinKeyName);
    if (!key) {
      key = crypto.randomUUID();
      localStorage.setItem(joinKeyName, key);
    }
    return run("join", { label, joinKey: key });
  };
  return (
    <>
      <h1>{snap.hostLabel}&apos;s movie night</h1>
      <p>
        Ten quick private votes, no signup. {snap.members.length} of {snap.maxMembers} here.
      </p>
      <label htmlFor="guest-name">Your name (optional)</label>
      <input id="guest-name" value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} />
      <button onClick={join} disabled={busy}>
        {busy ? "Joining…" : "Join"}
      </button>
      {errorEl}
    </>
  );
}

function MemberList({ snap }: { snap: RoomSnapshot }) {
  return (
    <ul>
      {snap.members.map((m) => (
        <li key={m.id}>
          {m.label}
          {m.isHost ? " (host)" : ""}
          {m.isMe ? " · you" : ""}
          {snap.phase === "voting" && ` — ${m.progress === "done" ? "done" : "voting"}`}
          {m.possiblyDisconnected && " · may have disconnected"}
        </li>
      ))}
    </ul>
  );
}

function Lobby({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const [copied, setCopied] = useState(false);
  const isHost = snap.me?.isHost;
  const count = snap.members.length;
  return (
    <>
      <h1>Who&apos;s watching?</h1>
      <p>
        {count} of {snap.maxMembers} joined
      </p>
      <MemberList snap={snap} />
      <div className="card">
        <p>Invite link</p>
        <input readOnly value={snap.inviteUrl} aria-label="Invite link" onFocus={(e) => e.target.select()} />
        <button
          onClick={async () => {
            await navigator.clipboard?.writeText(snap.inviteUrl).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
      {isHost ? (
        <>
          {snap.deckPreview && <p className="muted">{snap.deckPreview.message}</p>}
          <button onClick={() => run("start")} disabled={busy || count < 2}>
            {count < 2 ? "Waiting for at least one friend" : `Start voting with ${count}`}
          </button>
        </>
      ) : (
        <p className="muted">Waiting for {snap.hostLabel} to start.</p>
      )}
      {errorEl}
    </>
  );
}

function Voting({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const round = snap.round!;
  if (!round.inRoster) return <p>This round started without you. Wait for the next one.</p>;
  if (round.mySubmitted) {
    const waiting = snap.members.filter((m) => m.progress !== "done");
    return (
      <>
        <h1>
          {round.submittedCount} of {round.rosterSize} finished
        </h1>
        {waiting.length > 0 && <p>Still voting: {waiting.map((m) => m.label).join(", ")}</p>}
        <MemberList snap={snap} />
      </>
    );
  }
  return (
    <Ballot
      key={round.number}
      invite={invite}
      round={round}
      onSubmit={async () => {
        const r = await act("submit", { round: round.number });
        return r.ok ? { ok: true } : { ok: false, message: r.message };
      }}
    />
  );
}

function Reveal({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const [showMore, setShowMore] = useState(false);
  const result = snap.result!;
  const movies = new Map(snap.round!.movies.map((m) => [m.id, m]));
  const [top, ...rest] = result.ranked;
  const isHost = snap.me?.isHost;
  const confirmButton = (movieId: string) =>
    isHost && (
      <button onClick={() => run("confirm", { round: result.roundNumber, movieId })} disabled={busy}>
        We&apos;re watching this
      </button>
    );
  return (
    <>
      <p className="muted">Tonight&apos;s pick</p>
      <div className="card">
        <h1 style={{ margin: 0 }}>{movies.get(top.movieId)?.title}</h1>
        <p>{describeResult(top)}</p>
        {confirmButton(top.movieId)}
      </div>
      {rest.length > 0 &&
        (showMore ? (
          rest.map((r) => (
            <div className="card" key={r.movieId}>
              <h2 style={{ margin: 0 }}>{movies.get(r.movieId)?.title}</h2>
              <p>{describeResult(r)}</p>
              {confirmButton(r.movieId)}
            </div>
          ))
        ) : (
          <button onClick={() => setShowMore(true)}>
            See {rest.length === 1 ? "one more" : `${rest.length === 2 ? "two" : rest.length} more`}
          </button>
        ))}
      {isHost ? (
        <p>
          <button onClick={() => run("reject")} disabled={busy}>
            None of these
          </button>
        </p>
      ) : (
        <p className="muted">Waiting for the host to confirm.</p>
      )}
      {errorEl}
    </>
  );
}

function Recovery({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const rec = snap.recovery!;
  const isHost = snap.me?.isHost;
  return (
    <>
      <h1>{rec.reason === "no_match" ? "No film worked for everyone" : "Let's find something else"}</h1>
      {rec.reason === "no_match" && (
        <p>
          Of {rec.deckSize} films, {rec.vetoedCount} got at least one No
          {rec.seenCount > 0 ? ` and ${rec.seenCount} had already been seen by someone` : ""}.
        </p>
      )}
      {isHost ? (
        <>
          {rec.freshDeckAvailable && snap.deckPreview && snap.deckPreview.eligibleCount >= 5 ? (
            <button onClick={() => run("start")} disabled={busy}>
              Try {Math.min(10, snap.deckPreview.eligibleCount)} different films
            </button>
          ) : (
            <p>{snap.deckPreview?.message ?? "Try different filters."}</p>
          )}
          <button onClick={() => run("close")} disabled={busy}>
            End the room
          </button>
        </>
      ) : (
        <p className="muted">Waiting for the host to choose what&apos;s next.</p>
      )}
      {errorEl}
    </>
  );
}

function Decided({ snap }: { snap: RoomSnapshot }) {
  const d = snap.decision!;
  const [copied, setCopied] = useState(false);
  return (
    <>
      <p className="muted">You&apos;re watching</p>
      <h1>{d.movie.title}</h1>
      <p>{describeResult(d)}</p>
      {d.watchLink ? (
        <a href={d.watchLink.url} target="_blank" rel="noopener noreferrer">
          Open on {d.watchLink.service}
        </a>
      ) : (
        <button
          onClick={async () => {
            await navigator.clipboard?.writeText(d.movie.title).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy movie title"}
        </button>
      )}
      <p>
        <Link href="/">Start a fresh room</Link>
      </p>
    </>
  );
}

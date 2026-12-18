"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SERVICES, type MemberView, type RoomSettings, type RoomSnapshot } from "@/lib/types";
import { describeResult } from "@/lib/describe";
import { postJson } from "@/lib/client";
import { useRoom } from "./useRoom";
import Ballot from "./Ballot";
import Filters, { summarise } from "./Filters";

const PHASE_ANNOUNCE: Record<RoomSnapshot["phase"], string> = {
  lobby: "Waiting for everyone to join.",
  voting: "Voting has started.",
  reveal: "Results are in.",
  recovery: "No film worked for everyone.",
  decided: "The film is confirmed.",
  expired: "This room closed.",
  closed: "This room closed.",
};

const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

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

  return (
    <main>
      <div className="topbar">
        <Link href="/" className="wordmark" aria-label="Flicksy home">
          flicksy<span>.</span>
        </Link>
        {snap?.demo && <span className="badge">Demo films</span>}
      </div>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
      {offline && (
        <p className="notice" role="status" style={{ marginBottom: 12 }}>
          Reconnecting… your votes are kept on this phone.
        </p>
      )}
      {loadError?.status === 404 ? (
        <Gone
          title="This link doesn't work"
          body="Check you copied the whole link, or start your own movie night."
        />
      ) : !snap ? (
        <p aria-busy="true" className="meta">
          Opening the room…
        </p>
      ) : (
        <>
          <Banners snap={snap} invite={invite} />
          <Phase snap={snap} invite={invite} act={act} />
        </>
      )}
    </main>
  );
}

type Act = ReturnType<typeof useRoom>["act"];

function Gone({ title, body }: { title: string; body?: string }) {
  return (
    <section className="stack" style={{ marginTop: 24 }}>
      <h1>{title}</h1>
      {body && <p className="meta">{body}</p>}
      <Link className="btn primary" href="/" style={{ marginTop: 12 }}>
        Start a movie night
      </Link>
    </section>
  );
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

/** Moves the group along to a new room with the same filters. Votes never carry over. */
function useFreshRoom(invite: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await postJson<{ invite: string }>(`/api/rooms/${invite}/fresh`, {
      joinKey: crypto.randomUUID(),
    });
    if (r.ok) router.push(`/r/${r.data.invite}`);
    else {
      setError(r.message);
      setBusy(false);
    }
  };
  return { go, busy, error };
}

function Banners({ snap, invite }: { snap: RoomSnapshot; invite: string }) {
  const fresh = useFreshRoom(invite);
  if (snap.nextInvite) {
    return (
      <div className="notice lime" role="status" style={{ marginBottom: 16 }}>
        <p>Someone started the next room with the same filters.</p>
        <Link className="btn primary" href={`/r/${snap.nextInvite}`}>
          Join the next room
        </Link>
      </div>
    );
  }
  if (snap.hostAway && !["decided", "expired", "closed"].includes(snap.phase)) {
    return (
      <div className="notice" role="status" style={{ marginBottom: 16 }}>
        <p>
          {snap.hostLabel} seems to have left. They can come back on their own phone, or you can start a fresh
          room with the same filters. Votes don&apos;t carry over.
        </p>
        <button className="btn" onClick={fresh.go} disabled={fresh.busy}>
          Start a fresh room
        </button>
        {fresh.error && <p className="error">{fresh.error}</p>}
      </div>
    );
  }
  return null;
}

function Phase({ snap, invite, act }: { snap: RoomSnapshot; invite: string; act: Act }) {
  if (snap.phase === "expired" || snap.phase === "closed")
    return <Gone title="This room closed. Start another?" />;
  if (snap.removedNotice) {
    return (
      <Gone
        title="The group carried on without you"
        body="You were away for a while, so the host continued this round without your votes."
      />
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
      return <Decided snap={snap} act={act} invite={invite} />;
  }
}

// ---------------------------------------------------------------------------

function JoinView({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const [label, setLabel] = useState("");
  const { busy, run, errorEl } = useAction(act);
  if (snap.joinBlocked === "started")
    return <Gone title="Voting has started" body="Ask your friends for the next room." />;
  if (snap.joinBlocked === "finished") return <Gone title="This room already finished" />;
  if (snap.joinBlocked === "full") {
    return (
      <Gone title="This room is full" body="Six people is the limit. Ask the host to start another room." />
    );
  }
  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const name = `fk_jk_${invite}`;
    let key = localStorage.getItem(name);
    if (!key) {
      key = crypto.randomUUID();
      localStorage.setItem(name, key);
    }
    run("join", { label, joinKey: key });
  };
  return (
    <form className="stack" onSubmit={join}>
      <div className="ticket">
        <span className="label">You&apos;re invited</span>
        <h1 style={{ margin: "8px 0 6px" }}>{snap.hostLabel}&apos;s movie night</h1>
        <p>
          Quick private votes, no signup. {snap.members.length} of {snap.maxMembers} here.
        </p>
      </div>
      <div className="field" style={{ marginTop: 8 }}>
        <label htmlFor="guest-name">Your name (optional)</label>
        <input
          id="guest-name"
          type="text"
          value={label}
          maxLength={20}
          autoComplete="nickname"
          placeholder="So friends know it's you"
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? "Joining…" : "Join"}
      </button>
      {errorEl}
    </form>
  );
}

function Person({ m, children }: { m: MemberView; children?: React.ReactNode }) {
  return (
    <li className="person">
      <span className="avatar" aria-hidden="true">
        {m.label.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <span className="name">
        {m.label}
        {m.isMe && <span className="meta"> (you)</span>}
      </span>
      {m.isHost && <span className="pill">Host</span>}
      {children}
    </li>
  );
}

function SettingsEditor({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const [draft, setDraft] = useState<RoomSettings>(snap.settings);
  const { busy, run, errorEl } = useAction(act);
  const changed = JSON.stringify(draft) !== JSON.stringify(snap.settings);
  return (
    <div>
      <Filters value={draft} onChange={setDraft} servicesAvailable={snap.servicesAvailable} disabled={busy} />
      <div style={{ padding: "0 16px 16px" }} className="stack">
        <button
          className="btn"
          disabled={!changed || busy}
          onClick={() => run("settings", { settings: draft })}
        >
          {busy ? "Saving…" : changed ? "Save filters" : "Filters saved"}
        </button>
        {errorEl}
      </div>
    </div>
  );
}

function Lobby({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const [copied, setCopied] = useState(false);
  const isHost = snap.me?.isHost;
  const count = snap.members.length;
  const deckCount = snap.deckPreview ? Math.min(10, snap.deckPreview.eligibleCount) : 10;
  const votes = deckCount === 10 ? "Ten" : (NUM[deckCount] ?? String(deckCount));
  const shareText = `Help us pick tonight's movie. ${votes.charAt(0).toUpperCase() + votes.slice(1)} quick votes, no signup.`;
  const canStart = isHost && count >= 2 && (snap.deckPreview?.eligibleCount ?? 0) >= 5;
  const token = snap.inviteUrl.split("/r/")[1];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snap.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* the link stays visible to copy by hand */
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Flicksy movie night", text: shareText, url: snap.inviteUrl });
        return;
      } catch {
        return; // cancelled by the user
      }
    }
    await copy();
  };

  return (
    <>
      <section>
        <span className="label">Lobby</span>
        <h1 style={{ marginTop: 6 }}>Who&apos;s watching?</h1>
        <p className="meta" style={{ marginTop: 6 }}>
          {count} of {snap.maxMembers} joined
        </p>
        <ul className="people">
          {snap.members.map((m) => (
            <Person key={m.id} m={m} />
          ))}
        </ul>
      </section>

      <section className="invite" aria-label="Invite friends">
        <button className="btn primary" onClick={share}>
          {copied ? "Link copied. Paste it in your group chat" : "Invite friends"}
        </button>
        <div className="row">
          <input
            type="text"
            readOnly
            value={snap.inviteUrl}
            aria-label="Invite link"
            onFocus={(e) => e.target.select()}
          />
          <button className="btn small" onClick={copy} style={{ flex: "none" }}>
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <div className="qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/qr?invite=${token}`} alt="QR code for the invite link" />
          <p>Friends in the room can scan this with their phone camera.</p>
        </div>
      </section>

      {isHost ? (
        <>
          <details className="panel" style={{ marginTop: 16 }}>
            <summary>
              <span>Filters</span>
              <span className="sum">{summarise(snap.settings)}</span>
            </summary>
            <SettingsEditor snap={snap} act={act} />
          </details>
          <div className="sticky-cta">
            {snap.deckPreview && (
              <p
                className={snap.deckPreview.eligibleCount >= 5 ? "meta" : "error"}
                style={{ textAlign: "center" }}
              >
                {snap.deckPreview.message}
              </p>
            )}
            <button className="btn primary" onClick={() => run("start")} disabled={busy || !canStart}>
              {count < 2
                ? "Waiting for at least one friend"
                : busy
                  ? "Starting…"
                  : `Start voting with ${count}`}
            </button>
            {errorEl}
          </div>
        </>
      ) : (
        <div className="sticky-cta">
          <p className="meta" style={{ textAlign: "center" }}>
            Waiting for {snap.hostLabel} to start. Filters: {summarise(snap.settings)}.
          </p>
          <button
            className="btn link"
            onClick={() => run("leave")}
            disabled={busy}
            style={{ justifySelf: "center" }}
          >
            Leave room
          </button>
          {errorEl}
        </div>
      )}
    </>
  );
}

function Voting({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const round = snap.round!;
  if (!round.inRoster) return <Gone title="This round started without you" body="Wait for the next room." />;
  if (round.mySubmitted) return <Waiting snap={snap} act={act} />;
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

function Waiting({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const round = snap.round!;
  const { busy, run, errorEl } = useAction(act);
  const [confirming, setConfirming] = useState<string | null>(null);
  const isHost = snap.me?.isHost;
  const enoughLeft = round.rosterSize - 1 >= 2;
  const quiet = snap.members.filter((m) => m.progress !== "done" && m.possiblyDisconnected && !m.isMe);
  return (
    <section className="stack">
      <span className="label">Your votes are in</span>
      <p className="big-count">
        {round.submittedCount} of {round.rosterSize} finished
      </p>
      <ul className="people">
        {snap.members.map((m) => (
          <Person key={m.id} m={m}>
            {m.progress === "done" ? (
              <span className="pill done">Done</span>
            ) : m.possiblyDisconnected ? (
              <span className="pill warn">May have disconnected</span>
            ) : (
              <span className="pill">Voting</span>
            )}
          </Person>
        ))}
      </ul>
      {isHost &&
        quiet.map((m) =>
          confirming === m.id ? (
            <div className="notice" key={m.id} role="alertdialog" aria-label={`Continue without ${m.label}?`}>
              <p>
                Continue without {m.label}? Their votes are discarded and they can&apos;t rejoin this round.
              </p>
              <div className="row">
                <button className="btn small" onClick={() => setConfirming(null)}>
                  Wait
                </button>
                <button
                  className="btn small primary"
                  disabled={busy}
                  onClick={async () => {
                    await run("exclude", { memberId: m.id, round: round.number });
                    setConfirming(null);
                  }}
                >
                  Continue without them
                </button>
              </div>
            </div>
          ) : (
            <button className="btn" key={m.id} onClick={() => setConfirming(m.id)} disabled={!enoughLeft}>
              Continue without {m.label}
            </button>
          ),
        )}
      {isHost && quiet.length > 0 && !enoughLeft && (
        <p className="hint">At least two people need to stay in the round.</p>
      )}
      {errorEl}
    </section>
  );
}

function Reveal({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const [showMore, setShowMore] = useState(false);
  const result = snap.result!;
  const movies = new Map(snap.round!.movies.map((m) => [m.id, m]));
  const [top, ...rest] = result.ranked;
  const topMovie = movies.get(top.movieId)!;
  const isHost = snap.me?.isHost;
  const confirm = (movieId: string, primary: boolean) =>
    isHost && (
      <button
        className={`btn ${primary ? "primary" : "small"}`}
        onClick={() => run("confirm", { round: result.roundNumber, movieId })}
        disabled={busy}
      >
        We&apos;re watching this
      </button>
    );
  return (
    <section className="pick">
      <div className="ticket">
        <span className="label">Tonight&apos;s pick</span>
        <h1>{topMovie.title}</h1>
        <p className="reason">{describeResult(top)}</p>
        <p style={{ color: "#5c584f", fontSize: 14, marginTop: 4 }}>
          {[topMovie.year, topMovie.runtime ? `${topMovie.runtime} min` : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      {confirm(top.movieId, true)}
      {!isHost && (
        <p className="meta" style={{ textAlign: "center" }}>
          Waiting for the host to confirm.
        </p>
      )}
      {rest.length > 0 &&
        (showMore ? (
          rest.map((r) => (
            <div className="alt" key={r.movieId}>
              <h3>{movies.get(r.movieId)?.title}</h3>
              <p>{describeResult(r)}</p>
              {confirm(r.movieId, false)}
            </div>
          ))
        ) : (
          <button className="btn ghost" onClick={() => setShowMore(true)}>
            See {rest.length === 1 ? "one more" : `${NUM[rest.length]} more`}
          </button>
        ))}
      {isHost && (
        <button
          className="btn link"
          onClick={() => run("reject")}
          disabled={busy}
          style={{ justifySelf: "center" }}
        >
          None of these
        </button>
      )}
      {errorEl}
    </section>
  );
}

function Recovery({ snap, act }: { snap: RoomSnapshot; act: Act }) {
  const { busy, run, errorEl } = useAction(act);
  const rec = snap.recovery!;
  const isHost = snap.me?.isHost;
  const eligible = snap.deckPreview?.eligibleCount ?? 0;
  const canFresh = rec.freshDeckAvailable && eligible >= 5;
  return (
    <section className="stack">
      <span className="label">{rec.reason === "no_match" ? "No match" : "Back to the list"}</span>
      <h1>{rec.reason === "no_match" ? "No film worked for everyone" : "Let's find something else"}</h1>
      {rec.reason === "no_match" && (
        <p className="meta">
          Of {rec.deckSize} films, {rec.vetoedCount} got at least one No
          {rec.seenCount > 0 ? ` and ${rec.seenCount} had already been seen by someone` : ""}. Nobody can see
          who said what.
        </p>
      )}
      {isHost ? (
        <>
          {canFresh ? (
            <button className="btn primary" onClick={() => run("start")} disabled={busy}>
              Try {NUM[Math.min(10, eligible)]} different films
            </button>
          ) : (
            <p className="notice">
              {rec.freshDeckAvailable
                ? snap.deckPreview?.message
                : "Two decks in a row didn't work. Change a filter or end the room."}
            </p>
          )}
          <details className="panel" open={!canFresh}>
            <summary>
              <span>Change filters</span>
              <span className="sum">{summarise(snap.settings)}</span>
            </summary>
            <SettingsEditor snap={snap} act={act} />
          </details>
          <button
            className="btn link"
            onClick={() => run("close")}
            disabled={busy}
            style={{ justifySelf: "center" }}
          >
            End the room
          </button>
        </>
      ) : (
        <p className="meta">
          Waiting for the host to choose what&apos;s next. Films you already rated won&apos;t come back.
        </p>
      )}
      {errorEl}
    </section>
  );
}

const REASONS: [string, string][] = [
  ["unavailable", "It wasn't available"],
  ["changed_mind", "We changed our minds"],
  ["couldnt_agree", "We couldn't agree"],
  ["other", "Something else"],
];

function Decided({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const d = snap.decision!;
  const [copied, setCopied] = useState(false);
  const { busy, run } = useAction(act);
  const fresh = useFreshRoom(invite);
  const isHost = snap.me?.isHost;
  const copyTitle = async () => {
    try {
      await navigator.clipboard.writeText(d.movie.title);
      setCopied(true);
    } catch {
      /* the title is on screen */
    }
  };
  return (
    <section className="pick">
      <div className="ticket">
        <span className="label">You&apos;re watching</span>
        <h1>{d.movie.title}</h1>
        <p className="reason">{describeResult(d)}</p>
      </div>
      {d.watchLink ? (
        <a
          className="btn primary"
          href={d.watchLink.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => void postJson(`/api/rooms/${invite}/provider`, {})}
        >
          Open on {SERVICES[d.watchLink.service as keyof typeof SERVICES] ?? d.watchLink.service}
        </a>
      ) : (
        <>
          <button className="btn primary" onClick={copyTitle}>
            {copied ? "Copied. Search for it on the big screen" : "Copy movie title"}
          </button>
          <p className="hint" style={{ textAlign: "center", marginTop: 0 }}>
            We haven&apos;t checked where this is streaming.
          </p>
        </>
      )}

      {isHost && (
        <div className="notice follow" style={{ marginTop: 8 }}>
          {d.followup === "yes" ? (
            <p>Enjoy the film. Thanks for telling us.</p>
          ) : d.followup === "no" && d.followupReason ? (
            <p>Thanks. That helps us improve the picks.</p>
          ) : d.followup === "no" ? (
            <>
              <p>What happened? (optional)</p>
              <div className="chips">
                {REASONS.map(([k, label]) => (
                  <button
                    key={k}
                    className="chip"
                    disabled={busy}
                    onClick={() => run("followup", { answer: "no", reason: k })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p>
                {d.followup === "later" ? "Did you start it? Tell us when you know." : "Did you start it?"}
              </p>
              <div className="chips">
                <button className="chip" disabled={busy} onClick={() => run("followup", { answer: "yes" })}>
                  Yes
                </button>
                <button className="chip" disabled={busy} onClick={() => run("followup", { answer: "no" })}>
                  No
                </button>
                <button
                  className="chip"
                  aria-pressed={d.followup === "later"}
                  disabled={busy}
                  onClick={() => run("followup", { answer: "later" })}
                >
                  Later
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <button className="btn ghost" onClick={fresh.go} disabled={fresh.busy} style={{ marginTop: 8 }}>
        Start a fresh room
      </button>
      {fresh.error && <p className="error">{fresh.error}</p>}
    </section>
  );
}

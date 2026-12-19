"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_SETTINGS,
  SERVICES,
  type MemberView,
  type Movie,
  type RankedTitle,
  type RoomSettings,
  type RoomSnapshot,
} from "@/lib/types";
import { describeResult } from "@/lib/describe";
import { buzz, postJson, track } from "@/lib/client";
import { SEAT_NAMES } from "@/lib/labels";
import { useRoom } from "./useRoom";
import Ballot from "./Ballot";
import Filters, { MatchCount, summarise, useDeckCount } from "./Filters";
import { Avatar, Icon, Poster, Thumb, posterUrl, useToast } from "./ui";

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

  // Count an opened invite once per browser session (no identifiers, just the hashed room).
  useEffect(() => {
    if (!snap || snap.me || sessionStorage.getItem(`fk_iv_${invite}`)) return;
    sessionStorage.setItem(`fk_iv_${invite}`, "1");
    track("invite_view", { invite });
  }, [snap, invite]);

  const wide = snap && snap.me && ["lobby", "reveal", "decided"].includes(snap.phase);

  return (
    <main className={wide ? "wide" : ""}>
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
        <p className="notice warn" role="status" style={{ marginBottom: 12 }}>
          Reconnecting… your votes are kept on this phone.
        </p>
      )}
      {loadError?.status === 404 ? (
        <Gone
          title="This link doesn't work"
          body="Check you copied the whole link, or start your own movie night."
        />
      ) : !snap ? (
        <p aria-busy="true" className="status-line" style={{ marginTop: 80 }}>
          <span className="live-dot" /> Opening the room…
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
    <section className="gone screen">
      <h1>{title}</h1>
      {body && <p className="lede">{body}</p>}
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
      <div className="notice warn" role="status" style={{ marginBottom: 16 }}>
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
    return <Gone title="This room closed. Start another?" body="Rooms close two hours after they start." />;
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
      return <Lobby snap={snap} act={act} invite={invite} />;
    case "voting":
      return <Voting snap={snap} act={act} invite={invite} />;
    case "reveal":
      return <Reveal snap={snap} act={act} invite={invite} />;
    case "recovery":
      return <Recovery snap={snap} act={act} invite={invite} />;
    case "decided":
      return <Decided snap={snap} act={act} invite={invite} />;
  }
}

// ---------------------------------------------------------------------------
// Joining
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
  const here = snap.members.length;
  return (
    <form className="screen" onSubmit={join} style={{ gap: 28 }}>
      <div className="screen-head">
        <p className="eyebrow lime">You&apos;re invited</p>
        <h1>{snap.hostLabel}&apos;s movie night</h1>
        <p className="lede">Help pick tonight&apos;s film. Up to 10 quick votes on your phone, no signup.</p>
      </div>
      <div className="row">
        <div className="row" style={{ gap: 0 }} aria-hidden="true">
          {snap.members.map((m, i) => (
            <span
              key={m.id}
              style={{ marginLeft: i ? -10 : 0, borderRadius: "50%", boxShadow: "0 0 0 3px var(--bg)" }}
            >
              <Avatar label={m.label} seat={m.seat} />
            </span>
          ))}
        </div>
        <p className="meta">
          {here} of {snap.maxMembers} here
        </p>
      </div>
      <div className="field">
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
      <div className="stack">
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "Joining…" : "Join"}
        </button>
        <p className="hint center">Your votes stay hidden. Only the group&apos;s pick is shown.</p>
        {errorEl}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------

/** Remembers which members were already on screen, so only real newcomers animate in. */
function useNewMembers(members: MemberView[], onJoin: (m: MemberView) => void) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const cb = useRef(onJoin);
  useEffect(() => {
    cb.current = onJoin;
  });
  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(members.map((m) => m.id));
      return;
    }
    const added = members.filter((m) => !seen.current!.has(m.id));
    if (!added.length) return;
    added.forEach((m) => {
      seen.current!.add(m.id);
      cb.current(m);
    });
    const t1 = setTimeout(() => setFresh(new Set(added.map((m) => m.id))), 0);
    const t2 = setTimeout(() => setFresh(new Set()), 1200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [members]);
  return fresh;
}

function Seats({
  members,
  max,
  fresh,
  status,
}: {
  members: MemberView[];
  max: number;
  fresh?: Set<string>;
  status?: (m: MemberView) => { text: string; tone?: "lime" | "warn"; cls?: string };
}) {
  const empty = Math.max(0, max - members.length);
  return (
    <ul className="seats">
      {members.map((m, i) => {
        const st = status?.(m);
        return (
          <li key={m.id} className={`seat filled ${fresh?.has(m.id) ? "new" : ""} ${st?.cls ?? ""}`}>
            <span className="num">{String(i + 1).padStart(2, "0")}</span>
            <Avatar label={m.label} seat={m.seat} done={m.progress === "done"} />
            <span className="who">
              {m.label}
              {m.isMe && <span className="sr-only"> (you)</span>}
            </span>
            <span className={`tag ${st?.tone ?? (m.isHost ? "lime" : "")}`}>
              {st?.text ?? (m.isMe ? (m.isHost ? "You · host" : "You") : m.isHost ? "Host" : "In")}
            </span>
          </li>
        );
      })}
      {Array.from({ length: empty }, (_, i) => (
        <li key={`e${i}`} className="seat empty" aria-hidden="true">
          <span className="num">{String(members.length + i + 1).padStart(2, "0")}</span>
          <span className="chair" />
          <span className="tag">Free</span>
        </li>
      ))}
    </ul>
  );
}

const isDefaultName = (label: string) => label === "Host" || SEAT_NAMES.includes(label);

function NameEditor({ me, act }: { me: NonNullable<RoomSnapshot["me"]>; act: Act }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const { busy, run, errorEl } = useAction(act);
  if (!editing) {
    return (
      <p className="meta">
        You&apos;re <strong style={{ color: "var(--paper)" }}>{me.label}</strong>.{" "}
        <button className="btn link" onClick={() => setEditing(true)} style={{ minHeight: 32, padding: 0 }}>
          {isDefaultName(me.label) ? "Add your name" : "Change name"}
        </button>
      </p>
    );
  }
  return (
    <form
      className="field"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return setEditing(false);
        const r = await run("rename", { label: value });
        if (r.ok) setEditing(false);
      }}
    >
      <label htmlFor="my-name">Your name</label>
      <div className="name-edit">
        <input
          id="my-name"
          type="text"
          value={value}
          maxLength={20}
          autoFocus
          autoComplete="nickname"
          placeholder="So friends know it's you"
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="btn small" type="submit" disabled={busy}>
          {value.trim() ? "Save" : "Cancel"}
        </button>
      </div>
      {errorEl}
    </form>
  );
}

function PrefsSheet({
  snap,
  act,
  open,
  onClose,
  invite,
  title = "Tonight's deck",
}: {
  invite: string;
  snap: RoomSnapshot;
  act: Act;
  open: boolean;
  onClose: () => void;
  title?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<RoomSettings>(snap.settings);
  const { busy, run, errorEl } = useAction(act);
  const { limit, pending } = useDeckCount(draft);
  // The one-tap suggestion the host tried, so a save can be counted as "suggestion accepted".
  const [tried, setTried] = useState<RoomSettings | null>(null);
  const warned = useRef(false);
  useEffect(() => {
    // Best-effort, once per sheet (the server keeps one flag per room): too few films fit.
    if (limit && !pending && !limit.ready && !warned.current) {
      warned.current = true;
      track("pool_warning", { invite });
    }
  }, [limit, pending, invite]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  const changed = JSON.stringify(draft) !== JSON.stringify(snap.settings);
  const isDefault = JSON.stringify(draft) === JSON.stringify(DEFAULT_SETTINGS);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose}>
      <div className="sheet-head">
        <h2 style={{ fontSize: "var(--t-lg)" }}>{title}</h2>
        <button className="btn link" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <Filters
        value={draft}
        onChange={setDraft}
        servicesAvailable={snap.servicesAvailable}
        disabled={busy}
        eligibleCount={limit && !pending ? limit.eligibleCount : null}
      />
      <div className="sheet-foot">
        <MatchCount
          limit={limit}
          pending={pending}
          onTry={(s) => {
            setDraft(s);
            setTried(s);
          }}
        />
        <div className="btn-row">
          <button
            className="btn ghost"
            onClick={() => setDraft(DEFAULT_SETTINGS)}
            disabled={busy || isDefault}
          >
            Reset
          </button>
          <button
            className="btn paper"
            // Never save a dead end: filters that can't make a deck stay a draft until fixed.
            disabled={busy || (changed && (pending || !limit?.ready))}
            onClick={async () => {
              if (!changed) return onClose();
              const r = await run("settings", { settings: draft });
              if (r.ok && tried && JSON.stringify(tried) === JSON.stringify(draft)) {
                track("suggestion", { invite });
              }
              if (r.ok) onClose();
            }}
          >
            {busy
              ? "Saving…"
              : !changed
                ? "Done"
                : pending
                  ? "Counting…"
                  : limit?.ready
                    ? "Save filters"
                    : "Needs 5 films"}
          </button>
        </div>
        {errorEl}
      </div>
    </dialog>
  );
}

function Lobby({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const { busy, run, errorEl } = useAction(act);
  const [sheet, setSheet] = useState(false);
  const toast = useToast();
  const me = snap.me!;
  const isHost = me.isHost;
  const count = snap.members.length;
  const fresh = useNewMembers(snap.members, (m) => {
    if (!m.isMe) {
      toast.show(`${m.label} joined`);
      buzz(10);
    }
  });
  // Settings can change after a link is sent, so public text never promises an exact count.
  const shareText = "Help us pick tonight's movie. Up to 10 quick votes, no signup.";
  const deckReady = snap.deckPreview?.ready ?? false;
  const canStart = isHost && count >= 2 && deckReady;
  const token = snap.inviteUrl.split("/r/")[1];
  const wa = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${snap.inviteUrl}`)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snap.inviteUrl);
      toast.show("Link copied. Paste it in your group chat");
      track("invite_share", { invite, props: { method: "copy" } });
    } catch {
      /* the link stays visible to copy by hand */
    }
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Flicksy movie night", text: shareText, url: snap.inviteUrl });
        track("invite_share", { invite, props: { method: "share" } });
      } catch {
        /* cancelled */
      }
      return;
    }
    await copy();
  };

  return (
    <div className="lobby screen">
      <div className="main-col">
        <div className="screen-head">
          <p className="eyebrow lime">
            <span className="live-dot" style={{ display: "inline-block", marginRight: 8 }} />
            Lobby is open
          </p>
          <h1>Who&apos;s watching?</h1>
          <p className="meta">
            {count < 2
              ? `Invite one friend to start · up to ${snap.maxMembers} people`
              : `${count} of ${snap.maxMembers} here`}
          </p>
        </div>
        <Seats members={snap.members} max={snap.maxMembers} fresh={fresh} />
        <NameEditor me={me} act={act} key={me.label} />

        <button className="prefs" onClick={() => setSheet(true)} disabled={!isHost} aria-haspopup="dialog">
          <Icon name="sliders" />
          <span className="what">
            <span className="eyebrow">Tonight&apos;s deck</span>
            <span>{summarise(snap.settings)}</span>
          </span>
          {isHost && <span className="edit">Edit</span>}
        </button>
        {isHost && sheet && (
          <PrefsSheet snap={snap} act={act} invite={invite} open={sheet} onClose={() => setSheet(false)} />
        )}
      </div>

      <div className="side">
        <section className="invite-card" aria-label="Invite friends">
          <h2 className="eyebrow">Invite friends</h2>
          <a
            className="btn primary"
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track("invite_share", { invite, props: { method: "whatsapp" } })}
          >
            <Icon name="whatsapp" /> Invite on WhatsApp
          </a>
          <div className="btn-row">
            <button className="btn" onClick={share}>
              <Icon name="share" /> Share
            </button>
            <button className="btn" onClick={copy}>
              <Icon name="copy" /> Copy link
            </button>
          </div>
          <div className="link-box">
            <input
              type="text"
              readOnly
              value={snap.inviteUrl}
              aria-label="Invite link"
              onFocus={(e) => e.target.select()}
            />
          </div>
          <div className="qr-box">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/qr?invite=${token}`} alt="QR code for the invite link" width={232} height={232} />
            <p>
              <strong>Scan to join</strong>
              Friends in the room can point their phone camera here.
            </p>
          </div>
        </section>

        {isHost ? (
          <div className="bottom-cta">
            {snap.deckPreview && !snap.deckPreview.ready ? (
              <>
                <p className="error center">{snap.deckPreview.message}</p>
                <button className="btn" onClick={() => setSheet(true)} aria-haspopup="dialog">
                  <Icon name="sliders" /> Fix tonight&apos;s deck
                </button>
              </>
            ) : count < 2 ? (
              <p className="status-line">
                <span className="live-dot" />
                Waiting for a friend to join
              </p>
            ) : (
              <button className="btn primary" onClick={() => run("start")} disabled={busy || !canStart}>
                {busy ? "Starting…" : `Start with ${count}`}
              </button>
            )}
            {errorEl}
          </div>
        ) : (
          <div className="waiting-host">
            <span className="live-dot" />
            <p>Waiting for {snap.hostLabel} to start.</p>
            <p className="meta">You&apos;ll go straight to the films. Keep this page open.</p>
            <button className="btn link" onClick={() => run("leave")} disabled={busy}>
              Leave room
            </button>
            {errorEl}
          </div>
        )}
      </div>
      {toast.el}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Voting and waiting
// ---------------------------------------------------------------------------

function Voting({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const round = snap.round!;
  if (!round.inRoster) return <Gone title="This round started without you" body="Wait for the next room." />;
  if (round.mySubmitted) return <Waiting snap={snap} act={act} />;
  return (
    <Ballot
      key={round.number}
      invite={invite}
      round={round}
      onSubmit={async (stats) => {
        const r = await act("submit", { round: round.number, stats });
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
  const left = snap.members.filter((m) => m.progress !== "done");
  const names =
    left.length === 1
      ? left[0].label
      : left.length === 2
        ? `${left[0].label} and ${left[1].label}`
        : `${NUM[left.length] ?? left.length} friends`;
  const reel = [...round.movies, ...round.movies];
  return (
    <section className="screen">
      <div className="screen-head">
        <p className="eyebrow lime">Your votes are in</p>
        <p className="big-count">
          {left.length <= 1 ? (
            <>
              Almost <em>there.</em>
            </>
          ) : (
            <>
              You&apos;re <em>done.</em>
            </>
          )}
        </p>
        <p className="lede">Waiting for {names}. The pick appears here the moment they finish.</p>
      </div>
      <div className="reel" aria-hidden="true">
        <div className="reel-track">
          {reel.map((m, i) => (
            <Thumb key={`${m.id}-${i}`} src={m.poster} title={m.title} />
          ))}
        </div>
      </div>
      <div className="stack">
        <div className="spread meta">
          <span>
            {round.submittedCount} of {round.rosterSize} finished
          </span>
          <span className="status-line">
            <span className="live-dot" /> Live
          </span>
        </div>
        <div className="meter" aria-hidden="true">
          <i style={{ width: `${(round.submittedCount / round.rosterSize) * 100}%` }} />
        </div>
      </div>
      <Seats
        members={snap.members}
        max={snap.members.length}
        status={(m) =>
          m.progress === "done"
            ? { text: "Done", tone: "lime", cls: "done" }
            : m.possiblyDisconnected
              ? { text: "May have disconnected", tone: "warn", cls: "quiet" }
              : { text: "Voting", cls: "voting" }
        }
      />
      {isHost &&
        quiet.map((m) =>
          confirming === m.id ? (
            <div
              className="notice warn"
              key={m.id}
              role="alertdialog"
              aria-label={`Continue without ${m.label}?`}
            >
              <p>
                Continue without {m.label}? Their votes are discarded and they can&apos;t rejoin this round.
              </p>
              <div className="btn-row">
                <button className="btn small" onClick={() => setConfirming(null)}>
                  Wait
                </button>
                <button
                  className="btn small paper"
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

// ---------------------------------------------------------------------------
// Reveal
// ---------------------------------------------------------------------------

/** Headline by how keen the group actually is. Never dresses up "everyone's fine" as excitement. */
function headline(t: RankedTitle) {
  if (t.everyoneOpen) return "Everyone is open to this.";
  if (t.fine === 0) return "Everyone's in.";
  if (t.want > t.fine) return "It's a match.";
  return "Tonight's pick.";
}

function Ambient({ poster }: { poster: string | null }) {
  const url = posterUrl(poster, "w185");
  if (!url) return null;
  return (
    <div className="ambient" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" />
    </div>
  );
}

function Tally({ t }: { t: { want: number; fine: number } }) {
  return (
    <p className="tally" aria-hidden="true">
      <span>
        <b>{t.want}</b>want it
      </span>
      <span>
        <b>{t.fine}</b>happy to watch
      </span>
    </p>
  );
}

/** One short dramatic beat the first time this round's result is seen on this phone. */
function useCurtain(key: string) {
  const [show] = useState(() => {
    if (typeof window === "undefined") return false;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  useEffect(() => {
    if (show) buzz([10, 60, 20]);
  }, [show]);
  return show;
}

function Reveal({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const { busy, run, errorEl } = useAction(act);
  const [showMore, setShowMore] = useState(false);
  const result = snap.result!;
  const movies = new Map(snap.round!.movies.map((m) => [m.id, m]));
  const [top, ...rest] = result.ranked;
  const topMovie = movies.get(top.movieId)!;
  const isHost = snap.me?.isHost;
  const curtain = useCurtain(`fk_rev_${invite}_${result.roundNumber}`);
  const beat = { "--beat": curtain ? "1100ms" : "0ms" } as React.CSSProperties;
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
    <section className="reveal" style={beat}>
      <Ambient poster={topMovie.poster} />
      {curtain && (
        <div className="curtain" aria-hidden="true">
          <p>And tonight&apos;s pick is…</p>
        </div>
      )}
      <div className="reveal-hero">
        <div className="reveal-poster">
          <div className="frame">
            <Poster src={topMovie.poster} title={topMovie.title} year={topMovie.year} eager />
          </div>
          <span className="admit">
            <span className="ticket stub">Admit {snap.round!.rosterSize}</span>
          </span>
        </div>
      </div>
      <div className="reveal-hero text">
        <p className="eyebrow lime">Tonight&apos;s pick</p>
        <h1>{headline(top)}</h1>
        <p className="title">{topMovie.title}</p>
        <p className="meta">
          {[topMovie.year, topMovie.runtime ? `${topMovie.runtime} min` : null].filter(Boolean).join(" · ")}
        </p>
        <p className="reason">{describeResult(top)}</p>
        {!top.everyoneOpen && <Tally t={top} />}
        <div className="reveal-actions" style={{ width: "100%", maxWidth: 420 }}>
          {confirm(top.movieId, true)}
          {!isHost && (
            <p className="status-line">
              <span className="live-dot" />
              Waiting for the host to confirm.
            </p>
          )}
          {rest.length > 0 &&
            (showMore ? (
              <div className="alts">
                <p className="eyebrow" style={{ textAlign: "left" }}>
                  Nobody vetoed these either
                </p>
                {rest.map((r) => {
                  const m = movies.get(r.movieId)!;
                  return (
                    <div className="alt" key={r.movieId}>
                      <Thumb src={m.poster} title={m.title} />
                      <div className="body" style={{ textAlign: "left" }}>
                        <h3>{m.title}</h3>
                        <p>{describeResult(r)}</p>
                      </div>
                      {confirm(r.movieId, false)}
                    </div>
                  );
                })}
              </div>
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
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// No match
// ---------------------------------------------------------------------------

function Recovery({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const { busy, run, errorEl } = useAction(act);
  const [sheet, setSheet] = useState(false);
  const rec = snap.recovery!;
  const isHost = snap.me?.isHost;
  const eligible = snap.deckPreview?.eligibleCount ?? 0;
  const canFresh = rec.freshDeckAvailable && (snap.deckPreview?.ready ?? eligible >= 5);
  const noMatch = rec.reason === "no_match";
  const mostlySeen = rec.deckSize > 0 && rec.seenAffected * 2 >= rec.deckSize;
  const films = snap.round?.movies ?? [];
  const n = snap.deckPreview?.playable ?? Math.min(10, eligible);
  return (
    <section className="screen">
      <div className="screen-head">
        <p className="eyebrow">{noMatch ? "No match this time" : "Back to the list"}</p>
        <h1>{noMatch ? (mostlySeen ? "Seen it all?" : "Tough crowd.") : "Let's find something else."}</h1>
        {noMatch ? (
          <p className="lede">
            {mostlySeen
              ? `${rec.seenAffected === rec.deckSize ? `All ${rec.deckSize}` : `${rec.seenAffected} of the ${rec.deckSize}`} films had already been seen by someone. Let's try ones you're less likely to know.`
              : `Every one of the ${rec.deckSize} films got a No${rec.seenCount > 0 ? " or had already been seen by someone" : ""}. That happens, especially in bigger groups.`}{" "}
            Nobody can see who said what.
          </p>
        ) : (
          <p className="lede">The host passed on these. Time for a fresh hand.</p>
        )}
      </div>
      {films.length > 0 && (
        <div className="thumbs" aria-hidden="true" style={{ opacity: 0.4, filter: "grayscale(0.7)" }}>
          {films.map((m) => (
            <Thumb key={m.id} src={m.poster} title={m.title} />
          ))}
        </div>
      )}
      {isHost ? (
        <div className="stack">
          {rec.rescueAvailable ? (
            <button className="btn primary" onClick={() => run("start", { rescue: true })} disabled={busy}>
              Same mood, less obvious picks
            </button>
          ) : canFresh ? (
            <button className="btn primary" onClick={() => run("start")} disabled={busy}>
              Deal {NUM[n] ?? n} new films
            </button>
          ) : (
            <p className="notice">
              {rec.freshDeckAvailable
                ? snap.deckPreview?.message
                : "Two decks in a row didn't work. Change the deck or end the room."}
            </p>
          )}
          {rec.rescueAvailable && (
            <p className="hint center">Five films you&apos;re less likely to have seen.</p>
          )}
          <button className="btn" onClick={() => setSheet(true)} aria-haspopup="dialog">
            <Icon name="sliders" /> {mostlySeen ? "Change the deck first" : "Change the mood or filters"}
          </button>
          <p className="hint center">{summarise(snap.settings)}</p>
          {sheet && (
            <PrefsSheet
              snap={snap}
              act={act}
              invite={invite}
              open={sheet}
              onClose={() => setSheet(false)}
              title="Change the deck"
            />
          )}
          <button
            className="btn link"
            onClick={() => run("close")}
            disabled={busy}
            style={{ justifySelf: "center" }}
          >
            End the room
          </button>
        </div>
      ) : (
        <p className="status-line">
          <span className="live-dot" />
          Waiting for the host to deal again. Films you already rated won&apos;t come back.
        </p>
      )}
      {errorEl}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Decided
// ---------------------------------------------------------------------------

const REASONS: [string, string][] = [
  ["unavailable", "It wasn't available"],
  ["changed_mind", "We changed our minds"],
  ["couldnt_agree", "We couldn't agree"],
  ["other", "Something else"],
];

type Run = ReturnType<typeof useAction>["run"];
type DecisionView = NonNullable<RoomSnapshot["decision"]>;

/** "Did you start it?" Optional, never blocks playback. A corrected answer replaces the previous one. */
function Followup({ d, busy, run }: { d: DecisionView; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const answered = d.followup === "yes" || (d.followup === "no" && !!d.followupReason);
  if (answered && !editing) {
    return (
      <div className="followup" style={{ textAlign: "left" }}>
        <p>
          {d.followup === "yes"
            ? "Enjoy the film. Thanks for telling us."
            : "Thanks. That helps us improve the picks."}
        </p>
        <button className="btn link" disabled={busy} onClick={() => setEditing(true)}>
          Change answer
        </button>
      </div>
    );
  }
  const answer = async (body: Record<string, string>) => {
    const r = await run("followup", body);
    if (r.ok && (body.answer === "yes" || body.reason)) setEditing(false);
  };
  return (
    <div className="followup" style={{ textAlign: "left" }}>
      {d.followup === "no" && !d.followupReason ? (
        <>
          <p>What happened? (optional)</p>
          <div className="chips">
            {REASONS.map(([k, label]) => (
              <button
                key={k}
                className="chip"
                disabled={busy}
                onClick={() => answer({ answer: "no", reason: k })}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>{d.followup === "later" ? "Did you start it? Tell us when you know." : "Did you start it?"}</p>
          <div className="chips">
            <button className="chip" disabled={busy} onClick={() => answer({ answer: "yes" })}>
              Yes
            </button>
            <button className="chip" disabled={busy} onClick={() => answer({ answer: "no" })}>
              No
            </button>
            <button
              className="chip"
              aria-pressed={d.followup === "later"}
              disabled={busy}
              onClick={() => answer({ answer: "later" })}
            >
              Later
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const PRIOR_USE_OPTIONS: [string, string][] = [
  ["first", "First time"],
  ["guest", "A guest with another group"],
  ["same_group", "With this group"],
  ["other", "Other"],
];

/** Optional, self-reported repeat-use question (feature-flagged). Shown after the playback question. */
function PriorUse({ d, busy, run }: { d: DecisionView; busy: boolean; run: Run }) {
  if (d.priorUse !== "unanswered") {
    return <p className="hint">Thanks for answering.</p>;
  }
  return (
    <div className="followup" style={{ textAlign: "left" }}>
      <p>One more, optional: last time you used Flicksy, were you…</p>
      <div className="chips">
        {PRIOR_USE_OPTIONS.map(([k, label]) => (
          <button key={k} className="chip" disabled={busy} onClick={() => run("prior_use", { answer: k })}>
            {label}
          </button>
        ))}
        <button className="chip" disabled={busy} onClick={() => run("prior_use", { answer: "skip" })}>
          Skip
        </button>
      </div>
    </div>
  );
}

function findMovie(snap: RoomSnapshot, id: string): Movie | undefined {
  return snap.round?.movies.find((m) => m.id === id);
}

function Decided({ snap, act, invite }: { snap: RoomSnapshot; act: Act; invite: string }) {
  const d = snap.decision!;
  const { busy, run } = useAction(act);
  const fresh = useFreshRoom(invite);
  const toast = useToast();
  const isHost = snap.me?.isHost;
  const poster = findMovie(snap, d.movie.id)?.poster ?? null;
  const people = snap.members.length;
  const date = new Date(snap.serverNow).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const copyTitle = async () => {
    try {
      await navigator.clipboard.writeText(d.movie.title);
      toast.show("Copied. Search for it on the big screen");
    } catch {
      /* the title is on screen */
    }
  };
  const sharePick = async () => {
    const text = `Movie night sorted: ${d.movie.title}. ${describeResult(d)} We picked it on Flicksy.`;
    const url = `${window.location.origin}/?from=share`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Tonight's pick", text, url });
        track("result_share", { invite, props: { method: "share" } });
      } catch {
        /* cancelled */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.show("Copied. Paste it anywhere");
      track("result_share", { invite, props: { method: "copy" } });
    } catch {
      /* ignore */
    }
  };

  return (
    <section className="reveal">
      <Ambient poster={poster} />
      <div className="reveal-hero">
        <div className="reveal-poster">
          <div className="frame">
            <Poster src={poster} title={d.movie.title} eager />
          </div>
          <span className="admit">
            <span className="ticket stub">Admit {people}</span>
          </span>
        </div>
      </div>
      <div className="reveal-hero text">
        <p className="eyebrow lime">You&apos;re watching</p>
        <h1>{d.movie.title}</h1>
        <p className="reason">{describeResult(d)}</p>
        <div className="reveal-actions" style={{ width: "100%", maxWidth: 420 }}>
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
                <Icon name="copy" /> Copy movie title
              </button>
              <p className="hint center">We haven&apos;t checked where this is streaming.</p>
            </>
          )}

          <div className="ticket result-ticket">
            <Thumb src={poster} title={d.movie.title} />
            <div style={{ textAlign: "left" }}>
              <span className="eyebrow">Tonight&apos;s pick</span>
              <h2>{d.movie.title}</h2>
              <p>{describeResult(d)}</p>
              <div className="stubline">
                <span>Admit {people}</span>
                <span>{date}</span>
                <span>flicksy.</span>
              </div>
            </div>
          </div>
          <button className="btn" onClick={sharePick}>
            <Icon name="share" /> Share tonight&apos;s pick
          </button>

          {isHost && <Followup d={d} busy={busy} run={run} />}
          {isHost && d.priorUse !== null && d.followup !== null && <PriorUse d={d} busy={busy} run={run} />}

          <hr className="perf" />
          {isHost ? (
            <button className="btn ghost" onClick={fresh.go} disabled={fresh.busy}>
              Start a fresh room
            </button>
          ) : (
            <div className="stack">
              <p className="meta center">Liked that? Run the next one with your own crew.</p>
              <Link className="btn paper" href="/?src=next" onClick={() => track("host_cta", { invite })}>
                Host your own movie night
              </Link>
              <button
                className="btn link"
                onClick={fresh.go}
                disabled={fresh.busy}
                style={{ justifySelf: "center" }}
              >
                Start a fresh room
              </button>
            </div>
          )}
          {fresh.error && <p className="error">{fresh.error}</p>}
        </div>
      </div>
      {toast.el}
    </section>
  );
}

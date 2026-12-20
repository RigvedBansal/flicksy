"use client";

import { WatchButtons, notStreamingNote } from "../Watch";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";
import { genreName, metaLine, type PilotFilm, type Playback } from "@/lib/pilot";
import Filters, { summarise, useDeckCount } from "../Filters";
import { Icon, Poster, posterUrl, useToast } from "../ui";

export function PilotTop({ demo, children }: { demo: boolean; children?: ReactNode }) {
  return (
    <div className="topbar pilot-top">
      <Link className="wordmark" href="/" aria-label="Flicksy home">
        flicksy<span>.</span>
      </Link>
      <div className="row">
        {demo && <span className="badge">Demo films</span>}
        {children}
      </div>
    </div>
  );
}

/** A native dialog that opens and closes with `open`, sliding up from the bottom on phones. */
export function Sheet({
  open,
  onClose,
  label,
  children,
  foot,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet" aria-label={label} onClose={onClose}>
      <div className="sheet-head">
        <h2 style={{ fontSize: "var(--t-lg)" }}>{label}</h2>
        <button className="btn link" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {children}
      {foot && <div className="sheet-foot">{foot}</div>}
    </dialog>
  );
}

/** The familiar room filters, for one screen. Optional: nothing waits for it. */
export function SettingsSheet({
  open,
  value,
  servicesAvailable,
  onClose,
  onApply,
}: {
  open: boolean;
  value: RoomSettings;
  servicesAvailable: boolean;
  onClose: () => void;
  onApply: (s: RoomSettings) => void;
}) {
  const [draft, setDraft] = useState<RoomSettings>(value);
  const [wasOpen, setWasOpen] = useState(open);
  // Each opening starts from the settings in use (adjusting state while rendering, not in an effect).
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(value);
  }
  const { limit, pending } = useDeckCount(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(value);
  const count = limit && !pending ? limit.eligibleCount : null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      label="Film settings"
      foot={
        <>
          <p className="match-count" aria-live="polite">
            {count === null ? (
              "Counting films…"
            ) : count === 0 ? (
              "No films fit these settings."
            ) : (
              <>
                <strong>{count.toLocaleString("en-IN")}</strong>{" "}
                <span>{count === 1 ? "film fits." : "films fit."}</span>
              </>
            )}
          </p>
          <div className="btn-row">
            <button
              className="btn ghost"
              onClick={() => setDraft(DEFAULT_SETTINGS)}
              disabled={JSON.stringify(draft) === JSON.stringify(DEFAULT_SETTINGS)}
            >
              Reset
            </button>
            <button
              className="btn paper"
              disabled={changed && (pending || count === 0)}
              onClick={() => (changed ? onApply(draft) : onClose())}
            >
              {changed ? "Use these settings" : "Done"}
            </button>
          </div>
        </>
      }
    >
      <Filters
        value={draft}
        onChange={setDraft}
        servicesAvailable={servicesAvailable}
        eligibleCount={count}
      />
    </Sheet>
  );
}

/** Settings summary as a quiet button: the current request, one tap to change it. */
export function SettingsButton({ value, onClick }: { value: RoomSettings; onClick: () => void }) {
  return (
    <button className="settings-line" onClick={onClick} aria-label={`Film settings: ${summarise(value)}`}>
      <Icon name="sliders" />
      <span>{summarise(value)}</span>
    </button>
  );
}

/** Details for one film. Opening it never chooses or advances anything. */
export function FilmSheet({
  film,
  onClose,
  actions,
}: {
  film: PilotFilm | null;
  onClose: () => void;
  actions?: ReactNode;
}) {
  // Keeps the last film on screen while the sheet closes.
  const [shown, setShown] = useState<PilotFilm | null>(film);
  if (film && film !== shown) setShown(film);
  const f = film ?? shown;
  return (
    <Sheet open={!!film} onClose={onClose} label={f ? f.title : "Film details"} foot={actions}>
      {f && (
        <div className="sheet-body film-detail">
          <div className="fd-art">
            <Poster src={f.poster} title={f.title} year={f.year} size="w342" />
          </div>
          <div className="stack">
            <p className="meta">{metaLine(f)}</p>
            {f.genres.length > 0 && <p className="meta">{f.genres.map(genreName).join(", ")}</p>}
            <p className="reason-line">{f.reason}</p>
            <p className="fd-blurb">{f.blurb}</p>
            {f.watch.length > 0 && (
              <div className="fd-watch">
                <p className="fd-watch-h">Where to watch</p>
                <WatchButtons options={f.watch} />
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

const PLAYBACK: [Playback, string][] = [
  ["yes", "Yes"],
  ["no", "No"],
  ["later", "Later"],
];

/**
 * After "We're watching this": the title, the honest way to find it, and an optional "Did you start
 * it?". A choice is not a report that anyone pressed play; only an answer is.
 */
export function Chosen({
  film,
  heading,
  note,
  playback,
  onPlayback,
  onWatch,
  servicesChecked = false,
  children,
}: {
  film: PilotFilm;
  heading: string;
  note?: ReactNode;
  playback: Playback | null;
  onPlayback: (p: Playback) => void;
  /** A streaming-service button was tapped (counted once per session). */
  onWatch?: () => void;
  /** Fresh streaming data exists, so a film without options isn't on the services we track. */
  servicesChecked?: boolean;
  children?: ReactNode;
}) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(film.title);
      toast.show("Copied. Search for it on the big screen");
    } catch {
      /* the title is on screen */
    }
  };
  const art = posterUrl(film.poster, "w185");
  return (
    <section className="chosen" aria-labelledby="chosen-title">
      {art && (
        <div className="ambient" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={art} alt="" />
        </div>
      )}
      <div className="chosen-art">
        <Poster src={film.poster} title={film.title} year={film.year} eager />
      </div>
      <div className="chosen-copy">
        <p className="chosen-kicker">{heading}</p>
        <h1 id="chosen-title" tabIndex={-1}>
          {film.title}
        </h1>
        <p className="meta">{metaLine(film)}</p>
        {note}
        <div className="stack chosen-actions">
          {film.watch.length > 0 ? (
            <WatchButtons options={film.watch} onOpen={onWatch} />
          ) : (
            <>
              <button className="btn primary" onClick={copy}>
                <Icon name="copy" /> Copy movie title
              </button>
              <p className="hint">{notStreamingNote(servicesChecked)}</p>
            </>
          )}
        </div>
        <div className="followup">
          <p>{playback === "yes" ? "Enjoy the film." : "Did you start it? (optional)"}</p>
          <div className="chips" role="group" aria-label="Did you start it?">
            {PLAYBACK.map(([k, label]) => (
              <button key={k} className="chip" aria-pressed={playback === k} onClick={() => onPlayback(k)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {children}
      </div>
      {toast.el}
    </section>
  );
}

/** Moves keyboard focus to a heading when a screen changes, so the change is announced. */
export function useFocusOnChange(key: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    ref.current?.focus({ preventScroll: true });
  }, [key]);
  return ref;
}

/** TMDB attribution for real films; a clear label for the fictional demo set. */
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

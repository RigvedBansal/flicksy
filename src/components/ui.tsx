"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FAN_STEP_PX, fanCard, settle, settleWheel, wheelTurn } from "@/lib/fan";

/** TMDB serves several widths; ask for the smallest that looks sharp where it's shown. */
export function posterUrl(src: string | null, size: "w185" | "w342" | "w500" = "w500"): string | null {
  if (!src) return null;
  return src.replace(/\/t\/p\/w\d+\//, `/t/p/${size}/`);
}

/** Poster when we have one; an intentional text card when we don't or it fails to load. */
export function Poster({
  src,
  title,
  year,
  size = "w500",
  eager,
  alt = "",
}: {
  src: string | null;
  title: string;
  year?: number | null;
  size?: "w185" | "w342" | "w500";
  eager?: boolean;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = posterUrl(src, size);
  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="poster-img"
        src={url}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div
      className="textcard"
      aria-hidden={alt ? undefined : true}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
    >
      {year ? <span className="eyebrow">{year}</span> : null}
      <span className="big">{title}</span>
    </div>
  );
}

export function Thumb(props: {
  src: string | null;
  title: string;
  year?: number | null;
  className?: string;
}) {
  return (
    <div className={`thumb ${props.className ?? ""}`}>
      <Poster src={props.src} title={props.title} year={props.year} size="w185" />
    </div>
  );
}

export function initial(label: string) {
  const ch = [...label.trim()][0];
  return ch ? ch.toUpperCase() : "?";
}

export function Avatar({ label, seat, done }: { label: string; seat: number; done?: boolean }) {
  return (
    <span className="av" data-seat={((seat - 1) % 6) + 1} aria-hidden="true">
      {initial(label)}
      {done && <span className="tick">✓</span>}
    </span>
  );
}

type IconName =
  "whatsapp" | "share" | "copy" | "check" | "undo" | "sliders" | "close" | "qr" | "arrow" | "eye";

export function Icon({ name, className = "icon" }: { name: IconName; className?: string }) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "whatsapp":
      return (
        <svg {...common}>
          <path d="M20 11.6a8.2 8.2 0 0 1-12.1 7.2L4 20l1.3-3.8A8.2 8.2 0 1 1 20 11.6Z" />
          <path d="M9 8.6c.2-.5.5-.5.8-.5h.5c.2 0 .4 0 .5.4l.7 1.6c.1.2 0 .4-.1.6l-.5.6c-.1.1-.2.3 0 .5.4.7 1.4 1.8 2.6 2.3.2.1.4 0 .5-.1l.6-.7c.2-.2.4-.2.6-.1l1.5.7c.3.1.4.3.3.6-.1.8-.8 1.5-1.7 1.6-1 .1-2.4-.3-4-1.7-1.8-1.6-2.4-3.1-2.5-4 0-.7.2-1.2.2-1.8Z" />
        </svg>
      );
    case "share":
      return (
        <svg {...common}>
          <path d="M12 15V3M7.5 7.5 12 3l4.5 4.5" />
          <path d="M8 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2" />
        </svg>
      );
    case "copy":
      return (
        <svg {...common}>
          <rect x="8" y="8" width="12" height="12" rx="2.5" />
          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      );
    case "undo":
      return (
        <svg {...common}>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      );
    case "sliders":
      return (
        <svg {...common}>
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      );
    case "qr":
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
        </svg>
      );
    case "arrow":
      return (
        <svg {...common}>
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="2.8" />
        </svg>
      );
  }
}

/** A short confirmation that disappears by itself, announced to screen readers. */
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2400);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const el = (
    <div aria-live="polite" className="sr-only-wrap">
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </div>
  );
  return { show, el };
}

type FanFilm = { id: string; title: string; year?: number | null; poster: string | null };

/** Fanned stack of posters: the visual signature of Flicksy. */
export function Fan({
  films,
  height,
  live,
  shift = 0,
  edges,
  onPick,
  children,
}: {
  films: FanFilm[];
  height?: number;
  /** Posters slide between places instead of re-dealing; all load at one size so none reloads. */
  live?: boolean;
  /** In a live fan, how far the posters have turned past their places, in posters (while dragging). */
  shift?: number;
  /** In a live fan, the posters just off each end: invisible until the fan turns towards them. */
  edges?: [FanFilm, FanFilm];
  /** Called with a poster's place from the centre (0 is the centre) when it is clicked or tapped. */
  onPick?: (offset: number) => void;
  children?: React.ReactNode;
}) {
  const n = films.length;
  const mid = (n - 1) / 2;
  const card = (f: FanFilm, offset: number, edge = false) => {
    const c = fanCard(offset, shift, mid);
    const style = {
      "--rot": `${c.rotate}deg`,
      "--delay": `${Math.abs(offset) * 70}ms`,
      zIndex: c.zIndex,
      ...(live ? { opacity: c.opacity } : {}),
    } as React.CSSProperties;
    return (
      <div
        className={`p${offset === 0 ? " hero" : ""}${edge ? " out" : ""}`}
        key={f.id}
        style={style}
        data-film={live ? f.id : undefined}
        onClick={onPick && !edge ? () => onPick(offset) : undefined}
      >
        <Poster
          src={f.poster}
          title={f.title}
          year={f.year}
          size={live || offset === 0 ? "w342" : "w185"}
          eager={live || offset === 0}
        />
      </div>
    );
  };
  return (
    <div
      className={`fan${live ? " live" : ""}`}
      style={height ? ({ "--fan-h": `${height}px` } as React.CSSProperties) : undefined}
      // The live fan is browsed with its buttons and announced by LiveFan; the pictures are decoration.
      aria-hidden={live || undefined}
    >
      {edges ? card(edges[0], -mid - 1, true) : null}
      {films.map((f, i) => card(f, i - mid))}
      {edges ? card(edges[1], mid + 1, true) : null}
      {children}
    </div>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The home page fan: five posters from `pool`, turning by one every 10 seconds while nobody touches
 * it. People can swipe or drag it, scroll it sideways on a trackpad, tap a poster to bring it to the
 * centre (the centre one moves on), or use the buttons and arrow keys. It waits a full 10 seconds
 * after the last touch before turning again, and holds still while hovered, while a keyboard user is
 * in it, in a hidden tab and for reduced motion. Only the posters either side are loaded ahead.
 */
export function LiveFan({
  pool,
  every = 10_000,
  children,
}: {
  pool: FanFilm[];
  every?: number;
  children?: React.ReactNode;
}) {
  const shown = Math.min(5, pool.length);
  const mid = Math.floor((shown - 1) / 2);
  const rotates = pool.length > shown + 1; // enough films that none appears twice
  const [pos, setPos] = useState(0); // in posters; fractional while a finger or trackpad holds it
  const [held, setHeld] = useState(false); // following a finger: no easing
  const [settled, setSettled] = useState(false); // the opening deal has finished
  const [announce, setAnnounce] = useState(false); // name the centre film after a manual flip
  const wrap = useRef<HTMLDivElement>(null);
  const hovering = useRef(false);
  const keyboard = useRef(false);
  const swallowClick = useRef(false);
  const steps = useRef<number[]>([]);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    from: number;
    on: boolean;
    lastX: number;
    lastT: number;
    v: number;
  } | null>(null);

  const at = (i: number) => pool[((i % pool.length) + pool.length) % pool.length];
  const base = Math.round(pos);
  const centre = at(base + mid);

  // Lets new posters slide in instead of replaying the opening deal.
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(true), 1000);
    return () => window.clearTimeout(id);
  }, []);

  // Turns by one after `every` ms without a touch; any movement restarts the wait.
  useEffect(() => {
    if (!rotates || held || reducedMotion()) return;
    let id = 0;
    const tick = () => {
      if (document.hidden || hovering.current || keyboard.current) {
        id = window.setTimeout(tick, every);
        return;
      }
      setAnnounce(false);
      setPos((p) => Math.round(p) + 1);
    };
    id = window.setTimeout(tick, every);
    return () => window.clearTimeout(id);
  }, [rotates, every, pos, held]);

  const flip = (by: number) => {
    for (const id of steps.current) window.clearTimeout(id);
    // One place at a time, so every poster slides in from the edge rather than popping up.
    steps.current = Array.from({ length: Math.abs(by) }, (_, k) =>
      window.setTimeout(() => setPos((p) => Math.round(p) + Math.sign(by)), k * 170),
    );
    setHeld(false);
    setSettled(true);
    setAnnounce(true);
  };

  // Sideways wheel and trackpad scrolling. A native listener, because React's is passive and could
  // not stop the browser from treating a sideways swipe as Back.
  useEffect(() => {
    const el = wrap.current;
    if (!el || !rotates) return;
    let idle = 0;
    let travelled = 0; // in this burst of scrolling
    const onWheel = (e: WheelEvent) => {
      const turn = wheelTurn(e);
      if (!turn) return;
      e.preventDefault();
      travelled += turn;
      setHeld(true);
      setSettled(true);
      setAnnounce(true);
      setPos((p) => p + turn);
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        const burst = travelled;
        travelled = 0;
        setHeld(false);
        setPos((p) => settleWheel(p, burst));
      }, 160);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(idle);
    };
  }, [rotates]);

  useEffect(() => () => steps.current.forEach((id) => window.clearTimeout(id)), []);

  const next = rotates ? at(base + shown + 1) : null;
  useEffect(() => {
    const url = next ? posterUrl(next.poster, "w342") : null;
    if (url) new Image().src = url;
  }, [next]);

  const release = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on || d.id !== e.pointerId) return;
    swallowClick.current = true; // the click a browser may send at the end of a drag
    setHeld(false);
    setPos((p) => settle(p, e.type === "pointercancel" ? 0 : d.v));
  };

  return (
    <div
      ref={wrap}
      className={`live-fan${rotates ? " can-flip" : ""}${held ? " held" : ""}${settled ? " settled" : ""}`}
      role={rotates ? "region" : undefined}
      aria-roledescription={rotates ? "carousel" : undefined}
      aria-label={rotates ? "Popular films" : undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") hovering.current = true;
      }}
      onPointerLeave={() => (hovering.current = false)}
      onFocus={(e) => (keyboard.current = e.target.matches(":focus-visible"))}
      onBlur={() => (keyboard.current = false)}
      onKeyDown={(e) => {
        if (!rotates || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
        e.preventDefault();
        flip(e.key === "ArrowRight" ? 1 : -1);
      }}
      onPointerDown={(e) => {
        swallowClick.current = false;
        if (!rotates || (e.pointerType === "mouse" && e.button !== 0)) return;
        drag.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          from: pos,
          on: false,
          lastX: e.clientX,
          lastT: e.timeStamp,
          v: 0,
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.on) {
          // Mostly vertical: the person is scrolling the page, so let go of the fan, and don't
          // count it as a tap when the mouse comes up.
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
            drag.current = null;
            swallowClick.current = true;
          }
          if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx)) return;
          d.on = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // The pointer already went away; following it without capture is fine.
          }
          for (const id of steps.current) window.clearTimeout(id);
          setHeld(true);
          setSettled(true);
          setAnnounce(true);
        }
        const dt = e.timeStamp - d.lastT;
        if (dt > 0) d.v = (e.clientX - d.lastX) / dt;
        d.lastX = e.clientX;
        d.lastT = e.timeStamp;
        setPos(d.from - dx / FAN_STEP_PX);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <Fan
        live
        films={Array.from({ length: shown }, (_, k) => at(base + k))}
        shift={pos - base}
        edges={rotates ? [at(base - 1), at(base + shown)] : undefined}
        onPick={rotates ? (offset) => flip(offset === 0 ? 1 : offset) : undefined}
      >
        {children}
      </Fan>
      {rotates && (
        <>
          <button type="button" className="fan-nav prev" aria-label="Previous film" onClick={() => flip(-1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button type="button" className="fan-nav next" aria-label="Next film" onClick={() => flip(1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <p className="sr-only" aria-live="polite">
            {announce ? `${centre.title}${centre.year ? `, ${centre.year}` : ""}` : ""}
          </p>
        </>
      )}
    </div>
  );
}

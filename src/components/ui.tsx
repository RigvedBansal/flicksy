"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
  leaving,
  live,
  children,
}: {
  films: FanFilm[];
  height?: number;
  /** In a live fan, the poster that just left on the left, kept for its fade-out. */
  leaving?: FanFilm | null;
  /** Posters slide between places instead of re-dealing; all load at one size so none reloads. */
  live?: boolean;
  children?: React.ReactNode;
}) {
  const n = films.length;
  const mid = (n - 1) / 2;
  const card = (f: FanFilm, offset: number, out = false) => {
    const style = {
      "--rot": `${offset * 9}deg`,
      "--delay": `${Math.abs(offset) * 70}ms`,
      zIndex: out ? 0 : 10 - Math.round(Math.abs(offset) * 2),
    } as React.CSSProperties;
    return (
      <div
        className={`p${offset === 0 ? " hero" : ""}${out ? " out" : ""}`}
        key={f.id}
        style={style}
        data-film={live ? f.id : undefined}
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
    >
      {leaving ? card(leaving, -mid - 1, true) : null}
      {films.map((f, i) => card(f, i - mid))}
      {children}
    </div>
  );
}

/**
 * The home page fan, dealing in a new poster every 10 seconds from `pool` (five on show). Holds
 * still for reduced motion, while hovered and while the tab is hidden. Preloads only the next poster.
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
  const [start, setStart] = useState(0); // counts up; positions wrap round the pool
  const hovering = useRef(false);
  const shown = Math.min(5, pool.length);
  const rotates = pool.length > shown + 1;
  const at = (k: number) => pool[(((start + k) % pool.length) + pool.length) % pool.length];

  useEffect(() => {
    if (!rotates || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      if (!document.hidden && !hovering.current) setStart((s) => s + 1);
    }, every);
    return () => window.clearInterval(id);
  }, [rotates, pool.length, every]);

  const next = rotates ? at(shown) : null;
  useEffect(() => {
    const url = next ? posterUrl(next.poster, "w342") : null;
    if (url) new Image().src = url;
  }, [next]);

  return (
    <div
      className="live-fan"
      onPointerEnter={() => (hovering.current = true)}
      onPointerLeave={() => (hovering.current = false)}
    >
      <Fan
        live
        films={Array.from({ length: shown }, (_, k) => at(k))}
        leaving={rotates && start > 0 ? at(-1) : null}
      >
        {children}
      </Fan>
    </div>
  );
}

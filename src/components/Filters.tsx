"use client";

import { useEffect, useState } from "react";
import {
  ERAS,
  GENRE_LABELS,
  LANGUAGES,
  MOOD_GLYPHS,
  MOODS,
  RUNTIME_OPTIONS,
  SERVICES,
  normalizeSettings,
  type DeckLimit,
  type Era,
  type Genre,
  type Mood,
  type RoomSettings,
  type Service,
} from "@/lib/types";

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const genreName = (g: Genre) => GENRE_LABELS[g] ?? g;
/** Runtime limits are inclusive: a 100-minute film fits "Up to 1 h 40". */
const runtimeName = (m: number) => (m === 150 ? "Up to 2½ h" : m === 120 ? "Up to 2 h" : "Up to 1 h 40");

/** Genres most often ruled out, shown first in "Not tonight". */
const AVOID_FIRST: Genre[] = ["horror", "romance", "musical", "animation", "sports", "family"];

export function summarise(raw: RoomSettings): string {
  const s = normalizeSettings(raw);
  const parts = [
    s.languages.length
      ? s.languages.map((l) => LANGUAGES[l as keyof typeof LANGUAGES] ?? l).join(" or ")
      : "Any language",
    s.maxRuntime ? runtimeName(s.maxRuntime) : "Any length",
  ];
  if (s.avoidGenres.length) parts.push(`No ${s.avoidGenres.map(genreName).join(", ").toLowerCase()}`);
  if (s.genres.length) parts.push(`Only ${s.genres.map(genreName).join(" or ").toLowerCase()}`);
  if (s.eras.length) parts.push(s.eras.map((e) => ERAS[e].label).join(" or "));
  if (s.services.length) parts.push(s.services.map((x) => SERVICES[x]).join(" or "));
  parts.push(s.mood ? MOODS[s.mood] : "Surprise us");
  if (s.skipObvious) parts.push("Fewer obvious picks");
  return parts.join(" · ");
}

/**
 * Live count of films the draft filters allow, from the server's own rule (debounced).
 * `pending` is true while the shown count belongs to older filters, so it is never presented as current.
 */
export function useDeckCount(s: RoomSettings) {
  const key = JSON.stringify(s);
  const [state, setState] = useState<{ key: string; limit: DeckLimit } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/deck-count?s=${encodeURIComponent(key)}`, { signal: ctrl.signal });
        // Only a reply for the filters still on screen may replace the count.
        if (res.ok && !ctrl.signal.aborted) setState({ key, limit: await res.json() });
      } catch {
        /* the count is a convenience; the server checks again on save and start */
      }
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key]);
  const pending = !state || state.key !== key;
  return { limit: pending ? null : state.limit, pending };
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export function MatchCount({
  limit,
  pending = false,
  onTry,
}: {
  limit: DeckLimit | null;
  pending?: boolean;
  /** Preview the suggested smallest change (host can still save or cancel). */
  onTry?: (settings: RoomSettings) => void;
}) {
  if (pending || !limit)
    return (
      <p className="match-count pending" aria-live="polite">
        Counting films…
      </p>
    );
  if (!limit.ready) {
    return (
      <div className="match-count low" aria-live="polite">
        <p>{limit.message}</p>
        {limit.suggestion && onTry && (
          <button
            type="button"
            className="btn small suggest"
            onClick={() => onTry(limit.suggestion!.settings)}
          >
            Try {limit.suggestion.label} · {plural(limit.suggestion.count, "choice", "choices")}
          </button>
        )}
      </div>
    );
  }
  return (
    <p className="match-count" aria-live="polite">
      <strong>{limit.eligibleCount.toLocaleString("en-IN")}</strong>
      <span>
        {limit.eligibleCount === 1 ? "film fits" : "films fit"}.{" "}
        {limit.playable < 10 ? `A round would deal all ${limit.playable}.` : "A round deals ten."}
      </span>
    </p>
  );
}

/**
 * Tonight's deck. Must-haves are hard limits that remove films; the mood is only a nudge.
 * Every control is a plain on/off button with its state in its name: no tap-twice tricks.
 */
export default function Filters({
  value: raw,
  onChange,
  servicesAvailable,
  disabled,
  eligibleCount = null,
}: {
  value: RoomSettings;
  onChange: (s: RoomSettings) => void;
  servicesAvailable: boolean;
  disabled?: boolean;
  /** Films the draft allows, when known, so the familiarity toggle can be honest about room to vary. */
  eligibleCount?: number | null;
}) {
  const value = normalizeSettings(raw);
  const set = (patch: Partial<RoomSettings>) => onChange({ ...value, ...patch });
  const allGenres = Object.keys(GENRE_LABELS) as Genre[];
  const avoidOrder = [...AVOID_FIRST, ...allGenres.filter((g) => !AVOID_FIRST.includes(g))];
  const moreCount = value.genres.length + value.eras.length + value.services.length;

  return (
    <div className="sheet-body">
      <fieldset className="filter-group" disabled={disabled}>
        <legend>
          Tonight&apos;s mood <span className="rule soft">Nudge</span>
        </legend>
        <p className="hint">We lean the deck this way, but still mix it up.</p>
        <div className="moods">
          <button
            type="button"
            className="mood"
            aria-pressed={value.mood === null}
            onClick={() => set({ mood: null })}
          >
            <span className="glyph" aria-hidden="true">
              🎲
            </span>
            Surprise us
          </button>
          {(Object.entries(MOODS) as [Mood, string][]).map(([k, name]) => (
            <button
              type="button"
              key={k}
              className="mood"
              aria-pressed={value.mood === k}
              onClick={() => set({ mood: value.mood === k ? null : k })}
            >
              <span className="glyph" aria-hidden="true">
                {MOOD_GLYPHS[k]}
              </span>
              {name}
            </button>
          ))}
        </div>
        {value.mood === "scare" && value.avoidGenres.includes("horror") && (
          <p className="hint">Heads up: horror is ruled out, so “Scare me” will lean on thrillers.</p>
        )}
        <div className="obvious">
          <button
            type="button"
            className="chip"
            aria-pressed={!!value.skipObvious}
            aria-describedby="obvious-hint"
            onClick={() => set({ skipObvious: !value.skipObvious })}
          >
            Skip the obvious ones
          </button>
          <p className="hint" id="obvious-hint">
            {value.skipObvious && eligibleCount !== null && eligibleCount <= 12
              ? `Only ${eligibleCount} ${eligibleCount === 1 ? "film fits" : "films fit"}, so there's little room to vary.`
              : value.skipObvious
                ? "Fewer of the films most people have already seen. Your other filters stay as they are."
                : "Lean away from the films most people have already seen."}
          </p>
        </div>
      </fieldset>

      <fieldset className="filter-group" disabled={disabled}>
        <legend>
          Language <span className="rule must">Must</span>
        </legend>
        <div className="chips">
          {Object.entries(LANGUAGES).map(([code, name]) => (
            <button
              type="button"
              key={code}
              className="chip"
              aria-pressed={value.languages.includes(code)}
              onClick={() => set({ languages: toggle(value.languages, code) })}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="hint">Original language. Leave both off for a mix.</p>
      </fieldset>

      <fieldset className="filter-group" disabled={disabled}>
        <legend>
          How long? <span className="rule must">Must</span>
        </legend>
        <div className="chips">
          <button
            type="button"
            className="chip"
            aria-pressed={value.maxRuntime === null}
            onClick={() => set({ maxRuntime: null })}
          >
            Any length
          </button>
          {RUNTIME_OPTIONS.map((m) => (
            <button
              type="button"
              key={m}
              className="chip"
              aria-pressed={value.maxRuntime === m}
              onClick={() => set({ maxRuntime: m })}
            >
              {runtimeName(m)}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="filter-group" disabled={disabled}>
        <legend>
          Not tonight <span className="rule must">Must</span>
        </legend>
        <p className="hint">Any film with these genres is left out.</p>
        <div className="chips">
          {avoidOrder.map((g) => {
            const on = value.avoidGenres.includes(g);
            return (
              <button
                type="button"
                key={g}
                className="chip avoid"
                aria-pressed={on}
                aria-label={`No ${genreName(g).toLowerCase()}`}
                onClick={() =>
                  set({
                    avoidGenres: toggle(value.avoidGenres, g),
                    genres: value.genres.filter((x) => x !== g),
                  })
                }
              >
                {on && <span aria-hidden="true">✕</span>}
                {genreName(g)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <details className="more" open={moreCount > 0}>
        <summary>More options{moreCount > 0 ? ` (${moreCount} on)` : ""}</summary>
        <div>
          <fieldset className="filter-group" disabled={disabled}>
            <legend>
              Only these genres <span className="rule must">Must</span>
            </legend>
            <p className="hint">A film needs at least one of them.</p>
            <div className="chips">
              {allGenres
                .filter((g) => !value.avoidGenres.includes(g))
                .map((g) => (
                  <button
                    type="button"
                    key={g}
                    className="chip"
                    aria-pressed={value.genres.includes(g)}
                    onClick={() => set({ genres: toggle(value.genres, g) })}
                  >
                    {genreName(g)}
                  </button>
                ))}
            </div>
          </fieldset>

          <fieldset className="filter-group" disabled={disabled}>
            <legend>
              Released <span className="rule must">Must</span>
            </legend>
            <div className="chips">
              {(Object.keys(ERAS) as Era[]).map((e) => (
                <button
                  type="button"
                  key={e}
                  className="chip"
                  aria-pressed={value.eras.includes(e)}
                  onClick={() => set({ eras: toggle(value.eras, e) })}
                >
                  {ERAS[e].label}
                </button>
              ))}
            </div>
          </fieldset>

          {servicesAvailable && (
            <fieldset className="filter-group" disabled={disabled}>
              <legend>
                On the big screen <span className="rule must">Must</span>
              </legend>
              <div className="chips">
                {(Object.entries(SERVICES) as [Service, string][]).map(([k, name]) => (
                  <button
                    type="button"
                    key={k}
                    className="chip"
                    aria-pressed={value.services.includes(k)}
                    onClick={() => set({ services: toggle(value.services, k) })}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <p className="hint">
                Only films we checked on a subscription this week. We never ask for logins.
              </p>
            </fieldset>
          )}
        </div>
      </details>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import {
  ERAS,
  GENRE_LABELS,
  LANGUAGES,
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

export function summarise(raw: RoomSettings): string {
  const s = normalizeSettings(raw);
  const parts = [
    s.languages.length
      ? s.languages.map((l) => LANGUAGES[l as keyof typeof LANGUAGES] ?? l).join(" or ")
      : "Any language",
    s.maxRuntime ? `Up to ${s.maxRuntime} min` : "Any length",
  ];
  if (s.mood) parts.push(MOODS[s.mood]);
  if (s.genres.length) parts.push(s.genres.map(genreName).join(" or "));
  if (s.avoidGenres.length) parts.push(`No ${s.avoidGenres.map(genreName).join(", ").toLowerCase()}`);
  if (s.eras.length) parts.push(s.eras.map((e) => ERAS[e].label).join(" or "));
  if (s.services.length) parts.push(s.services.map((x) => SERVICES[x]).join(" or "));
  return parts.join(" · ");
}

/** Optional filters. Language, runtime and services are hard limits; mood is a soft preference. */
/** Live count of films the draft filters allow (debounced). */
function useDeckCount(s: RoomSettings) {
  const [limit, setLimit] = useState<DeckLimit | null>(null);
  const key = JSON.stringify(s);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/deck-count?s=${encodeURIComponent(key)}`, { signal: ctrl.signal });
        if (res.ok) setLimit(await res.json());
      } catch {
        /* the count is a convenience; the server checks again on start */
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key]);
  return limit;
}

export default function Filters({
  value: raw,
  onChange,
  servicesAvailable,
  disabled,
}: {
  value: RoomSettings;
  onChange: (s: RoomSettings) => void;
  servicesAvailable: boolean;
  disabled?: boolean;
}) {
  const value = normalizeSettings(raw);
  const set = (patch: Partial<RoomSettings>) => onChange({ ...value, ...patch });
  const limit = useDeckCount(value);
  const genres = Object.keys(GENRE_LABELS) as Genre[];
  return (
    <div className="filters">
      <p className={`count ${limit && limit.eligibleCount < 5 ? "error" : ""}`} aria-live="polite">
        {limit ? (limit.eligibleCount >= 5 ? `${limit.eligibleCount} films match` : limit.message) : "\u00a0"}
      </p>
      <fieldset disabled={disabled}>
        <legend>Original language</legend>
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
        <p className="hint">Pick none for any. Dubbed versions don&apos;t count.</p>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Longest we&apos;ll watch</legend>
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
              {m === 150 ? "2½ h" : m === 120 ? "2 h" : `${m} min`}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Mood (a nudge, not a rule)</legend>
        <div className="chips">
          {(Object.entries(MOODS) as [Mood, string][]).map(([k, name]) => (
            <button
              type="button"
              key={k}
              className="chip"
              aria-pressed={value.mood === k}
              onClick={() => set({ mood: value.mood === k ? null : k })}
            >
              {name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Genres</legend>
        <p className="hint" style={{ marginTop: 0, marginBottom: 10 }}>
          Tap once for <strong>only these</strong>, twice to <strong>rule out</strong>, again to clear.
        </p>
        <div className="chips">
          {genres.map((g) => {
            const state = value.genres.includes(g) ? "in" : value.avoidGenres.includes(g) ? "out" : "any";
            const next = () => {
              const genresNext = value.genres.filter((x) => x !== g);
              const avoidNext = value.avoidGenres.filter((x) => x !== g);
              if (state === "any") genresNext.push(g);
              if (state === "in") avoidNext.push(g);
              set({ genres: genresNext, avoidGenres: avoidNext });
            };
            return (
              <button
                type="button"
                key={g}
                className={`chip ${state === "out" ? "ruled-out" : ""}`}
                aria-pressed={state === "in"}
                aria-label={
                  state === "in"
                    ? `${genreName(g)}: included. Tap to rule out.`
                    : state === "out"
                      ? `${genreName(g)}: ruled out. Tap to clear.`
                      : `${genreName(g)}. Tap to include.`
                }
                onClick={next}
              >
                {genreName(g)}
              </button>
            );
          })}
        </div>
        <p className="hint">
          Included genres are alternatives: a film needs one of them. A ruled-out genre removes every film
          that has it, even partly.
        </p>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend>Released</legend>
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

      <fieldset disabled={disabled}>
        <legend>Services on the big screen</legend>
        {servicesAvailable ? (
          <>
            <div className="chips">
              <button
                type="button"
                className="chip"
                aria-pressed={value.services.length === 0}
                onClick={() => set({ services: [] })}
              >
                Any service
              </button>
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
              Only films we checked on a subscription in the last week. Rentals don&apos;t count. We never ask
              for logins.
            </p>
          </>
        ) : (
          <p className="hint">We don&apos;t have up-to-date streaming info yet, so every film is included.</p>
        )}
      </fieldset>
    </div>
  );
}

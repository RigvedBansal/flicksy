"use client";

import {
  LANGUAGES,
  MOODS,
  RUNTIME_OPTIONS,
  SERVICES,
  type Mood,
  type RoomSettings,
  type Service,
} from "@/lib/types";

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function summarise(s: RoomSettings): string {
  const parts = [
    s.languages.length
      ? s.languages.map((l) => LANGUAGES[l as keyof typeof LANGUAGES] ?? l).join(" or ")
      : "Any language",
    s.maxRuntime ? `Up to ${s.maxRuntime} min` : "Any length",
  ];
  if (s.mood) parts.push(MOODS[s.mood]);
  if (s.services.length) parts.push(s.services.map((x) => SERVICES[x]).join(" or "));
  return parts.join(" · ");
}

/** Optional filters. Language, runtime and services are hard limits; mood is a soft preference. */
export default function Filters({
  value,
  onChange,
  servicesAvailable,
  disabled,
}: {
  value: RoomSettings;
  onChange: (s: RoomSettings) => void;
  servicesAvailable: boolean;
  disabled?: boolean;
}) {
  const set = (patch: Partial<RoomSettings>) => onChange({ ...value, ...patch });
  return (
    <div className="filters">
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

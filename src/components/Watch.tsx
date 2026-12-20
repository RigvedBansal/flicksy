"use client";

import { checkedLabel, streamingLine, type WatchOption } from "@/lib/watch";

/**
 * Where to watch a chosen film (D-025): one button per subscription service that has it, the first one
 * prominent, then any rentals as plain links, with the JustWatch credit TMDB requires. Renders nothing
 * when no fresh data exists, so callers keep their "Copy movie title" fallback.
 */
export function WatchButtons({
  options,
  onOpen,
}: {
  options: WatchOption[];
  onOpen?: (o: WatchOption) => void;
}) {
  if (!options.length) return null;
  const subs = options.filter((o) => o.kind === "subscription");
  const rents = options.filter((o) => o.kind === "rent");
  const checked = checkedLabel(options);
  const demo = options.every((o) => o.checkedAt === "demo");
  return (
    <div className="watch">
      {subs.length > 0 && (
        <div className={`watch-subs n${Math.min(subs.length, 3)}`}>
          {subs.map((o, i) => (
            <a
              key={o.service}
              className={`btn ${i === 0 ? "primary" : "paper"}`}
              href={o.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpen?.(o)}
            >
              {i === 0 ? `Open ${o.name}` : o.name}
            </a>
          ))}
        </div>
      )}
      {rents.length > 0 && (
        <p className="watch-rent">
          {subs.length ? "Or rent on " : "Not on a subscription. Rent on "}
          {rents.map((o, i) => (
            <span key={o.service}>
              {i > 0 && (i === rents.length - 1 ? " or " : ", ")}
              <a href={o.url} target="_blank" rel="noopener noreferrer" onClick={() => onOpen?.(o)}>
                {o.name}
              </a>
            </span>
          ))}
          .
        </p>
      )}
      {demo ? (
        <p className="watch-credit">Demo films are fictional, so these searches find nothing.</p>
      ) : (
        <p className="watch-credit">
          Opens a search on the service. Streaming info from{" "}
          <a href="https://www.justwatch.com/in" target="_blank" rel="noopener noreferrer">
            JustWatch
          </a>
          {checked ? `, ${checked}` : ""}.
        </p>
      )}
    </div>
  );
}

/** Under "Copy movie title" when a chosen film has no options. */
export function notStreamingNote(servicesChecked: boolean): string {
  return servicesChecked
    ? "Not on Netflix, Prime Video, JioHotstar, SonyLIV or ZEE5 this week, as far as we know."
    : "We haven't checked where this is streaming.";
}

/** A quiet "On Netflix · Prime Video" line for a card. Nothing when no fresh subscription is known. */
export function StreamingLine({ options, className = "" }: { options: WatchOption[]; className?: string }) {
  const line = streamingLine(options);
  if (!line) return null;
  return <p className={`streams ${className}`}>On {line}</p>;
}

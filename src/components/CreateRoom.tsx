"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS } from "@/lib/types";
import { postJson, track } from "@/lib/client";
import { Icon } from "./ui";

const SOURCES = ["ig", "warm", "partner", "next"];
const SRC_KEY = "fk_src";

/**
 * The allowlisted homepage tag (?src=ig|warm|partner|next) of this visit, carried only to a room
 * started in this tab. Kept in sessionStorage so it survives moving around the home page, and
 * dropped when the tab closes. Never sent anywhere except with an intentional room creation.
 */
function visitSource(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("src");
    if (q && SOURCES.includes(q)) {
      sessionStorage.setItem(SRC_KEY, q);
      return q;
    }
    const kept = sessionStorage.getItem(SRC_KEY);
    return kept && SOURCES.includes(kept) ? kept : "direct";
  } catch {
    return "direct";
  }
}

// One count per page load, even if React mounts this twice or there are two buttons on the page.
let viewCounted = false;

/**
 * One tap creates a room with defaults. Name and filters live in the lobby, where they can be changed
 * while friends are joining, instead of standing between a visitor and the first tap.
 */
export default function CreateRoom({
  label = "Start a movie night",
  sub,
}: {
  label?: string;
  /** Pilot homepage only (D-024): a quieter, two-line button with a short explanation. */
  sub?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Best effort: once per visible page load. A refresh counts again; prefetching never runs this.
    const count = () => {
      if (viewCounted || document.visibilityState !== "visible") return;
      viewCounted = true;
      track("home_view", { props: { src: visitSource() } });
    };
    count();
    document.addEventListener("visibilitychange", count);
    return () => document.removeEventListener("visibilitychange", count);
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    const source = visitSource();
    track("start_tap", { props: { src: source } });
    const r = await postJson<{ invite: string }>("/api/rooms", {
      label: "",
      settings: DEFAULT_SETTINGS,
      joinKey: crypto.randomUUID(),
      source,
    });
    if (r.ok) router.push(`/r/${r.data.invite}`);
    else {
      setError(r.message);
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {sub ? (
        <button className="btn ghost mode-btn" type="button" onClick={create} disabled={busy}>
          <span className="mode-name">{busy ? "Setting up your room…" : label}</span>
          <span className="mode-sub">{sub}</span>
        </button>
      ) : (
        <button className="btn primary" type="button" onClick={create} disabled={busy}>
          {busy ? "Setting up your room…" : label}
          {!busy && <Icon name="arrow" />}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

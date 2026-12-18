"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS } from "@/lib/types";
import { postJson, track } from "@/lib/client";
import { Icon } from "./ui";

/** Where this visit came from, for guest-to-host measurement. Read from ?from=, nothing else. */
function origin(): "guest" | "share" | "direct" {
  const f = new URLSearchParams(window.location.search).get("from");
  return f === "guest" || f === "share" ? f : "direct";
}

/**
 * One tap creates a room with defaults. Name and filters live in the lobby, where they can be changed
 * while friends are joining, instead of standing between a visitor and the first tap.
 */
export default function CreateRoom({ label = "Start a movie night" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem("fk_hv")) return;
    sessionStorage.setItem("fk_hv", "1");
    track("home_view", { props: { from: origin() } });
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    const from = origin();
    const r = await postJson<{ invite: string }>("/api/rooms", {
      label: "",
      settings: DEFAULT_SETTINGS,
      joinKey: crypto.randomUUID(),
      from: from === "direct" ? undefined : from,
    });
    if (r.ok) router.push(`/r/${r.data.invite}`);
    else {
      setError(r.message);
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <button className="btn primary" type="button" onClick={create} disabled={busy}>
        {busy ? "Setting up your room…" : label}
        {!busy && <Icon name="arrow" />}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

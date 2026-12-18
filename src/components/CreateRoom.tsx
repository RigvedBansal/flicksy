"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEFAULT_SETTINGS } from "@/lib/types";
import { postJson } from "@/lib/client";

export default function CreateRoom() {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const r = await postJson<{ invite: string }>("/api/rooms", {
      label,
      settings: DEFAULT_SETTINGS,
      joinKey: crypto.randomUUID(),
    });
    if (r.ok) router.push(`/r/${r.data.invite}`);
    else {
      setError(r.message);
      setBusy(false);
    }
  }

  return (
    <div>
      <label htmlFor="host-name">Your name (optional)</label>
      <input id="host-name" value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} />
      <button onClick={create} disabled={busy}>
        {busy ? "Starting…" : "Start a movie night"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEFAULT_SETTINGS, type RoomSettings } from "@/lib/types";
import { postJson } from "@/lib/client";
import Filters, { summarise } from "./Filters";

export default function CreateRoom({ servicesAvailable }: { servicesAvailable: boolean }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [settings, setSettings] = useState<RoomSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await postJson<{ invite: string }>("/api/rooms", {
      label,
      settings,
      joinKey: crypto.randomUUID(),
    });
    if (r.ok) router.push(`/r/${r.data.invite}`);
    else {
      setError(r.message);
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={create}>
      <div className="field">
        <label htmlFor="host-name">Your name (optional)</label>
        <input
          id="host-name"
          type="text"
          value={label}
          maxLength={20}
          autoComplete="nickname"
          placeholder="So friends know it's you"
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <details className="panel">
        <summary>
          <span>Filters</span>
          <span className="sum">{summarise(settings)}</span>
        </summary>
        <Filters value={settings} onChange={setSettings} servicesAvailable={servicesAvailable} />
      </details>
      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? "Starting…" : "Start a movie night"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

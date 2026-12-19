"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";

/** Owner sign-in. The passphrase goes in a JSON body, never a URL; the browser may save it. */
export default function LoginForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const passphrase = String(new FormData(e.currentTarget).get("passphrase") ?? "");
        setBusy(true);
        setError(null);
        const r = await postJson("/api/admin/session", { passphrase });
        if (r.ok) router.replace("/admin/analytics");
        else {
          setError(r.message);
          setBusy(false);
        }
      }}
    >
      <input type="text" name="username" autoComplete="username" value="flicksy-owner" readOnly hidden />
      <div className="field">
        <label htmlFor="passphrase">Owner passphrase</label>
        <input
          id="passphrase"
          name="passphrase"
          type="password"
          autoComplete="current-password"
          required
          disabled={busy}
        />
      </div>
      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? "Checking…" : "Open dashboard"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

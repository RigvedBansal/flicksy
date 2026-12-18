"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomSnapshot } from "@/lib/types";
import { postJson, type Result } from "@/lib/client";

const POLL_MS = 2000;
const MAX_BACKOFF_MS = 30000;
const FINAL: RoomSnapshot["phase"][] = ["decided", "expired", "closed"];

export type LoadError = { status: number; code: string; message: string } | null;

/**
 * Keeps a compact room snapshot fresh: polls every ~2 s while the tab is visible and the
 * room is active, refreshes on foregrounding, backs off on failures and stops once final.
 */
export function useRoom(invite: string) {
  const [snap, setSnap] = useState<RoomSnapshot | null>(null);
  const [loadError, setLoadError] = useState<LoadError>(null);
  const [offline, setOffline] = useState(false);
  const failures = useRef(0);
  const latest = useRef<{ rev: number; at: number }>({ rev: -1, at: 0 });
  const snapRef = useRef<RoomSnapshot | null>(null);
  const reschedule = useRef<() => void>(() => {});

  const accept = useCallback((s: RoomSnapshot) => {
    // Ignore an older response that arrives after a newer one.
    if (s.revision < latest.current.rev) return;
    if (s.revision === latest.current.rev && s.serverNow < latest.current.at) return;
    latest.current = { rev: s.revision, at: s.serverNow };
    snapRef.current = s;
    setSnap(s);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/rooms/${invite}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 404)
          setLoadError({ status: 404, code: "not_found", message: data?.message ?? "" });
        throw new Error(String(res.status));
      }
      failures.current = 0;
      setOffline(false);
      accept(data as RoomSnapshot);
    } catch {
      failures.current++;
      if (failures.current >= 2) setOffline(true);
    }
  }, [invite, accept]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const clear = () => timer && clearTimeout(timer);
    const tick = async () => {
      await refresh();
      if (!stopped) plan();
    };
    const plan = () => {
      clear();
      const s = snapRef.current;
      if (s && FINAL.includes(s.phase)) return;
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(tick, Math.min(POLL_MS * 2 ** failures.current, MAX_BACKOFF_MS));
    };
    const now = () => {
      clear();
      timer = setTimeout(tick, 0);
    };
    reschedule.current = plan;
    now();
    const onVis = () => (document.visibilityState === "visible" ? now() : clear());
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", now);
    return () => {
      stopped = true;
      clear();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", now);
    };
  }, [refresh]);

  /** Runs a room action, applies the returned snapshot (also after conflicts) and resumes polling. */
  const act = useCallback(
    async (
      action: string,
      body: Record<string, unknown> = {},
    ): Promise<Result<{ snapshot: RoomSnapshot }>> => {
      const r = await postJson<{ snapshot: RoomSnapshot }>(`/api/rooms/${invite}/${action}`, body);
      const s = r.ok ? r.data.snapshot : (r.data?.snapshot as RoomSnapshot | undefined);
      if (s) accept(s);
      else if (!r.ok) await refresh();
      reschedule.current();
      return r;
    },
    [invite, accept, refresh],
  );

  return { snap, loadError, offline, act };
}

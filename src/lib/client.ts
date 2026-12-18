// Small browser-side helpers.
export type Result<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string; data: Record<string, unknown> | null };

export async function postJson<T>(url: string, body: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    return {
      ok: false,
      status: res.status,
      code: data?.error ?? "error",
      message: data?.message ?? "Something went wrong. Try again.",
      data,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "offline",
      message: "Can't reach Flicksy. Check your connection.",
      data: null,
    };
  }
}

/** Fire-and-forget measurement signal. Never blocks or breaks the page. */
export function track(type: string, extra: { props?: Record<string, string>; invite?: string } = {}) {
  try {
    void fetch("/api/m", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, ...extra }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Short vibration on phones that support it (Android). A no-op elsewhere. */
export function buzz(pattern: number | number[] = 8) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}

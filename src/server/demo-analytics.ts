import { FAST_MS, istDay, rowsFor, sizeBucket, SOURCES, type MetricRow, type RoomOutcome } from "./analytics";
import { buildDashboard, resolveWindow, type RangeKey } from "./dashboard";

/**
 * Fictional sample data for the dashboard's demo view. Deterministic, generated in memory, never
 * written to or read from the database, and run through the same rowsFor/buildDashboard code as the
 * live view so the demo shows the real arithmetic. Every room here is invented.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY_MS = 86_400_000;
/** Conversion odds per stage by source: pure invention, chosen to make every section readable. */
const ODDS: Record<
  string,
  { rooms: number; join: number; start: number; qual: number; match: number; confirm: number }
> = {
  ig: { rooms: 1.6, join: 0.55, start: 0.8, qual: 0.8, match: 0.75, confirm: 0.85 },
  warm: { rooms: 1.1, join: 0.85, start: 0.9, qual: 0.9, match: 0.8, confirm: 0.9 },
  partner: { rooms: 0.5, join: 0.7, start: 0.85, qual: 0.85, match: 0.75, confirm: 0.85 },
  next: { rooms: 0.7, join: 0.9, start: 0.92, qual: 0.9, match: 0.82, confirm: 0.92 },
  direct: { rooms: 0.9, join: 0.65, start: 0.8, qual: 0.8, match: 0.75, confirm: 0.85 },
};

export function demoOutcomes(now: number): RoomOutcome[] {
  const r = rng(20261219);
  const out: RoomOutcome[] = [];
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  for (let back = 42; back >= 0; back--) {
    const dayStart = now - back * DAY_MS;
    // Gentle growth towards today, with busier weekends.
    const dow = new Date(dayStart + 5.5 * 3_600_000).getUTCDay();
    const scale = (0.6 + (42 - back) / 50) * (dow === 5 || dow === 6 ? 1.6 : 1);
    for (const src of SOURCES) {
      const o = ODDS[src];
      const n = Math.floor(o.rooms * scale + r());
      for (let i = 0; i < n; i++) {
        const created = dayStart - Math.floor(r() * 10 * 3_600_000);
        // Rooms close two hours after creation, so only the last two hours can hold open rooms.
        const closed = created < now - 2 * 3_600_000;
        const joined = r() < o.join;
        const started = joined && r() < o.start;
        const size = started ? 2 + Math.floor(r() * r() * 5) : 0;
        const qualified = started && r() < o.qual;
        const firstMatch = qualified && r() < o.match;
        const retried = qualified && !firstMatch && r() < 0.6;
        const retryMatch = retried && r() < 0.6;
        const result = firstMatch || retryMatch;
        const confirmed = result && (closed ? r() < o.confirm : r() < 0.5);
        const confirmSeconds = confirmed
          ? Math.round(70 + r() * 150 + (retried ? 120 : 0) + (size > 4 ? 40 : 0))
          : null;
        const dealt = qualified ? (r() < 0.12 ? 6 + Math.floor(r() * 4) : 10) : 0;
        const seenOnly = qualified ? Math.floor(dealt * (0.15 + r() * 0.2)) : 0;
        const noOnly = qualified ? Math.floor(dealt * (0.1 + r() * 0.2)) : 0;
        const both = qualified ? Math.floor(r() * 2) : 0;
        const eligible = qualified ? Math.max(0, dealt - seenOnly - noOnly - both) : 0;
        const wantEligible = firstMatch ? Math.max(1, Math.round(eligible * 0.7)) : 0;
        const allFine = firstMatch ? eligible - wantEligible : 0;
        const pb = confirmed && closed ? r() : 1;
        out.push({
          day: istDay(created),
          traffic: "pilot",
          source: src,
          home: null,
          closed,
          joined,
          started,
          qualified,
          result,
          confirmed,
          fast: confirmSeconds !== null && confirmSeconds * 1000 <= FAST_MS,
          participations: qualified ? size : 0,
          retries: retried ? 1 : 0,
          confirmSeconds,
          firstGuestSeconds: joined ? Math.round(10 + r() * 90) : null,
          guestToStartSeconds: started ? Math.round(15 + r() * 80) : null,
          votingSeconds: qualified ? Math.round(40 + r() * 100) : null,
          resultToConfirmSeconds: confirmed ? Math.round(5 + r() * 40) : null,
          playback: confirmed ? (pb < 0.55 ? "yes" : pb < 0.7 ? "no" : "unknown") : null,
          playbackReason:
            confirmed && pb >= 0.55 && pb < 0.7 ? pick(["unavailable", "changed_mind", "other"]) : null,
          priorUse: confirmed && r() < 0.4 ? pick(["first", "first", "guest", "same_group"]) : null,
          firstRound: qualified
            ? {
                size: sizeBucket(size),
                lang: pick(["en", "en", "hi", "both", "both"] as const),
                policy: r() < 0.5 ? "a" : "b",
                completed: true,
                classified: true,
                dealt,
                seenOnly,
                noOnly,
                both,
                allFine,
                wantEligible,
                noMatch: !firstMatch,
                smallPool: dealt < 10,
              }
            : null,
          failThenConfirmed: retryMatch && confirmed,
          signals: {
            share_whatsapp: joined && r() < 0.7,
            share_copy: joined && r() < 0.3,
            share_native: joined && r() < 0.2,
            pool_warning: r() < 0.08,
            suggestion: r() < 0.04,
          },
        });
      }
    }
  }
  return out;
}

function demoTraffic(outcomes: RoomOutcome[]): MetricRow[] {
  const byDaySource = new Map<string, number>();
  for (const o of outcomes)
    byDaySource.set(`${o.day}|${o.source}`, (byDaySource.get(`${o.day}|${o.source}`) ?? 0) + 1);
  const rows: MetricRow[] = [];
  for (const [k, rooms] of byDaySource) {
    const [day, src] = k.split("|");
    const views = rooms * (src === "ig" ? 9 : src === "next" ? 3 : 4);
    rows.push({ day, traffic: "pilot", dim: "traffic", key: src, metric: "home_view", value: views });
    // Sample homepage versions (D-026): the same views split three ways, with made-up taps and choices.
    const vs = ["quick", "battle", "room"] as const;
    vs.forEach((v, i) => {
      const n = Math.round(views / 3);
      const add = (metric: string, value: number) =>
        value && rows.push({ day, traffic: "pilot", dim: "home", key: v, metric, value });
      add("view", n);
      add("tap_quick", Math.round(n * [0.3, 0.1, 0.12][i]));
      add("tap_battle", Math.round(n * [0.08, 0.28, 0.1][i]));
      add("tap_room", Math.round(n * [0.1, 0.1, 0.25][i]));
      add("quick_confirm", Math.round(n * [0.18, 0.05, 0.06][i]));
      add("battle_confirm", Math.round(n * [0.04, 0.15, 0.05][i]));
      add("room_confirmed", Math.round(n * [0.03, 0.03, 0.08][i]));
      add("quick_start", Math.round(n * [0.28, 0.09, 0.11][i]));
      add("battle_start", Math.round(n * [0.07, 0.25, 0.09][i]));
      add("room_created", Math.round(n * [0.09, 0.09, 0.22][i]));
    });
    rows.push({
      day,
      traffic: "pilot",
      dim: "traffic",
      key: src,
      metric: "start_tap",
      value: rooms + Math.floor(rooms / 4),
    });
  }
  return rows;
}

export function demoDashboard(range: RangeKey, includeInternal: boolean, now = Date.now()) {
  const outcomes = demoOutcomes(now);
  const coverageStart = now - 42 * DAY_MS;
  return buildDashboard({
    rows: [...outcomes.flatMap(rowsFor), ...demoTraffic(outcomes)],
    window: resolveWindow(range, now, coverageStart),
    now,
    includeInternal,
    demo: true,
    coverageStart,
    lastAggregation: now - 7 * 60_000,
    aggregationError: null,
  });
}

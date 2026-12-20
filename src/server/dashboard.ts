import type postgres from "postgres";
import {
  aggregateClosedRooms,
  excludedNames,
  analyticsEnabled,
  istDay,
  istMidnight,
  liveRows,
  SOURCE_LABELS,
  SOURCES,
  TIME_BUCKETS,
  type MetricRow,
} from "./analytics";

/**
 * Turns daily counts into the founder dashboard. Pure (buildDashboard) so the demo view and the
 * tests use exactly the same arithmetic as the live page.
 */

export const RANGES = {
  "7d": "Last 7 days",
  today: "Today",
  "30d": "Last 30 days",
  week: "Last full week",
  all: "Since tracking began",
} as const;
export type RangeKey = keyof typeof RANGES;
export const parseRange = (v: unknown): RangeKey =>
  typeof v === "string" && v in RANGES ? (v as RangeKey) : "7d";

export interface Window {
  key: RangeKey;
  label: string;
  from: string;
  to: string;
  /** Includes today, so the last day is incomplete. */
  partial: boolean;
  prior: { from: string; to: string } | null;
}

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Dates are local (Asia/Kolkata). Complete-day windows end yesterday. Weeks run Monday to Sunday. */
export function resolveWindow(key: RangeKey, now: number, coverageStart: number | null): Window {
  const today = istDay(now);
  const yesterday = addDays(today, -1);
  const label = RANGES[key];
  if (key === "today") return { key, label, from: today, to: today, partial: true, prior: null };
  if (key === "7d" || key === "30d") {
    const n = key === "7d" ? 7 : 30;
    const from = addDays(yesterday, -(n - 1));
    return {
      key,
      label,
      from,
      to: yesterday,
      partial: false,
      prior: { from: addDays(from, -n), to: addDays(from, -1) },
    };
  }
  if (key === "week") {
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const from = addDays(today, -dow - 7);
    const to = addDays(from, 6);
    return {
      key,
      label,
      from,
      to,
      partial: false,
      prior: { from: addDays(from, -7), to: addDays(from, -1) },
    };
  }
  const from = coverageStart ? istDay(coverageStart) : today;
  return { key, label, from, to: today, partial: true, prior: null };
}

/** A rate always travels with its numerator and denominator. */
export interface Rate {
  n: number;
  d: number;
}
export const pct = (r: Rate) => (r.d ? Math.round((r.n / r.d) * 100) : null);
export const SMALL_SAMPLE = 10;

export interface Stage {
  key: string;
  label: string;
  count: number;
  /** Closed rooms only: how many reached this stage but not the next. */
  lostAfter: number | null;
  lostLabel: string;
}

export interface Breakdown {
  key: string;
  label: string;
  started: number;
  confirmed: number;
  completed: number;
  noMatch: number;
  seenAffected: Rate;
  withWant: Rate;
}

/**
 * One single-screen mode in the pilot (D-024). A shared screen is one session of unknown attendance,
 * so these are sessions and games, never people. Starts include replays; entries don't.
 */
export interface SoloMode {
  key: "quick" | "battle";
  label: string;
  entries: number;
  replays: number;
  starts: number;
  /** Battle only: first match settled, and games that reached a champion or ended with nothing. */
  firstMatch: Rate;
  champion: Rate;
  empty: number;
  confirmed: Rate;
  /** Confirmed within 180 s of entering the mode (not of creating a room). */
  fast: Rate;
  fun: number;
  /** Opened a streaming service from the chosen film (D-025). A tap, not proof of playback. */
  provider: Rate;
  playback: { yes: number; no: number; later: number; unanswered: number };
}

/** One homepage version (D-026), from dim "home". */
export interface HomeVersionRow {
  key: "quick" | "battle" | "room";
  label: string;
  views: number;
  taps: { quick: number; battle: number; room: number };
  /** Sessions or rooms started from this version, and those that settled on a film (any mode). */
  started: number;
  chose: Rate;
  /** Of views: the share that ended with a film chosen. The headline comparison. */
  choseOfViews: Rate;
}

export interface Dashboard {
  window: Window;
  generatedAt: number;
  includeInternal: boolean;
  /** How many nicknames are excluded (FLICKSY_EXCLUDE_NAMES). */
  excludedNames: number;
  demo: boolean;
  enabled: boolean;
  coverageStart: number | null;
  /** Window starts before tracking began. */
  coverageNote: string | null;
  provisional: boolean;
  openRooms: number;
  confirmed: number;
  priorConfirmed: number | null;
  started: number;
  qualified: number;
  participations: number;
  decision: Rate;
  fast: Rate;
  priorDecision: Rate | null;
  playback: { yes: number; no: number; unknown: number; ofConfirmed: Rate; ofAnswered: Rate; coverage: Rate };
  playbackNo: { key: string; label: string; n: number }[];
  funnel: Stage[];
  closedRooms: number;
  biggestLoss: Stage | null;
  medianConfirmSeconds: number | null;
  confirmTimes: number;
  steps: {
    key: string;
    label: string;
    n: number;
    median: string | null;
    histogram: { label: string; n: number }[];
  }[];
  sources: {
    key: string;
    label: string;
    created: number;
    joined: number;
    started: number;
    qualified: number;
    confirmed: number;
    decision: Rate;
    playbackYes: number;
  }[];
  bestSource: string | null;
  traffic: { key: string; label: string; homeViews: number; startTaps: number }[];
  shares: { whatsapp: Rate; copy: Rate; native: Rate };
  recs: {
    completed: number;
    classified: number;
    dealt: number;
    seenAffected: Rate;
    noAffected: Rate;
    categories: { label: string; n: number }[];
    withWant: Rate;
    noMatch: Rate;
    recoveredOnRetry: Rate;
    smallPool: Rate;
    poolWarnings: Rate;
    suggestions: Rate;
    bySize: Breakdown[];
    byLang: Breakdown[];
    byPolicy: Breakdown[];
    byPool: Breakdown[];
  };
  priorUse: { key: string; label: string; n: number }[];
  priorUseCoverage: Rate;
  retriedRooms: number;
  gaps: number;
  lastAggregation: number | null;
  aggregationError: string | null;
  aggregationErrorAt: number | null;
  stale: boolean;
  /** Single-screen pilot modes, from dim "mode". Separate from the room funnel above. */
  solo: SoloMode[];
  /** Homepage versions (D-026). Visits with a forced ?v= are left out. */
  home: HomeVersionRow[];
  observation: string;
  summary: string[];
}

const STAGES: [string, string, string][] = [
  ["created", "Rooms created", "never got a guest"],
  ["joined", "A guest joined", "had a guest but voting never started"],
  ["started", "Voting started", "started voting but fewer than two finished"],
  ["qualified", "Two or more voted", "finished voting with no eligible film"],
  ["result", "A film was eligible", "had a film but nobody confirmed it"],
  ["confirmed", "Film confirmed", ""],
];

const PLAYBACK_NO: Record<string, string> = {
  unavailable: "Couldn't find it",
  changed_mind: "Changed our minds",
  couldnt_agree: "Couldn't agree",
  other: "Other",
  none: "No reason given",
};
const PRIOR_USE: Record<string, string> = {
  first: "First time",
  guest: "A guest with another group",
  same_group: "With this group",
  other: "Other",
  skip: "Skipped",
};
const STEP_LABELS: Record<string, string> = {
  first_guest: "Room created → first guest joined",
  guest_to_start: "First guest → voting started",
  voting: "Voting (first round)",
  result_to_confirm: "Result shown → confirmed",
};
const BUCKET_LABELS = TIME_BUCKETS.map((e, i) => `${i ? TIME_BUCKETS[i - 1] : 0}–${e} s`).concat(
  `${TIME_BUCKETS[TIME_BUCKETS.length - 1]} s +`,
);
const LANG_LABELS: Record<string, string> = { hi: "Hindi only", en: "English only", both: "Both or any" };
const POLICY_LABELS: Record<string, string> = {
  a: "Deck A (original)",
  b: "Deck B (discovery)",
  c: "Deck C",
  d: "Deck D (fit first)",
  e: "Deck E (D + local tags)",
};
const POOL_LABELS: Record<string, string> = {
  full: "Full deck of 10",
  small: "Short deck (fewer than 10 fit)",
};

/** Median of an exact per-second histogram. */
function medianOf(hist: Map<number, number>): number | null {
  const total = [...hist.values()].reduce((a, b) => a + b, 0);
  if (!total) return null;
  const sorted = [...hist.entries()].sort((a, b) => a[0] - b[0]);
  const at = (k: number) => {
    let seen = 0;
    for (const [s, n] of sorted) {
      seen += n;
      if (seen > k) return s;
    }
    return sorted[sorted.length - 1][0];
  };
  return total % 2 ? at((total - 1) / 2) : (at(total / 2 - 1) + at(total / 2)) / 2;
}

export function buildDashboard(input: {
  rows: MetricRow[];
  window: Window;
  now: number;
  includeInternal: boolean;
  demo?: boolean;
  enabled?: boolean;
  coverageStart: number | null;
  lastAggregation: number | null;
  aggregationError: string | null;
  aggregationErrorAt?: number | null;
  unaggregatedClosed?: number;
  excludedNames?: number;
}): Dashboard {
  const { window: w, rows } = input;
  const inWin = (r: MetricRow, from: string, to: string) => r.day >= from && r.day <= to;
  const cur = rows.filter((r) => inWin(r, w.from, w.to));
  const prior = w.prior ? rows.filter((r) => inWin(r, w.prior!.from, w.prior!.to)) : null;
  const sum = (rs: MetricRow[], dim: string, key: string, metric: string, closedOnly = false) =>
    rs
      .filter((r) => r.dim === dim && r.key === key && r.metric === metric && (!closedOnly || !r.open))
      .reduce((a, r) => a + r.value, 0);
  const all = (metric: string, rs = cur, closedOnly = false) => sum(rs, "all", "all", metric, closedOnly);

  const started = all("started");
  const confirmed = all("confirmed");
  const yes = all("playback_yes");
  const no = all("playback_no");
  const unknown = all("playback_unknown");

  const closedRooms = all("created", cur, true);
  const funnel: Stage[] = STAGES.map(([key, label, lostLabel], i) => {
    const next = STAGES[i + 1];
    return {
      key,
      label,
      count: all(key),
      lostAfter: next ? all(key, cur, true) - all(next[0], cur, true) : null,
      lostLabel,
    };
  });
  const biggestLoss =
    closedRooms === 0
      ? null
      : (funnel.filter((s) => (s.lostAfter ?? 0) > 0).sort((a, b) => b.lostAfter! - a.lostAfter!)[0] ?? null);

  const confirmHist = new Map<number, number>();
  for (const r of cur) {
    if (r.dim === "time" && r.key === "confirm") {
      const s = Number(r.metric.slice(2));
      confirmHist.set(s, (confirmHist.get(s) ?? 0) + r.value);
    }
  }
  const steps = Object.entries(STEP_LABELS).map(([key, label]) => {
    const counts = BUCKET_LABELS.map((_, i) => sum(cur, "time", key, `b:${i}`));
    const n = counts.reduce((a, b) => a + b, 0);
    let median: string | null = null;
    if (n) {
      let seen = 0;
      const i = counts.findIndex((c) => (seen += c) >= n / 2);
      median = BUCKET_LABELS[i];
    }
    return {
      key,
      label,
      n,
      median,
      histogram: BUCKET_LABELS.map((l, i) => ({ label: l, n: counts[i] })).filter((b, i, a) => {
        // Trim empty buckets at both ends.
        const first = a.findIndex((x) => x.n > 0);
        const last = a.length - 1 - [...a].reverse().findIndex((x) => x.n > 0);
        return first !== -1 && i >= first && i <= last;
      }),
    };
  });

  const sourceKeys = [...SOURCES, "unmeasured"].filter(
    (k) => k !== "unmeasured" || sum(cur, "source", k, "created") > 0,
  );
  const sources = sourceKeys.map((k) => {
    const s = (m: string) => sum(cur, "source", k, m);
    return {
      key: k,
      label: SOURCE_LABELS[k],
      created: s("created"),
      joined: s("joined"),
      started: s("started"),
      qualified: s("qualified"),
      confirmed: s("confirmed"),
      decision: { n: s("confirmed"), d: s("started") },
      playbackYes: s("playback_yes"),
    };
  });
  const ranked = sources
    .filter((s) => s.confirmed > 0 && s.key !== "unmeasured")
    .sort((a, b) => b.confirmed - a.confirmed || (pct(b.decision) ?? 0) - (pct(a.decision) ?? 0));
  const bestSource = ranked[0]?.key ?? null;

  const traffic: { key: string; label: string; homeViews: number; startTaps: number }[] = SOURCES.map(
    (k) => ({
      key: k,
      label: SOURCE_LABELS[k],
      homeViews: sum(cur, "traffic", k, "home_view"),
      startTaps: sum(cur, "traffic", k, "start_tap"),
    }),
  );
  const legacyViews = sum(cur, "traffic", "unmeasured", "home_view");
  if (legacyViews)
    traffic.push({
      key: "unmeasured",
      label: SOURCE_LABELS.unmeasured,
      homeViews: legacyViews,
      startTaps: 0,
    });

  const measured = all("signals_measured");
  const fr = (m: string) => all(m);
  const breakdown = (dim: string, labels: Record<string, string>, order: string[]): Breakdown[] =>
    order
      .map((k) => {
        const s = (m: string) => sum(cur, dim, k, m);
        return {
          key: k,
          label: labels[k] ?? k,
          started: s("started"),
          confirmed: s("confirmed"),
          completed: s("fr_completed"),
          noMatch: s("fr_no_match"),
          seenAffected: { n: s("fr_seen_only") + s("fr_both"), d: s("fr_dealt") },
          withWant: { n: s("fr_with_want"), d: s("fr_classified") },
        };
      })
      .filter((b) => b.started > 0);

  const priorUseKeys = Object.keys(PRIOR_USE);
  const priorUse = priorUseKeys.map((k) => ({ key: k, label: PRIOR_USE[k], n: all(`prior_use:${k}`) }));
  const answered = priorUse.reduce((a, p) => a + p.n, 0);

  const coverageStart = input.coverageStart;
  const coverageDay = coverageStart ? istDay(coverageStart) : null;
  const coverageNote =
    coverageDay && w.from < coverageDay
      ? `Tracking began on ${coverageDay}. Rooms created before then have counts but no source or share data, and earlier deleted rooms are missing.`
      : null;
  // Rooms in this window that are still open (only possible when the window includes today).
  const openRooms = cur
    .filter((r) => r.open && r.dim === "all" && r.metric === "created")
    .reduce((a, r) => a + r.value, 0);
  const stale =
    !input.demo &&
    (input.unaggregatedClosed ?? 0) > 0 &&
    (input.lastAggregation === null || input.now - input.lastAggregation > 26 * 3_600_000);

  const d: Dashboard = {
    window: w,
    generatedAt: input.now,
    includeInternal: input.includeInternal,
    excludedNames: input.excludedNames ?? 0,
    demo: !!input.demo,
    enabled: input.enabled ?? true,
    coverageStart,
    coverageNote,
    provisional: cur.some((r) => r.open),
    openRooms,
    confirmed,
    priorConfirmed: prior ? all("confirmed", prior) : null,
    started,
    qualified: all("qualified"),
    participations: all("participations"),
    decision: { n: confirmed, d: started },
    fast: { n: all("fast"), d: started },
    priorDecision: prior ? { n: all("confirmed", prior), d: all("started", prior) } : null,
    playback: {
      yes,
      no,
      unknown,
      ofConfirmed: { n: yes, d: confirmed },
      ofAnswered: { n: yes, d: yes + no },
      coverage: { n: yes + no, d: confirmed },
    },
    playbackNo: Object.entries(PLAYBACK_NO)
      .map(([k, label]) => ({ key: k, label, n: all(`playback_no:${k}`) }))
      .filter((x) => x.n > 0),
    funnel,
    closedRooms,
    biggestLoss,
    medianConfirmSeconds: medianOf(confirmHist),
    confirmTimes: [...confirmHist.values()].reduce((a, b) => a + b, 0),
    steps,
    sources,
    bestSource,
    traffic,
    shares: {
      whatsapp: { n: all("sig:share_whatsapp"), d: measured },
      copy: { n: all("sig:share_copy"), d: measured },
      native: { n: all("sig:share_native"), d: measured },
    },
    recs: {
      completed: fr("fr_completed"),
      classified: fr("fr_classified"),
      dealt: fr("fr_dealt"),
      seenAffected: { n: fr("fr_seen_only") + fr("fr_both"), d: fr("fr_dealt") },
      noAffected: { n: fr("fr_no_only") + fr("fr_both"), d: fr("fr_dealt") },
      categories: [
        { label: "Seen skip, no No", n: fr("fr_seen_only") },
        { label: "No, no Seen skip", n: fr("fr_no_only") },
        { label: "Both Seen and No", n: fr("fr_both") },
        { label: "Eligible, everyone Fine", n: fr("fr_all_fine") },
        { label: "Eligible, at least one Want", n: fr("fr_want_eligible") },
      ],
      withWant: { n: fr("fr_with_want"), d: fr("fr_classified") },
      noMatch: { n: fr("fr_no_match"), d: fr("fr_completed") },
      recoveredOnRetry: { n: fr("fr_fail_then_confirmed"), d: fr("fr_no_match") },
      smallPool: { n: fr("fr_small_pool"), d: fr("fr_completed") },
      poolWarnings: { n: all("sig:pool_warning"), d: measured },
      suggestions: { n: all("sig:suggestion"), d: measured },
      bySize: breakdown("size", { "2": "2 people", "3-4": "3–4 people", "5-6": "5–6 people" }, [
        "2",
        "3-4",
        "5-6",
      ]),
      byLang: breakdown("lang", LANG_LABELS, ["hi", "en", "both"]),
      byPolicy: breakdown("policy", POLICY_LABELS, ["a", "b", "c", "d", "e"]),
      byPool: breakdown("pool", POOL_LABELS, ["full", "small"]),
    },
    priorUse: priorUse.filter((p) => p.n > 0),
    priorUseCoverage: { n: answered, d: confirmed },
    retriedRooms: all("retried"),
    gaps: sum(cur, "quality", "all", "lost_unaggregated"),
    lastAggregation: input.lastAggregation,
    aggregationError: input.aggregationError,
    aggregationErrorAt: input.aggregationErrorAt ?? null,
    stale,
    solo: (["quick", "battle"] as const).map((k) => {
      const m = (metric: string) => sum(cur, "mode", k, metric);
      const starts = m("start");
      const confirmed = m("confirm");
      const yes = m("playback_yes");
      const no = m("playback_no");
      const later = m("playback_later");
      return {
        key: k,
        label: k === "quick" ? "Quick Pick" : "Movie Battle",
        entries: m("entry"),
        replays: m("replay"),
        starts,
        firstMatch: { n: m("first_match"), d: starts },
        champion: { n: m("champion"), d: starts },
        empty: m("empty"),
        confirmed: { n: confirmed, d: starts },
        fast: { n: m("confirm_180"), d: starts },
        fun: m("fun"),
        provider: { n: m("provider"), d: confirmed },
        playback: { yes, no, later, unanswered: Math.max(0, confirmed - yes - no - later) },
      };
    }),
    home: (["quick", "battle", "room"] as const).map((k) => {
      const m = (metric: string) => sum(cur, "home", k, metric);
      const views = m("view");
      const started = m("quick_start") + m("battle_start") + m("room_created");
      const chose = m("quick_confirm") + m("battle_confirm") + m("room_confirmed");
      return {
        key: k,
        label:
          k === "quick"
            ? "Leads with 3 films"
            : k === "battle"
              ? "Leads with Movie Battle"
              : "Leads with a private vote",
        views,
        taps: { quick: m("tap_quick"), battle: m("tap_battle"), room: m("tap_room") },
        started,
        chose: { n: chose, d: started },
        choseOfViews: { n: chose, d: views },
      };
    }),
    observation: "",
    summary: [],
  };
  d.observation = observe(d);
  d.summary = weeklySummary(d);
  return d;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One plain-English sentence with its counts. */
export function observe(d: Dashboard): string {
  if (d.funnel[0].count === 0)
    return `No rooms were created in this period (${d.window.label.toLowerCase()}).`;
  if (d.started === 0) return `${plural(d.funnel[0].count, "room")} created, but none started voting yet.`;
  return `${d.confirmed} of ${plural(d.started, "started room")} chose a film${
    d.fast.d ? `, ${d.fast.n} within three minutes` : ""
  }.`;
}

/**
 * Deterministic weekly readout: the largest loss among closed rooms and one thing to check.
 * Says so plainly when there's too little evidence.
 */
export function weeklySummary(d: Dashboard): string[] {
  const out: string[] = [];
  if (d.closedRooms === 0) {
    out.push("No closed rooms in this period yet, so there's nothing to diagnose.");
    return out;
  }
  out.push(observe(d));
  if (d.closedRooms < SMALL_SAMPLE) {
    out.push(
      `Only ${plural(d.closedRooms, "closed room")}: treat every pattern below as a hint, not a finding.`,
    );
  }
  const loss = d.biggestLoss;
  if (!loss) {
    out.push("Every closed room that started went all the way to a confirmed film.");
  } else {
    out.push(`Largest loss: ${plural(loss.lostAfter!, "closed room")} ${loss.lostLabel}.`);
    const check: Record<string, string> = {
      created:
        "Check invitation delivery and guest entry: does the WhatsApp link open on a phone, and is Join obvious?",
      joined: "Check the lobby: does the host see that they can start with two people?",
      started: "Check voting: are guests dropping mid-ballot or not tapping Finish voting?",
      qualified:
        d.recs.seenAffected.d && d.recs.seenAffected.n >= d.recs.noAffected.n
          ? `Seen skips blocked more titles (${d.recs.seenAffected.n} of ${d.recs.seenAffected.d}) than refusals (${d.recs.noAffected.n}). Look at how familiar the decks are.`
          : `Refusals blocked more titles (${d.recs.noAffected.n} of ${d.recs.noAffected.d}) than Seen skips (${d.recs.seenAffected.n}). Look at filters and mood, not familiarity.`,
      result: "Check the result screen: is it clear the host must tap We're watching this?",
    };
    out.push(check[loss.key] ?? "");
  }
  if (d.playback.no > d.playback.yes && d.playback.no > 0) {
    out.push(
      `More hosts said they didn't start the film (${d.playback.no}) than did (${d.playback.yes}). Check the reasons for No, especially availability.`,
    );
  }
  return out.filter(Boolean);
}

/** Loads the live dashboard: aggregates closed rooms first, then reads counts plus live rooms. */
export async function loadDashboard(
  sql: postgres.Sql,
  opts: { range: RangeKey; includeInternal: boolean; now?: number },
): Promise<Dashboard> {
  const now = opts.now ?? Date.now();
  try {
    await aggregateClosedRooms(sql, now);
  } catch {
    /* shown as stale below */
  }
  const metaRows = await sql`SELECT key, value, updated_at FROM app.analytics_meta`;
  const meta = new Map(metaRows.map((r) => [r.key as string, r.value as string]));
  const errorAt = metaRows.find((r) => r.key === "last_aggregation_error")?.updated_at;
  const coverageStart = meta.has("coverage_start") ? Number(meta.get("coverage_start")) : null;
  const w = resolveWindow(opts.range, now, coverageStart);
  const from = w.prior?.from ?? w.from;
  const traffic = opts.includeInternal ? ["pilot", "internal"] : ["pilot"];
  const stored = await sql`
    SELECT day::text AS day, traffic, dim, key, metric, value FROM app.daily_metrics
    WHERE day BETWEEN ${from} AND ${w.to} AND traffic IN ${sql(traffic)}`;
  const live = await liveRows(sql, istMidnight(from), traffic, now);
  const [{ n: unaggregatedClosed }] = await sql`
    SELECT count(*)::int AS n FROM app.rooms WHERE aggregated_at IS NULL AND expires_at <= ${now}`;
  return buildDashboard({
    rows: [
      ...(stored as unknown as MetricRow[]).map((r) => ({ ...r, value: Number(r.value) })),
      ...live.rows,
    ],
    window: w,
    now,
    includeInternal: opts.includeInternal,
    enabled: analyticsEnabled(),
    coverageStart,
    lastAggregation: meta.get("last_aggregation_at") ? Number(meta.get("last_aggregation_at")) : null,
    aggregationError: meta.get("last_aggregation_error") || null,
    aggregationErrorAt: errorAt ? Number(errorAt) : null,
    unaggregatedClosed: unaggregatedClosed as number,
    excludedNames: excludedNames().length,
  });
}

/** Aggregate-only CSV: section, metric, key, numerator, denominator. No identifiers. */
export function toCsv(d: Dashboard): string {
  const lines: (string | number)[][] = [["section", "metric", "key", "numerator", "denominator"]];
  const rate = (section: string, metric: string, key: string, r: Rate) =>
    lines.push([section, metric, key, r.n, r.d]);
  const count = (section: string, metric: string, key: string, n: number) =>
    lines.push([section, metric, key, n, ""]);
  lines.push(["window", d.window.from, d.window.to, "", ""]);
  for (const s of d.funnel) count("funnel", s.key, "all", s.count);
  for (const s of d.funnel) if (s.lostAfter !== null) count("funnel_lost_closed", s.key, "all", s.lostAfter);
  rate("rates", "decision", "all", d.decision);
  rate("rates", "fast_decision", "all", d.fast);
  count("rates", "qualified_participations", "all", d.participations);
  rate("playback", "yes_of_confirmed", "all", d.playback.ofConfirmed);
  rate("playback", "yes_of_answered", "all", d.playback.ofAnswered);
  count("playback", "no", "all", d.playback.no);
  count("playback", "unknown", "all", d.playback.unknown);
  for (const s of d.sources) {
    count("source", "created", s.key, s.created);
    count("source", "started", s.key, s.started);
    count("source", "qualified", s.key, s.qualified);
    rate("source", "decision", s.key, s.decision);
    count("source", "playback_yes", s.key, s.playbackYes);
  }
  for (const t of d.traffic) {
    count("traffic_best_effort", "home_views", t.key, t.homeViews);
    count("traffic_best_effort", "start_taps", t.key, t.startTaps);
  }
  rate("recommendations", "seen_affected_titles", "all", d.recs.seenAffected);
  rate("recommendations", "no_affected_titles", "all", d.recs.noAffected);
  rate("recommendations", "rounds_with_wanted_film", "all", d.recs.withWant);
  rate("recommendations", "first_round_no_match", "all", d.recs.noMatch);
  rate("recommendations", "no_match_then_confirmed", "all", d.recs.recoveredOnRetry);
  if (d.medianConfirmSeconds !== null)
    count("timing", "median_confirm_seconds", "all", d.medianConfirmSeconds);
  for (const h of d.home) {
    count("home_version", "views", h.key, h.views);
    count("home_version", "tap_quick", h.key, h.taps.quick);
    count("home_version", "tap_battle", h.key, h.taps.battle);
    count("home_version", "tap_room", h.key, h.taps.room);
    rate("home_version", "chose_of_started", h.key, h.chose);
    rate("home_version", "chose_of_views", h.key, h.choseOfViews);
  }
  for (const m of d.solo) {
    count("single_screen", "entries", m.key, m.entries);
    count("single_screen", "replays", m.key, m.replays);
    count("single_screen", "starts", m.key, m.starts);
    if (m.key === "battle") {
      rate("single_screen", "first_match_of_starts", m.key, m.firstMatch);
      rate("single_screen", "champion_of_starts", m.key, m.champion);
      count("single_screen", "nothing_landed", m.key, m.empty);
      count("single_screen", "just_for_fun", m.key, m.fun);
    }
    rate("single_screen", "confirmed_of_starts", m.key, m.confirmed);
    rate("single_screen", "confirmed_180s_of_starts", m.key, m.fast);
    rate("single_screen", "provider_click_of_confirmed", m.key, m.provider);
    count("single_screen", "playback_yes", m.key, m.playback.yes);
    count("single_screen", "playback_no", m.key, m.playback.no);
    count("single_screen", "playback_later", m.key, m.playback.later);
    count("single_screen", "playback_unanswered", m.key, m.playback.unanswered);
  }
  const esc = (v: string | number) =>
    /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return lines.map((l) => l.map(esc).join(",")).join("\n") + "\n";
}

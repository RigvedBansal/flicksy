import Link from "next/link";
import { pct, RANGES, SMALL_SAMPLE, type Breakdown, type Dashboard, type Rate } from "@/server/dashboard";
import SignOut from "./SignOut";

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
const when = (ms: number) => IST.format(new Date(ms));

function duration(s: number) {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** A rate with its numerator and denominator. "—" when there's nothing to divide by. */
function RateText({ r, empty = "—" }: { r: Rate; empty?: string }) {
  const p = pct(r);
  if (p === null) return <span className="dash-na">{empty}</span>;
  return (
    <span>
      <strong>{p}%</strong>{" "}
      <span className="dash-nd">
        {r.n} of {r.d}
      </span>
      {r.d < SMALL_SAMPLE && <span className="dash-small"> small sample</span>}
    </span>
  );
}

function Bar({ n, max, lime = false }: { n: number; max: number; lime?: boolean }) {
  const w = max ? Math.max(n ? 2 : 0, Math.round((n / max) * 100)) : 0;
  return (
    <span className="dash-bar" aria-hidden="true">
      <span className={lime ? "lime" : ""} style={{ width: `${w}%` }} />
    </span>
  );
}

function Section({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <details className="dash-section">
      <summary>
        <span>{title}</span>
        <span className="dash-sum">{summary}</span>
      </summary>
      <div className="dash-body">{children}</div>
    </details>
  );
}

function BreakdownTable({ caption, rows }: { caption: string; rows: Breakdown[] }) {
  if (!rows.length) return null;
  return (
    <div className="dash-table-wrap">
      <table className="dash-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th scope="col">Started</th>
            <th scope="col">Confirmed</th>
            <th scope="col">No match, first round</th>
            <th scope="col">Titles hit by Seen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.key}>
              <th scope="row">{b.label}</th>
              <td>{b.started}</td>
              <td>{b.confirmed}</td>
              <td>{b.completed ? `${b.noMatch} of ${b.completed}` : "—"}</td>
              <td>{b.seenAffected.d ? `${b.seenAffected.n} of ${b.seenAffected.d}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DashboardView({ d, basePath }: { d: Dashboard; basePath: string }) {
  const q = (range: string, internal = d.includeInternal) =>
    `${basePath}?range=${range}${internal ? "&internal=1" : ""}`;
  const created = d.funnel[0].count;
  const delta = d.priorConfirmed === null ? null : d.confirmed - d.priorConfirmed;
  const best = d.sources.find((s) => s.key === d.bestSource);

  return (
    <main className="dash">
      <div className="topbar">
        <span className="wordmark">
          flicksy<span>.</span>
        </span>
        <span className={`badge${d.demo ? " dash-demo-badge" : ""}`}>{d.demo ? "Sample data" : "Owner"}</span>
      </div>

      {d.demo && (
        <div className="dash-demo" role="note">
          <strong>Fictional sample data.</strong> Every number on this page is made up to show the layout.
          Nothing here comes from real rooms.
        </div>
      )}

      <header className="dash-head">
        <p className="eyebrow lime">Founder dashboard</p>
        <h1 className="sr-only">Flicksy founder dashboard</h1>
        <nav className="dash-ranges" aria-label="Period">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((k) => (
            <Link key={k} href={q(k)} className="chip" aria-current={d.window.key === k ? "page" : undefined}>
              {RANGES[k]}
            </Link>
          ))}
        </nav>
        <p className="meta">
          {day(d.window.from)}
          {d.window.to !== d.window.from && ` – ${day(d.window.to)}`} · India time · rooms grouped by the day
          they were created
        </p>
      </header>

      {!d.enabled && (
        <p className="notice warn" role="status">
          Analytics is switched off (FLICKSY_ANALYTICS=off). Nothing new is being counted.
        </p>
      )}
      {d.stale && (
        <p className="notice warn" role="status">
          Numbers may be out of date: closed rooms are waiting to be counted and the last successful count was{" "}
          {d.lastAggregation ? when(d.lastAggregation) : "never"}.
        </p>
      )}

      <section className="dash-hero" aria-labelledby="hero-label">
        <p id="hero-label" className="eyebrow">
          Confirmed movie nights
        </p>
        <p className="dash-big">{d.confirmed}</p>
        <p className="meta">
          {delta === null
            ? d.window.partial
              ? "No comparison: this period includes today."
              : "No earlier period to compare with."
            : `${delta > 0 ? "+" : ""}${delta} vs the previous period (${d.priorConfirmed})`}
          {d.provisional && (
            <>
              {" "}
              · <span className="dash-prov">Provisional: {d.openRooms} room(s) still open</span>
            </>
          )}
        </p>
        <p className="dash-obs">{d.observation}</p>
      </section>

      <section className="dash-kpis" aria-label="Key numbers">
        <div>
          <p className="eyebrow">Started rooms</p>
          <p className="dash-kpi">{d.started}</p>
          <p className="dash-nd">of {created} created</p>
        </div>
        <div>
          <p className="eyebrow">Qualified rooms</p>
          <p className="dash-kpi">{d.qualified}</p>
          <p className="dash-nd">2+ finished ballots · {d.participations} participations</p>
        </div>
        <div>
          <p className="eyebrow">Decided in 3 min</p>
          <p className="dash-kpi">
            <RateText r={d.fast} />
          </p>
          <p className="dash-nd">of started rooms</p>
        </div>
        <div>
          <p className="eyebrow">Said they pressed play</p>
          <p className="dash-kpi">
            <RateText r={d.playback.ofConfirmed} />
          </p>
          <p className="dash-nd">
            of confirmed · {d.playback.coverage.n} of {d.playback.coverage.d} answered
          </p>
        </div>
      </section>

      <section className="dash-card" aria-labelledby="funnel-h">
        <div className="spread">
          <h2 id="funnel-h" className="dash-h2">
            Where groups drop out
          </h2>
          <span className="dash-nd">rooms</span>
        </div>
        <ol className="dash-funnel">
          {d.funnel.map((s) => (
            <li key={s.key}>
              <div className="dash-stage">
                <span>{s.label}</span>
                <strong>{s.count}</strong>
              </div>
              <Bar n={s.count} max={created} lime={s.key === "confirmed"} />
              {s.lostAfter !== null && s.lostAfter > 0 && (
                <p className={`dash-lost${d.biggestLoss?.key === s.key ? " worst" : ""}`}>
                  −{s.lostAfter} {s.lostLabel}
                  {d.biggestLoss?.key === s.key && " · biggest drop"}
                </p>
              )}
            </li>
          ))}
        </ol>
        <p className="hint">
          Losses count closed rooms only ({d.closedRooms}). Open rooms are never counted as abandoned.
          Decision rate <RateText r={d.decision} /> of started rooms.
        </p>
      </section>

      <section className="dash-card" aria-labelledby="sum-h">
        <h2 id="sum-h" className="dash-h2">
          Readout
        </h2>
        <ul className="dash-list">
          {d.summary.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
          {best ? (
            <li>
              Best source: {best.label}, {best.confirmed} confirmed from {best.started} started
              {best.started < SMALL_SAMPLE ? " (small sample)" : ""}.
            </li>
          ) : (
            <li>No source has a confirmed night yet.</li>
          )}
        </ul>
      </section>

      <Section
        title="Acquisition"
        summary={
          best ? `${best.label} leads` : `${d.sources.filter((s) => s.created).length} sources with rooms`
        }
      >
        <div className="dash-table-wrap">
          <table className="dash-table">
            <caption>Rooms by homepage link (set once when the room is created)</caption>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Created</th>
                <th scope="col">Guest joined</th>
                <th scope="col">Started</th>
                <th scope="col">Qualified</th>
                <th scope="col">Confirmed</th>
                <th scope="col">Decision rate</th>
                <th scope="col">Played</th>
              </tr>
            </thead>
            <tbody>
              {d.sources.map((s) => (
                <tr key={s.key}>
                  <th scope="row">{s.label}</th>
                  <td>{s.created}</td>
                  <td>{s.joined}</td>
                  <td>{s.started}</td>
                  <td>{s.qualified}</td>
                  <td>{s.confirmed}</td>
                  <td>
                    {pct(s.decision) === null ? "—" : `${pct(s.decision)}% (${s.decision.n}/${s.decision.d})`}
                  </td>
                  <td>{s.playbackYes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          Links: /?src=ig, /?src=warm, /?src=partner, /?src=next. Anything else counts as Direct / unknown. An
          Instagram bio link measures the channel, not a particular Reel. Private invitations never change a
          room&apos;s source.
        </p>
        <div className="dash-table-wrap">
          <table className="dash-table">
            <caption>Homepage traffic (best effort, browser-reported)</caption>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Home views</th>
                <th scope="col">Start taps</th>
              </tr>
            </thead>
            <tbody>
              {d.traffic.map((t) => (
                <tr key={t.key}>
                  <th scope="row">{t.label}</th>
                  <td>{t.homeViews}</td>
                  <td>{t.startTaps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          A home view is one visible page load (a refresh counts again); blockers and closed tabs are missed.
          These are not unique visitors and are kept apart from the room funnel.
        </p>
        <dl className="dash-dl">
          <div>
            <dt>Rooms that used WhatsApp invite</dt>
            <dd>
              <RateText r={d.shares.whatsapp} empty="Not measured" />
            </dd>
          </div>
          <div>
            <dt>Rooms that used Copy link</dt>
            <dd>
              <RateText r={d.shares.copy} empty="Not measured" />
            </dd>
          </div>
          <div>
            <dt>Rooms that used Share</dt>
            <dd>
              <RateText r={d.shares.native} empty="Not measured" />
            </dd>
          </div>
        </dl>
        <p className="hint">
          A tap on a share button isn&apos;t proof a message was sent, or that a QR code was scanned.
        </p>
      </Section>

      <Section
        title="Recommendations"
        summary={
          d.recs.seenAffected.d
            ? `${pct(d.recs.seenAffected)}% of titles hit by Seen`
            : `${d.recs.completed} first rounds completed`
        }
      >
        <dl className="dash-dl">
          <div>
            <dt>Dealt titles affected by Seen</dt>
            <dd>
              <RateText r={d.recs.seenAffected} />
            </dd>
          </div>
          <div>
            <dt>Dealt titles affected by an explicit No</dt>
            <dd>
              <RateText r={d.recs.noAffected} />
            </dd>
          </div>
          <div>
            <dt>First rounds with a film someone wanted</dt>
            <dd>
              <RateText r={d.recs.withWant} />
            </dd>
          </div>
          <div>
            <dt>First rounds with no match</dt>
            <dd>
              <RateText r={d.recs.noMatch} />
            </dd>
          </div>
          <div>
            <dt>Of those, confirmed after a retry</dt>
            <dd>
              <RateText r={d.recs.recoveredOnRetry} />
            </dd>
          </div>
          <div>
            <dt>Short decks (fewer than 10 films fit)</dt>
            <dd>
              <RateText r={d.recs.smallPool} />
            </dd>
          </div>
        </dl>
        {d.recs.dealt > 0 && (
          <ul className="dash-bars" aria-label="Every dealt title in exactly one class">
            {d.recs.categories.map((c) => (
              <li key={c.label}>
                <span>{c.label}</span>
                <Bar n={c.n} max={d.recs.dealt} lime={c.label.includes("Want")} />
                <strong>{c.n}</strong>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">
          Completed first rounds only ({d.recs.completed}; {d.recs.classified} with Seen/No classes). Each
          title is counted once however many people marked it. Incomplete rounds show up in the funnel
          instead.
        </p>
        <BreakdownTable caption="By first-round group size" rows={d.recs.bySize} />
        <BreakdownTable caption="By language preference" rows={d.recs.byLang} />
        <BreakdownTable caption="By deck selector" rows={d.recs.byPolicy} />
        <BreakdownTable caption="Small pool or poor ranking?" rows={d.recs.byPool} />
        <dl className="dash-dl">
          <div>
            <dt>Rooms that saw a too-few-films warning</dt>
            <dd>
              <RateText r={d.recs.poolWarnings} empty="Not measured" />
            </dd>
          </div>
          <div>
            <dt>Rooms that took a suggested filter change</dt>
            <dd>
              <RateText r={d.recs.suggestions} empty="Not measured" />
            </dd>
          </div>
        </dl>
      </Section>

      <Section
        title="Timing"
        summary={
          d.medianConfirmSeconds === null
            ? "No confirmations yet"
            : `Median ${duration(d.medianConfirmSeconds)}`
        }
      >
        <dl className="dash-dl">
          <div>
            <dt>Median, room created → film confirmed</dt>
            <dd>
              {d.medianConfirmSeconds === null ? (
                <span className="dash-na">—</span>
              ) : (
                <>
                  <strong>{duration(d.medianConfirmSeconds)}</strong>{" "}
                  <span className="dash-nd">exact, from {d.confirmTimes} confirmed rooms</span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Decision rate (all started rooms, including abandoned)</dt>
            <dd>
              <RateText r={d.decision} />
            </dd>
          </div>
        </dl>
        {d.steps.map((s) => (
          <div key={s.key} className="dash-step">
            <div className="spread">
              <span>{s.label}</span>
              <span className="dash-nd">{s.median ? `≈ ${s.median} (estimate, ${s.n} rooms)` : "—"}</span>
            </div>
            {s.histogram.length > 0 && (
              <ul className="dash-hist" aria-label={`${s.label}: rooms per time band`}>
                {s.histogram.map((b) => (
                  <li key={b.label}>
                    <span>{b.label}</span>
                    <Bar n={b.n} max={Math.max(...s.histogram.map((x) => x.n))} />
                    <strong>{b.n}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        <p className="hint">
          Step times are grouped in bands, so their medians are estimates. The retry never restarts the clock.
        </p>
      </Section>

      <Section
        title="Playback and repeat use"
        summary={`${d.playback.yes} yes · ${d.playback.no} no · ${d.playback.unknown} unknown`}
      >
        <dl className="dash-dl">
          <div>
            <dt>Yes, of confirmed rooms</dt>
            <dd>
              <RateText r={d.playback.ofConfirmed} />
            </dd>
          </div>
          <div>
            <dt>Yes, of hosts who answered Yes or No</dt>
            <dd>
              <RateText r={d.playback.ofAnswered} />
            </dd>
          </div>
          <div>
            <dt>Answered (coverage)</dt>
            <dd>
              <RateText r={d.playback.coverage} />
            </dd>
          </div>
        </dl>
        {d.playbackNo.length > 0 && (
          <ul className="dash-list">
            {d.playbackNo.map((r) => (
              <li key={r.key}>
                {r.label}: {r.n}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">
          Host-reported. Later, skipped and no answer count as unknown. A provider click is only a click.
        </p>
        <p className="eyebrow" style={{ marginTop: "var(--s4)" }}>
          Last time you used Flicksy… (self-reported)
        </p>
        {d.priorUseCoverage.n === 0 ? (
          <p className="dash-na">Not measured. The optional question is off or nobody has answered yet.</p>
        ) : (
          <ul className="dash-list">
            {d.priorUse.map((p) => (
              <li key={p.key}>
                {p.label}: {p.n}
              </li>
            ))}
            <li>
              Answered by {d.priorUseCoverage.n} of {d.priorUseCoverage.d} confirmed rooms.
            </li>
          </ul>
        )}
      </Section>

      {d.home.some((h) => h.views > 0) && (
        <Section
          title="Homepage versions"
          summary={d.home.map((h) => `${h.label}: ${h.choseOfViews.n} of ${h.views}`).join(" · ")}
        >
          <div className="dash-table-wrap">
            <table className="dash-table">
              <caption className="hint">
                Each page load shows one version at random. Films chosen count every way to pick.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Views</th>
                  <th scope="col">Taps: 3 films / Battle / vote</th>
                  <th scope="col">Started</th>
                  <th scope="col">Chose a film, of started</th>
                  <th scope="col">Chose a film, of views</th>
                </tr>
              </thead>
              <tbody>
                {d.home.map((h) => (
                  <tr key={h.key}>
                    <th scope="row">{h.label}</th>
                    <td>{h.views}</td>
                    <td>
                      {h.taps.quick} / {h.taps.battle} / {h.taps.room}
                    </td>
                    <td>{h.started}</td>
                    <td>
                      <RateText r={h.chose} />
                    </td>
                    <td>
                      <RateText r={h.choseOfViews} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Views are best effort (a blocked script never counts) and a reload counts again. Visits that
            forced a version with ?v= are left out.
          </p>
        </Section>
      )}

      {d.solo.some((m) => m.entries + m.replays > 0) && (
        <Section
          title="Single-screen pilot"
          summary={d.solo.map((m) => `${m.label} ${m.confirmed.n} of ${m.starts}`).join(" · ")}
        >
          {d.solo.map((m) => (
            <dl className="dash-dl" key={m.key} aria-label={m.label}>
              <div>
                <dt>{m.label}: entered (replays)</dt>
                <dd>
                  {m.entries} ({m.replays})
                </dd>
              </div>
              <div>
                <dt>Started{m.key === "quick" ? " (films shown)" : " (first match shown)"}</dt>
                <dd>{m.starts}</dd>
              </div>
              {m.key === "battle" && (
                <>
                  <div>
                    <dt>First match settled</dt>
                    <dd>
                      <RateText r={m.firstMatch} />
                    </dd>
                  </div>
                  <div>
                    <dt>Reached a champion</dt>
                    <dd>
                      <RateText r={m.champion} />
                    </dd>
                  </div>
                  <div>
                    <dt>Nothing landed / just for fun</dt>
                    <dd>
                      {m.empty} / {m.fun}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>Chose a film</dt>
                <dd>
                  <RateText r={m.confirmed} />
                </dd>
              </div>
              <div>
                <dt>Chose within 3 min of opening the mode</dt>
                <dd>
                  <RateText r={m.fast} />
                </dd>
              </div>
              <div>
                <dt>Opened a streaming service</dt>
                <dd>
                  <RateText r={m.provider} />
                </dd>
              </div>
              <div>
                <dt>Started it: yes / no / later / no answer</dt>
                <dd>
                  {m.playback.yes} / {m.playback.no} / {m.playback.later} / {m.playback.unanswered}
                </dd>
              </div>
            </dl>
          ))}
          <p className="hint">
            One shared screen is one session, however many people were watching, so these are games, not
            people. Starts include replays. The 3-minute clock starts when the mode opens, not when a room is
            created, so it isn&apos;t comparable with the room figure above. A choice isn&apos;t proof anyone
            pressed play; only an answer is.
          </p>
        </Section>
      )}

      <Section title="Data quality" summary={d.stale ? "Stale" : d.gaps ? `${d.gaps} gap(s)` : "OK"}>
        <dl className="dash-dl">
          <div>
            <dt>Reliable tracking began</dt>
            <dd>{d.coverageStart ? when(d.coverageStart) : "Not started"}</dd>
          </div>
          <div>
            <dt>Last count of closed rooms</dt>
            <dd>{d.lastAggregation ? when(d.lastAggregation) : "Never"}</dd>
          </div>
          <div>
            <dt>Last counting problem</dt>
            <dd>
              {d.aggregationError
                ? `${d.aggregationError}${d.aggregationErrorAt ? ` (${when(d.aggregationErrorAt)})` : ""}`
                : "None"}
            </dd>
          </div>
          <div>
            <dt>Rooms lost before they could be counted</dt>
            <dd>{d.gaps}</dd>
          </div>
          <div>
            <dt>Open rooms in this period (provisional)</dt>
            <dd>{d.openRooms}</dd>
          </div>
          <div>
            <dt>Rooms that needed a retry</dt>
            <dd>{d.retriedRooms}</dd>
          </div>
          <div>
            <dt>Counting</dt>
            <dd>{d.includeInternal ? "Live rooms and your test rooms" : "Live rooms only"}</dd>
          </div>
          <div>
            <dt>Rooms excluded by nickname</dt>
            <dd>
              {d.excludedNames
                ? `On: ${d.excludedNames} name${d.excludedNames === 1 ? "" : "s"}; those rooms count as test rooms`
                : "Off"}
            </dd>
          </div>
        </dl>
        {d.coverageNote && <p className="hint">{d.coverageNote}</p>}
        <p className="hint">
          Never measured: unique people, daily actives, retention, guest-to-host conversion, messages sent, QR
          scans. There is no cross-room identity, by design.
        </p>
      </Section>

      <Section title="About the 10,000 goal" summary={`${d.participations} qualified participations`}>
        <p className="hint">
          Flicksy has no accounts and doesn&apos;t follow anyone between rooms, so it can&apos;t count unique
          people. The honest numbers are qualified participations (each person who finished a ballot in a room
          where at least two did, once per room) and confirmed movie nights. The same person in three rooms
          counts three times.
        </p>
      </Section>

      <footer className="dash-foot">
        <Link className="btn small" href={q(d.window.key, !d.includeInternal)}>
          {d.includeInternal ? "Live rooms only" : "Include my test rooms"}
        </Link>
        {!d.demo && (
          <a
            className="btn small"
            href={`/api/admin/export?range=${d.window.key}${d.includeInternal ? "&internal=1" : ""}`}
          >
            Export CSV (counts only)
          </a>
        )}
        {d.demo ? (
          <Link className="btn small" href="/admin/analytics">
            Real dashboard
          </Link>
        ) : (
          <Link className="btn small" href="/admin/analytics/demo">
            Sample view
          </Link>
        )}
        {!d.demo && <SignOut />}
        <p className="meta">Updated {when(d.generatedAt)} India time</p>
      </footer>
    </main>
  );
}

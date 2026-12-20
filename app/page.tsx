import CreateRoom from "@/components/CreateRoom";
import { Avatar, LiveFan } from "@/components/ui";
import { cookies } from "next/headers";
import { getCatalog, heroPool } from "@/server/catalog";
import { getSql } from "@/server/db";
import { roomCookies } from "@/server/http";
import { activeRoomFor } from "@/server/rooms";
import { isOwnerSession, OWNER_COOKIE } from "@/server/owner";
import { pilotFlags } from "@/server/pilot";
import { homeVersions, pickHomeVersion } from "@/server/home";
import { ModeLink } from "@/components/ModeLink";
import type { HomeVersion } from "@/lib/home";

export const dynamic = "force-dynamic";

/** Whether this browser already belongs to an open room. Only checked when room cookies exist. */
async function hasOpenRoom(): Promise<boolean> {
  const creds = roomCookies((await cookies()).getAll());
  if (!creds.length) return false;
  try {
    return (await activeRoomFor(getSql(), creds)) !== null;
  } catch {
    return false;
  }
}

/** The three ways to pick, as side options. */
const MODES: Record<HomeVersion, { name: string; sub: string }> = {
  quick: { name: "Show us 3 films", sub: "One screen · No setup" },
  battle: { name: "Movie Battle", sub: "8 films · 1 winner" },
  room: { name: "Vote privately", sub: "Everyone joins by link" },
};

/** Each version's headline, line and main button (D-026). */
const LEAD: Record<HomeVersion, { title: string; lede: string; action: string }> = {
  quick: {
    title: "Still deciding what to watch?",
    lede: "Three films on one screen, each with a reason. Talk it over, swap any you've seen, pick one.",
    action: "Show us 3 films",
  },
  battle: {
    title: "Let the films fight it out.",
    lede: "Eight films, one knockout on one screen. Argue out loud, tap the winner, crown tonight's film.",
    action: "Start a Movie Battle",
  },
  room: {
    title: "Less scrolling. More watching.",
    lede: "Share a link. Everyone votes privately on their own phone. Find one you'd all watch.",
    action: "Start a movie night",
  },
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const catalog = getCatalog();
  const openRoom = await hasOpenRoom();
  const owner = isOwnerSession((await cookies()).get(OWNER_COOKIE)?.value);
  // The most-voted films in each language, freshly shuffled for every visit.
  const pool = heroPool(catalog);
  // Single-screen pilot (D-024). Both switches off: the existing homepage, unchanged. Otherwise one of
  // the homepage versions (D-026), picked at random on every load; ?v= shows one without counting it.
  const flags = pilotFlags();
  const home = pickHomeVersion(flags, (await searchParams).v);
  const pilot = home !== null;
  const measured = home?.counted ? home.version : null;
  const modeButton = (v: HomeVersion, lead: boolean) => {
    const m = MODES[v];
    const name = lead ? LEAD[v].action : m.name;
    if (v === "room") return <CreateRoom key={v} label={name} sub={m.sub} lead={lead} version={measured} />;
    return (
      <ModeLink
        key={v}
        href={v === "quick" ? "/pick" : "/battle"}
        mode={v}
        version={measured}
        className={`btn ${lead ? "primary" : "ghost"} mode-btn`}
      >
        <span className="mode-name">{name}</span>
        <span className="mode-sub">{m.sub}</span>
      </ModeLink>
    );
  };
  return (
    <main className="wide">
      <div className="topbar">
        <span className="wordmark">
          flicksy<span>.</span>
        </span>
        {catalog.demo && <span className="badge">Demo films</span>}
      </div>

      <div className="home">
        <section className="home-hero">
          {home ? (
            <div className="copy" data-home={home.version}>
              <h1 className="pilot-h1">{LEAD[home.version].title}</h1>
              <p className="lede">{LEAD[home.version].lede}</p>
              <div className="cta modes">
                {/* One version per page load (D-026): its way to pick leads, the other two sit beside it. */}
                {modeButton(home.version, true)}
                <div className="mode-quiet">
                  {homeVersions(flags)
                    .filter((v) => v !== home.version)
                    .map((v) => modeButton(v, false))}
                </div>
                {openRoom && (
                  <a className="btn link return-room" href="/return">
                    Return to your room
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div className="copy">
              <p className="eyebrow lime">What are we watching tonight?</p>
              <h1>
                Less scrolling. <em>More watching.</em>
              </h1>
              <p className="lede">
                Share a link. Vote privately on up to 10 films. Find one you&apos;d all watch.
              </p>
              <div className="cta">
                <CreateRoom />
                {openRoom && (
                  <a className="btn link return-room" href="/return">
                    Return to your room
                  </a>
                )}
                <p className="assure">
                  <span>No signup</span>
                  <span>No app</span>
                  <span>2 to 6 friends</span>
                </p>
              </div>
            </div>
          )}

          <div className="home-visual">
            {pool.length >= 3 && (
              <LiveFan pool={pool}>
                <span className="friend" style={{ left: "4%", top: "6%", ["--delay" as string]: "500ms" }}>
                  <Avatar label="A" seat={3} /> <span className="r-want">Want this</span>
                </span>
                <span className="friend" style={{ right: "3%", top: "22%", ["--delay" as string]: "700ms" }}>
                  <Avatar label="P" seat={2} /> <span className="r-want">Want this</span>
                </span>
                <span
                  className="friend"
                  style={{ left: "1%", bottom: "36%", ["--delay" as string]: "850ms" }}
                >
                  <Avatar label="R" seat={1} /> <span className="r-fine">Fine by me</span>
                </span>
                <span className="match-ticket">
                  <span className="ticket stub">It&apos;s a match</span>
                </span>
              </LiveFan>
            )}
          </div>
        </section>

        <section className="how" aria-labelledby="how-title">
          <h2 id="how-title" className="eyebrow">
            {pilot ? "How voting privately works" : "How it works"}
          </h2>
          <ol className="steps">
            <li>
              <div>
                <strong>Start a room</strong>
                <span>One tap. Set language, length or mood while friends join.</span>
              </div>
            </li>
            <li>
              <div>
                <strong>Drop the link in the group</strong>
                <span>Or let everyone scan the QR on the laptop. They tap Join, no account.</span>
              </div>
            </li>
            <li>
              <div>
                <strong>Swipe, then press play</strong>
                <span>Up to 10 quick votes each. One pick, and the reason everyone can live with it.</span>
              </div>
            </li>
          </ol>
        </section>

        <footer className="home-foot">
          <p>
            <strong>Got a link from a friend?</strong> Just open it. Rooms close after two hours.
          </p>
          <p>
            Privacy: no accounts and no tracking across rooms. Names and votes are deleted a day after a room
            closes. We keep anonymous daily counts (like how long groups take to decide, or which of our links
            brought you) to improve Flicksy.
          </p>
          {owner && (
            <p className="badge" style={{ justifySelf: "start" }}>
              Owner mode: rooms you start here are test rooms and stay out of live numbers.
            </p>
          )}
          {!catalog.demo && (
            <p>
              Film details and posters from{" "}
              <a href="https://www.themoviedb.org" rel="noopener noreferrer" target="_blank">
                TMDB
              </a>
              . This product uses the TMDB API but is not endorsed, certified, or otherwise approved by TMDB.
              Where to watch in India from{" "}
              <a href="https://www.justwatch.com/in" rel="noopener noreferrer" target="_blank">
                JustWatch
              </a>
              .
            </p>
          )}
        </footer>
      </div>
    </main>
  );
}

import CreateRoom from "@/components/CreateRoom";
import { Avatar, LiveFan } from "@/components/ui";
import { cookies } from "next/headers";
import { getCatalog, heroPool } from "@/server/catalog";
import { getSql } from "@/server/db";
import { roomCookies } from "@/server/http";
import { activeRoomFor } from "@/server/rooms";
import { isOwnerSession, OWNER_COOKIE } from "@/server/owner";
import { pilotFlags } from "@/server/pilot";
import Link from "next/link";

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

export default async function Home() {
  const catalog = getCatalog();
  const openRoom = await hasOpenRoom();
  const owner = isOwnerSession((await cookies()).get(OWNER_COOKIE)?.value);
  // The most-voted films in each language, freshly shuffled for every visit.
  const pool = heroPool(catalog);
  // Single-screen pilot (D-024). Both switches off: the existing homepage, unchanged.
  const flags = pilotFlags();
  const pilot = flags.quick || flags.battle;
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
          {pilot ? (
            <div className="copy">
              <h1 className="pilot-h1">Still deciding what to watch?</h1>
              <p className="lede">
                Get three ideas, settle it with a knockout, or let everyone vote privately.
              </p>
              <div className="cta modes">
                {/* One prominent action and two quieter ones, in the same order for the whole pilot. */}
                {flags.quick ? (
                  <Link className="btn primary mode-btn" href="/pick">
                    <span className="mode-name">Show us 3 films</span>
                    <span className="mode-sub">One screen · No setup</span>
                  </Link>
                ) : (
                  <Link className="btn primary mode-btn" href="/battle">
                    <span className="mode-name">Movie Battle</span>
                    <span className="mode-sub">8 films · 1 winner</span>
                  </Link>
                )}
                <div className="mode-quiet">
                  {flags.quick && flags.battle && (
                    <Link className="btn ghost mode-btn" href="/battle">
                      <span className="mode-name">Movie Battle</span>
                      <span className="mode-sub">8 films · 1 winner</span>
                    </Link>
                  )}
                  <CreateRoom label="Vote privately" sub="Everyone joins by link" />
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
              We haven&apos;t checked where films are streaming.
            </p>
          )}
        </footer>
      </div>
    </main>
  );
}

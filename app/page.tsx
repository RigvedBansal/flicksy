import CreateRoom from "@/components/CreateRoom";
import { getCatalog, hasServiceData } from "@/server/catalog";

export const dynamic = "force-dynamic";

function servicesFilterAvailable() {
  return hasServiceData(getCatalog(), Date.now());
}

export default function Home() {
  const catalog = getCatalog();
  const servicesAvailable = servicesFilterAvailable();
  return (
    <main>
      <div className="topbar">
        <span className="wordmark">
          flicksy<span>.</span>
        </span>
        {catalog.demo && <span className="badge">Demo films</span>}
      </div>
      <section className="hero">
        <h1>What are we watching tonight?</h1>
        <p>
          Share one link. Everyone votes privately on the same few films. Flicksy picks one nobody refused.
        </p>
      </section>
      <CreateRoom servicesAvailable={servicesAvailable} />
      <footer className="home-foot">
        <p>
          <strong style={{ color: "var(--paper-dim)" }}>Got a link from a friend?</strong> Just open it. No
          app or signup.
        </p>
        <p>For 2 to 6 people. Rooms close after two hours.</p>
        <p className="credit">
          Privacy: no accounts and no tracking across rooms. Names and votes are deleted a day after a room
          closes. We keep anonymous counts (like how long groups take to decide) to improve Flicksy.
        </p>
        {!catalog.demo && (
          <p className="credit">
            Film details and posters from{" "}
            <a href="https://www.themoviedb.org" rel="noopener noreferrer" target="_blank">
              TMDB
            </a>
            . This product uses the TMDB API but is not endorsed, certified, or otherwise approved by TMDB. We
            haven&apos;t checked where films are streaming.
          </p>
        )}
      </footer>
    </main>
  );
}

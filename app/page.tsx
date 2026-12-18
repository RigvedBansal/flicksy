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
      </footer>
    </main>
  );
}

import CreateRoom from "@/components/CreateRoom";

export default function Home() {
  return (
    <main>
      <h1>What are we watching tonight?</h1>
      <p>
        Start a room, share the link, everyone votes privately on the same films, and Flicksy finds the one
        nobody refuses.
      </p>
      <CreateRoom />
      <p className="muted">Got a link from a friend? Just open it to join.</p>
    </main>
  );
}

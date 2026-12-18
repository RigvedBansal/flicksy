import type { Metadata } from "next";
import RoomClient from "@/components/RoomClient";

// Link previews never show who is in the room, the host's name or the films.
export const metadata: Metadata = {
  title: "You're invited to a movie night · Flicksy",
  description: "Help pick tonight's movie. Up to 10 quick votes on your phone, no signup.",
  robots: { index: false, follow: false },
  openGraph: {
    title: "You're invited to a movie night",
    description: "Help pick tonight's movie. Up to 10 quick votes on your phone, no signup.",
    images: [{ url: "/og-invite.png", width: 1200, height: 630, alt: "Flicksy movie night invite" }],
  },
  twitter: { card: "summary_large_image" },
};

export default async function RoomPage({ params }: { params: Promise<{ invite: string }> }) {
  const { invite } = await params;
  return <RoomClient invite={invite} />;
}

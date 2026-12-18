import type { Metadata } from "next";
import RoomClient from "@/components/RoomClient";

export const metadata: Metadata = {
  title: "Flicksy movie night",
  robots: { index: false, follow: false },
};

export default async function RoomPage({ params }: { params: Promise<{ invite: string }> }) {
  const { invite } = await params;
  return <RoomClient invite={invite} />;
}

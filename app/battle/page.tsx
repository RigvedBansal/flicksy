import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BattlePage as Battle } from "@/components/pilot/ClientOnly";
import { getCatalog, hasServiceData } from "@/server/catalog";
import { battleOn, quickPickOn } from "@/server/pilot";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Movie Battle · Flicksy",
  robots: { index: false, follow: false },
};

/** Movie Battle (DECISIONS.md D-024). Answers 404 while FLICKSY_BATTLE is off. */
export default function Page() {
  if (!battleOn()) notFound();
  return <Battle {...pageProps()} quick={quickPickOn()} />;
}

function pageProps() {
  const catalog = getCatalog();
  return { demo: catalog.demo, servicesAvailable: hasServiceData(catalog, Date.now()) };
}

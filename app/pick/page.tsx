import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QuickPickPage as QuickPick } from "@/components/pilot/ClientOnly";
import { getCatalog, hasServiceData } from "@/server/catalog";
import { battleOn, quickPickOn } from "@/server/pilot";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Quick Pick · Flicksy", robots: { index: false, follow: false } };

/** Quick Pick (DECISIONS.md D-024). Answers 404 while FLICKSY_QUICK_PICK is off. */
export default function Page() {
  if (!quickPickOn()) notFound();
  return <QuickPick {...pageProps()} battle={battleOn()} />;
}

function pageProps() {
  const catalog = getCatalog();
  return { demo: catalog.demo, servicesAvailable: hasServiceData(catalog, Date.now()) };
}

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import DashboardView from "@/components/admin/DashboardView";
import { demoDashboard } from "@/server/demo-analytics";
import { parseRange } from "@/server/dashboard";
import { demoOpen, isOwnerSession, ownerConfigured, OWNER_COOKIE } from "@/server/owner";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Flicksy · Sample dashboard",
  robots: { index: false, follow: false },
};

/** Fictional data only, never read from the database. Open on preview and local builds; owner-only in production. */
export default async function Demo({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!demoOpen()) {
    if (!ownerConfigured()) notFound();
    if (!isOwnerSession((await cookies()).get(OWNER_COOKIE)?.value)) redirect("/admin/login");
  }
  const sp = await searchParams;
  return (
    <DashboardView
      d={demoDashboard(parseRange(sp.range), sp.internal === "1")}
      basePath="/admin/analytics/demo"
    />
  );
}

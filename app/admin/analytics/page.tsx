import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import DashboardView from "@/components/admin/DashboardView";
import { getSql } from "@/server/db";
import { loadDashboard, parseRange } from "@/server/dashboard";
import { isOwnerSession, ownerConfigured, OWNER_COOKIE } from "@/server/owner";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Flicksy · Dashboard", robots: { index: false, follow: false } };

export default async function Analytics({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!ownerConfigured()) notFound();
  if (!isOwnerSession((await cookies()).get(OWNER_COOKIE)?.value)) redirect("/admin/login");
  const sp = await searchParams;
  const d = await loadDashboard(getSql(), {
    range: parseRange(sp.range),
    includeInternal: sp.internal === "1",
  });
  return <DashboardView d={d} basePath="/admin/analytics" />;
}

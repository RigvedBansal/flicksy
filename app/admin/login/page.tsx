import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import LoginForm from "@/components/admin/LoginForm";
import { isOwnerSession, ownerConfigured, OWNER_COOKIE } from "@/server/owner";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Flicksy · Owner", robots: { index: false, follow: false } };

export default async function Login() {
  if (!ownerConfigured()) notFound();
  if (isOwnerSession((await cookies()).get(OWNER_COOKIE)?.value)) redirect("/admin/analytics");
  return (
    <main>
      <div className="topbar">
        <span className="wordmark">
          flicksy<span>.</span>
        </span>
        <span className="badge">Owner</span>
      </div>
      <div className="stack" style={{ gap: "var(--s5)" }}>
        <div className="stack">
          <p className="eyebrow lime">Founder dashboard</p>
          <h1 style={{ fontSize: "var(--t-xl)" }}>Sign in</h1>
          <p className="hint">
            Only for the person who runs Flicksy. Stay signed in for 30 days on this browser. Rooms you start
            while signed in are marked as test rooms and left out of live numbers.
          </p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}

"use client";

import dynamic from "next/dynamic";

/**
 * The single-screen modes keep their state in this tab's sessionStorage, which the server can't see.
 * Rendering them in the browser only means a reload shows the restored screen straight away, with
 * no flash of a different one.
 */
function Loading() {
  return (
    <main className="wide pilot">
      <p className="meta pilot-loading" role="status">
        Loading…
      </p>
    </main>
  );
}

export const QuickPickPage = dynamic(() => import("./QuickPick"), { ssr: false, loading: Loading });

export const BattlePage = dynamic(() => import("./Battle"), { ssr: false, loading: Loading });

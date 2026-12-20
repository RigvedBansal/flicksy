"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { track } from "@/lib/client";
import { HOME_PARAM, type HomeVersion } from "@/lib/home";

/**
 * A homepage button into Quick Pick or Movie Battle. When the visit is part of the homepage comparison
 * (D-026) it counts the tap for this version and tells the mode which version opened it.
 */
export function ModeLink({
  href,
  mode,
  version,
  className,
  children,
}: {
  href: "/pick" | "/battle";
  mode: "quick" | "battle";
  version: HomeVersion | null;
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      className={className}
      href={version ? `${href}?${HOME_PARAM}=${version}` : href}
      onClick={() => {
        if (version) track("home_tap", { props: { v: version, mode } });
      }}
    >
      {children}
    </Link>
  );
}

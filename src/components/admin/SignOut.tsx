"use client";

import { useRouter } from "next/navigation";

export default function SignOut() {
  const router = useRouter();
  return (
    <button
      className="btn small ghost"
      type="button"
      onClick={async () => {
        await fetch("/api/admin/session", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
        });
        router.replace("/");
      }}
    >
      Sign out
    </button>
  );
}

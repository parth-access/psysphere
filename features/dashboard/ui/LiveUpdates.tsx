"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Pages that show classes, countdowns or quiz banners. Others aren't checked. */
const WATCHED = new Set(["/dashboard", "/dashboard/teacher", "/dashboard/student", "/dashboard/classes", "/dashboard/my-classes"]);
const EVERY_MS = 10_000;

/**
 * Keeps class pages current without a manual refresh. Every few seconds while the tab is in view, and at once
 * when it comes back into view, it asks for the viewer's class fingerprint, and reloads the page's data only
 * when that changed: a class was added or edited, a quiz released, or a countdown label moved on.
 */
export function LiveUpdates() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!WATCHED.has(pathname)) return;
    let last: string | null = null;
    let busy = false;
    let stopped = false;

    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch("/api/live", { cache: "no-store" });
        if (!res.ok) return;
        const { v } = (await res.json()) as { v: string };
        if (!stopped && last !== null && v !== last) router.refresh();
        last = v;
      } catch {
        // Offline for a moment: the next check catches up.
      } finally {
        busy = false;
      }
    };

    void check();
    const timer = window.setInterval(check, EVERY_MS);
    const onShow = () => void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [pathname, router]);

  return null;
}

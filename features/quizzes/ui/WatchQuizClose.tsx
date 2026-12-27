"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Well inside the 15 seconds that late answers are still accepted (LATE_GRACE_MS). */
const EVERY_MS = 4_000;

/** Notices when the teacher closes the quiz before its time is up. Then calls `onClose`, or reloads the page to show the answers. */
export function WatchQuizClose({ quizId, onClose }: { quizId: string; onClose?: () => void }) {
  const router = useRouter();
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    let busy = false;
    let stopped = false;
    const check = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const res = await fetch(`/api/quizzes/${quizId}/open`, { cache: "no-store" });
        if (!res.ok) return;
        const { open } = (await res.json()) as { open: boolean };
        if (open || stopped) return;
        stop();
        if (closeRef.current) closeRef.current();
        else router.refresh();
      } catch {
        // Offline for a moment: the next check catches up.
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    function stop() {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    }
    return stop;
  }, [quizId, router]);

  return null;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clockText } from "@/src/domains/quizzes/rules";

/**
 * Time left until `until`, ticking every second. When it reaches zero it calls `onEnd`,
 * or reloads the page from the server so the closed view shows without a manual refresh.
 */
export function Countdown({ until, onEnd, className }: { until: string; onEnd?: () => void; className?: string }) {
  const router = useRouter();
  const end = new Date(until).getTime();
  const [left, setLeft] = useState(() => end - Date.now());
  const ended = useRef(false);
  const endRef = useRef(onEnd);
  useEffect(() => {
    endRef.current = onEnd;
  });

  useEffect(() => {
    ended.current = false;
    const tick = () => {
      const ms = end - Date.now();
      setLeft(ms);
      if (ms <= 0 && !ended.current) {
        ended.current = true;
        if (endRef.current) endRef.current();
        else router.refresh();
      }
    };
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [end, router]);

  return (
    <span className={className} role="timer" aria-live="off" suppressHydrationWarning>
      {clockText(left)}
    </span>
  );
}

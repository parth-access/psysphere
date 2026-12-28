"use client";

import { SpeedInsights } from "@vercel/speed-insights/next";

/** Reports how fast pages load for real visitors. Payment and password links hold a secret, so that part is left out. */
export function PageSpeed() {
  return (
    <SpeedInsights
      beforeSend={(event) => ({
        ...event,
        url: event.url.replace(/[?#].*$/, "").replace(/(\/join\/pay\/)[^/]+/, "$1[token]"),
      })}
    />
  );
}

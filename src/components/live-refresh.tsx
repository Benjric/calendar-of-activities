"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const INTERVAL_MS = 10_000;

/** Pages where a background refresh could disturb someone mid-task. */
const PAUSED = ["/activities/new"];

/**
 * Keeps an open page current when someone else changes the calendar.
 *
 * Every few seconds, while the tab is visible, it asks `/api/changes` for a
 * small fingerprint of the calendar. Only when that moves does it call
 * `router.refresh()`, which re-renders the Server Components in place: no
 * reload, no flash, scroll position and anything typed are kept. Switching
 * back to the tab checks at once, so a returning reader never waits.
 */
export function LiveRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const seen = useRef<string | null>(null);

  useEffect(() => {
    if (PAUSED.some((p) => pathname.startsWith(p))) return;

    let stopped = false;
    let inFlight = false;

    async function check() {
      if (stopped || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const res = await fetch("/api/changes", { cache: "no-store" });
        if (!res.ok || !res.headers.get("content-type")?.includes("json")) return;
        const { v } = (await res.json()) as { v?: string };
        if (!v) return;
        if (seen.current !== null && v !== seen.current && !stopped) {
          startTransition(() => router.refresh());
        }
        seen.current = v;
      } catch {
        // Offline or a cold start: try again on the next tick.
      } finally {
        inFlight = false;
      }
    }

    void check();
    const timer = setInterval(check, INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [pathname, router]);

  return null;
}

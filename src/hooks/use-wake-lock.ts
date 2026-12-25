"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on while `active`: a phone that locks itself drops the direct connection.
 * The browser releases the lock when the page is hidden, so it is taken again on return.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let stopped = false;
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) void next.release();
        else lock = next;
      } catch {
        // refused (battery saver, policy): the transfer still works while the screen is on
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}

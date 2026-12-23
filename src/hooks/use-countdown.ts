"use client";

import { useEffect, useState } from "react";

/**
 * Milliseconds left until `expiresAt` (server clock). `clockOffsetMs` = server − client,
 * measured when the room was loaded, so every device shows the same countdown.
 */
export function useCountdown(expiresAt: number | null, clockOffsetMs: number): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [expiresAt]);
  if (expiresAt === null) return null;
  return Math.max(0, expiresAt - (now + clockOffsetMs));
}

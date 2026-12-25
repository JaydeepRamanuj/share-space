"use client";

import { useEffect } from "react";

/**
 * On every page load, deletes files received by direct transfer whose page is gone (crash or
 * closed tab; docs/specs/13-local-transfer.md §13.4). Renders nothing.
 */
export function ReceivedFilesSweep() {
  useEffect(() => {
    void import("@/lib/direct/received-files").then((m) => m.sweepReceivedFiles()).catch(() => undefined);
  }, []);
  return null;
}

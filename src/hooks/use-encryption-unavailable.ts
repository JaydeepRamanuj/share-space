"use client";

import { useSyncExternalStore } from "react";
import { encryptionUnavailable } from "@/lib/secure-context";

const noSubscribe = () => () => {};

/** `true` in the browser when encryption is unavailable (spec 12 §10.3). Always `false` while server rendering. */
export function useEncryptionUnavailable(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => encryptionUnavailable(globalThis),
    () => false,
  );
}

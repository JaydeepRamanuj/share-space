"use client";

import { readStorage, roomKeyKey, writeStorage } from "./storage-keys";

/**
 * Read the room key once (docs/specs/03-encryption.md, D-009): take it from the link
 * fragment if there is one, cache it in sessionStorage for this room and drop it from
 * the address bar; otherwise use the cached key. Returns null if there is none.
 */
export function takeRoomKey(roomId: string): string | null {
  const fragment = window.location.hash.replace(/^#/, "");
  if (fragment) {
    writeStorage("session", roomKeyKey(roomId), fragment);
    // Keep Next's history state so back/forward still work.
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    return fragment;
  }
  return readStorage("session", roomKeyKey(roomId));
}

/** The full invite link, rebuilt for Copy link / QR / share. Built locally, never sent. */
export function roomLink(roomId: string, key: string): string {
  return `${window.location.origin}/room/${roomId}#${key}`;
}

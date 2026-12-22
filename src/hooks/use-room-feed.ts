"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, listItems, postItem } from "@/lib/api-client";
import { randomBase64Url } from "@/lib/encoding";
import { LIMITS } from "@/lib/limits";
import { mineKey, readStorage, writeStorage } from "@/lib/storage-keys";
import type { Item, ItemMeta } from "@/lib/validation";

export type PendingItem = {
  id: string;
  body: string;
  meta: string;
  /** Client clock, ms. */
  createdAt: number;
  status: "sending" | "failed";
  error?: string;
};

export type SendResult = { ok: true } | { ok: false; message: string };

type Options = {
  roomId: string;
  /** Polling runs only while enabled (room loaded and not expired). */
  enabled: boolean;
  /** The room is gone (404/410): the caller re-checks the room and shows the status screen. */
  onGone: () => void;
};

function readMine(roomId: string): Set<string> {
  try {
    const raw = readStorage("session", mineKey(roomId));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function sendErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 410 || err.status === 404) return `${err.message} Messages can no longer be posted.`;
    return err.message;
  }
  return "Couldn't send. Try again.";
}

/**
 * The room feed (docs/specs/02-rooms.md): polls every 3 s while the tab is visible,
 * fetches at once on focus, backs off to 10 s when offline, and sends with an
 * optimistic item that can be retried (the item id makes retries idempotent).
 */
export function useRoomFeed({ roomId, enabled, onGone }: Options) {
  const [items, setItems] = useState<Item[]>([]);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [mine, setMine] = useState<Set<string>>(() => new Set());

  const nextRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlightRef = useRef(false);
  const activeRef = useRef(false);
  const pollRef = useRef<() => Promise<void>>(async () => {});
  const onGoneRef = useRef(onGone);
  useEffect(() => {
    onGoneRef.current = onGone;
  }, [onGone]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is browser-only
    setMine(readMine(roomId));
  }, [roomId]);

  const merge = useCallback((incoming: Item[]) => {
    if (incoming.length === 0) return;
    setItems((prev) => {
      const byId = new Map(prev.map((i) => [i.id, i]));
      for (const i of incoming) byId.set(i.id, i);
      return [...byId.values()].sort((a, b) => a.index - b.index);
    });
    const ids = new Set(incoming.map((i) => i.id));
    setPending((prev) => (prev.some((p) => ids.has(p.id)) ? prev.filter((p) => !ids.has(p.id)) : prev));
  }, []);

  const poll = useCallback(async () => {
    if (!activeRef.current || inFlightRef.current) return;
    inFlightRef.current = true;
    clearTimeout(timerRef.current);
    let delay: number = LIMITS.feedPollMs;
    try {
      for (let page = 0; page < 50; page++) {
        const res = await listItems(roomId, nextRef.current);
        merge(res.items);
        nextRef.current = Math.max(nextRef.current, res.next);
        if (res.items.length < LIMITS.feedPageSize) break;
      }
      setOffline(false);
      setLoaded(true);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        activeRef.current = false;
        onGoneRef.current();
        return;
      }
      if (err instanceof ApiError && err.status === 429) {
        delay = Math.max(err.retryAfterMs ?? 0, LIMITS.feedPollMs);
      } else {
        // Network failure or a server error: show the banner and slow down.
        setOffline(true);
        delay = LIMITS.feedPollOfflineMs;
      }
    } finally {
      inFlightRef.current = false;
    }
    if (activeRef.current && document.visibilityState === "visible") {
      timerRef.current = setTimeout(() => void pollRef.current(), delay);
    }
  }, [roomId, merge]);

  useEffect(() => {
    pollRef.current = poll;
  }, [poll]);

  useEffect(() => {
    if (!enabled) return;
    activeRef.current = true;
    void poll();
    const wake = () => {
      if (document.visibilityState === "visible") void poll();
      else clearTimeout(timerRef.current);
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    return () => {
      activeRef.current = false;
      clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, [enabled, poll]);

  const rememberMine = useCallback(
    (id: string) => {
      setMine((prev) => {
        const next = new Set(prev).add(id);
        writeStorage("session", mineKey(roomId), JSON.stringify([...next].slice(-500)));
        return next;
      });
    },
    [roomId],
  );

  const deliver = useCallback(
    async (p: Pick<PendingItem, "id" | "body" | "meta">): Promise<SendResult> => {
      try {
        const item = await postItem(roomId, { id: p.id, meta: p.meta, body: p.body });
        rememberMine(item.id);
        merge([item]);
        return { ok: true };
      } catch (err) {
        const message = sendErrorMessage(err);
        setPending((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: "failed", error: message } : x)));
        if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
          activeRef.current = false;
          onGoneRef.current();
        }
        return { ok: false, message };
      }
    },
    [roomId, merge, rememberMine],
  );

  /** Send a text message. Phase 2: meta is plain JSON; phase 3 encrypts meta and body. */
  const send = useCallback(
    (text: string, nickname: string) => {
      const meta: ItemMeta = { nickname, type: "text" };
      const p: PendingItem = {
        id: randomBase64Url(16),
        body: text,
        meta: JSON.stringify(meta),
        createdAt: Date.now(),
        status: "sending",
      };
      rememberMine(p.id);
      setPending((prev) => [...prev, p]);
      return deliver(p);
    },
    [deliver, rememberMine],
  );

  const retry = useCallback(
    (id: string) => {
      const p = pending.find((x) => x.id === id);
      if (!p) return Promise.resolve<SendResult>({ ok: false, message: "Nothing to retry." });
      setPending((prev) => prev.map((x) => (x.id === id ? { ...x, status: "sending", error: undefined } : x)));
      return deliver(p);
    },
    [pending, deliver],
  );

  const discard = useCallback((id: string) => {
    setPending((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return { items, pending, loaded, offline, mine, send, retry, discard };
}

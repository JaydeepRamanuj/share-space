"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, listItems, postItem } from "@/lib/api-client";
import { decryptString, encryptString, type RoomCrypto } from "@/lib/crypto";
import { randomBase64Url } from "@/lib/encoding";
import { LIMITS } from "@/lib/limits";
import { mineKey, readStorage, writeStorage } from "@/lib/storage-keys";
import type { Avatar } from "@/lib/avatar";
import { itemMetaSchema, type Item, type ItemMeta } from "@/lib/validation";

/** A stored item after decryption. `meta` / `text` are null when the item couldn't be read. */
export type FeedItem = {
  id: string;
  index: number;
  /** Server clock, ms. */
  createdAt: number;
  kind: Item["kind"];
  meta: ItemMeta | null;
  /** Text items only. */
  text: string | null;
  /** File items only: ciphertext size measured by the server. */
  fileSize?: number;
};

export type PendingItem = {
  id: string;
  /** Plaintext, kept in memory only for display. */
  text: string;
  nickname: string;
  /** Chosen avatar (D-048), sent in the encrypted meta. */
  avatar?: Avatar;
  /** Snippet language id; unset for plain messages. */
  snippet?: string;
  /** Client clock, ms. */
  createdAt: number;
  status: "sending" | "failed";
  error?: string;
};

export type SendResult = { ok: true } | { ok: false; message: string };

type Options = {
  /** Room key and access token; null until the key is imported. */
  rc: RoomCrypto | null;
  /** Polling runs only while enabled (room loaded and not expired). */
  enabled: boolean;
  /** The room is gone (404/410) or the key is wrong (401): the caller re-checks the room. */
  onGone: () => void;
  /** Each poll reports the room's expiry (server clock), so an extension shows on every device. */
  onExpiresAt?: (expiresAt: number) => void;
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

/** Decrypt one item. Anything that fails (wrong key, tampering, bad JSON) gives nulls. */
export async function decryptItem(rc: RoomCrypto, item: Item): Promise<FeedItem> {
  const base = { id: item.id, index: item.index, createdAt: item.createdAt, kind: item.kind };
  if (item.kind === "file") {
    const fileBase = { ...base, text: null, fileSize: item.file.size };
    try {
      const meta = itemMetaSchema.safeParse(JSON.parse(await decryptString(rc, item.id, "meta", item.meta)));
      // A file item must say it is a file and carry its name.
      if (!meta.success || meta.data.type !== "file" || !meta.data.fileName) return { ...fileBase, meta: null };
      return { ...fileBase, meta: meta.data };
    } catch {
      return { ...fileBase, meta: null };
    }
  }
  try {
    const [metaJson, text] = await Promise.all([
      decryptString(rc, item.id, "meta", item.meta),
      decryptString(rc, item.id, "body", item.body),
    ]);
    const meta = itemMetaSchema.safeParse(JSON.parse(metaJson));
    if (!meta.success || meta.data.type === "file") return { ...base, meta: null, text: null };
    return { ...base, meta: meta.data, text };
  } catch {
    return { ...base, meta: null, text: null };
  }
}

export const isGone = (err: unknown) => err instanceof ApiError && [401, 404, 410].includes(err.status);

function sendErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 410 || err.status === 404 || err.status === 401) {
      return `${err.message} Messages can no longer be posted.`;
    }
    return err.message;
  }
  return "Couldn't send. Try again.";
}

/**
 * The room feed (docs/specs/02-rooms.md): polls every 3 s while the tab is visible,
 * fetches at once on focus, backs off to 10 s when offline, and sends with an
 * optimistic item that can be retried (the item id makes retries idempotent).
 */
export function useRoomFeed({ rc, enabled, onGone, onExpiresAt }: Options) {
  const roomId = rc?.roomId ?? "";
  const [items, setItems] = useState<FeedItem[]>([]);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [mine, setMine] = useState<Set<string>>(() => new Set());

  const nextRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlightRef = useRef(false);
  const activeRef = useRef(false);
  const pollRef = useRef<() => Promise<void>>(async () => {});
  /** Ciphertext per pending id, so a retry re-sends the same bytes (idempotent on the id). */
  const sealedRef = useRef(new Map<string, { meta: string; body: string }>());
  const onGoneRef = useRef(onGone);
  const onExpiresAtRef = useRef(onExpiresAt);
  useEffect(() => {
    onGoneRef.current = onGone;
    onExpiresAtRef.current = onExpiresAt;
  }, [onGone, onExpiresAt]);

  useEffect(() => {
    if (!roomId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is browser-only
    setMine(readMine(roomId));
  }, [roomId]);

  const merge = useCallback((incoming: FeedItem[]) => {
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
    if (!rc || !activeRef.current || inFlightRef.current) return;
    inFlightRef.current = true;
    clearTimeout(timerRef.current);
    let delay: number = LIMITS.feedPollMs;
    try {
      for (let page = 0; page < 50; page++) {
        const res = await listItems(rc, nextRef.current);
        merge(await Promise.all(res.items.map((item) => decryptItem(rc, item))));
        nextRef.current = Math.max(nextRef.current, res.next);
        onExpiresAtRef.current?.(res.expiresAt);
        if (res.items.length < LIMITS.feedPageSize) break;
      }
      setOffline(false);
      setLoaded(true);
    } catch (err) {
      if (isGone(err)) {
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
  }, [rc, merge]);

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
    async (p: Pick<PendingItem, "id" | "text" | "nickname" | "avatar" | "snippet">): Promise<SendResult> => {
      try {
        if (!rc) throw new Error("No room key");
        let sealed = sealedRef.current.get(p.id);
        if (!sealed) {
          const meta: ItemMeta =
            p.snippet === undefined
              ? { nickname: p.nickname, type: "text" }
              : { nickname: p.nickname, type: "snippet", language: p.snippet };
          if (p.avatar) meta.avatar = p.avatar;
          const [m, b] = await Promise.all([
            encryptString(rc, p.id, "meta", JSON.stringify(meta)),
            encryptString(rc, p.id, "body", p.text),
          ]);
          sealed = { meta: m, body: b };
          sealedRef.current.set(p.id, sealed);
        }
        const item = await postItem(rc, { id: p.id, ...sealed });
        sealedRef.current.delete(p.id);
        rememberMine(item.id);
        merge([await decryptItem(rc, item)]);
        return { ok: true };
      } catch (err) {
        const message = sendErrorMessage(err);
        setPending((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: "failed", error: message } : x)));
        if (isGone(err)) {
          activeRef.current = false;
          onGoneRef.current();
        }
        return { ok: false, message };
      }
    },
    [rc, merge, rememberMine],
  );

  /**
   * Send a text message, or a code snippet when `snippet` (a language id) is given.
   * Nickname, text and language are encrypted before they leave the device.
   */
  const send = useCallback(
    (text: string, nickname: string, snippet?: string, avatar?: Avatar) => {
      const p: PendingItem = {
        id: randomBase64Url(16),
        text,
        nickname,
        avatar,
        snippet,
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
    sealedRef.current.delete(id);
    setPending((prev) => prev.filter((x) => x.id !== id));
  }, []);

  /** Add items this tab just stored (e.g. a verified upload) without waiting for the next poll. */
  const addItems = useCallback(
    async (stored: Item[]) => {
      if (!rc) return;
      merge(await Promise.all(stored.map((item) => decryptItem(rc, item))));
    },
    [rc, merge],
  );

  return { items, pending, loaded, offline, mine, send, retry, discard, addItems, rememberMine };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, signUpload, uploadBlob, verifyUpload } from "@/lib/api-client";
import { encryptBytes, encryptString, type RoomCrypto } from "@/lib/crypto";
import { randomBase64Url } from "@/lib/encoding";
import { fileTooLargeMessage, noSpaceMessage, roomFullMessage } from "@/lib/file-messages";
import { ENCRYPTION_OVERHEAD_BYTES, LIMITS } from "@/lib/limits";
import type { Avatar } from "@/lib/avatar";
import type { Item, ItemMeta, RoomMeta, UploadTarget } from "@/lib/validation";
import { isGone } from "./use-room-feed";

export type UploadStage = "encrypting" | "uploading" | "verifying" | "failed";

/** One file on its way into the room (docs/specs/04-files.md: per-file progress row). */
export type UploadTask = {
  /** Stable for the row; the item id can change when an upload has to start over. */
  key: string;
  fileName: string;
  mime: string;
  /** Plaintext bytes. */
  size: number;
  nickname: string;
  avatar?: Avatar;
  /** Client clock, ms. */
  createdAt: number;
  stage: UploadStage;
  /** 0..1 while uploading. */
  progress: number;
  error?: string;
  /** False when retrying cannot help (e.g. the stored file is over the limit). */
  canRetry: boolean;
};

/** What the hook keeps per task outside React state: bytes never go into state. */
type Work = {
  file: File;
  itemId: string;
  sealed?: Uint8Array<ArrayBuffer>;
  sealedMeta?: string;
  reservation?: { id: string; expiresAt: number; target: UploadTarget };
  uploaded: boolean;
};

type Options = {
  rc: RoomCrypto | null;
  nickname: string;
  /** Chosen avatar (D-048), sent in the encrypted meta. */
  avatar?: Avatar;
  /** Latest room meta, for the quick client-side quota check. */
  meta: RoomMeta | null;
  /** A verified file item: add it to the feed and mark it as ours. */
  onStored: (item: Item) => void;
  onGone: () => void;
};

export type AddFilesResult = { accepted: number; errors: string[] };

const encryptedSize = (plain: number) => plain + ENCRYPTION_OVERHEAD_BYTES;

/** Reservations close to expiry are not worth reusing. */
const RESERVATION_MARGIN_MS = 30_000;

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Try again.";
}

/**
 * Encrypt → reserve → upload with progress → verify, for each file, in parallel.
 * A retry picks up where it failed: it re-verifies an uploaded file, re-uploads into a live
 * reservation, or starts over under a new item id.
 */
export function useFileUploads({ rc, nickname, avatar, meta, onStored, onGone }: Options) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const work = useRef(new Map<string, Work>());
  const tasksRef = useRef(tasks);
  const onStoredRef = useRef(onStored);
  const onGoneRef = useRef(onGone);
  useEffect(() => {
    tasksRef.current = tasks;
    onStoredRef.current = onStored;
    onGoneRef.current = onGone;
  }, [tasks, onStored, onGone]);

  const update = useCallback((key: string, patch: Partial<UploadTask>) => {
    setTasks((prev) => prev.map((t) => (t.key === key ? { ...t, ...patch } : t)));
  }, []);

  const run = useCallback(
    async (key: string) => {
      const w = work.current.get(key);
      const task = tasksRef.current.find((t) => t.key === key);
      if (!rc || !w || !task) return;
      try {
        if (!w.sealed) {
          update(key, { stage: "encrypting", progress: 0, error: undefined });
          const plain = new Uint8Array(await w.file.arrayBuffer());
          w.sealed = await encryptBytes(rc, w.itemId, "file", plain);
          const m: ItemMeta = {
            nickname: task.nickname,
            type: "file",
            fileName: task.fileName,
            mime: task.mime,
            size: task.size,
          };
          if (task.avatar) m.avatar = task.avatar;
          w.sealedMeta = await encryptString(rc, w.itemId, "meta", JSON.stringify(m));
        }
        if (!w.uploaded) {
          if (!w.reservation || w.reservation.expiresAt - Date.now() < RESERVATION_MARGIN_MS) {
            update(key, { stage: "uploading", progress: 0, error: undefined });
            const res = await signUpload(rc, { itemId: w.itemId, size: w.sealed.length });
            w.reservation = { id: res.reservationId, expiresAt: res.expiresAt, target: res.upload };
          }
          update(key, { stage: "uploading", progress: 0, error: undefined });
          await uploadBlob(w.reservation.target, w.sealed, (p) => update(key, { progress: p }));
          w.uploaded = true;
        }
        update(key, { stage: "verifying", progress: 1, error: undefined });
        const item = await verifyUpload(rc, {
          reservationId: w.reservation!.id,
          itemId: w.itemId,
          meta: w.sealedMeta!,
        });
        work.current.delete(key);
        setTasks((prev) => prev.filter((t) => t.key !== key));
        onStoredRef.current(item);
      } catch (err) {
        if (isGone(err)) {
          update(key, { stage: "failed", error: `${errorMessage(err)} Files can no longer be added.`, canRetry: false });
          onGoneRef.current();
          return;
        }
        let canRetry = true;
        if (err instanceof ApiError) {
          if (err.status === 413 && w.uploaded) {
            // The server measured the stored file and refused it (and deleted it).
            canRetry = false;
          } else if (err.status === 400 && w.uploaded) {
            // Verify found no upload or an expired reservation: start over under a new id.
            w.itemId = randomBase64Url(16);
            w.sealed = undefined;
            w.sealedMeta = undefined;
            w.reservation = undefined;
            w.uploaded = false;
          } else if (err.status === 409 && !w.uploaded) {
            // The blob is already there (a lost response): go on to verify next time.
            w.uploaded = true;
          }
        }
        update(key, { stage: "failed", error: errorMessage(err), canRetry });
      }
    },
    [rc, update],
  );

  /** Check and queue files. Files that can't fit are refused here with plain-words errors. */
  const addFiles = useCallback(
    (files: File[]): AddFilesResult => {
      const errors: string[] = [];
      const active = tasksRef.current.filter((t) => t.stage !== "failed");
      let count = (meta?.fileCount ?? 0) + active.length;
      let bytes = (meta?.totalBytes ?? 0) + active.reduce((sum, t) => sum + encryptedSize(t.size), 0);
      const accepted: UploadTask[] = [];
      for (const file of files) {
        if (file.size > LIMITS.maxFilePlaintextBytes) {
          errors.push(fileTooLargeMessage(file.size));
          continue;
        }
        if (count >= LIMITS.maxFilesPerRoom) {
          errors.push(roomFullMessage());
          break;
        }
        if (bytes + encryptedSize(file.size) > LIMITS.maxRoomBytes) {
          errors.push(noSpaceMessage(LIMITS.maxRoomBytes - bytes));
          continue;
        }
        count += 1;
        bytes += encryptedSize(file.size);
        const key = randomBase64Url(16);
        work.current.set(key, { file, itemId: randomBase64Url(16), uploaded: false });
        accepted.push({
          key,
          fileName: file.name || "file",
          mime: file.type || "application/octet-stream",
          size: file.size,
          nickname,
          avatar,
          createdAt: Date.now(),
          stage: "encrypting",
          progress: 0,
          canRetry: true,
        });
      }
      if (accepted.length > 0) {
        tasksRef.current = [...tasksRef.current, ...accepted];
        setTasks(tasksRef.current);
        for (const t of accepted) void run(t.key);
      }
      return { accepted: accepted.length, errors };
    },
    [meta, nickname, avatar, run],
  );

  const retry = useCallback(
    (key: string) => {
      update(key, { error: undefined, stage: "encrypting" });
      void run(key);
    },
    [run, update],
  );

  const discard = useCallback((key: string) => {
    work.current.delete(key);
    setTasks((prev) => prev.filter((t) => t.key !== key));
  }, []);

  return { tasks, addFiles, retry, discard };
}

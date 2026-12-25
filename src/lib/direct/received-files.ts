import { DIRECT } from "./protocol";

/**
 * Where received files wait until the user saves them (docs/specs/13-local-transfer.md §13.4).
 * Up to 50 MB per session stays in memory. Beyond that files go to the browser's private
 * storage (OPFS), so their size is bounded by free disk and not by memory. They are deleted
 * when the session is left; `sweepReceivedFiles` removes what a crashed page left behind.
 */

export interface FileSink {
  write(segment: Uint8Array<ArrayBuffer>): Promise<void>;
  /** All data is written: the file, readable until the session is released. */
  finish(type: string): Promise<Blob>;
  abort(): Promise<void>;
}

export type OpenSink = (size: number) => Promise<FileSink>;

export class StorageError extends Error {
  constructor(readonly reason: "space" | "storage") {
    super(reason);
  }
}

/** Why storing failed, for the message to the sender. */
export function storageReason(e: unknown): "space" | "storage" {
  if (e instanceof StorageError) return e.reason;
  return e instanceof DOMException && e.name === "QuotaExceededError" ? "space" : "storage";
}

export const openMemorySink: OpenSink = async () => {
  let parts: Blob[] = [];
  return {
    // One Blob per segment: browsers may move blobs out of the page's memory.
    write: async (segment) => void parts.push(new Blob([segment])),
    finish: async (type) => new Blob(parts, { type }),
    abort: async () => void (parts = []),
  };
};

const ROOT_DIR = "direct";
const LOCK_PREFIX = "share-space:direct:";
/** After Save the browser copies the file. Assume at least this speed, plus a minute. */
const COPY_BYTES_PER_MS = 20_000;
const COPY_GRACE_MS = 60_000;

function diskAvailable(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.storage?.getDirectory === "function" &&
    !!navigator.locks &&
    typeof FileSystemFileHandle !== "undefined" &&
    "createWritable" in FileSystemFileHandle.prototype
  );
}

type SessionDir = { dir: FileSystemDirectoryHandle; remove: () => Promise<void> };

/** The received files of one direct-transfer session. */
export class ReceivedFiles {
  private memoryUsed = 0;
  private nextId = 0;
  private session: Promise<SessionDir | null> | null = null;
  private busyUntil = 0;
  private released = false;

  open: OpenSink = async (size) => {
    if (this.memoryUsed + size > DIRECT.memoryBytes) {
      const session = await (this.session ??= this.openSession());
      if (session) return this.openDisk(session.dir, size);
    }
    this.memoryUsed += size;
    const sink = await openMemorySink(size);
    return {
      ...sink,
      abort: () => {
        this.memoryUsed -= size;
        return sink.abort();
      },
    };
  };

  /** The user saved a file: give the browser time to copy it before it is deleted. */
  saved(size: number): void {
    this.busyUntil = Math.max(this.busyUntil, Date.now() + COPY_GRACE_MS + size / COPY_BYTES_PER_MS);
  }

  /** The session was left: delete its files. Safe to call more than once. */
  release(): void {
    if (this.released) return;
    this.released = true;
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.onPageHide);
    const remove = () => void this.session?.then((s) => s?.remove());
    const wait = this.busyUntil - Date.now();
    if (wait > 0) setTimeout(remove, wait);
    else remove();
  }

  /** Closing the tab: try now (the next page load sweeps if there was no time). */
  private onPageHide = (e: PageTransitionEvent) => {
    if (!e.persisted && this.busyUntil <= Date.now()) this.release();
  };

  /** This session's folder, protected from the sweep by a Web Lock. Null: use memory. */
  private async openSession(): Promise<SessionDir | null> {
    if (!diskAvailable()) return null;
    const id = crypto.randomUUID();
    let unlock = () => undefined as void;
    try {
      const root = await navigator.storage.getDirectory();
      // The lock is taken before the folder exists, and freed by the browser if the page dies.
      await new Promise<void>((locked, failed) => {
        navigator.locks
          .request(LOCK_PREFIX + id, () => {
            locked();
            return new Promise<void>((r) => (unlock = r));
          })
          .catch(failed);
      });
      const all = await root.getDirectoryHandle(ROOT_DIR, { create: true });
      const dir = await all.getDirectoryHandle(id, { create: true });
      if (typeof window !== "undefined") window.addEventListener("pagehide", this.onPageHide);
      return {
        dir,
        remove: async () => {
          // If this fails (a file still open), the next page load removes the folder.
          await all.removeEntry(id, { recursive: true }).catch(() => undefined);
          unlock();
        },
      };
    } catch {
      unlock();
      return null; // e.g. private windows where getDirectory() is refused
    }
  }

  private async openDisk(dir: FileSystemDirectoryHandle, size: number): Promise<FileSink> {
    const { quota, usage } = await navigator.storage.estimate();
    if (quota !== undefined && quota - (usage ?? 0) < size) throw new StorageError("space");
    const name = String(this.nextId++);
    const handle = await dir.getFileHandle(name, { create: true });
    const out = await handle.createWritable();
    return {
      write: (segment) => out.write(segment),
      finish: async (type) => {
        await out.close();
        const file = await handle.getFile();
        return file.slice(0, file.size, type);
      },
      abort: async () => {
        await out.abort().catch(() => undefined);
        await dir.removeEntry(name).catch(() => undefined);
      },
    };
  }
}

/** Delete received files whose page is gone (crash, closed tab). Never throws. */
export async function sweepReceivedFiles(): Promise<void> {
  if (!diskAvailable()) return;
  try {
    const root = await navigator.storage.getDirectory();
    const all = await root.getDirectoryHandle(ROOT_DIR);
    const ids: string[] = [];
    for await (const id of all.keys()) ids.push(id);
    for (const id of ids) {
      await navigator.locks.request(LOCK_PREFIX + id, { ifAvailable: true }, async (lock) => {
        if (lock) await all.removeEntry(id, { recursive: true });
      });
    }
  } catch {
    // nothing stored, or storage refused
  }
}

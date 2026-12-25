import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MB } from "@/lib/limits";
import { ReceivedFiles, StorageError, sweepReceivedFiles } from "@/lib/direct/received-files";

/** Minimal in-memory OPFS and Web Locks: just the calls the module makes. */
class FakeFile {
  data: Uint8Array[] = [];
  kind = "file" as const;
  async createWritable() {
    const parts: Uint8Array[] = [];
    return {
      write: async (d: Uint8Array) => void parts.push(d.slice()),
      close: async () => void (this.data = parts),
      abort: async () => undefined,
    };
  }
  async getFile() {
    return new File(this.data as BlobPart[], "x");
  }
}
class FakeDir {
  kind = "directory" as const;
  entries_ = new Map<string, FakeDir | FakeFile>();
  async getDirectoryHandle(name: string, o?: { create?: boolean }) {
    if (!this.entries_.has(name)) {
      if (!o?.create) throw new DOMException("no", "NotFoundError");
      this.entries_.set(name, new FakeDir());
    }
    return this.entries_.get(name) as FakeDir;
  }
  async getFileHandle(name: string) {
    const f = new FakeFile();
    this.entries_.set(name, f);
    return f;
  }
  async removeEntry(name: string) {
    this.entries_.delete(name);
  }
  async *keys() {
    yield* [...this.entries_.keys()];
  }
}

let root: FakeDir;
let held: Set<string>;
let free: number;

beforeEach(() => {
  root = new FakeDir();
  held = new Set();
  free = 1000 * MB;
  vi.stubGlobal("FileSystemFileHandle", FakeFile);
  vi.stubGlobal("navigator", {
    storage: { getDirectory: async () => root, estimate: async () => ({ quota: free, usage: 0 }) },
    locks: {
      request: async (name: string, a: unknown, b?: unknown) => {
        const opts = (b ? a : {}) as { ifAvailable?: boolean };
        const cb = (b ?? a) as (l: object | null) => Promise<unknown>;
        if (held.has(name)) return opts.ifAvailable ? cb(null) : undefined;
        held.add(name);
        try {
          return await cb({ name });
        } finally {
          held.delete(name);
        }
      },
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const stored = () => [...((root.entries_.get("direct") as FakeDir | undefined)?.entries_ ?? new Map()).keys()];
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("ReceivedFiles", () => {
  it("keeps small files in memory and big ones on disk", async () => {
    const files = new ReceivedFiles();
    const small = await files.open(1 * MB);
    await small.write(new Uint8Array([1, 2]));
    expect(new Uint8Array(await (await small.finish("image/png")).arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    expect(stored()).toHaveLength(0);

    const big = await files.open(51 * MB);
    expect(stored()).toHaveLength(1);
    await big.write(new Uint8Array([3]));
    await big.write(new Uint8Array([4]));
    const blob = await big.finish("video/mp4");
    expect(blob.type).toBe("video/mp4");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([3, 4]));
  });

  it("counts the session's total, not just one file", async () => {
    const files = new ReceivedFiles();
    for (let i = 0; i < 5; i++) await files.open(10 * MB);
    expect(stored()).toHaveLength(0);
    await files.open(10 * MB);
    expect(stored()).toHaveLength(1);
  });

  it("refuses when the disk is too full", async () => {
    free = 60 * MB;
    await expect(new ReceivedFiles().open(61 * MB)).rejects.toEqual(new StorageError("space"));
  });

  it("falls back to memory when the browser has no private storage", async () => {
    vi.stubGlobal("FileSystemFileHandle", undefined);
    const sink = await new ReceivedFiles().open(60 * MB);
    await sink.write(new Uint8Array([9]));
    expect((await sink.finish("")).size).toBe(1);
  });

  it("deletes everything on release", async () => {
    const files = new ReceivedFiles();
    await files.open(60 * MB);
    files.release();
    await tick();
    expect(stored()).toHaveLength(0);
    expect(held.size).toBe(0);
  });

  it("waits with deleting after a recent save", async () => {
    vi.useFakeTimers();
    const files = new ReceivedFiles();
    await files.open(60 * MB);
    files.saved(60 * MB);
    files.release();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stored()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stored()).toHaveLength(0);
  });

  it("the sweep deletes files left by a crashed page but not a live session's", async () => {
    const files = new ReceivedFiles();
    await files.open(60 * MB);
    const direct = root.entries_.get("direct") as FakeDir;
    direct.entries_.set("crashed", new FakeDir());
    expect(stored()).toHaveLength(2);
    await sweepReceivedFiles();
    expect(stored()).toHaveLength(1);
    expect(stored()).not.toContain("crashed");
  });

  it("the sweep does nothing (and doesn't throw) without storage or stored files", async () => {
    await sweepReceivedFiles();
    vi.stubGlobal("navigator", {});
    await sweepReceivedFiles();
  });
});

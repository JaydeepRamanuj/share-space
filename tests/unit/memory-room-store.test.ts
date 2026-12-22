import { describe, expect, it } from "vitest";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";

function makeStore() {
  let t = 1_000_000;
  const store = new MemoryRoomStore(undefined, () => t);
  return { store, advance: (ms: number) => (t += ms), now: () => t };
}

const room = (id: string, now: number) => ({ id, createdAt: now, expiresAt: now + 60_000 });

describe("MemoryRoomStore", () => {
  it("reserves once and consumes once", async () => {
    const { store } = makeStore();
    expect(await store.reserveRoomId("a", 60_000)).toBe(true);
    expect(await store.reserveRoomId("a", 60_000)).toBe(false);
    expect(await store.consumeReservation("a")).toBe(true);
    expect(await store.consumeReservation("a")).toBe(false);
  });

  it("expires reservations", async () => {
    const { store, advance } = makeStore();
    await store.reserveRoomId("a", 60_000);
    advance(60_001);
    expect(await store.consumeReservation("a")).toBe(false);
  });

  it("creates a room only once and drops it after its key TTL", async () => {
    const { store, now, advance } = makeStore();
    expect(await store.createRoom(room("r", now()), now() + 120_000)).toBe(true);
    expect(await store.createRoom(room("r", now()), now() + 120_000)).toBe(false);
    expect(await store.getRoom("r")).toMatchObject({ id: "r", fileCount: 0, totalBytes: 0, deleted: false });
    expect(await store.reserveRoomId("r", 1000)).toBe(false);
    advance(120_000);
    expect(await store.getRoom("r")).toBeNull();
  });

  it("rate limits with a sliding window", async () => {
    const { store, advance } = makeStore();
    for (let i = 0; i < 3; i++) expect((await store.rateLimit("k", 3, 10_000)).ok).toBe(true);
    const blocked = await store.rateLimit("k", 3, 10_000);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterMs).toBe(10_000);
    expect((await store.rateLimit("other", 3, 10_000)).ok).toBe(true);
    advance(10_001);
    expect((await store.rateLimit("k", 3, 10_000)).ok).toBe(true);
  });
});

describe("MemoryRoomStore upload quota under concurrency", () => {
  const limits = { maxFiles: 20, maxBytes: 50 * 1024 * 1024 };
  const id = () => Math.random().toString(36).slice(2);

  it("never reserves more than 20 files at once", async () => {
    const { store, now } = makeStore();
    await store.createRoom(room("r", now()), now() + 120_000);
    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        store.reserveUpload(
          "r",
          { reservationId: id(), itemId: id(), size: 1, expiresAt: now() + 60_000 },
          limits,
          now(),
          now() + 120_000,
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(20);
    expect(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "files")).toBe(true);
  });

  it("never reserves more than 50 MB at once", async () => {
    const { store, now } = makeStore();
    await store.createRoom(room("r", now()), now() + 120_000);
    const size = 10 * 1024 * 1024;
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.reserveUpload(
          "r",
          { reservationId: id(), itemId: id(), size, expiresAt: now() + 60_000 },
          limits,
          now(),
          now() + 120_000,
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(5);
  });
});

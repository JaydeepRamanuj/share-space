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

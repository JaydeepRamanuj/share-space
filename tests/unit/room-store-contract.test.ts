import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { RoomStore } from "@/lib/server/room-store/types";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { UpstashRoomStore } from "@/lib/server/room-store/upstash";

/**
 * The same behaviour for every RoomStore driver. Upstash runs only with RUN_CLOUD_TESTS=1
 * and UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN set (docs/specs/11-testing.md).
 */
const drivers: Array<[string, () => RoomStore, boolean]> = [
  ["memory", () => new MemoryRoomStore(), true],
  [
    "upstash",
    () => UpstashRoomStore.fromEnv(process.env.UPSTASH_REDIS_REST_URL!, process.env.UPSTASH_REDIS_REST_TOKEN!),
    process.env.RUN_CLOUD_TESTS === "1",
  ],
];

const newId = () => randomBytes(16).toString("base64url");

for (const [name, make, enabled] of drivers) {
  describe.runIf(enabled)(`RoomStore contract: ${name}`, () => {
    it("reservation lifecycle", async () => {
      const store = make();
      const id = newId();
      expect(await store.reserveRoomId(id, 60_000)).toBe(true);
      expect(await store.reserveRoomId(id, 60_000)).toBe(false);
      expect(await store.consumeReservation(id)).toBe(true);
      expect(await store.consumeReservation(id)).toBe(false);
    });

    it("creates a room once and reads it back", async () => {
      const store = make();
      const id = newId();
      const now = Date.now();
      const room = { id, createdAt: now, expiresAt: now + 60_000, accessHash: "a".repeat(43) };
      expect(await store.createRoom(room, now + 120_000)).toBe(true);
      expect(await store.createRoom(room, now + 120_000)).toBe(false);
      expect(await store.getRoom(id)).toEqual({
        ...room,
        fileCount: 0,
        totalBytes: 0,
        deleted: false,
        ownerHash: undefined,
      });
      expect(await store.reserveRoomId(id, 1000)).toBe(false);
      expect(await store.getRoom(newId())).toBeNull();
    });

    it("appends items with sequential indexes and lists them by since", async () => {
      const store = make();
      const roomId = newId();
      const now = Date.now();
      const ttl = now + 120_000;
      for (let i = 0; i < 5; i++) {
        const res = await store.appendItem(
          roomId,
          { id: newId(), createdAt: now + i, kind: "text", meta: `m${i}`, body: `b${i}` },
          ttl,
        );
        expect(res.created).toBe(true);
        expect(res.item.index).toBe(i);
      }
      const all = await store.listItems(roomId, 0, 100);
      expect(all.map((i) => i.index)).toEqual([0, 1, 2, 3, 4]);
      expect(all[2]).toMatchObject({ kind: "text", meta: "m2", body: "b2", createdAt: now + 2 });
      expect((await store.listItems(roomId, 3, 100)).map((i) => i.body)).toEqual(["b3", "b4"]);
      expect((await store.listItems(roomId, 1, 2)).map((i) => i.index)).toEqual([1, 2]);
      expect(await store.listItems(roomId, 5, 100)).toEqual([]);
      expect(await store.listItems(newId(), 0, 100)).toEqual([]);
    });

    it("appendItem is idempotent on the item id", async () => {
      const store = make();
      const roomId = newId();
      const ttl = Date.now() + 120_000;
      const item = { id: newId(), createdAt: Date.now(), kind: "text" as const, meta: "m", body: "first" };
      const a = await store.appendItem(roomId, item, ttl);
      const b = await store.appendItem(roomId, { ...item, body: "second" }, ttl);
      expect(a.created).toBe(true);
      expect(b.created).toBe(false);
      expect(b.item).toEqual(a.item);
      expect(await store.listItems(roomId, 0, 100)).toHaveLength(1);
    });

    it("rate limits", async () => {
      const store = make();
      const key = `test:${newId()}`;
      expect((await store.rateLimit(key, 2, 60_000)).ok).toBe(true);
      expect((await store.rateLimit(key, 2, 60_000)).ok).toBe(true);
      const third = await store.rateLimit(key, 2, 60_000);
      expect(third.ok).toBe(false);
    });
  });
}

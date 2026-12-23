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
      expect((await store.listItems(roomId, 3, 100)).map((i) => (i.kind === "text" ? i.body : null))).toEqual([
        "b3",
        "b4",
      ]);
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

    describe("upload quota", () => {
      const limits = { maxFiles: 3, maxBytes: 1000 };
      async function liveRoom(store: RoomStore) {
        const id = newId();
        const now = Date.now();
        await store.createRoom({ id, createdAt: now, expiresAt: now + 60_000 }, now + 120_000);
        return { id, now, ttl: now + 120_000 };
      }
      const upload = (size: number, now: number, expiresIn = 60_000) => ({
        reservationId: newId(),
        itemId: newId(),
        size,
        expiresAt: now + expiresIn,
      });
      const fileItem = (id: string, size: number, now: number) => ({
        id,
        createdAt: now,
        kind: "file" as const,
        meta: "m",
        file: { size },
      });

      it("reserves within limits, counts pending uploads, and refuses duplicates", async () => {
        const store = make();
        const { id, now, ttl } = await liveRoom(store);
        const a = upload(400, now);
        expect(await store.reserveUpload(id, a, limits, now, ttl)).toEqual({ ok: true });
        expect(await store.reserveUpload(id, { ...upload(10, now), itemId: a.itemId }, limits, now, ttl)).toEqual({
          ok: false,
          reason: "duplicate",
        });
        expect(await store.reserveUpload(id, upload(601, now), limits, now, ttl)).toEqual({
          ok: false,
          reason: "bytes",
        });
        expect((await store.reserveUpload(id, upload(300, now), limits, now, ttl)).ok).toBe(true);
        expect((await store.reserveUpload(id, upload(100, now), limits, now, ttl)).ok).toBe(true);
        expect(await store.reserveUpload(id, upload(1, now), limits, now, ttl)).toEqual({ ok: false, reason: "files" });
        expect(await store.getUpload(id, a.reservationId, now)).toEqual(a);
      });

      it("expired reservations stop counting", async () => {
        const store = make();
        const { id, now, ttl } = await liveRoom(store);
        const a = upload(1000, now, 1_000);
        expect((await store.reserveUpload(id, a, limits, now, ttl)).ok).toBe(true);
        expect((await store.reserveUpload(id, upload(1, now), limits, now, ttl)).ok).toBe(false);
        const later = now + 2_000;
        expect(await store.getUpload(id, a.reservationId, later)).toBeNull();
        expect((await store.reserveUpload(id, upload(1000, later), limits, later, ttl)).ok).toBe(true);
      });

      it("commits with the measured size, idempotently, and updates the room", async () => {
        const store = make();
        const { id, now, ttl } = await liveRoom(store);
        const a = upload(100, now);
        await store.reserveUpload(id, a, limits, now, ttl);
        const res = await store.commitUpload(id, a.reservationId, fileItem(a.itemId, 120, now), limits, now, ttl);
        expect(res).toMatchObject({ ok: true, created: true, item: { id: a.itemId, kind: "file", file: { size: 120 } } });
        const again = await store.commitUpload(id, a.reservationId, fileItem(a.itemId, 120, now), limits, now, ttl);
        expect(again).toMatchObject({ ok: true, created: false, item: { id: a.itemId, index: 0 } });
        expect(await store.getRoom(id)).toMatchObject({ fileCount: 1, totalBytes: 120 });
        expect(await store.getItem(id, a.itemId)).toMatchObject({ kind: "file", file: { size: 120 } });
        expect(await store.getUpload(id, a.reservationId, now)).toBeNull();
        expect(await store.getItem(id, newId())).toBeNull();
      });

      it("refuses a commit whose real size overflows the room, and releases it", async () => {
        const store = make();
        const { id, now, ttl } = await liveRoom(store);
        const a = upload(500, now);
        const b = upload(400, now);
        await store.reserveUpload(id, a, limits, now, ttl);
        await store.reserveUpload(id, b, limits, now, ttl);
        // b declared 400 but stored 600: 500 pending + 600 > 1000.
        expect(await store.commitUpload(id, b.reservationId, fileItem(b.itemId, 600, now), limits, now, ttl)).toEqual({
          ok: false,
          reason: "bytes",
        });
        expect(await store.getUpload(id, b.reservationId, now)).toBeNull();
        expect(await store.commitUpload(id, b.reservationId, fileItem(b.itemId, 400, now), limits, now, ttl)).toEqual({
          ok: false,
          reason: "no_reservation",
        });
        expect(await store.getRoom(id)).toMatchObject({ fileCount: 0, totalBytes: 0 });
      });

      it("releaseUpload frees the quota", async () => {
        const store = make();
        const { id, now, ttl } = await liveRoom(store);
        const a = upload(1000, now);
        await store.reserveUpload(id, a, limits, now, ttl);
        await store.releaseUpload(id, a.reservationId);
        expect((await store.reserveUpload(id, upload(1000, now), limits, now, ttl)).ok).toBe(true);
      });
    });

    it("extendRoom moves a live room's expiry forward only", async () => {
      const store = make();
      const id = newId();
      const now = Date.now();
      const room = { id, createdAt: now, expiresAt: now + 60_000 };
      await store.createRoom(room, now + 120_000);
      await store.appendItem(id, { id: newId(), createdAt: now, kind: "text", meta: "m", body: "b" }, now + 120_000);
      expect(await store.extendRoom(id, now + 300_000, now + 400_000, now)).toEqual({ ok: true, expiresAt: now + 300_000 });
      expect((await store.getRoom(id))!.expiresAt).toBe(now + 300_000);
      // Never lowered.
      expect(await store.extendRoom(id, now + 100_000, now + 200_000, now)).toEqual({ ok: true, expiresAt: now + 300_000 });
      expect((await store.getRoom(id))!.expiresAt).toBe(now + 300_000);
      expect(await store.listItems(id, 0, 10)).toHaveLength(1);
      // Expired at `now`, deleted, or missing: nothing changes.
      expect(await store.extendRoom(id, now + 900_000, now + 900_000, now + 300_000)).toEqual({ ok: false, reason: "expired" });
      await store.markDeleted(id);
      expect(await store.extendRoom(id, now + 900_000, now + 900_000, now)).toEqual({ ok: false, reason: "deleted" });
      expect((await store.getRoom(id))!.expiresAt).toBe(now + 300_000);
      expect(await store.extendRoom(newId(), now + 900_000, now + 900_000, now)).toEqual({ ok: false, reason: "not_found" });
    });

    it("markDeleted flags a room and never creates one", async () => {
      const store = make();
      const id = newId();
      await store.markDeleted(id);
      expect(await store.getRoom(id)).toBeNull();
      const now = Date.now();
      await store.createRoom({ id, createdAt: now, expiresAt: now + 600_000, ownerHash: "h" }, now + 3_600_000);
      await store.markDeleted(id);
      expect((await store.getRoom(id))?.deleted).toBe(true);
    });

    it("purgeRoom removes items and pending uploads, keeping a tombstone without hashes", async () => {
      const store = make();
      const id = newId();
      const now = Date.now();
      const ttl = now + 3_600_000;
      await store.createRoom(
        { id, createdAt: now, expiresAt: now + 600_000, accessHash: "a", ownerHash: "o" },
        ttl,
      );
      await store.appendItem(id, { id: newId(), createdAt: now, kind: "text", meta: "m", body: "b" }, ttl);
      const reservationId = newId();
      const limits = { maxFiles: 20, maxBytes: 1_000_000 };
      await store.reserveUpload(id, { reservationId, itemId: newId(), size: 10, expiresAt: now + 60_000 }, limits, now, ttl);
      await store.markDeleted(id);
      await store.purgeRoom(id, { keepTombstone: true });
      await store.purgeRoom(id, { keepTombstone: true }); // idempotent
      const room = await store.getRoom(id);
      expect(room).toMatchObject({ id, deleted: true, expiresAt: now + 600_000, fileCount: 0, totalBytes: 0 });
      expect(room?.accessHash).toBeUndefined();
      expect(room?.ownerHash).toBeUndefined();
      expect(await store.listItems(id, 0, 100)).toEqual([]);
      expect(await store.getUpload(id, reservationId, now)).toBeNull();
      await store.purgeRoom(id, { keepTombstone: false });
      expect(await store.getRoom(id)).toBeNull();
      await store.purgeRoom(newId(), { keepTombstone: true }); // unknown room: no error, nothing created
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

describe.runIf(process.env.RUN_CLOUD_TESTS === "1")("Upstash extendRoom key TTLs", () => {
  it("moves the TTL of every room key in one step", async () => {
    const { Redis } = await import("@upstash/redis");
    const url = process.env.UPSTASH_REDIS_REST_URL!;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
    const redis = new Redis({ url, token, automaticDeserialization: false });
    const store = UpstashRoomStore.fromEnv(url, token);
    const id = newId();
    const now = Date.now();
    await store.createRoom({ id, createdAt: now, expiresAt: now + 60_000 }, now + 120_000);
    await store.appendItem(id, { id: newId(), createdAt: now, kind: "text", meta: "m", body: "b" }, now + 120_000);
    await store.reserveUpload(
      id,
      { reservationId: newId(), itemId: newId(), size: 1, expiresAt: now + 60_000 },
      { maxFiles: 20, maxBytes: 1000 },
      now,
      now + 120_000,
    );
    await store.extendRoom(id, now + 600_000, now + 3_600_000, now);
    for (const key of [`room:${id}`, `room:${id}:items`, `room:${id}:itemids`, `room:${id}:pending`]) {
      // PTTL counts from the call, so allow for the round trips since `now`.
      const ttl = await redis.pttl(key);
      expect(ttl).toBeGreaterThan(3_600_000 - 30_000);
      expect(ttl).toBeLessThanOrEqual(3_600_000);
    }
    await store.purgeRoom(id, { keepTombstone: false });
  });
});

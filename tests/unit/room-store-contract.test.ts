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

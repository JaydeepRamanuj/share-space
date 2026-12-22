import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { RATE_LIMITS, ROOM_KEY_GRACE_MS } from "@/lib/limits";
import { cleanupRoom } from "@/lib/server/cleanup";
import { setBlobStoreForTests } from "@/lib/server/blob-store";
import { LocalBlobStore } from "@/lib/server/blob-store/local";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { SECOND_SWEEP_DELAY_MS } from "@/lib/server/rooms";
import { setSchedulerForTests } from "@/lib/server/scheduler";
import { POST as reservePOST } from "@/app/api/rooms/reserve/route";
import { POST as createPOST } from "@/app/api/rooms/route";
import { DELETE as roomDELETE, GET as roomGET, PATCH as roomPATCH } from "@/app/api/rooms/[roomId]/route";
import { GET as itemsGET } from "@/app/api/rooms/[roomId]/items/route";
import { extendRoomResponseSchema, listItemsResponseSchema, roomMetaSchema } from "@/lib/validation";
import { FakeScheduler } from "./fake-scheduler";
import { roomSecrets } from "./room-auth";

const MIN = 60_000;
let store: MemoryRoomStore;
let scheduler: FakeScheduler;

const newId = () => randomBytes(16).toString("base64url");
const params = (roomId: string) => ({ params: Promise.resolve({ roomId }) });

function req(p: string, init: RequestInit & { ip?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", init.ip ?? "203.0.113.40");
  if (init.body) headers.set("content-type", "application/json");
  return new Request(`http://localhost${p}`, { ...init, headers });
}

async function newRoom(durationMinutes = 10) {
  const { roomId } = await (await reservePOST(req("/api/rooms/reserve", { method: "POST" }))).json();
  const s = await roomSecrets(roomId);
  const res = await createPOST(
    req("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ roomId, durationMinutes, accessHash: s.accessHash, ownerHash: s.ownerHash }),
    }),
  );
  const { expiresAt } = await res.json();
  return { roomId: roomId as string, expiresAt: expiresAt as number, ...s };
}

function extend(roomId: string, token: string | undefined, body: unknown, ip?: string) {
  const headers: Record<string, string> = token ? { "x-owner-token": token } : {};
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return roomPATCH(req(`/api/rooms/${roomId}`, { method: "PATCH", headers, body: raw, ip }), params(roomId));
}

beforeEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_800_000_000_000);
  store = new MemoryRoomStore();
  scheduler = new FakeScheduler();
  setRoomStoreForTests(store);
  setSchedulerForTests(scheduler);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetEnvCache();
  setRoomStoreForTests(undefined);
  setSchedulerForTests(undefined);
  setBlobStoreForTests(undefined);
});

describe("PATCH /api/rooms/:id (extend)", () => {
  it("auth matrix: 401 without or with a malformed owner token, 403 for a wrong one, 404 unknown", async () => {
    const room = await newRoom();
    expect((await extend(room.roomId, undefined, { addMinutes: 10 })).status).toBe(401);
    expect((await extend(room.roomId, "short", { addMinutes: 10 })).status).toBe(401);
    // The access token is not the owner token.
    expect((await extend(room.roomId, room.accessToken, { addMinutes: 10 })).status).toBe(403);
    expect((await extend(newId(), room.ownerToken, { addMinutes: 10 })).status).toBe(404);
    expect((await extend("not a room id", room.ownerToken, { addMinutes: 10 })).status).toBe(404);
    expect((await store.getRoom(room.roomId))!.expiresAt).toBe(room.expiresAt);
  });

  it("adds the minutes, reschedules both sweeps and moves every key's TTL", async () => {
    const room = await newRoom(10);
    const now = Date.now();
    await store.appendItem(room.roomId, { id: newId(), createdAt: now, kind: "text", meta: "m", body: "b" }, room.expiresAt + ROOM_KEY_GRACE_MS);
    scheduler.jobs.length = 0;

    const res = await extend(room.roomId, room.ownerToken, { addMinutes: 30 });
    expect(res.status).toBe(200);
    const body = extendRoomResponseSchema.parse(await res.json());
    const target = room.expiresAt + 30 * MIN;
    expect(body).toEqual({ expiresAt: target, serverNow: now, extended: true });
    expect((await store.getRoom(room.roomId))!.expiresAt).toBe(target);
    expect(store.keyTtls(room.roomId)).toEqual({ room: target + ROOM_KEY_GRACE_MS, items: target + ROOM_KEY_GRACE_MS });
    expect(scheduler.jobs).toEqual([
      { roomId: room.roomId, at: target, sweep: 1 },
      { roomId: room.roomId, at: target + SECOND_SWEEP_DELAY_MS, sweep: 2 },
    ]);

    // The old job, firing at the old expiry, finds a live room and does nothing.
    vi.setSystemTime(room.expiresAt);
    const blobs = new LocalBlobStore("/nonexistent-share-space-test");
    expect(await cleanupRoom({ store, blobs }, room.roomId, "expired")).toBe("not_due");
    expect(await store.listItems(room.roomId, 0, 10)).toHaveLength(1);
    // Past the old key TTL, the room and its items are still there.
    vi.setSystemTime(room.expiresAt + ROOM_KEY_GRACE_MS + 1);
    expect(await store.getRoom(room.roomId)).not.toBeNull();
  });

  it("never leaves more than ROOM_MAX_MINUTES (default 120) from now", async () => {
    const room = await newRoom(60);
    const now = Date.now();
    const first = extendRoomResponseSchema.parse(await (await extend(room.roomId, room.ownerToken, { addMinutes: 120 })).json());
    expect(first).toMatchObject({ expiresAt: now + 120 * MIN, extended: true });
    // Already at the max: nothing changes and nothing is scheduled.
    scheduler.jobs.length = 0;
    const again = extendRoomResponseSchema.parse(await (await extend(room.roomId, room.ownerToken, { addMinutes: 10 })).json());
    expect(again).toMatchObject({ expiresAt: now + 120 * MIN, extended: false });
    expect(scheduler.jobs).toEqual([]);
    // Seconds later, the gain is under a minute: still "at the max".
    vi.setSystemTime(now + 30_000);
    const soon = extendRoomResponseSchema.parse(await (await extend(room.roomId, room.ownerToken, { addMinutes: 10 })).json());
    expect(soon).toMatchObject({ expiresAt: now + 120 * MIN, extended: false });
    expect(scheduler.jobs).toEqual([]);
    // Later, the owner can top it up to the max again.
    vi.setSystemTime(now + 30 * MIN);
    const later = extendRoomResponseSchema.parse(await (await extend(room.roomId, room.ownerToken, { addMinutes: 60 })).json());
    expect(later).toMatchObject({ expiresAt: now + 150 * MIN, extended: true });
  });

  it("follows ROOM_MAX_MINUTES", async () => {
    vi.stubEnv("ROOM_MAX_MINUTES", "30");
    resetEnvCache();
    const room = await newRoom(10);
    expect((await extend(room.roomId, room.ownerToken, { addMinutes: 60 })).status).toBe(400);
    const res = extendRoomResponseSchema.parse(await (await extend(room.roomId, room.ownerToken, { addMinutes: 30 })).json());
    expect(res.expiresAt).toBe(Date.now() + 30 * MIN);
  });

  it("validates the body: bounds, integers, strict, JSON, 8 KB cap", async () => {
    const room = await newRoom();
    for (const body of [
      { addMinutes: 4 },
      { addMinutes: 0 },
      { addMinutes: -10 },
      { addMinutes: 121 },
      { addMinutes: 10.5 },
      { addMinutes: "10" },
      {},
      { addMinutes: 10, extra: 1 },
      "not json",
    ]) {
      expect((await extend(room.roomId, room.ownerToken, body)).status).toBe(400);
    }
    expect((await extend(room.roomId, room.ownerToken, { addMinutes: 10, pad: "x".repeat(9000) })).status).toBe(413);
    expect((await store.getRoom(room.roomId))!.expiresAt).toBe(room.expiresAt);
  });

  it("has no effect on an expired or deleted room (410)", async () => {
    const room = await newRoom(10);
    vi.setSystemTime(room.expiresAt);
    const res = await extend(room.roomId, room.ownerToken, { addMinutes: 10 });
    expect(res.status).toBe(410);
    expect((await res.json()).error.message).toMatch(/expired/i);
    expect((await store.getRoom(room.roomId))!.expiresAt).toBe(room.expiresAt);

    vi.setSystemTime(1_800_000_000_000);
    const other = await newRoom(10);
    setBlobStoreForTests(new LocalBlobStore("/nonexistent-share-space-test"));
    const del = await roomDELETE(
      req(`/api/rooms/${other.roomId}`, { method: "DELETE", headers: { "x-owner-token": other.ownerToken } }),
      params(other.roomId),
    );
    expect(del.status).toBe(204);
    scheduler.jobs.length = 0;
    const gone = await extend(other.roomId, other.ownerToken, { addMinutes: 10 });
    expect(gone.status).toBe(410);
    expect((await gone.json()).error.message).toMatch(/deleted/i);
    expect(scheduler.jobs).toEqual([]);
  });

  it("answers 500 and leaves the room as it was when scheduling fails", async () => {
    const room = await newRoom(10);
    scheduler.fail = true;
    expect((await extend(room.roomId, room.ownerToken, { addMinutes: 10 })).status).toBe(500);
    expect((await store.getRoom(room.roomId))!.expiresAt).toBe(room.expiresAt);
  });

  it("rate limits 10 per 10 minutes per IP per room", async () => {
    expect(RATE_LIMITS.roomExtend).toEqual({ limit: 10, windowMs: 10 * MIN });
    const room = await newRoom(10);
    for (let i = 0; i < 10; i++) {
      expect((await extend(room.roomId, room.ownerToken, { addMinutes: 5 }, "198.51.100.1")).status).toBe(200);
    }
    const limited = await extend(room.roomId, room.ownerToken, { addMinutes: 5 }, "198.51.100.1");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    // Another IP still can.
    expect((await extend(room.roomId, room.ownerToken, { addMinutes: 5 }, "198.51.100.2")).status).toBe(200);
  });

  it("other devices see the new expiry in the feed and room meta", async () => {
    const room = await newRoom(10);
    const auth = { headers: { "x-room-token": room.accessToken } };
    const feed = async () =>
      listItemsResponseSchema.parse(await (await itemsGET(req(`/api/rooms/${room.roomId}/items?since=0`, auth), params(room.roomId))).json());
    expect((await feed()).expiresAt).toBe(room.expiresAt);
    await extend(room.roomId, room.ownerToken, { addMinutes: 10 });
    expect((await feed()).expiresAt).toBe(room.expiresAt + 10 * MIN);
    const meta = roomMetaSchema.parse(await (await roomGET(req(`/api/rooms/${room.roomId}`, auth), params(room.roomId))).json());
    expect(meta.expiresAt).toBe(room.expiresAt + 10 * MIN);
    expect(meta.durationBounds).toEqual({ min: 5, max: 120 });
  });
});

import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { setBlobStoreForTests } from "@/lib/server/blob-store";
import { CloudinaryBlobStore } from "@/lib/server/blob-store/cloudinary";
import { LocalBlobStore } from "@/lib/server/blob-store/local";
import { cleanupRoom } from "@/lib/server/cleanup";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { SECOND_SWEEP_DELAY_MS } from "@/lib/server/rooms";
import { setSchedulerForTests } from "@/lib/server/scheduler";
import { LocalScheduler } from "@/lib/server/scheduler/local";
import { QStashScheduler } from "@/lib/server/scheduler/qstash";
import { POST as reservePOST } from "@/app/api/rooms/reserve/route";
import { POST as createPOST } from "@/app/api/rooms/route";
import { DELETE as roomDELETE, GET as roomGET } from "@/app/api/rooms/[roomId]/route";
import { POST as cleanupPOST } from "@/app/api/cleanup/route";
import { FakeScheduler } from "./fake-scheduler";
import { roomSecrets } from "./room-auth";

let store: MemoryRoomStore;
let blobs: LocalBlobStore;
let dir: string;
let scheduler: FakeScheduler;

const newId = () => randomBytes(16).toString("base64url");
const params = (roomId: string) => ({ params: Promise.resolve({ roomId }) });

function req(p: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", "203.0.113.30");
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
  return { res, roomId: roomId as string, ...s };
}

/** A room with one text item, one stored blob and one pending upload. */
async function filledRoom() {
  const room = await newRoom();
  const now = Date.now();
  const ttl = now + 3 * 60 * 60_000;
  await store.appendItem(room.roomId, { id: newId(), createdAt: now, kind: "text", meta: "m", body: "b" }, ttl);
  const itemId = newId();
  await blobs.write(room.roomId, itemId, new Uint8Array(100));
  await store.reserveUpload(
    room.roomId,
    { reservationId: newId(), itemId: newId(), size: 10, expiresAt: now + 60_000 },
    { maxFiles: 20, maxBytes: 1_000_000 },
    now,
    ttl,
  );
  return { ...room, itemId };
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetEnvCache();
  store = new MemoryRoomStore();
  dir = await mkdtemp(path.join(tmpdir(), "share-space-cleanup-"));
  blobs = new LocalBlobStore(dir);
  scheduler = new FakeScheduler();
  setRoomStoreForTests(store);
  setBlobStoreForTests(blobs);
  setSchedulerForTests(scheduler);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetEnvCache();
  setRoomStoreForTests(undefined);
  setBlobStoreForTests(undefined);
  setSchedulerForTests(undefined);
  await rm(dir, { recursive: true, force: true });
});

describe("cleanupRoom", () => {
  it("removes items, pending uploads and blobs, and is idempotent", async () => {
    const room = await filledRoom();
    const expiresAt = (await store.getRoom(room.roomId))!.expiresAt;
    const after = expiresAt + 1;
    expect(await cleanupRoom({ store, blobs }, room.roomId, "expired", after)).toBe("cleaned");
    expect(await cleanupRoom({ store, blobs }, room.roomId, "expired", after)).toBe("cleaned");
    expect(await blobs.stat(room.roomId, room.itemId)).toBeNull();
    expect(await store.listItems(room.roomId, 0, 100)).toEqual([]);
    const dump = store.dump();
    expect(dump.items).toEqual([]);
    // Only a tombstone is left: no token hashes, so nothing can authenticate against it.
    const tomb = dump.rooms.find((r) => r.id === room.roomId);
    expect(tomb).toMatchObject({ deleted: false, fileCount: 0, totalBytes: 0 });
    expect(tomb?.accessHash).toBeUndefined();
    expect(tomb?.ownerHash).toBeUndefined();
  });

  it("works on a room that is already gone or never existed", async () => {
    expect(await cleanupRoom({ store, blobs }, newId(), "expired")).toBe("cleaned");
    expect(await cleanupRoom({ store, blobs }, "../../etc", "owner")).toBe("cleaned");
  });

  it("never cleans a live room on a scheduled (early) call", async () => {
    const room = await filledRoom();
    expect(await cleanupRoom({ store, blobs }, room.roomId, "expired")).toBe("not_due");
    expect(await blobs.stat(room.roomId, room.itemId)).toEqual({ bytes: 100 });
    expect(await store.listItems(room.roomId, 0, 100)).toHaveLength(1);
  });

  it("the local scheduler runs cleanup when the timer fires", async () => {
    vi.useFakeTimers();
    const job = vi.fn(async () => {});
    const local = new LocalScheduler(job);
    await local.scheduleCleanup("r", Date.now() + 60_000, 1);
    expect(job).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(job).toHaveBeenCalledWith("r", 1);
    expect(await local.verifyCallback()).toBe(false);
  });
});

describe("POST /api/rooms schedules cleanup", () => {
  it("schedules two sweeps: at expiry and one hour later", async () => {
    const room = await newRoom();
    const { expiresAt } = await room.res.json();
    expect(scheduler.jobs).toEqual([
      { roomId: room.roomId, at: expiresAt, sweep: 1 },
      { roomId: room.roomId, at: expiresAt + SECOND_SWEEP_DELAY_MS, sweep: 2 },
    ]);
  });

  it("fails with 500 and removes the room when scheduling fails", async () => {
    scheduler.fail = true;
    const room = await newRoom();
    expect(room.res.status).toBe(500);
    expect(await store.getRoom(room.roomId)).toBeNull();
  });
});

describe("DELETE /api/rooms/:id (owner)", () => {
  const del = (roomId: string, token?: string) =>
    roomDELETE(req(`/api/rooms/${roomId}`, { method: "DELETE", headers: token ? { "x-owner-token": token } : {} }), params(roomId));

  it("needs the owner token: 401 without it, 403 when it doesn't match", async () => {
    const room = await filledRoom();
    expect((await del(room.roomId)).status).toBe(401);
    expect((await del(room.roomId, "short")).status).toBe(401);
    // The access token is not the owner token.
    expect((await del(room.roomId, room.accessToken)).status).toBe(403);
    expect(await blobs.stat(room.roomId, room.itemId)).toEqual({ bytes: 100 });
  });

  it("deletes everything; members then get 410 'deleted'", async () => {
    const room = await filledRoom();
    const res = await del(room.roomId, room.ownerToken);
    expect(res.status).toBe(204);
    expect(await blobs.stat(room.roomId, room.itemId)).toBeNull();
    expect(await store.listItems(room.roomId, 0, 100)).toEqual([]);
    const get = await roomGET(req(`/api/rooms/${room.roomId}`, { headers: { "x-room-token": room.accessToken } }), params(room.roomId));
    expect(get.status).toBe(410);
    expect((await get.json()).error.message).toMatch(/deleted/i);
    // A second delete finds a deleted room.
    expect((await del(room.roomId, room.ownerToken)).status).toBe(410);
    // The scheduled sweeps later find nothing to do and succeed.
    expect(await cleanupRoom({ store, blobs }, room.roomId, "expired")).toBe("cleaned");
  });

  it("404 for an unknown room", async () => {
    expect((await del(newId(), randomBytes(32).toString("base64url"))).status).toBe(404);
  });
});

/** A QStash-style signature: an HS256 JWT over the URL and the body's SHA-256. */
function sign(key: string, url: string, body: string, opts: { exp?: number } = {}) {
  const b64 = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = b64({ alg: "HS256", typ: "JWT" });
  const payload = b64({
    iss: "Upstash",
    sub: url,
    exp: opts.exp ?? now + 300,
    nbf: now - 1,
    iat: now,
    jti: newId(),
    body: createHash("sha256").update(body).digest("base64url"),
  });
  const sig = createHmac("sha256", key).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}

describe("POST /api/cleanup", () => {
  const CURRENT = "sig_current_test_key";
  const NEXT = "sig_next_test_key";
  const BASE = "https://share.example";
  const URL_ = `${BASE}/api/cleanup`;
  const publishJSON = vi.fn(async () => ({ messageId: "m" }));

  function useQStash() {
    const q = new QStashScheduler(
      { token: "t", currentSigningKey: CURRENT, nextSigningKey: NEXT, baseUrl: BASE },
      { publishJSON } as unknown as ConstructorParameters<typeof QStashScheduler>[1],
    );
    setSchedulerForTests(q);
    return q;
  }

  const call = (body: string, signature?: string) =>
    cleanupPOST(
      req("/api/cleanup", { method: "POST", body, headers: signature ? { "upstash-signature": signature } : {} }),
    );

  it("401 for any call with the local driver", async () => {
    setSchedulerForTests(new LocalScheduler());
    const room = await filledRoom();
    const res = await call(JSON.stringify({ roomId: room.roomId, sweep: 1 }), sign(CURRENT, URL_, "x"));
    expect(res.status).toBe(401);
  });

  it("refuses missing, forged, wrong-URL, wrong-body and expired signatures (401)", async () => {
    useQStash();
    const room = await filledRoom();
    const body = JSON.stringify({ roomId: room.roomId, sweep: 1 });
    const now = Math.floor(Date.now() / 1000);
    for (const signature of [
      undefined,
      "not-a-jwt",
      sign("someone-elses-key", URL_, body),
      sign(CURRENT, "https://share.example/api/other", body),
      sign(CURRENT, URL_, "{}"),
      sign(CURRENT, URL_, body, { exp: now - 60 }),
    ]) {
      const res = await call(body, signature);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("unauthorized");
    }
    // Nothing was deleted.
    expect(await blobs.stat(room.roomId, room.itemId)).toEqual({ bytes: 100 });
  });

  it("accepts the current or the next signing key and cleans an expired room", async () => {
    useQStash();
    const room = await filledRoom();
    const body = JSON.stringify({ roomId: room.roomId, sweep: 1 });
    // Still live: a valid early call does nothing.
    let res = await call(body, sign(CURRENT, URL_, body));
    expect(res.status).toBe(200);
    expect((await res.json()).result).toBe("not_due");
    expect(await blobs.stat(room.roomId, room.itemId)).toEqual({ bytes: 100 });

    const expiresAt = (await store.getRoom(room.roomId))!.expiresAt;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(expiresAt + 1000);
    res = await call(body, sign(NEXT, URL_, body));
    expect(res.status).toBe(200);
    expect((await res.json()).result).toBe("cleaned");
    expect(await blobs.stat(room.roomId, room.itemId)).toBeNull();
  });

  it("answers 200 to a signed but malformed body (no retries)", async () => {
    useQStash();
    const body = JSON.stringify({ roomId: "x", sweep: 9 });
    const res = await call(body, sign(CURRENT, URL_, body));
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(false);
  });

  it("publishes delayed messages with retries and a dedup id", async () => {
    const q = useQStash();
    publishJSON.mockClear();
    await q.scheduleCleanup("ROOM", 1_700_000_000_500, 2);
    expect(publishJSON).toHaveBeenCalledWith({
      url: URL_,
      body: { roomId: "ROOM", sweep: 2 },
      notBefore: 1_700_000_001,
      retries: 3,
      deduplicationId: "cleanup-ROOM-2-1700000000500",
    });
  });
});

describe("Cloudinary deleteRoom", () => {
  it("deletes by prefix while next_cursor is returned, then the folder", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).includes("/folders/")) return new Response("{}", { status: 404 });
      const cursor = new URL(String(url)).searchParams.get("next_cursor");
      return Response.json(cursor ? { deleted: {} } : { deleted: {}, partial: true, next_cursor: "c2" });
    });
    const c = new CloudinaryBlobStore({ cloudName: "demo", apiKey: "k", apiSecret: "s" }, fetchImpl as unknown as typeof fetch);
    const roomId = newId();
    await c.deleteRoom(roomId);
    expect(calls).toHaveLength(3);
    expect(new URL(calls[0]).searchParams.get("prefix")).toBe(`drop/${roomId}/`);
    expect(new URL(calls[1]).searchParams.get("next_cursor")).toBe("c2");
    expect(calls[2]).toBe(`https://api.cloudinary.com/v1_1/demo/folders/drop/${roomId}`);
  });
});

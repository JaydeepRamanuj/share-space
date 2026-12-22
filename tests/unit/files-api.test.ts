import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { LIMITS } from "@/lib/limits";
import { setBlobStoreForTests } from "@/lib/server/blob-store";
import { cloudinarySignature, CloudinaryBlobStore } from "@/lib/server/blob-store/cloudinary";
import { LocalBlobStore } from "@/lib/server/blob-store/local";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { POST as reservePOST } from "@/app/api/rooms/reserve/route";
import { POST as createPOST } from "@/app/api/rooms/route";
import { DELETE as roomDELETE, GET as roomGET } from "@/app/api/rooms/[roomId]/route";
import { POST as uploadsPOST } from "@/app/api/rooms/[roomId]/uploads/route";
import { POST as verifyPOST } from "@/app/api/rooms/[roomId]/uploads/verify/route";
import { GET as filesGET } from "@/app/api/rooms/[roomId]/files/[itemId]/route";
import { GET as itemsGET, POST as itemsPOST } from "@/app/api/rooms/[roomId]/items/route";
import { roomSecrets, tokens } from "./room-auth";

let store: MemoryRoomStore;
let blobs: LocalBlobStore;
let dir: string;
const IP = "203.0.113.20";

function req(p: string, init: RequestInit & { token?: string | null; ip?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", init.ip ?? IP);
  const roomId = /^\/api\/rooms\/([^/]+)\//.exec(p)?.[1];
  const token = init.token === undefined ? roomId && tokens.get(roomId) : init.token;
  if (token) headers.set("x-room-token", token);
  if (init.body) headers.set("content-type", "application/json");
  return new Request(`http://localhost${p}`, { ...init, headers });
}

const newId = () => randomBytes(16).toString("base64url");
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function newRoom() {
  const r = await (await reservePOST(req("/api/rooms/reserve", { method: "POST" }))).json();
  const s = await roomSecrets(r.roomId);
  tokens.set(r.roomId, s.accessToken);
  await createPOST(
    req("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ roomId: r.roomId, durationMinutes: 10, accessHash: s.accessHash, ownerHash: s.ownerHash }),
    }),
  );
  return r.roomId as string;
}

async function sign(roomId: string, body: unknown, token?: string | null, ip?: string) {
  const res = await uploadsPOST(
    req(`/api/rooms/${roomId}/uploads`, { method: "POST", body: JSON.stringify(body), token, ip }),
    params({ roomId }),
  );
  return { res, body: await res.json() };
}

async function verify(roomId: string, body: unknown) {
  const res = await verifyPOST(
    req(`/api/rooms/${roomId}/uploads/verify`, { method: "POST", body: JSON.stringify(body) }),
    params({ roomId }),
  );
  return { res, body: await res.json() };
}

/** Sign, "upload" `bytes` directly into the local store, verify. */
async function uploadFile(roomId: string, bytes: number, declared = bytes) {
  const itemId = newId();
  const s = await sign(roomId, { itemId, size: declared });
  if (s.res.status !== 201) return { itemId, sign: s, verify: null };
  await blobs.write(roomId, itemId, new Uint8Array(bytes));
  const v = await verify(roomId, { reservationId: s.body.reservationId, itemId, meta: "bWV0YQ" });
  return { itemId, sign: s, verify: v };
}

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetEnvCache();
  store = new MemoryRoomStore();
  setRoomStoreForTests(store);
  dir = await mkdtemp(path.join(tmpdir(), "share-space-blobs-"));
  blobs = new LocalBlobStore(dir);
  setBlobStoreForTests(blobs);
});

afterEach(async () => {
  setRoomStoreForTests(undefined);
  setBlobStoreForTests(undefined);
  resetEnvCache();
  await rm(dir, { recursive: true, force: true });
});

describe("file uploads", () => {
  it("signs an upload for the local driver", async () => {
    const roomId = await newRoom();
    const itemId = newId();
    const { res, body } = await sign(roomId, { itemId, size: 1000 });
    expect(res.status).toBe(201);
    expect(body.upload.url).toBe(`/api/dev/blob/${roomId}/${itemId}`);
    expect(blobs.verifyToken("upload", roomId, itemId, body.upload.fields.token)).toBe(true);
    expect(blobs.verifyToken("upload", roomId, newId(), body.upload.fields.token)).toBe(false);
    expect(blobs.verifyToken("download", roomId, itemId, body.upload.fields.token)).toBe(false);
  });

  it("needs the access token (401) and checks it before the body", async () => {
    const roomId = await newRoom();
    expect((await sign(roomId, { itemId: newId(), size: 100 }, null)).res.status).toBe(401);
    expect((await sign(roomId, "nope", null)).res.status).toBe(401);
  });

  it("refuses a declared size over 10 MB (413) and unknown fields (400)", async () => {
    const roomId = await newRoom();
    const over = await sign(roomId, { itemId: newId(), size: LIMITS.maxFileBytes + 1 });
    expect(over.res.status).toBe(413);
    expect(over.body.error.message).toMatch(/10 MB limit/);
    expect((await sign(roomId, { itemId: newId(), size: 100, extra: 1 })).res.status).toBe(400);
    expect((await sign(roomId, { itemId: newId(), size: 3 })).res.status).toBe(400);
  });

  it("verifies a file of exactly 10 MB and adds a file item", async () => {
    const roomId = await newRoom();
    const { itemId, verify: v } = await uploadFile(roomId, LIMITS.maxFileBytes);
    expect(v!.res.status).toBe(201);
    expect(v!.body.item).toMatchObject({ id: itemId, kind: "file", file: { size: LIMITS.maxFileBytes } });
    const meta = await (await roomGET(req(`/api/rooms/${roomId}`, { token: tokens.get(roomId) }), params({ roomId }))).json();
    expect(meta).toMatchObject({ fileCount: 1, totalBytes: LIMITS.maxFileBytes });
    const items = await (await itemsGET(req(`/api/rooms/${roomId}/items`), params({ roomId }))).json();
    expect(items.items[0]).toMatchObject({ kind: "file", file: { size: LIMITS.maxFileBytes } });
  });

  it("refuses a forged size: stored bytes over 10 MB are deleted and released (413)", async () => {
    const roomId = await newRoom();
    const { itemId, sign: s, verify: v } = await uploadFile(roomId, LIMITS.maxFileBytes + 1, 1000);
    expect(v!.res.status).toBe(413);
    expect(v!.body.error.message).toBe("This file is just over the 10 MB limit.");
    expect(await blobs.stat(roomId, itemId)).toBeNull();
    expect(await store.getUpload(roomId, s.body.reservationId, Date.now())).toBeNull();
    expect(await store.getRoom(roomId)).toMatchObject({ fileCount: 0, totalBytes: 0 });
  });

  it("verify is idempotent on the item id", async () => {
    const roomId = await newRoom();
    const { itemId, sign: s } = await uploadFile(roomId, 500);
    const again = await verify(roomId, { reservationId: s.body.reservationId, itemId, meta: "bWV0YQ" });
    expect(again.res.status).toBe(200);
    expect((await store.getRoom(roomId))!.fileCount).toBe(1);
  });

  it("verify without an uploaded blob is 400 and keeps the reservation", async () => {
    const roomId = await newRoom();
    const itemId = newId();
    const s = await sign(roomId, { itemId, size: 100 });
    const v = await verify(roomId, { reservationId: s.body.reservationId, itemId, meta: "bWV0YQ" });
    expect(v.res.status).toBe(400);
    expect(await store.getUpload(roomId, s.body.reservationId, Date.now())).not.toBeNull();
    const wrong = await verify(roomId, { reservationId: s.body.reservationId, itemId: newId(), meta: "bWV0YQ" });
    expect(wrong.res.status).toBe(400);
  });

  it("refuses the 21st file", async () => {
    const roomId = await newRoom();
    for (let i = 0; i < 20; i++) expect((await uploadFile(roomId, 100)).verify!.res.status).toBe(201);
    const s = await sign(roomId, { itemId: newId(), size: 100 });
    expect(s.res.status).toBe(413);
    expect(s.body.error.message).toBe("This room is full (20 files).");
  });

  it("refuses anything that would take the room over 50 MB", async () => {
    const roomId = await newRoom();
    for (let i = 0; i < 5; i++) expect((await uploadFile(roomId, LIMITS.maxFileBytes)).verify!.res.status).toBe(201);
    const s = await sign(roomId, { itemId: newId(), size: 100 });
    expect(s.res.status).toBe(413);
    expect(s.body.error.message).toMatch(/isn't enough space/);
  });

  it("rate limits sign upload at 40 per 10 min per IP per room (D-023)", async () => {
    const roomId = await newRoom();
    for (let i = 0; i < 40; i++) expect((await sign(roomId, { itemId: newId(), size: 30 })).res.status).not.toBe(429);
    const res = await sign(roomId, { itemId: newId(), size: 30 });
    expect(res.res.status).toBe(429);
    expect(res.res.headers.get("retry-after")).toBeTruthy();
  });
});

describe("file downloads", () => {
  async function download(roomId: string, itemId: string, token?: string | null) {
    const res = await filesGET(req(`/api/rooms/${roomId}/files/${itemId}`, { token }), params({ roomId, itemId }));
    return { res, body: await res.json() };
  }

  it("returns a short-lived signed URL for a stored file", async () => {
    const roomId = await newRoom();
    const { itemId } = await uploadFile(roomId, 300);
    const { res, body } = await download(roomId, itemId);
    expect(res.status).toBe(200);
    expect(body.expiresAt - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000);
    const url = new URL(body.url, "http://localhost");
    expect(url.pathname).toBe(`/api/dev/blob/${roomId}/${itemId}`);
    expect(blobs.verifyToken("download", roomId, itemId, url.searchParams.get("token"))).toBe(true);
    expect(blobs.verifyToken("download", roomId, itemId, url.searchParams.get("token"), body.expiresAt)).toBe(false);
  });

  it("401 without the token, 404 for unknown or text items", async () => {
    const roomId = await newRoom();
    const { itemId } = await uploadFile(roomId, 300);
    expect((await download(roomId, itemId, null)).res.status).toBe(401);
    expect((await download(roomId, newId())).res.status).toBe(404);
    expect((await download(roomId, "../etc")).res.status).toBe(404);
  });
});

describe("Cloudinary driver", () => {
  it("signs parameters as Cloudinary documents", () => {
    expect(
      cloudinarySignature(
        { eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 },
        "abcd",
      ),
    ).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("signs an authenticated raw upload with no overwrite under drop/<room>/<item>", async () => {
    const c = new CloudinaryBlobStore({ cloudName: "demo", apiKey: "key", apiSecret: "secret" });
    const roomId = newId();
    const itemId = newId();
    const t = await c.createUpload(roomId, itemId);
    expect(t.url).toBe("https://api.cloudinary.com/v1_1/demo/raw/upload");
    expect(t.fields).toMatchObject({
      public_id: `drop/${roomId}/${itemId}`,
      type: "authenticated",
      overwrite: "false",
      api_key: "key",
    });
    const { signature, api_key, ...signed } = t.fields;
    void api_key;
    expect(signature).toBe(cloudinarySignature(signed, "secret"));
    expect(JSON.stringify(t)).not.toContain("secret");
  });

  it("builds an expiring private download URL and reads sizes from the Admin API", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ bytes: 1234 }));
    const c = new CloudinaryBlobStore({ cloudName: "demo", apiKey: "key", apiSecret: "secret" }, fetchImpl);
    const roomId = newId();
    const itemId = newId();
    const url = new URL(await c.downloadUrl(roomId, itemId, 1_700_000_300_000));
    expect(url.origin + url.pathname).toBe("https://api.cloudinary.com/v1_1/demo/raw/download");
    expect(url.searchParams.get("expires_at")).toBe("1700000300");
    expect(url.searchParams.get("type")).toBe("authenticated");
    expect(await c.stat(roomId, itemId)).toEqual({ bytes: 1234 });
    const [calledUrl] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(calledUrl).toBe(`https://api.cloudinary.com/v1_1/demo/resources/raw/authenticated/drop/${roomId}/${itemId}`);
  });
});

describe("every room route without the token (spec 09 checklist)", () => {
  it("refuses each one with 401 and changes nothing", async () => {
    const roomId = await newRoom();
    const { itemId } = await uploadFile(roomId, 100);
    const p = params({ roomId });
    const pi = params({ roomId, itemId });
    const body = JSON.stringify({ itemId: newId(), size: 10 });
    const calls: Array<[string, () => Promise<Response>]> = [
      ["GET room", () => roomGET(req(`/api/rooms/${roomId}/`, { token: null }), p)],
      ["DELETE room", () => roomDELETE(req(`/api/rooms/${roomId}/`, { method: "DELETE", token: null }), p)],
      ["GET items", () => itemsGET(req(`/api/rooms/${roomId}/items`, { token: null }), p)],
      ["POST item", () => itemsPOST(req(`/api/rooms/${roomId}/items`, { method: "POST", body: "{}", token: null }), p)],
      ["POST upload", () => uploadsPOST(req(`/api/rooms/${roomId}/uploads`, { method: "POST", body, token: null }), p)],
      [
        "POST verify",
        () => verifyPOST(req(`/api/rooms/${roomId}/uploads/verify`, { method: "POST", body, token: null }), p),
      ],
      ["GET file", () => filesGET(req(`/api/rooms/${roomId}/files/${itemId}`, { token: null }), pi)],
    ];
    for (const [name, call] of calls) {
      expect([name, (await call()).status]).toEqual([name, 401]);
    }
    // The room and its file are still there.
    expect((await roomGET(req(`/api/rooms/${roomId}/`), p)).status).toBe(200);
    expect((await filesGET(req(`/api/rooms/${roomId}/files/${itemId}`), pi)).status).toBe(200);
  });
});

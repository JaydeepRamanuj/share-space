import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { LIMITS } from "@/lib/limits";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { POST as reservePOST } from "@/app/api/rooms/reserve/route";
import { POST as createPOST } from "@/app/api/rooms/route";
import { GET as itemsGET, POST as itemsPOST } from "@/app/api/rooms/[roomId]/items/route";
import { roomSecrets, tokens } from "./room-auth";

let store: MemoryRoomStore;
const IP = "203.0.113.9";

function req(path: string, init: RequestInit & { ip?: string; token?: string | null } = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", init.ip ?? IP);
  const roomId = /^\/api\/rooms\/([^/]+)\//.exec(path)?.[1];
  const token = init.token === undefined ? (roomId && tokens.get(roomId)) : init.token;
  if (token) headers.set("x-room-token", token);
  if (init.body) headers.set("content-type", "application/json");
  return new Request(`http://localhost${path}`, { ...init, headers });
}

const newId = () => randomBytes(16).toString("base64url");
/** Stand-in ciphertext: the server only checks shape and size. */
const meta = (tag = "Mia") => `bWV0YS1${tag}`;

async function newRoom(durationMinutes = 10) {
  const r = await (await reservePOST(req("/api/rooms/reserve", { method: "POST" }))).json();
  const s = await roomSecrets(r.roomId);
  tokens.set(r.roomId, s.accessToken);
  const res = await createPOST(
    req("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ roomId: r.roomId, durationMinutes, accessHash: s.accessHash, ownerHash: s.ownerHash }),
    }),
  );
  return (await res.json()) as { roomId: string; expiresAt: number };
}

async function post(roomId: string, body: unknown, ip?: string, token?: string | null) {
  const res = await itemsPOST(
    req(`/api/rooms/${roomId}/items`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      ip,
      token,
    }),
    { params: Promise.resolve({ roomId }) },
  );
  return { res, body: await res.json() };
}

async function list(roomId: string, since?: string | number, ip?: string, token?: string | null) {
  const q = since === undefined ? "" : `?since=${since}`;
  const res = await itemsGET(req(`/api/rooms/${roomId}/items${q}`, { ip, token }), {
    params: Promise.resolve({ roomId }),
  });
  return { res, body: await res.json() };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
  store = new MemoryRoomStore();
  setRoomStoreForTests(store);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  resetEnvCache();
  setRoomStoreForTests(undefined);
});

describe("POST /api/rooms/:id/items", () => {
  it("stores a text item and returns it with a server index and time", async () => {
    const room = await newRoom();
    const id = newId();
    const before = Date.now();
    const { res, body } = await post(room.roomId, { id, meta: meta(), body: "hello" });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body.item).toMatchObject({ id, index: 0, kind: "text", meta: meta(), body: "hello" });
    expect(body.item.createdAt).toBeGreaterThanOrEqual(before);
  });

  it("is idempotent: a retried id returns the stored item (200) without a duplicate", async () => {
    const room = await newRoom();
    const id = newId();
    expect((await post(room.roomId, { id, meta: meta(), body: "hello" })).res.status).toBe(201);
    const again = await post(room.roomId, { id, meta: meta(), body: "hello" });
    expect(again.res.status).toBe(200);
    expect(again.body.item.index).toBe(0);
    expect((await list(room.roomId)).body.items).toHaveLength(1);
  });

  it("rejects unknown fields, bad ids, empty bodies and non-JSON (400)", async () => {
    const room = await newRoom();
    for (const bad of [
      { id: newId(), meta: meta(), body: "x", extra: 1 },
      { id: "short", meta: meta(), body: "x" },
      { id: newId(), meta: meta(), body: "" },
      { id: newId(), meta: "", body: "x" },
      { id: newId(), meta: meta() },
      // Values must be base64url ciphertext, not plaintext or JSON.
      { id: newId(), meta: JSON.stringify({ nickname: "Mia", type: "text" }), body: "x" },
      { id: newId(), meta: meta(), body: "hello world" },
    ]) {
      const { res, body } = await post(room.roomId, bad);
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("bad_request");
    }
    expect((await post(room.roomId, "not json")).res.status).toBe(400);
  });

  it("returns 413 for an oversized body or meta", async () => {
    const room = await newRoom();
    const big = await post(room.roomId, { id: newId(), meta: meta(), body: "a".repeat(LIMITS.maxTextBodyBytes + 1) });
    expect(big.res.status).toBe(413);
    expect(big.body.error.code).toBe("too_large");
    expect(big.body.error.message).toMatch(/too long/);
    const bigMeta = await post(room.roomId, { id: newId(), meta: "m".repeat(LIMITS.maxMetaBytes + 1), body: "x" });
    expect(bigMeta.res.status).toBe(413);
    // Exactly at the limit is fine.
    const atLimit = await post(room.roomId, { id: newId(), meta: meta(), body: "a".repeat(LIMITS.maxTextBodyBytes) });
    expect(atLimit.res.status).toBe(201);
  });

  it("returns 404 for unknown rooms", async () => {
    expect((await post(newId(), { id: newId(), meta: meta(), body: "x" })).res.status).toBe(404);
  });

  it("returns 410 with a clear message after expiry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const room = await newRoom();
    vi.setSystemTime(room.expiresAt);
    const { res, body } = await post(room.roomId, { id: newId(), meta: meta(), body: "bGF0ZQ" });
    expect(res.status).toBe(410);
    expect(body.error.code).toBe("gone");
    expect(body.error.message).toBe("This room has expired.");
  });

  it("rate limits posts to 30 per minute per IP per room (429 + Retry-After)", async () => {
    const room = await newRoom();
    for (let i = 0; i < 30; i++) {
      expect((await post(room.roomId, { id: newId(), meta: meta(), body: `m${i}` })).res.status).toBe(201);
    }
    const blocked = await post(room.roomId, { id: newId(), meta: meta(), body: "dG9vLW1hbnk" });
    expect(blocked.res.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");
    expect(Number(blocked.res.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another IP, or another room, is unaffected.
    expect((await post(room.roomId, { id: newId(), meta: meta(), body: "x" }, "198.51.100.2")).res.status).toBe(201);
    const other = await newRoom();
    expect((await post(other.roomId, { id: newId(), meta: meta(), body: "x" })).res.status).toBe(201);
  });

  it("does not store raw IPs", async () => {
    const room = await newRoom();
    await post(room.roomId, { id: newId(), meta: meta(), body: "x" });
    expect(JSON.stringify(store.dump())).not.toContain(IP);
  });
});

describe("access token", () => {
  it("refuses posts and reads without the token or with another key's token (401)", async () => {
    const room = await newRoom();
    const other = (await roomSecrets(room.roomId)).accessToken;
    for (const token of [null, other, "x".repeat(43)]) {
      const p = await post(room.roomId, { id: newId(), meta: meta(), body: "eA" }, undefined, token);
      expect(p.res.status).toBe(401);
      expect(p.body.error.code).toBe("unauthorized");
      expect((await list(room.roomId, 0, undefined, token)).res.status).toBe(401);
    }
    expect((await list(room.roomId)).body.items).toHaveLength(0);
  });

  it("checks the token before the rate limit (spec 09 order)", async () => {
    const room = await newRoom();
    for (let i = 0; i < 130; i++) await list(room.roomId, 0, undefined, null);
    // Unauthorized requests don't use up the IP's budget.
    expect((await list(room.roomId)).res.status).toBe(200);
  });
});

describe("stored data", () => {
  it("holds only ciphertext and hashes: no plaintext, key or tokens", async () => {
    const { encryptString, importRoomKey } = await import("@/lib/crypto");
    const { body: r } = await (async () => {
      const res = await reservePOST(req("/api/rooms/reserve", { method: "POST" }));
      return { body: (await res.json()) as { roomId: string } };
    })();
    const s = await roomSecrets(r.roomId);
    tokens.set(r.roomId, s.accessToken);
    await createPOST(
      req("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ roomId: r.roomId, durationMinutes: 10, accessHash: s.accessHash, ownerHash: s.ownerHash }),
      }),
    );
    const rc = await importRoomKey(r.roomId, s.key);
    const id = newId();
    const nickname = "Priyanka";
    const text = "the wifi password is hunter2";
    const res = await post(r.roomId, {
      id,
      meta: await encryptString(rc, id, "meta", JSON.stringify({ nickname, type: "text" })),
      body: await encryptString(rc, id, "body", text),
    });
    expect(res.res.status).toBe(201);
    const dump = JSON.stringify(store.dump());
    for (const secret of [nickname, text, "hunter2", s.key, s.accessToken, s.ownerToken]) {
      expect(dump).not.toContain(secret);
    }
    expect(dump).toContain(s.accessHash);
  });
});

describe("GET /api/rooms/:id/items", () => {
  it("returns an empty feed with next = 0", async () => {
    const room = await newRoom();
    const { res, body } = await list(room.roomId);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ items: [], next: 0, expiresAt: expect.any(Number) });
  });

  it("pages with since: at most 100 per response, next = last index + 1", async () => {
    const room = await newRoom();
    // Spread posts over IPs to stay under the post rate limit.
    for (let i = 0; i < 105; i++) {
      const { res } = await post(room.roomId, { id: newId(), meta: meta(), body: `m${i}` }, `192.0.2.${Math.floor(i / 30)}`);
      expect(res.status).toBe(201);
    }
    const first = await list(room.roomId);
    expect(first.body.items).toHaveLength(100);
    expect(first.body.items[0].body).toBe("m0");
    expect(first.body.next).toBe(100);
    const second = await list(room.roomId, first.body.next);
    expect(second.body.items.map((i: { index: number }) => i.index)).toEqual([100, 101, 102, 103, 104]);
    expect(second.body.next).toBe(105);
    const none = await list(room.roomId, 105);
    expect(none.body).toEqual({ items: [], next: 105, expiresAt: expect.any(Number) });
  });

  it("rejects a bad since (400)", async () => {
    const room = await newRoom();
    for (const bad of ["-1", "abc", "1.5", ""]) {
      expect((await list(room.roomId, bad)).res.status).toBe(400);
    }
  });

  it("returns 404 for unknown rooms and 410 after expiry", async () => {
    expect((await list(newId())).res.status).toBe(404);
    vi.useFakeTimers({ toFake: ["Date"] });
    const room = await newRoom();
    await post(room.roomId, { id: newId(), meta: meta(), body: "x" });
    vi.setSystemTime(room.expiresAt + 1);
    expect((await list(room.roomId)).res.status).toBe(410);
  });

  it("rate limits feed reads (120 per minute per IP per room)", async () => {
    const room = await newRoom();
    for (let i = 0; i < 120; i++) expect((await list(room.roomId)).res.status).toBe(200);
    const blocked = await list(room.roomId);
    expect(blocked.res.status).toBe(429);
    expect(Number(blocked.res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

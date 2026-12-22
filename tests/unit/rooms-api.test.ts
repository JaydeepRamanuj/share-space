import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { setRoomStoreForTests } from "@/lib/server/room-store";
import { MemoryRoomStore } from "@/lib/server/room-store/memory";
import { POST as reservePOST } from "@/app/api/rooms/reserve/route";
import { POST as createPOST } from "@/app/api/rooms/route";
import { GET as roomGET } from "@/app/api/rooms/[roomId]/route";
import { roomSecrets, tokens } from "./room-auth";

let store: MemoryRoomStore;

function req(path: string, init: RequestInit & { ip?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", init.ip ?? "203.0.113.7");
  if (init.body) headers.set("content-type", "application/json");
  return new Request(`http://localhost${path}`, { ...init, headers });
}

async function reserve(ip?: string) {
  const res = await reservePOST(req("/api/rooms/reserve", { method: "POST", ip }));
  return { res, body: await res.json() };
}

/** Create with real hashes unless the body already has them (or sets them to undefined). */
async function create(body: Record<string, unknown>) {
  let full = body;
  if (!("accessHash" in body) && typeof body.roomId === "string") {
    const s = await roomSecrets(body.roomId);
    tokens.set(body.roomId, s.accessToken);
    full = { ...body, accessHash: s.accessHash, ownerHash: s.ownerHash };
  }
  const res = await createPOST(req("/api/rooms", { method: "POST", body: JSON.stringify(full) }));
  return { res, body: await res.json() };
}

async function getRoom(id: string, token: string | null = tokens.get(id) ?? null) {
  const headers: Record<string, string> = token === null ? {} : { "x-room-token": token };
  const res = await roomGET(req(`/api/rooms/${id}`, { headers }), { params: Promise.resolve({ roomId: id }) });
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

describe("POST /api/rooms/reserve", () => {
  it("returns a 22-char base64url id", async () => {
    const { res, body } = await reserve();
    expect(res.status).toBe(201);
    expect(body.roomId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("rate limits per IP (5 per 10 min by default)", async () => {
    for (let i = 0; i < 5; i++) expect((await reserve()).res.status).toBe(201);
    const blocked = await reserve();
    expect(blocked.res.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");
    expect(Number(blocked.res.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another IP is unaffected.
    expect((await reserve("198.51.100.1")).res.status).toBe(201);
  });

  it("does not store raw IPs", async () => {
    await reserve();
    expect(JSON.stringify(store.dump())).not.toContain("203.0.113.7");
  });
});

describe("POST /api/rooms", () => {
  it("creates a reserved room", async () => {
    const { body: r } = await reserve();
    const before = Date.now();
    const { res, body } = await create({ roomId: r.roomId, durationMinutes: 10 });
    expect(res.status).toBe(201);
    expect(body.roomId).toBe(r.roomId);
    expect(body.expiresAt).toBeGreaterThanOrEqual(before + 10 * 60_000);
    expect(body.expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60_000);
  });

  it("refuses an unreserved id or a reused reservation (409)", async () => {
    expect((await create({ roomId: "AbCdEfGhIjKlMnOpQrSt_-", durationMinutes: 10 })).res.status).toBe(409);
    const { body: r } = await reserve();
    expect((await create({ roomId: r.roomId, durationMinutes: 10 })).res.status).toBe(201);
    expect((await create({ roomId: r.roomId, durationMinutes: 10 })).res.status).toBe(409);
  });

  it("refuses durations outside the allowed range (400)", async () => {
    for (const durationMinutes of [1, 4, 121, 0]) {
      const { body: r } = await reserve("192.0.2." + durationMinutes);
      const { res, body } = await create({ roomId: r.roomId, durationMinutes });
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("bad_request");
    }
  });

  it("allows 1-minute rooms with DEV_ALLOW_SHORT_ROOMS=1", async () => {
    vi.stubEnv("DEV_ALLOW_SHORT_ROOMS", "1");
    resetEnvCache();
    const { body: r } = await reserve();
    expect((await create({ roomId: r.roomId, durationMinutes: 1 })).res.status).toBe(201);
  });

  it("rejects malformed bodies (400)", async () => {
    const { body: r } = await reserve();
    expect((await create({ roomId: r.roomId, durationMinutes: 10, plaintext: "x" })).res.status).toBe(400);
    // Both hashes are required and must be base64url SHA-256 digests.
    const s = await roomSecrets(r.roomId);
    expect((await create({ roomId: r.roomId, durationMinutes: 10, accessHash: s.accessHash })).res.status).toBe(400);
    expect(
      (await create({ roomId: r.roomId, durationMinutes: 10, accessHash: "short", ownerHash: s.ownerHash })).res.status,
    ).toBe(400);
    const res = await createPOST(req("/api/rooms", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
  });
});

describe("GET /api/rooms/:id", () => {
  async function newRoom(durationMinutes = 10) {
    const { body: r } = await reserve();
    const { body } = await create({ roomId: r.roomId, durationMinutes });
    return body as { roomId: string; expiresAt: number };
  }

  it("returns room meta", async () => {
    const room = await newRoom();
    const { res, body } = await getRoom(room.roomId);
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ roomId: room.roomId, expiresAt: room.expiresAt, fileCount: 0, totalBytes: 0 });
    expect(body.limits.maxFilesPerRoom).toBe(20);
    expect(typeof body.serverNow).toBe("number");
  });

  it("requires the access token (401 when missing or wrong)", async () => {
    const room = await newRoom();
    const missing = await getRoom(room.roomId, null);
    expect(missing.res.status).toBe(401);
    expect(missing.body.error.code).toBe("unauthorized");
    const other = await roomSecrets(room.roomId);
    expect((await getRoom(room.roomId, other.accessToken)).res.status).toBe(401);
    expect((await getRoom(room.roomId, "not-a-token")).res.status).toBe(401);
    // The stored hash itself is not a token.
    const stored = store.dump();
    expect(JSON.stringify(stored)).not.toContain(tokens.get(room.roomId)!);
  });

  it("returns 404 for unknown or malformed ids", async () => {
    expect((await getRoom("AbCdEfGhIjKlMnOpQrSt_-")).res.status).toBe(404);
    expect((await getRoom("nope")).res.status).toBe(404);
  });

  it("returns 410 after expiry and 404 once the keys are gone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const room = await newRoom(10);
    vi.setSystemTime(room.expiresAt);
    const gone = await getRoom(room.roomId);
    expect(gone.res.status).toBe(410);
    expect(gone.body.error.code).toBe("gone");
    vi.setSystemTime(room.expiresAt + 2 * 60 * 60 * 1000);
    expect((await getRoom(room.roomId)).res.status).toBe(404);
  });
});

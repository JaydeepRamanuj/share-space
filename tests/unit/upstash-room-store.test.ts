import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { hashToRecord, UpstashRoomStore } from "@/lib/server/room-store/upstash";
import { tokenMatches } from "@/lib/server/rooms";

/**
 * Regression: with `automaticDeserialization: false` the SDK returns HGETALL as Redis's flat
 * `[field, value, …]` array. getRoom used to read it as an object, so every room loaded without
 * its hashes (401 on open) and with a NaN expiry (cleanup purged live rooms).
 * Runs the real SDK through `fromEnv` against a mocked REST endpoint: no cloud credentials needed.
 */
const b64 = (n: number) => randomBytes(n).toString("base64url");
const sha = (token: string) => createHash("sha256").update(Buffer.from(token, "base64url")).digest("base64url");

function mockRestReply(result: unknown) {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify({ result }), { headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("UpstashRoomStore.getRoom", () => {
  it("reads the hashes and numbers from Redis's flat HGETALL reply", async () => {
    const token = b64(32);
    const ownerToken = b64(32);
    const accessHash = sha(token);
    const ownerHash = sha(ownerToken);
    const fetchMock = mockRestReply([
      "createdAt", "1700000000000",
      "expiresAt", "1700000600000",
      "fileCount", "2",
      "totalBytes", "1234",
      "pendingBytes", "0",
      "pendingFiles", "0",
      "deleted", "0",
      "accessHash", accessHash,
      "ownerHash", ownerHash,
    ]);
    const store = UpstashRoomStore.fromEnv("https://example.upstash.io", "test-token");
    const room = await store.getRoom("room-id");

    expect(fetchMock).toHaveBeenCalled();
    expect(room).toEqual({
      id: "room-id",
      createdAt: 1700000000000,
      expiresAt: 1700000600000,
      fileCount: 2,
      totalBytes: 1234,
      deleted: false,
      accessHash,
      ownerHash,
    });
    expect(tokenMatches(token, room?.accessHash)).toBe(true);
    expect(tokenMatches(ownerToken, room?.ownerHash)).toBe(true);
  });

  it("returns null for a missing room", async () => {
    mockRestReply([]);
    const store = UpstashRoomStore.fromEnv("https://example.upstash.io", "test-token");
    expect(await store.getRoom("missing")).toBeNull();
  });
});

describe("hashToRecord", () => {
  it("accepts the flat array and the object form", () => {
    expect(hashToRecord(["a", "1", "b", "x"])).toEqual({ a: "1", b: "x" });
    expect(hashToRecord({ a: 1, b: "x" })).toEqual({ a: "1", b: "x" });
  });

  it("returns null for empty or missing replies", () => {
    expect(hashToRecord([])).toBeNull();
    expect(hashToRecord({})).toBeNull();
    expect(hashToRecord(null)).toBeNull();
  });
});

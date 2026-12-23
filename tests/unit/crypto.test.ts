import { hkdfSync, createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decodeRoomKey,
  DecryptError,
  decryptBytes,
  decryptString,
  deriveAccessToken,
  encryptBytes,
  encryptedLength,
  encryptString,
  generateOwnerToken,
  generateRoomKey,
  hashToken,
  importRoomKey,
  InvalidRoomKeyError,
} from "@/lib/crypto";
import { base64UrlToBytes, bytesToBase64Url } from "@/lib/encoding";

const ROOM = "AAAAAAAAAAAAAAAAAAAAAA";
const OTHER_ROOM = "BBBBBBBBBBBBBBBBBBBBBB";
const ITEM = "iiiiiiiiiiiiiiiiiiiiii";
const OTHER_ITEM = "jjjjjjjjjjjjjjjjjjjjjj";
/** Bytes 0..31. */
const FIXED_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

describe("base64url", () => {
  it("round-trips every byte value", () => {
    const all = new Uint8Array(256).map((_, i) => i);
    const text = bytesToBase64Url(all);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect([...base64UrlToBytes(text)]).toEqual([...all]);
  });

  it("round-trips every length from 0 to 40", () => {
    for (let n = 0; n <= 40; n++) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) & 0xff);
      expect([...base64UrlToBytes(bytesToBase64Url(bytes))]).toEqual([...bytes]);
    }
  });

  it("rejects characters outside the alphabet and impossible lengths", () => {
    expect(() => base64UrlToBytes("ab+c")).toThrow();
    expect(() => base64UrlToBytes("ab/c")).toThrow();
    expect(() => base64UrlToBytes("abcde")).toThrow();
  });
});

describe("keys and tokens", () => {
  it("HKDF access token matches a fixed test vector", async () => {
    const token = await deriveAccessToken(decodeRoomKey(FIXED_KEY), ROOM);
    expect(token).toBe("t8Cg3FrwR6V-jTBCZxS9dwb-X4so6g6CpkG6RZqQKgU");
    // Cross-check with Node's independent HKDF implementation.
    const node = Buffer.from(
      hkdfSync("sha256", base64UrlToBytes(FIXED_KEY), Buffer.from(ROOM), Buffer.from("share-space/access/v1"), 32),
    ).toString("base64url");
    expect(token).toBe(node);
  });

  it("access token depends on the room id (salt)", async () => {
    const k = decodeRoomKey(FIXED_KEY);
    expect(await deriveAccessToken(k, ROOM)).not.toBe(await deriveAccessToken(k, OTHER_ROOM));
  });

  it("hashToken is SHA-256 of the token bytes, base64url", async () => {
    const t = generateOwnerToken();
    const expected = createHash("sha256").update(base64UrlToBytes(t)).digest("base64url");
    expect(await hashToken(t)).toBe(expected);
    expect(expected).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("generates 32-byte keys and tokens", () => {
    expect(base64UrlToBytes(generateRoomKey())).toHaveLength(32);
    expect(base64UrlToBytes(generateOwnerToken())).toHaveLength(32);
    expect(generateRoomKey()).not.toBe(generateRoomKey());
  });

  it("rejects keys that are not 32 bytes of base64url", async () => {
    await expect(importRoomKey(ROOM, "")).rejects.toBeInstanceOf(InvalidRoomKeyError);
    await expect(importRoomKey(ROOM, "abc")).rejects.toBeInstanceOf(InvalidRoomKeyError);
    await expect(importRoomKey(ROOM, FIXED_KEY.slice(0, -2))).rejects.toBeInstanceOf(InvalidRoomKeyError);
    await expect(importRoomKey(ROOM, `${FIXED_KEY.slice(0, -1)}+`)).rejects.toBeInstanceOf(InvalidRoomKeyError);
  });

  it("imports a non-extractable AES key", async () => {
    const rc = await importRoomKey(ROOM, FIXED_KEY);
    expect(rc.key.extractable).toBe(false);
    expect(rc.accessToken).toBe("t8Cg3FrwR6V-jTBCZxS9dwb-X4so6g6CpkG6RZqQKgU");
  });
});

describe("encrypt / decrypt", () => {
  it("round-trips strings, including empty and non-ASCII", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    for (const text of ["", "hello", "नमस्ते 👋 ünïcödé", "x".repeat(100_000)]) {
      const sealed = await encryptString(rc, ITEM, "body", text);
      expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(sealed).toHaveLength(encryptedLength(new TextEncoder().encode(text).length));
      expect(await decryptString(rc, ITEM, "body", sealed)).toBe(text);
    }
  });

  it("uses the version || iv || ciphertext || tag format (29 bytes overhead)", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    const sealed = await encryptBytes(rc, ITEM, "file", new Uint8Array(10));
    expect(sealed[0]).toBe(1);
    expect(sealed.length).toBe(10 + 29);
  });

  it("two encryptions of the same plaintext differ", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    const a = await encryptString(rc, ITEM, "body", "same");
    const b = await encryptString(rc, ITEM, "body", "same");
    expect(a).not.toBe(b);
    expect(a.slice(0, 18)).not.toBe(b.slice(0, 18)); // different IVs
  });

  it("fails with the wrong key", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    const other = await importRoomKey(ROOM, generateRoomKey());
    const sealed = await encryptString(rc, ITEM, "body", "secret");
    await expect(decryptString(other, ITEM, "body", sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it("fails when any byte is tampered with", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    const sealed = await encryptBytes(rc, ITEM, "body", new TextEncoder().encode("secret"));
    for (const i of [0, 1, 12, 13, sealed.length - 1]) {
      const bad = new Uint8Array(sealed);
      bad[i] ^= 0x01;
      await expect(decryptBytes(rc, ITEM, "body", bad)).rejects.toBeInstanceOf(DecryptError);
    }
    await expect(decryptBytes(rc, ITEM, "body", sealed.slice(0, 20))).rejects.toBeInstanceOf(DecryptError);
  });

  it("fails on an AAD mismatch: different room, item or field", async () => {
    const key = generateRoomKey();
    const rc = await importRoomKey(ROOM, key);
    const rcOtherRoom = await importRoomKey(OTHER_ROOM, key);
    const sealed = await encryptString(rc, ITEM, "body", "secret");
    await expect(decryptString(rc, OTHER_ITEM, "body", sealed)).rejects.toBeInstanceOf(DecryptError);
    await expect(decryptString(rc, ITEM, "meta", sealed)).rejects.toBeInstanceOf(DecryptError);
    await expect(decryptString(rcOtherRoom, ITEM, "body", sealed)).rejects.toBeInstanceOf(DecryptError);
  });

  it("rejects values that are not base64url", async () => {
    const rc = await importRoomKey(ROOM, generateRoomKey());
    await expect(decryptString(rc, ITEM, "body", "not base64!")).rejects.toBeInstanceOf(DecryptError);
  });
});

/**
 * Room encryption (docs/specs/03-encryption.md). Runs in the browser (and in Node for
 * tests) with the Web Crypto API. The room key and plaintext never leave this module's
 * callers: the server only receives ciphertext and the derived access token.
 */
import { base64UrlToBytes, bytesToBase64Url } from "./encoding";

export const ROOM_KEY_BYTES = 32;
export const TOKEN_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 0x01;
const ACCESS_INFO = "share-space/access/v1";
const AAD_PREFIX = "share-space/v1|";

export type CipherField = "meta" | "body" | "file";

/** Everything a page needs for one room. The AES key is non-extractable. */
export type RoomCrypto = {
  roomId: string;
  key: CryptoKey;
  /** base64url(T), sent on every room request. */
  accessToken: string;
};

/** The link's key is missing its bytes or isn't base64url of 32 bytes. */
export class InvalidRoomKeyError extends Error {
  constructor() {
    super("Invalid room key");
  }
}

/** A value failed to decrypt: wrong key, tampered, or swapped from another item/field/room. */
export class DecryptError extends Error {
  constructor() {
    super("Could not decrypt");
  }
}

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder("utf-8", { fatal: true });

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** New room key K: 32 random bytes, base64url (goes in the link fragment). */
export function generateRoomKey(): string {
  return bytesToBase64Url(randomBytes(ROOM_KEY_BYTES));
}

/** New owner token O: 32 random bytes, base64url (kept in localStorage). */
export function generateOwnerToken(): string {
  return bytesToBase64Url(randomBytes(TOKEN_BYTES));
}

/** Decode a room key from the fragment. Throws InvalidRoomKeyError. */
export function decodeRoomKey(text: string): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64UrlToBytes(text);
  } catch {
    throw new InvalidRoomKeyError();
  }
  if (bytes.length !== ROOM_KEY_BYTES) throw new InvalidRoomKeyError();
  return bytes;
}

/** T = HKDF-SHA256(ikm = K, salt = utf8(roomId), info = "share-space/access/v1", 32 bytes). */
export async function deriveAccessToken(keyBytes: Uint8Array<ArrayBuffer>, roomId: string): Promise<string> {
  const ikm = await crypto.subtle.importKey("raw", keyBytes, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: utf8.encode(roomId), info: utf8.encode(ACCESS_INFO) },
    ikm,
    TOKEN_BYTES * 8,
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

/** base64url(SHA-256(token bytes)): what the server stores for the access and owner tokens. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", base64UrlToBytes(token));
  return bytesToBase64Url(new Uint8Array(digest));
}

/** Import the fragment key for a room: AES-GCM key (non-extractable) and access token. */
export async function importRoomKey(roomId: string, keyText: string): Promise<RoomCrypto> {
  const raw = decodeRoomKey(keyText);
  const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const accessToken = await deriveAccessToken(raw, roomId);
  raw.fill(0);
  return { roomId, key, accessToken };
}

function aad(roomId: string, itemId: string, field: CipherField) {
  return utf8.encode(`${AAD_PREFIX}${roomId}|${itemId}|${field}`);
}

/** version[1] || iv[12] || ciphertext || tag[16] */
export async function encryptBytes(
  rc: Pick<RoomCrypto, "roomId" | "key">,
  itemId: string,
  field: CipherField,
  plaintext: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = randomBytes(IV_BYTES);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(rc.roomId, itemId, field), tagLength: TAG_BYTES * 8 },
    rc.key,
    plaintext,
  );
  const out = new Uint8Array(1 + IV_BYTES + sealed.byteLength);
  out[0] = VERSION;
  out.set(iv, 1);
  out.set(new Uint8Array(sealed), 1 + IV_BYTES);
  return out;
}

/** Throws DecryptError for any failure (bad version, too short, wrong key, tampered, AAD mismatch). */
export async function decryptBytes(
  rc: Pick<RoomCrypto, "roomId" | "key">,
  itemId: string,
  field: CipherField,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (data.length < 1 + IV_BYTES + TAG_BYTES || data[0] !== VERSION) throw new DecryptError();
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: data.subarray(1, 1 + IV_BYTES),
        additionalData: aad(rc.roomId, itemId, field),
        tagLength: TAG_BYTES * 8,
      },
      rc.key,
      data.subarray(1 + IV_BYTES),
    );
    return new Uint8Array(plain);
  } catch {
    throw new DecryptError();
  }
}

export async function encryptString(
  rc: Pick<RoomCrypto, "roomId" | "key">,
  itemId: string,
  field: CipherField,
  text: string,
): Promise<string> {
  return bytesToBase64Url(await encryptBytes(rc, itemId, field, utf8.encode(text)));
}

export async function decryptString(
  rc: Pick<RoomCrypto, "roomId" | "key">,
  itemId: string,
  field: CipherField,
  value: string,
): Promise<string> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64UrlToBytes(value);
  } catch {
    throw new DecryptError();
  }
  const plain = await decryptBytes(rc, itemId, field, bytes);
  try {
    return fromUtf8.decode(plain);
  } catch {
    throw new DecryptError();
  }
}

/** base64url length of an encrypted value for `plaintextBytes` of input. */
export function encryptedLength(plaintextBytes: number): number {
  return Math.ceil(((1 + IV_BYTES + TAG_BYTES + plaintextBytes) * 4) / 3);
}

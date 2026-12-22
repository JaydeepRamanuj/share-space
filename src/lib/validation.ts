import { z } from "zod";
import { LIMITS } from "./limits";

/** 16 random bytes, base64url without padding. */
export const ROOM_ID_RE = /^[A-Za-z0-9_-]{22}$/;
/** SHA-256 digest, base64url without padding. */
export const HASH_RE = /^[A-Za-z0-9_-]{43}$/;

export const roomIdSchema = z.string().regex(ROOM_ID_RE, "Invalid room id");
/** Item ids are client-generated: 16 random bytes, base64url (same shape as room ids). */
export const itemIdSchema = z.string().regex(ROOM_ID_RE, "Invalid item id");

/** UTF-8 byte length (works in browsers and Node). */
export function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

export const createRoomBodySchema = z
  .object({
    roomId: roomIdSchema,
    durationMinutes: z.number().int().positive(),
    // Optional until phase 3 (encryption) makes them required.
    accessHash: z.string().regex(HASH_RE).optional(),
    ownerHash: z.string().regex(HASH_RE).optional(),
  })
  .strict();
export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;

export const reserveRoomResponseSchema = z.object({ roomId: roomIdSchema }).strict();

export const createRoomResponseSchema = z
  .object({ roomId: roomIdSchema, expiresAt: z.number().int() })
  .strict();

export const roomLimitsSchema = z
  .object({
    maxFileBytes: z.number().int(),
    maxFilesPerRoom: z.number().int(),
    maxRoomBytes: z.number().int(),
    maxTextPlaintextBytes: z.number().int(),
  })
  .strict();

export const roomMetaSchema = z
  .object({
    roomId: roomIdSchema,
    createdAt: z.number().int(),
    expiresAt: z.number().int(),
    fileCount: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    limits: roomLimitsSchema,
    /** Server clock at response time, so clients can correct their countdown. */
    serverNow: z.number().int(),
  })
  .strict();
export type RoomMeta = z.infer<typeof roomMetaSchema>;

/**
 * POST /api/rooms/:id/items body. Sizes are checked separately so oversized
 * values get 413 instead of 400 (see checkItemSizes).
 */
export const postItemBodySchema = z
  .object({
    id: itemIdSchema,
    /** Phase 2: JSON ItemMeta. From phase 3: ciphertext. */
    meta: z.string().min(1),
    /** Phase 2: the text. From phase 3: ciphertext. */
    body: z.string().min(1),
  })
  .strict();
export type PostItemBody = z.infer<typeof postItemBodySchema>;

/** Returns the reason a valid-shaped body is too large, or null. */
export function checkItemSizes(body: PostItemBody): string | null {
  if (utf8Bytes(body.meta) > LIMITS.maxMetaBytes) return "Item details are too large.";
  if (utf8Bytes(body.body) > LIMITS.maxTextBodyBytes) {
    return "This message is too long. Send long text as a file.";
  }
  return null;
}

/** Upper bound for a whole POST item request (JSON quoting can double some characters). */
export const MAX_POST_ITEM_REQUEST_BYTES = 2 * (LIMITS.maxMetaBytes + LIMITS.maxTextBodyBytes) + 1024;

export const itemSchema = z
  .object({
    id: itemIdSchema,
    index: z.number().int().nonnegative(),
    createdAt: z.number().int(),
    kind: z.literal("text"),
    meta: z.string(),
    body: z.string(),
  })
  .strict();
export type Item = z.infer<typeof itemSchema>;

export const listItemsResponseSchema = z
  .object({ items: z.array(itemSchema), next: z.number().int().nonnegative() })
  .strict();
export type ListItemsResponse = z.infer<typeof listItemsResponseSchema>;

export const postItemResponseSchema = z.object({ item: itemSchema }).strict();

/** `?since=` on GET items: a non-negative integer, default 0. */
export const sinceSchema = z
  .string()
  .regex(/^\d{1,9}$/)
  .transform(Number);

/**
 * Decoded item meta (docs/specs/02-rooms.md). Read on the client only; the server
 * never parses it, because from phase 3 it is ciphertext.
 */
export const itemMetaSchema = z
  .object({
    nickname: z.string().trim().min(LIMITS.nicknameMinChars).max(LIMITS.nicknameMaxChars),
    type: z.enum(["text", "snippet", "file"]),
    language: z.string().max(64).optional(),
    fileName: z.string().max(255).optional(),
    mime: z.string().max(255).optional(),
    size: z.number().int().nonnegative().optional(),
  })
  .strict();
export type ItemMeta = z.infer<typeof itemMetaSchema>;

export const errorCodeSchema = z.enum([
  "bad_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "gone",
  "too_large",
  "rate_limited",
  "internal",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorResponseSchema = z
  .object({ error: z.object({ code: errorCodeSchema, message: z.string() }).strict() })
  .strict();

/** Nickname rules (checked client-side; the server only sees ciphertext from phase 3). */
export const nicknameSchema = z.string().trim().min(1, "Enter a nickname").max(32, "Use 32 characters or fewer");

/**
 * Parse a pasted room link. Pure and client-side: the pasted text is never sent anywhere.
 * Accepts full URLs on any host (links may be shared from another deployment) or a bare path.
 */
export function parseRoomLink(
  input: string,
): { ok: true; roomId: string; key: string } | { ok: false; reason: "invalid" | "missing_key" } {
  const text = input.trim();
  if (!text) return { ok: false, reason: "invalid" };
  let url: URL;
  try {
    url = new URL(text, "https://placeholder.invalid");
  } catch {
    return { ok: false, reason: "invalid" };
  }
  const match = /^\/room\/([^/]+)\/?$/.exec(url.pathname);
  if (!match || !ROOM_ID_RE.test(match[1])) return { ok: false, reason: "invalid" };
  const key = url.hash.replace(/^#/, "");
  if (!key) return { ok: false, reason: "missing_key" };
  return { ok: true, roomId: match[1], key };
}

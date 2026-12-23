import { avatarSchema } from "./avatar";
import { z } from "@/lib/zod";
import { LIMITS } from "./limits";

/** 16 random bytes, base64url without padding. */
export const ROOM_ID_RE = /^[A-Za-z0-9_-]{22}$/;
/** SHA-256 digest, base64url without padding. */
export const HASH_RE = /^[A-Za-z0-9_-]{43}$/;
/** Ciphertext values: base64url without padding. */
export const B64URL_RE = /^[A-Za-z0-9_-]+$/;

/** Request header that carries base64url(T), the room access token (D-019). */
export const ROOM_TOKEN_HEADER = "x-room-token";
/** Owner token O for `DELETE /api/rooms/:id` (never the room key). */
export const OWNER_TOKEN_HEADER = "x-owner-token";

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
    /** base64url(SHA-256(T)), T = access token (docs/specs/03-encryption.md). */
    accessHash: z.string().regex(HASH_RE),
    /** base64url(SHA-256(O)), O = owner token. */
    ownerHash: z.string().regex(HASH_RE),
  })
  .strict();
export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;

/** PATCH /api/rooms/:id body (owner extends the room's time). */
export const extendRoomBodySchema = z.object({ addMinutes: z.number().int().positive() }).strict();
export type ExtendRoomBody = z.infer<typeof extendRoomBodySchema>;

export const extendRoomResponseSchema = z
  .object({
    expiresAt: z.number().int(),
    serverNow: z.number().int(),
    /** False when the room already had the most time it can have (D-049). */
    extended: z.boolean(),
  })
  .strict();
export type ExtendRoomResponse = z.infer<typeof extendRoomResponseSchema>;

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

export const durationBoundsSchema = z
  .object({ min: z.number().int().positive(), max: z.number().int().positive() })
  .strict();

export const roomMetaSchema = z
  .object({
    roomId: roomIdSchema,
    createdAt: z.number().int(),
    expiresAt: z.number().int(),
    fileCount: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    limits: roomLimitsSchema,
    /** Allowed room durations, also the bounds of one extension (D-049). */
    durationBounds: durationBoundsSchema,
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
    /** Encrypted ItemMeta JSON (base64url). */
    meta: z.string().min(1).regex(B64URL_RE),
    /** Encrypted text (base64url). */
    body: z.string().min(1).regex(B64URL_RE),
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

const itemBase = {
  id: itemIdSchema,
  index: z.number().int().nonnegative(),
  createdAt: z.number().int(),
  meta: z.string(),
};

export const itemSchema = z.discriminatedUnion("kind", [
  z.object({ ...itemBase, kind: z.literal("text"), body: z.string() }).strict(),
  z
    .object({
      ...itemBase,
      kind: z.literal("file"),
      /** Ciphertext size (bytes) measured by the server. */
      file: z.object({ size: z.number().int().nonnegative() }).strict(),
    })
    .strict(),
]);
export type Item = z.infer<typeof itemSchema>;
export type FileItem = Extract<Item, { kind: "file" }>;

/** Smallest valid ciphertext: an empty file still has version + IV + tag. */
export const MIN_FILE_CIPHERTEXT_BYTES = 29;

/** POST /api/rooms/:id/uploads. `size` is the ciphertext size in bytes. */
export const signUploadBodySchema = z
  .object({
    itemId: itemIdSchema,
    size: z.number().int().min(MIN_FILE_CIPHERTEXT_BYTES),
  })
  .strict();
export type SignUploadBody = z.infer<typeof signUploadBodySchema>;

/** Where and how the browser sends the ciphertext: multipart POST of `fields` plus `file`. */
export const uploadTargetSchema = z
  .object({
    url: z.string().min(1),
    fields: z.record(z.string(), z.string()),
  })
  .strict();
export type UploadTarget = z.infer<typeof uploadTargetSchema>;

export const signUploadResponseSchema = z
  .object({
    reservationId: z.string().regex(ROOM_ID_RE),
    expiresAt: z.number().int(),
    upload: uploadTargetSchema,
  })
  .strict();
export type SignUploadResponse = z.infer<typeof signUploadResponseSchema>;

/** POST /api/rooms/:id/uploads/verify */
export const verifyUploadBodySchema = z
  .object({
    reservationId: z.string().regex(ROOM_ID_RE),
    itemId: itemIdSchema,
    /** Encrypted ItemMeta JSON (base64url). */
    meta: z.string().min(1).max(LIMITS.maxMetaBytes).regex(B64URL_RE),
  })
  .strict();
export type VerifyUploadBody = z.infer<typeof verifyUploadBodySchema>;

/** GET /api/rooms/:id/files/:itemId */
export const fileUrlResponseSchema = z.object({ url: z.string().min(1), expiresAt: z.number().int() }).strict();

export const listItemsResponseSchema = z
  .object({
    items: z.array(itemSchema),
    next: z.number().int().nonnegative(),
    /** The room's current expiry (server clock), so other devices see an extension. */
    expiresAt: z.number().int(),
  })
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
 * never parses it, because it only ever sees ciphertext.
 */
export const itemMetaSchema = z
  .object({
    nickname: z.string().trim().min(LIMITS.nicknameMinChars).max(LIMITS.nicknameMaxChars),
    type: z.enum(["text", "snippet", "file"]),
    language: z.string().max(64).optional(),
    fileName: z.string().max(255).optional(),
    mime: z.string().max(255).optional(),
    size: z.number().int().nonnegative().optional(),
    /** D-048: initials or emoji, ≤ 64 bytes. Encrypted like the rest of the meta. */
    // A malformed avatar from another device is dropped, not the whole item.
    avatar: avatarSchema.optional().catch(undefined),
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

/** Nickname rules (checked client-side; the server only sees ciphertext). */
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

/** Body of a scheduler callback to `POST /api/cleanup` (docs/specs/06-cleanup.md). */
export const cleanupPayloadSchema = z
  .object({ roomId: roomIdSchema, sweep: z.number().int().min(1).max(2) })
  .strict();

import { z } from "zod";

/** 16 random bytes, base64url without padding. */
export const ROOM_ID_RE = /^[A-Za-z0-9_-]{22}$/;
/** SHA-256 digest, base64url without padding. */
export const HASH_RE = /^[A-Za-z0-9_-]{43}$/;

export const roomIdSchema = z.string().regex(ROOM_ID_RE, "Invalid room id");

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

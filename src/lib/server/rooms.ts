import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDurationBounds, getRoomCreateLimit } from "@/lib/env";
import {
  isAllowedDuration,
  publicRoomLimits,
  RATE_LIMITS,
  RESERVATION_TTL_MS,
  ROOM_KEY_GRACE_MS,
} from "@/lib/limits";
import type { CreateRoomBody, RoomMeta } from "@/lib/validation";
import { ROOM_TOKEN_HEADER, roomIdSchema } from "@/lib/validation";
import { HttpError } from "./http";
import { enforceRateLimit } from "./ratelimit";
import type { RoomRecord, RoomStore } from "./room-store";

export function newRoomId(): string {
  return randomBytes(16).toString("base64url");
}

/** POST /api/rooms/reserve. Rate-limited per IP (the create step needs a reservation). */
export async function reserveRoom(store: RoomStore, req: Request): Promise<{ roomId: string }> {
  await enforceRateLimit(store, req, "room-create", getRoomCreateLimit());
  for (let attempt = 0; attempt < 3; attempt++) {
    const roomId = newRoomId();
    if (await store.reserveRoomId(roomId, RESERVATION_TTL_MS)) return { roomId };
  }
  throw new HttpError("internal", "Could not reserve a room. Try again.");
}

/** POST /api/rooms. */
export async function createRoom(
  store: RoomStore,
  body: CreateRoomBody,
  now = Date.now(),
): Promise<{ roomId: string; expiresAt: number }> {
  const bounds = getDurationBounds();
  if (!isAllowedDuration(body.durationMinutes, bounds)) {
    throw new HttpError(
      "bad_request",
      `Room duration must be between ${bounds.min} and ${bounds.max} minutes.`,
    );
  }
  if (!(await store.consumeReservation(body.roomId))) {
    throw new HttpError("conflict", "This room id is not reserved or has expired. Try again.");
  }
  const expiresAt = now + body.durationMinutes * 60_000;
  const created = await store.createRoom(
    {
      id: body.roomId,
      createdAt: now,
      expiresAt,
      accessHash: body.accessHash,
      ownerHash: body.ownerHash,
    },
    expiresAt + ROOM_KEY_GRACE_MS,
  );
  if (!created) throw new HttpError("conflict", "This room already exists.");
  return { roomId: body.roomId, expiresAt };
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Constant-time check of a base64url token against a stored base64url SHA-256 hash. */
export function tokenMatches(token: string | null, storedHash: string | undefined): boolean {
  if (!token || !storedHash || !TOKEN_RE.test(token)) return false;
  const digest = createHash("sha256").update(Buffer.from(token, "base64url")).digest();
  const expected = Buffer.from(storedHash, "base64url");
  return expected.length === digest.length && timingSafeEqual(digest, expected);
}

/**
 * Load a room for any room route: exists → not deleted → not expired.
 * Use loadAuthorizedRoom in route handlers; this one skips the token check.
 */
export async function loadLiveRoom(store: RoomStore, roomId: string, now = Date.now()): Promise<RoomRecord> {
  if (!roomIdSchema.safeParse(roomId).success) {
    throw new HttpError("not_found", "This room does not exist.");
  }
  const room = await store.getRoom(roomId);
  if (!room) throw new HttpError("not_found", "This room does not exist.");
  if (room.deleted) throw new HttpError("gone", "This room was deleted by its owner.");
  if (room.expiresAt <= now) throw new HttpError("gone", "This room has expired.");
  return room;
}

/**
 * Every room route (docs/specs/09-security.md): exists → not deleted → not expired →
 * token valid (401) → then the caller rate limits and acts.
 */
export async function loadAuthorizedRoom(store: RoomStore, req: Request, roomId: string): Promise<RoomRecord> {
  const room = await loadLiveRoom(store, roomId);
  if (!tokenMatches(req.headers.get(ROOM_TOKEN_HEADER), room.accessHash)) {
    throw new HttpError("unauthorized", "This link's key doesn't match this room.");
  }
  return room;
}

/** GET /api/rooms/:id */
export async function getRoomMeta(store: RoomStore, req: Request, roomId: string): Promise<RoomMeta> {
  const room = await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "room-read", RATE_LIMITS.roomRead, roomId);
  return {
    roomId: room.id,
    createdAt: room.createdAt,
    expiresAt: room.expiresAt,
    fileCount: room.fileCount,
    totalBytes: room.totalBytes,
    limits: publicRoomLimits(),
    serverNow: Date.now(),
  };
}

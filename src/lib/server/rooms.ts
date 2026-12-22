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
import type { CreateRoomBody, ExtendRoomResponse, RoomMeta } from "@/lib/validation";
import { extendRoomBodySchema, OWNER_TOKEN_HEADER, ROOM_TOKEN_HEADER, roomIdSchema } from "@/lib/validation";
import type { BlobStore } from "./blob-store";
import { cleanupRoom } from "./cleanup";
import { HttpError, readJson } from "./http";
import { enforceRateLimit } from "./ratelimit";
import type { RoomRecord, RoomStore } from "./room-store";
import type { Scheduler } from "./scheduler/types";

/** Second sweep, for uploads that finished after expiry (docs/specs/06-cleanup.md). */
export const SECOND_SWEEP_DELAY_MS = 60 * 60 * 1000;

/** An extension that would add less than this changes nothing (D-053). */
export const MIN_EXTEND_GAIN_MS = 60 * 1000;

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
  scheduler: Scheduler,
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
  // A room without scheduled cleanup must not exist: on failure, remove it and answer 500.
  try {
    await scheduler.scheduleCleanup(body.roomId, expiresAt, 1);
    await scheduler.scheduleCleanup(body.roomId, expiresAt + SECOND_SWEEP_DELAY_MS, 2);
  } catch {
    await store.purgeRoom(body.roomId, { keepTombstone: false }).catch(() => {});
    throw new HttpError("internal", "Could not create the room. Try again.");
  }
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
    durationBounds: getDurationBounds(),
    serverNow: Date.now(),
  };
}

/**
 * DELETE /api/rooms/:id (docs/specs/06-cleanup.md): exists → not deleted → not expired →
 * owner token (401 when missing or malformed, 403 when it doesn't match) → rate limit → cleanup.
 */
export async function deleteRoomAsOwner(
  deps: { store: RoomStore; blobs: BlobStore },
  req: Request,
  roomId: string,
): Promise<void> {
  const room = await loadLiveRoom(deps.store, roomId);
  checkOwnerToken(req, room, "Only the room's owner can delete it.");
  await enforceRateLimit(deps.store, req, "room-delete", RATE_LIMITS.roomDelete, roomId);
  await cleanupRoom(deps, roomId, "owner");
}

/** Owner token check: 401 when missing or malformed, 403 when it doesn't match. */
function checkOwnerToken(req: Request, room: RoomRecord, message: string) {
  const token = req.headers.get(OWNER_TOKEN_HEADER);
  if (!token || !TOKEN_RE.test(token)) throw new HttpError("unauthorized", message);
  if (!tokenMatches(token, room.ownerHash)) throw new HttpError("forbidden", message);
}

/**
 * PATCH /api/rooms/:id (docs/specs/12-v2-improvements.md, Phase 13): exists → not deleted →
 * not expired → owner token → rate limit → body → extend. The new expiry is at most
 * `now + ROOM_MAX_MINUTES` (D-049). Cleanup is scheduled for the new time before the room
 * changes, so an extended room always has a sweep; the old jobs find a live room (`not_due`).
 */
export async function extendRoomAsOwner(
  deps: { store: RoomStore; scheduler: Scheduler },
  req: Request,
  roomId: string,
): Promise<ExtendRoomResponse> {
  const { store, scheduler } = deps;
  const room = await loadLiveRoom(store, roomId);
  checkOwnerToken(req, room, "Only the room's owner can extend it.");
  await enforceRateLimit(store, req, "room-extend", RATE_LIMITS.roomExtend, roomId);
  const body = await readJson(req, extendRoomBodySchema);
  const bounds = getDurationBounds();
  if (!isAllowedDuration(body.addMinutes, bounds)) {
    throw new HttpError("bad_request", `You can add between ${bounds.min} and ${bounds.max} minutes.`);
  }
  const now = Date.now();
  const target = Math.min(room.expiresAt + body.addMinutes * 60_000, now + bounds.max * 60_000);
  // Less than a minute to gain (the room is at the max already): leave it as it is.
  if (target - room.expiresAt < MIN_EXTEND_GAIN_MS) {
    return { expiresAt: room.expiresAt, serverNow: now, extended: false };
  }
  try {
    await scheduler.scheduleCleanup(roomId, target, 1);
    await scheduler.scheduleCleanup(roomId, target + SECOND_SWEEP_DELAY_MS, 2);
  } catch {
    throw new HttpError("internal", "Could not extend the room. Try again.");
  }
  const res = await store.extendRoom(roomId, target, target + ROOM_KEY_GRACE_MS, now);
  if (!res.ok) {
    if (res.reason === "not_found") throw new HttpError("not_found", "This room does not exist.");
    throw new HttpError(
      "gone",
      res.reason === "deleted" ? "This room was deleted by its owner." : "This room has expired.",
    );
  }
  return { expiresAt: res.expiresAt, serverNow: Date.now(), extended: res.expiresAt > room.expiresAt };
}

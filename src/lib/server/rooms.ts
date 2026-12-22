import "server-only";
import { randomBytes } from "node:crypto";
import { getDurationBounds, getRoomCreateLimit } from "@/lib/env";
import {
  isAllowedDuration,
  publicRoomLimits,
  RATE_LIMITS,
  RESERVATION_TTL_MS,
  ROOM_KEY_GRACE_MS,
} from "@/lib/limits";
import type { CreateRoomBody, RoomMeta } from "@/lib/validation";
import { roomIdSchema } from "@/lib/validation";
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

/**
 * Load a room for any room route: exists → not deleted → not expired.
 * (Token checks are added in phase 3, before the rate limit and the action.)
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

/** GET /api/rooms/:id */
export async function getRoomMeta(store: RoomStore, req: Request, roomId: string): Promise<RoomMeta> {
  const room = await loadLiveRoom(store, roomId);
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

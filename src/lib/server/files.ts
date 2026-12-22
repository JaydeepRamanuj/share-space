import "server-only";
import { randomBytes } from "node:crypto";
import { fileTooLargeMessage, noSpaceMessage, roomFullMessage } from "@/lib/file-messages";
import {
  DOWNLOAD_URL_TTL_MS,
  LIMITS,
  RATE_LIMITS,
  ROOM_KEY_GRACE_MS,
  UPLOAD_RESERVATION_TTL_MS,
} from "@/lib/limits";
import {
  itemIdSchema,
  signUploadBodySchema,
  verifyUploadBodySchema,
  type SignUploadResponse,
} from "@/lib/validation";
import type { BlobStore } from "./blob-store";
import { HttpError, readJson } from "./http";
import { enforceRateLimit } from "./ratelimit";
import type { QuotaLimits, RoomStore, StoredItem } from "./room-store";
import { loadAuthorizedRoom } from "./rooms";

const QUOTA: QuotaLimits = { maxFiles: LIMITS.maxFilesPerRoom, maxBytes: LIMITS.maxRoomBytes };

/** Sizes in server messages are of the encrypted file. */
const fileErrors = { tooLarge: fileTooLargeMessage, roomFull: roomFullMessage, noSpace: () => noSpaceMessage() };

/** Small JSON bodies only on these routes. */
const MAX_UPLOAD_REQUEST_BYTES = 8 * 1024;

function capBody(req: Request) {
  if (Number(req.headers.get("content-length") ?? "0") > MAX_UPLOAD_REQUEST_BYTES) {
    throw new HttpError("too_large", "Request is too large.");
  }
}

/**
 * POST /api/rooms/:id/uploads { itemId, size }. Order: room live → token → rate limit →
 * body → size → atomic quota reservation → signed upload parameters.
 */
export async function signUpload(
  store: RoomStore,
  blobs: BlobStore,
  req: Request,
  roomId: string,
  now = Date.now(),
): Promise<SignUploadResponse> {
  const room = await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "sign-upload", RATE_LIMITS.signUpload, roomId);
  capBody(req);
  const body = await readJson(req, signUploadBodySchema);
  if (body.size > LIMITS.maxFileBytes) throw new HttpError("too_large", fileErrors.tooLarge(body.size));

  const reservationId = randomBytes(16).toString("base64url");
  // A reservation never outlives the room.
  const expiresAt = Math.min(now + UPLOAD_RESERVATION_TTL_MS, room.expiresAt);
  const res = await store.reserveUpload(
    roomId,
    { reservationId, itemId: body.itemId, size: body.size, expiresAt },
    QUOTA,
    now,
    room.expiresAt + ROOM_KEY_GRACE_MS,
  );
  if (!res.ok) {
    if (res.reason === "duplicate") throw new HttpError("conflict", "This file was already uploaded.");
    throw new HttpError("too_large", res.reason === "files" ? fileErrors.roomFull() : fileErrors.noSpace());
  }
  const upload = await blobs.createUpload(roomId, body.itemId, { expiresAt });
  return { reservationId, expiresAt, upload };
}

/**
 * POST /api/rooms/:id/uploads/verify { reservationId, itemId, meta }. Reads the real stored
 * size, refuses (and deletes) anything over the limits, then appends the file item.
 */
export async function verifyUpload(
  store: RoomStore,
  blobs: BlobStore,
  req: Request,
  roomId: string,
  now = Date.now(),
): Promise<{ created: boolean; item: StoredItem }> {
  const room = await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "verify-upload", RATE_LIMITS.verifyUpload, roomId);
  capBody(req);
  const body = await readJson(req, verifyUploadBodySchema);

  // A retry after a lost response: the item is already stored.
  const existing = await store.getItem(roomId, body.itemId);
  if (existing) {
    if (existing.kind !== "file") throw new HttpError("conflict", "This item id is already used.");
    return { created: false, item: existing };
  }

  const reservation = await store.getUpload(roomId, body.reservationId, now);
  if (!reservation || reservation.itemId !== body.itemId) {
    throw new HttpError("bad_request", "This upload has expired. Try again.");
  }
  const stored = await blobs.stat(roomId, body.itemId);
  if (!stored) throw new HttpError("bad_request", "The file wasn't uploaded. Try again.");

  const refuse = async (message: string): Promise<never> => {
    await blobs.delete(roomId, body.itemId);
    await store.releaseUpload(roomId, body.reservationId);
    throw new HttpError("too_large", message);
  };
  if (stored.bytes > LIMITS.maxFileBytes) return refuse(fileErrors.tooLarge(stored.bytes));

  const res = await store.commitUpload(
    roomId,
    body.reservationId,
    { id: body.itemId, createdAt: now, kind: "file", meta: body.meta, file: { size: stored.bytes } },
    QUOTA,
    now,
    room.expiresAt + ROOM_KEY_GRACE_MS,
  );
  if (!res.ok) {
    if (res.reason === "no_reservation") throw new HttpError("bad_request", "This upload has expired. Try again.");
    return refuse(res.reason === "files" ? fileErrors.roomFull() : fileErrors.noSpace());
  }
  return { created: res.created, item: res.item };
}

/** GET /api/rooms/:id/files/:itemId → short-lived URL for the ciphertext. */
export async function fileDownloadUrl(
  store: RoomStore,
  blobs: BlobStore,
  req: Request,
  roomId: string,
  itemId: string,
  now = Date.now(),
): Promise<{ url: string; expiresAt: number }> {
  await loadAuthorizedRoom(store, req, roomId);
  await enforceRateLimit(store, req, "download", RATE_LIMITS.download, roomId);
  if (!itemIdSchema.safeParse(itemId).success) throw new HttpError("not_found", "This file does not exist.");
  const item = await store.getItem(roomId, itemId);
  if (!item || item.kind !== "file") throw new HttpError("not_found", "This file does not exist.");
  const expiresAt = now + DOWNLOAD_URL_TTL_MS;
  return { url: await blobs.downloadUrl(roomId, itemId, expiresAt), expiresAt };
}

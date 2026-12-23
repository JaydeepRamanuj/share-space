import "server-only";
import { roomIdSchema } from "@/lib/validation";
import type { BlobStore } from "./blob-store";
import type { RoomStore } from "./room-store";

export type CleanupReason = "expired" | "owner";

export type CleanupResult = "cleaned" | "not_due";

/**
 * Delete a room's data (docs/specs/06-cleanup.md). Idempotent: safe on a room that is
 * half-deleted or already gone.
 *
 * 1. Owner delete: mark the room deleted, so in-flight requests get 410 at once.
 * 2. Delete every blob under the room's prefix.
 * 3. Delete the items, item ids and pending uploads, and strip the room hash to a tombstone
 *    (D-032) that its own TTL removes at `expiresAt + 2 h`.
 *
 * A scheduled ("expired") cleanup never touches a room that is still live: if it arrives
 * early it returns "not_due" and the second sweep catches the room later.
 */
export async function cleanupRoom(
  deps: { store: RoomStore; blobs: BlobStore },
  roomId: string,
  reason: CleanupReason,
  now = Date.now(),
): Promise<CleanupResult> {
  if (!roomIdSchema.safeParse(roomId).success) return "cleaned"; // nothing can be stored under it
  const { store, blobs } = deps;
  const room = await store.getRoom(roomId);
  if (reason === "expired" && room && !room.deleted && room.expiresAt > now) return "not_due";
  if (reason === "owner") await store.markDeleted(roomId);
  await blobs.deleteRoom(roomId);
  await store.purgeRoom(roomId, { keepTombstone: true });
  return "cleaned";
}

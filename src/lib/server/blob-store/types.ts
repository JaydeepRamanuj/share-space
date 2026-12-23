import type { UploadTarget } from "@/lib/validation";

/**
 * Encrypted file blobs (docs/specs/04-files.md). Blob ids are derived from the room and item
 * ids on the server; the browser never chooses where a blob is stored.
 */
export interface BlobStore {
  /**
   * Signed parameters for one direct browser upload of `roomId/itemId`. The browser sends a
   * multipart POST of `fields` plus the ciphertext as `file`. Uploads never overwrite.
   */
  createUpload(roomId: string, itemId: string, opts: { expiresAt: number }): Promise<UploadTarget>;
  /** Real stored size in bytes, or null when nothing is stored. */
  stat(roomId: string, itemId: string): Promise<{ bytes: number } | null>;
  /** Short-lived URL the browser can fetch the ciphertext from. */
  downloadUrl(roomId: string, itemId: string, expiresAt: number): Promise<string>;
  /** Delete one blob. Safe to call when it does not exist. */
  delete(roomId: string, itemId: string): Promise<void>;
  /** Delete every blob stored for a room. Safe to call more than once. */
  deleteRoom(roomId: string): Promise<void>;
}

/**
 * Encrypted file blobs (docs/specs/04-files.md). Phase 1 defines the interface only;
 * sign/verify/download are added in phase 4.
 */
export interface BlobStore {
  /** Delete every blob stored for a room. Safe to call more than once. */
  deleteRoom(roomId: string): Promise<void>;
}

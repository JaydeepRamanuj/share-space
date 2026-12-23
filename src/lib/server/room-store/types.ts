/** Stored room record (docs/specs/02-rooms.md, Redis model). */
export type RoomRecord = {
  id: string;
  createdAt: number;
  expiresAt: number;
  fileCount: number;
  totalBytes: number;
  deleted: boolean;
  accessHash?: string;
  ownerHash?: string;
};

export type NewRoom = Pick<RoomRecord, "id" | "createdAt" | "expiresAt" | "accessHash" | "ownerHash">;

/** An item as stored. Its index is its position in the room's list (items are never removed one by one). */
export type StoredItem =
  | { id: string; index: number; createdAt: number; kind: "text"; meta: string; body: string }
  | {
      id: string;
      index: number;
      createdAt: number;
      kind: "file";
      meta: string;
      /** Ciphertext size in bytes, as measured by the blob store. */
      file: { size: number };
    };

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
export type NewItem = DistributiveOmit<StoredItem, "index">;
export type NewFileItem = Extract<NewItem, { kind: "file" }>;

/** A pending upload (docs/specs/04-files.md): counts against the quota until it expires. */
export type PendingUpload = {
  reservationId: string;
  itemId: string;
  /** Declared ciphertext size. */
  size: number;
  expiresAt: number;
};

export type QuotaLimits = { maxFiles: number; maxBytes: number };

export type ReserveUploadResult = { ok: true } | { ok: false; reason: "files" | "bytes" | "duplicate" };

export type CommitUploadResult =
  | { ok: true; created: boolean; item: StoredItem }
  | { ok: false; reason: "no_reservation" | "files" | "bytes" };

export type AppendResult = { created: boolean; item: StoredItem };

/** Result of extending a room: the expiry it has now (never lowered). */
export type ExtendRoomResult =
  | { ok: true; expiresAt: number }
  | { ok: false; reason: "not_found" | "deleted" | "expired" };

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

/**
 * Room persistence. Route handlers use only this interface (D-006).
 */
export interface RoomStore {
  /** Reserve a room id for `ttlMs`. Returns false if the id is already reserved or used. */
  reserveRoomId(id: string, ttlMs: number): Promise<boolean>;
  /** Atomically remove a reservation. Returns true if it existed and had not expired. */
  consumeReservation(id: string): Promise<boolean>;
  /** Create a room. Returns false if a room with this id already exists. */
  createRoom(room: NewRoom, keyTtlUntil: number): Promise<boolean>;
  getRoom(id: string): Promise<RoomRecord | null>;
  /**
   * Append an item to the room's list and assign its index atomically.
   * Idempotent on `item.id`: a repeat returns the stored item with `created: false`.
   * Keys expire at `keyTtlUntil`, like the room hash.
   */
  appendItem(roomId: string, item: NewItem, keyTtlUntil: number): Promise<AppendResult>;
  /** Items with `index >= since`, oldest first, at most `limit`. */
  listItems(roomId: string, since: number, limit: number): Promise<StoredItem[]>;
  getItem(roomId: string, itemId: string): Promise<StoredItem | null>;
  /**
   * Atomically drop expired pending uploads, then reserve `upload` only if
   * fileCount + pendingFiles < maxFiles and totalBytes + pendingBytes + size <= maxBytes.
   * "duplicate" when the item id is already stored or pending.
   */
  reserveUpload(
    roomId: string,
    upload: PendingUpload,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<ReserveUploadResult>;
  /** A live (not expired) pending upload, or null. */
  getUpload(roomId: string, reservationId: string, now: number): Promise<PendingUpload | null>;
  /**
   * Atomically turn a reservation into a file item with the measured size: the reservation
   * is removed, the quota re-checked with the real size, and fileCount/totalBytes updated.
   * Idempotent on the item id: if it is already stored, returns it with `created: false`.
   * On "files"/"bytes" the reservation is released.
   */
  commitUpload(
    roomId: string,
    reservationId: string,
    item: NewFileItem,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<CommitUploadResult>;
  /** Remove a reservation (no-op if it is gone). */
  releaseUpload(roomId: string, reservationId: string): Promise<void>;
  /**
   * Atomically move a live room's expiry to `expiresAt` and every key of the room (hash, items,
   * item ids, pending uploads) to expire at `keyTtlUntil`. Only a room that exists, is not
   * deleted and has not expired at `now` is changed, and only forward: a lower `expiresAt`
   * leaves it as it is. Returns the expiry the room has afterwards.
   */
  extendRoom(roomId: string, expiresAt: number, keyTtlUntil: number, now: number): Promise<ExtendRoomResult>;
  /** Set `deleted` on an existing room (no-op if it is gone). In-flight requests then get 410. */
  markDeleted(roomId: string): Promise<void>;
  /**
   * Remove everything stored for a room: items, item ids, pending uploads and the room hash.
   * With `keepTombstone`, the room hash is replaced by `createdAt`, `expiresAt` and `deleted`
   * only (no token hashes, zero counters), keeping its expiry, so visitors still learn whether
   * the room expired or was deleted by its owner (D-032). Safe to call more than once.
   */
  purgeRoom(roomId: string, opts: { keepTombstone: boolean }): Promise<void>;
  /** Sliding-window rate limit on an opaque key. */
  rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

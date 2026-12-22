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
export type StoredItem = {
  id: string;
  index: number;
  createdAt: number;
  kind: "text";
  meta: string;
  body: string;
};

export type NewItem = Omit<StoredItem, "index">;

export type AppendResult = { created: boolean; item: StoredItem };

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

/**
 * Room persistence. Route handlers use only this interface (D-006).
 * Quotas and pending uploads are added in later phases.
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
  /** Sliding-window rate limit on an opaque key. */
  rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

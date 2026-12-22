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

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number };

/**
 * Room persistence. Route handlers use only this interface (D-006).
 * Items, quotas and pending uploads are added in later phases.
 */
export interface RoomStore {
  /** Reserve a room id for `ttlMs`. Returns false if the id is already reserved or used. */
  reserveRoomId(id: string, ttlMs: number): Promise<boolean>;
  /** Atomically remove a reservation. Returns true if it existed and had not expired. */
  consumeReservation(id: string): Promise<boolean>;
  /** Create a room. Returns false if a room with this id already exists. */
  createRoom(room: NewRoom, keyTtlUntil: number): Promise<boolean>;
  getRoom(id: string): Promise<RoomRecord | null>;
  /** Sliding-window rate limit on an opaque key. */
  rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

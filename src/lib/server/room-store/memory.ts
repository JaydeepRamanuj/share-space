import "server-only";
import type { NewRoom, RateLimitResult, RoomRecord, RoomStore } from "./types";

type State = {
  reservations: Map<string, number>; // id → expires at
  rooms: Map<string, { room: RoomRecord; keyTtlUntil: number }>;
  hits: Map<string, number[]>; // rate-limit key → hit times
};

/**
 * In-memory driver for development and tests (D-006). Single process only.
 * All methods run synchronously inside one tick, so each one is atomic.
 */
export class MemoryRoomStore implements RoomStore {
  constructor(
    private readonly state: State = { reservations: new Map(), rooms: new Map(), hits: new Map() },
    private readonly now: () => number = () => Date.now(),
  ) {}

  async reserveRoomId(id: string, ttlMs: number): Promise<boolean> {
    const t = this.now();
    const existing = this.state.reservations.get(id);
    if ((existing !== undefined && existing > t) || this.liveRoom(id)) return false;
    this.state.reservations.set(id, t + ttlMs);
    return true;
  }

  async consumeReservation(id: string): Promise<boolean> {
    const expires = this.state.reservations.get(id);
    this.state.reservations.delete(id);
    return expires !== undefined && expires > this.now();
  }

  async createRoom(room: NewRoom, keyTtlUntil: number): Promise<boolean> {
    if (this.liveRoom(room.id)) return false;
    this.state.rooms.set(room.id, {
      room: { ...room, fileCount: 0, totalBytes: 0, deleted: false },
      keyTtlUntil,
    });
    return true;
  }

  async getRoom(id: string): Promise<RoomRecord | null> {
    const room = this.liveRoom(id);
    return room ? { ...room } : null;
  }

  async rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const t = this.now();
    const hits = (this.state.hits.get(key) ?? []).filter((h) => h > t - windowMs);
    if (hits.length >= limit) {
      this.state.hits.set(key, hits);
      return { ok: false, retryAfterMs: Math.max(1, hits[0] + windowMs - t) };
    }
    hits.push(t);
    this.state.hits.set(key, hits);
    return { ok: true };
  }

  /** Mirrors Redis key TTL: the room disappears after `keyTtlUntil`. */
  private liveRoom(id: string): RoomRecord | null {
    const entry = this.state.rooms.get(id);
    if (!entry) return null;
    if (entry.keyTtlUntil <= this.now()) {
      this.state.rooms.delete(id);
      return null;
    }
    return entry.room;
  }

  /** Test helper: everything the store holds (used to check it holds no plaintext). */
  dump() {
    return {
      reservations: [...this.state.reservations.keys()],
      rooms: [...this.state.rooms.values()].map((e) => e.room),
    };
  }
}

const globalKey = Symbol.for("share-space.memory-room-store");
type GlobalWithStore = typeof globalThis & { [globalKey]?: MemoryRoomStore };

/**
 * One store per process. Kept on globalThis because Next.js may bundle each route
 * separately (and dev reloads modules), which would otherwise give each its own Map.
 */
export function getProcessMemoryRoomStore(): MemoryRoomStore {
  const g = globalThis as GlobalWithStore;
  g[globalKey] ??= new MemoryRoomStore();
  return g[globalKey];
}

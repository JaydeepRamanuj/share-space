import "server-only";
import type {
  AppendResult,
  CommitUploadResult,
  ExtendRoomResult,
  NewFileItem,
  NewItem,
  NewRoom,
  PendingUpload,
  QuotaLimits,
  RateLimitResult,
  ReserveUploadResult,
  RoomRecord,
  RoomStore,
  StoredItem,
} from "./types";

type State = {
  reservations: Map<string, number>; // id → expires at
  rooms: Map<string, { room: RoomRecord; keyTtlUntil: number }>;
  hits: Map<string, number[]>; // rate-limit key → hit times
  items: Map<string, { items: StoredItem[]; keyTtlUntil: number }>; // room id → list
  pending: Map<string, Map<string, PendingUpload>>; // room id → reservation id → upload
};

/**
 * In-memory driver for development and tests (D-006). Single process only.
 * All methods run synchronously inside one tick, so each one is atomic.
 */
export class MemoryRoomStore implements RoomStore {
  constructor(
    private readonly state: State = {
      reservations: new Map(),
      rooms: new Map(),
      hits: new Map(),
      items: new Map(),
      pending: new Map(),
    },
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

  async appendItem(roomId: string, item: NewItem, keyTtlUntil: number): Promise<AppendResult> {
    const list = this.liveItems(roomId) ?? { items: [], keyTtlUntil };
    const existing = list.items.find((i) => i.id === item.id);
    if (existing) return { created: false, item: { ...existing } };
    const stored: StoredItem = { ...item, index: list.items.length };
    list.items.push(stored);
    list.keyTtlUntil = keyTtlUntil;
    this.state.items.set(roomId, list);
    return { created: true, item: { ...stored } };
  }

  async listItems(roomId: string, since: number, limit: number): Promise<StoredItem[]> {
    const list = this.liveItems(roomId);
    if (!list) return [];
    return list.items.slice(since, since + limit).map((i) => ({ ...i }));
  }

  async getItem(roomId: string, itemId: string): Promise<StoredItem | null> {
    const found = this.liveItems(roomId)?.items.find((i) => i.id === itemId);
    return found ? { ...found } : null;
  }

  async reserveUpload(
    roomId: string,
    upload: PendingUpload,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<ReserveUploadResult> {
    const room = this.liveRoom(roomId);
    if (!room) return { ok: false, reason: "files" };
    const pending = this.livePending(roomId, now);
    if (this.liveItems(roomId)?.items.some((i) => i.id === upload.itemId)) return { ok: false, reason: "duplicate" };
    if ([...pending.values()].some((p) => p.itemId === upload.itemId)) return { ok: false, reason: "duplicate" };
    const pendingBytes = [...pending.values()].reduce((sum, p) => sum + p.size, 0);
    if (room.fileCount + pending.size >= limits.maxFiles) return { ok: false, reason: "files" };
    if (room.totalBytes + pendingBytes + upload.size > limits.maxBytes) return { ok: false, reason: "bytes" };
    pending.set(upload.reservationId, { ...upload });
    this.state.pending.set(roomId, pending);
    void keyTtlUntil; // the memory driver drops pending uploads with the room
    return { ok: true };
  }

  async getUpload(roomId: string, reservationId: string, now: number): Promise<PendingUpload | null> {
    const p = this.livePending(roomId, now).get(reservationId);
    return p ? { ...p } : null;
  }

  async commitUpload(
    roomId: string,
    reservationId: string,
    item: NewFileItem,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<CommitUploadResult> {
    const existing = this.liveItems(roomId)?.items.find((i) => i.id === item.id);
    if (existing) return { ok: true, created: false, item: { ...existing } };
    const room = this.liveRoom(roomId);
    const pending = this.livePending(roomId, now);
    const reservation = pending.get(reservationId);
    if (!room || !reservation || reservation.itemId !== item.id) return { ok: false, reason: "no_reservation" };
    pending.delete(reservationId);
    const otherPendingBytes = [...pending.values()].reduce((sum, p) => sum + p.size, 0);
    if (room.fileCount + 1 > limits.maxFiles) return { ok: false, reason: "files" };
    if (room.totalBytes + otherPendingBytes + item.file.size > limits.maxBytes) return { ok: false, reason: "bytes" };
    const res = await this.appendItem(roomId, item, keyTtlUntil);
    room.fileCount += 1;
    room.totalBytes += item.file.size;
    return { ok: true, created: res.created, item: res.item };
  }

  async releaseUpload(roomId: string, reservationId: string): Promise<void> {
    this.state.pending.get(roomId)?.delete(reservationId);
  }

  async extendRoom(roomId: string, expiresAt: number, keyTtlUntil: number, now: number): Promise<ExtendRoomResult> {
    const entry = this.state.rooms.get(roomId);
    const room = this.liveRoom(roomId);
    if (!entry || !room) return { ok: false, reason: "not_found" };
    if (room.deleted) return { ok: false, reason: "deleted" };
    if (room.expiresAt <= now) return { ok: false, reason: "expired" };
    if (expiresAt <= room.expiresAt) return { ok: true, expiresAt: room.expiresAt };
    room.expiresAt = expiresAt;
    entry.keyTtlUntil = Math.max(entry.keyTtlUntil, keyTtlUntil);
    const items = this.liveItems(roomId);
    if (items) items.keyTtlUntil = Math.max(items.keyTtlUntil, keyTtlUntil);
    // Pending uploads live as long as the room entry here (see reserveUpload).
    return { ok: true, expiresAt };
  }

  async markDeleted(roomId: string): Promise<void> {
    const room = this.liveRoom(roomId);
    if (room) room.deleted = true;
  }

  async purgeRoom(roomId: string, opts: { keepTombstone: boolean }): Promise<void> {
    this.state.items.delete(roomId);
    this.state.pending.delete(roomId);
    const entry = this.state.rooms.get(roomId);
    if (!entry || !this.liveRoom(roomId)) return;
    if (!opts.keepTombstone) {
      this.state.rooms.delete(roomId);
      return;
    }
    const { id, createdAt, expiresAt, deleted } = entry.room;
    entry.room = { id, createdAt, expiresAt, deleted, fileCount: 0, totalBytes: 0 };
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

  private liveItems(roomId: string) {
    const entry = this.state.items.get(roomId);
    if (!entry) return null;
    if (entry.keyTtlUntil <= this.now()) {
      this.state.items.delete(roomId);
      return null;
    }
    return entry;
  }

  /** Pending uploads of a live room, with expired ones dropped (lazy release). */
  private livePending(roomId: string, now: number): Map<string, PendingUpload> {
    const pending = this.state.pending.get(roomId) ?? new Map<string, PendingUpload>();
    if (!this.liveRoom(roomId)) {
      this.state.pending.delete(roomId);
      return new Map();
    }
    for (const [id, p] of pending) if (p.expiresAt <= now) pending.delete(id);
    return pending;
  }

  /** Test helper: when the room's keys expire (null when absent). */
  keyTtls(roomId: string) {
    return {
      room: this.state.rooms.get(roomId)?.keyTtlUntil ?? null,
      items: this.state.items.get(roomId)?.keyTtlUntil ?? null,
    };
  }

  /** Test helper: everything the store holds (used to check it holds no plaintext). */
  dump() {
    return {
      reservations: [...this.state.reservations.keys()],
      rooms: [...this.state.rooms.values()].map((e) => e.room),
      items: [...this.state.items.values()].flatMap((e) => e.items),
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

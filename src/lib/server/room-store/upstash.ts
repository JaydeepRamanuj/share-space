import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import type { AppendResult, NewItem, NewRoom, RateLimitResult, RoomRecord, RoomStore, StoredItem } from "./types";

const roomKey = (id: string) => `room:${id}`;
const reserveKey = (id: string) => `room-reserve:${id}`;
const itemsKey = (id: string) => `room:${id}:items`;
const itemIdsKey = (id: string) => `room:${id}:itemids`;

/** Stored JSON; the index is the list position, so it is not stored. */
type ItemJson = Omit<StoredItem, "index">;

// KEYS[1] = items list, KEYS[2] = item id → index hash. ARGV = item id, item JSON, keyTtlUntil.
// Returns {1, index} for a new item or {0, index} when the id was already posted.
const APPEND_ITEM_LUA = `
local existing = redis.call("HGET", KEYS[2], ARGV[1])
if existing then return {0, tonumber(existing)} end
local n = redis.call("RPUSH", KEYS[1], ARGV[2])
redis.call("HSET", KEYS[2], ARGV[1], n - 1)
redis.call("PEXPIREAT", KEYS[1], ARGV[3])
redis.call("PEXPIREAT", KEYS[2], ARGV[3])
return {1, n - 1}
`;

function parseItem(raw: unknown, index: number): StoredItem {
  const j = (typeof raw === "string" ? JSON.parse(raw) : raw) as ItemJson;
  return { id: j.id, index, createdAt: j.createdAt, kind: j.kind, meta: j.meta, body: j.body };
}

// KEYS[1] = room hash. ARGV = keyTtlUntil, then field/value pairs.
// Creates the hash only if it does not exist, and sets its expiry in the same step.
const CREATE_ROOM_LUA = `
if redis.call("EXISTS", KEYS[1]) == 1 then return 0 end
local fields = {}
for i = 2, #ARGV do fields[#fields + 1] = ARGV[i] end
redis.call("HSET", KEYS[1], unpack(fields))
redis.call("PEXPIREAT", KEYS[1], ARGV[1])
return 1
`;

/** Upstash Redis driver (production). Real-service tests run only with RUN_CLOUD_TESTS=1. */
export class UpstashRoomStore implements RoomStore {
  private readonly limiters = new Map<string, Ratelimit>();

  constructor(private readonly redis: Redis) {}

  static fromEnv(url: string, token: string) {
    return new UpstashRoomStore(new Redis({ url, token, automaticDeserialization: false }));
  }

  async reserveRoomId(id: string, ttlMs: number): Promise<boolean> {
    if ((await this.redis.exists(roomKey(id))) === 1) return false;
    const res = await this.redis.set(reserveKey(id), "1", { px: ttlMs, nx: true });
    return res === "OK";
  }

  async consumeReservation(id: string): Promise<boolean> {
    return (await this.redis.del(reserveKey(id))) === 1;
  }

  async createRoom(room: NewRoom, keyTtlUntil: number): Promise<boolean> {
    const fields: Record<string, string> = {
      createdAt: String(room.createdAt),
      expiresAt: String(room.expiresAt),
      fileCount: "0",
      totalBytes: "0",
      pendingBytes: "0",
      pendingFiles: "0",
      deleted: "0",
    };
    if (room.accessHash) fields.accessHash = room.accessHash;
    if (room.ownerHash) fields.ownerHash = room.ownerHash;
    const args = [String(keyTtlUntil), ...Object.entries(fields).flat()];
    const created = await this.redis.eval(CREATE_ROOM_LUA, [roomKey(room.id)], args);
    return Number(created) === 1;
  }

  async getRoom(id: string): Promise<RoomRecord | null> {
    const h = await this.redis.hgetall<Record<string, string | number>>(roomKey(id));
    if (!h || Object.keys(h).length === 0) return null;
    return {
      id,
      createdAt: Number(h.createdAt),
      expiresAt: Number(h.expiresAt),
      fileCount: Number(h.fileCount ?? 0),
      totalBytes: Number(h.totalBytes ?? 0),
      deleted: String(h.deleted) === "1",
      accessHash: h.accessHash ? String(h.accessHash) : undefined,
      ownerHash: h.ownerHash ? String(h.ownerHash) : undefined,
    };
  }

  async appendItem(roomId: string, item: NewItem, keyTtlUntil: number): Promise<AppendResult> {
    const json: ItemJson = { id: item.id, createdAt: item.createdAt, kind: item.kind, meta: item.meta, body: item.body };
    const res = (await this.redis.eval(
      APPEND_ITEM_LUA,
      [itemsKey(roomId), itemIdsKey(roomId)],
      [item.id, JSON.stringify(json), String(keyTtlUntil)],
    )) as [number | string, number | string];
    const created = Number(res[0]) === 1;
    const index = Number(res[1]);
    if (created) return { created, item: { ...json, index } };
    const raw = await this.redis.lindex(itemsKey(roomId), index);
    return { created, item: parseItem(raw, index) };
  }

  async listItems(roomId: string, since: number, limit: number): Promise<StoredItem[]> {
    const raws = await this.redis.lrange(itemsKey(roomId), since, since + limit - 1);
    return raws.map((raw, i) => parseItem(raw, since + i));
  }

  async rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const id = `${limit}:${windowMs}`;
    let limiter = this.limiters.get(id);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(limit, `${windowMs} ms`),
        prefix: `rl:${id}`,
        analytics: false,
      });
      this.limiters.set(id, limiter);
    }
    const res = await limiter.limit(key);
    return res.success ? { ok: true } : { ok: false, retryAfterMs: Math.max(1, res.reset - Date.now()) };
  }
}

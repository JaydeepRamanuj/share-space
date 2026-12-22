import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import type { NewRoom, RateLimitResult, RoomRecord, RoomStore } from "./types";

const roomKey = (id: string) => `room:${id}`;
const reserveKey = (id: string) => `room-reserve:${id}`;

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

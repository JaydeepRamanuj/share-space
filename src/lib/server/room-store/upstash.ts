import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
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

const roomKey = (id: string) => `room:${id}`;
const reserveKey = (id: string) => `room-reserve:${id}`;
const itemsKey = (id: string) => `room:${id}:items`;
const itemIdsKey = (id: string) => `room:${id}:itemids`;
const pendingKey = (id: string) => `room:${id}:pending`;

/** Stored JSON; the index is the list position, so it is not stored. */
type ItemJson = NewItem;

function itemJson(item: NewItem): ItemJson {
  return item.kind === "file"
    ? { id: item.id, createdAt: item.createdAt, kind: "file", meta: item.meta, file: { size: item.file.size } }
    : { id: item.id, createdAt: item.createdAt, kind: "text", meta: item.meta, body: item.body };
}

// Shared Lua: drop expired pending uploads from KEYS[2] and sum the live ones.
// Returns files, bytes, and whether ARGV item id (passed as itemId) is among them.
const SUM_PENDING_LUA = `
local function sum_pending(key, now, itemId)
  local entries = redis.call("HGETALL", key)
  local files, bytes, dup = 0, 0, false
  for i = 1, #entries, 2 do
    local p = cjson.decode(entries[i + 1])
    if tonumber(p.expiresAt) <= now then
      redis.call("HDEL", key, entries[i])
    else
      if p.itemId == itemId then dup = true end
      files = files + 1
      bytes = bytes + tonumber(p.size)
    end
  end
  return files, bytes, dup
end
`;

// KEYS = room hash, pending hash, item ids hash.
// ARGV = reservationId, itemId, size, now, maxFiles, maxBytes, keyTtlUntil, pending JSON.
const RESERVE_UPLOAD_LUA = `${SUM_PENDING_LUA}
if redis.call("EXISTS", KEYS[1]) == 0 then return "files" end
if redis.call("HEXISTS", KEYS[3], ARGV[2]) == 1 then return "duplicate" end
local files, bytes, dup = sum_pending(KEYS[2], tonumber(ARGV[4]), ARGV[2])
if dup then return "duplicate" end
local fc = tonumber(redis.call("HGET", KEYS[1], "fileCount") or "0")
local tb = tonumber(redis.call("HGET", KEYS[1], "totalBytes") or "0")
local size = tonumber(ARGV[3])
if fc + files >= tonumber(ARGV[5]) then return "files" end
if tb + bytes + size > tonumber(ARGV[6]) then return "bytes" end
redis.call("HSET", KEYS[2], ARGV[1], ARGV[8])
redis.call("PEXPIREAT", KEYS[2], ARGV[7])
redis.call("HSET", KEYS[1], "pendingFiles", files + 1, "pendingBytes", bytes + size)
return "ok"
`;

// KEYS = room hash, pending hash, items list, item ids hash.
// ARGV = reservationId, itemId, item JSON, size, now, maxFiles, maxBytes, keyTtlUntil.
// Returns {status, index}.
const COMMIT_UPLOAD_LUA = `${SUM_PENDING_LUA}
local existing = redis.call("HGET", KEYS[4], ARGV[2])
if existing then return {"exists", tonumber(existing)} end
local now = tonumber(ARGV[5])
local raw = redis.call("HGET", KEYS[2], ARGV[1])
if not raw or redis.call("EXISTS", KEYS[1]) == 0 then return {"no_reservation", 0} end
local r = cjson.decode(raw)
redis.call("HDEL", KEYS[2], ARGV[1])
if r.itemId ~= ARGV[2] or tonumber(r.expiresAt) <= now then return {"no_reservation", 0} end
local files, bytes = sum_pending(KEYS[2], now, "")
redis.call("HSET", KEYS[1], "pendingFiles", files, "pendingBytes", bytes)
local fc = tonumber(redis.call("HGET", KEYS[1], "fileCount") or "0")
local tb = tonumber(redis.call("HGET", KEYS[1], "totalBytes") or "0")
local size = tonumber(ARGV[4])
if fc + 1 > tonumber(ARGV[6]) then return {"files", 0} end
if tb + bytes + size > tonumber(ARGV[7]) then return {"bytes", 0} end
local n = redis.call("RPUSH", KEYS[3], ARGV[3])
redis.call("HSET", KEYS[4], ARGV[2], n - 1)
redis.call("HINCRBY", KEYS[1], "fileCount", 1)
redis.call("HINCRBY", KEYS[1], "totalBytes", size)
redis.call("PEXPIREAT", KEYS[3], ARGV[8])
redis.call("PEXPIREAT", KEYS[4], ARGV[8])
return {"ok", n - 1}
`;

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

/**
 * HGETALL result → field map, or null for a missing key. With `automaticDeserialization: false`
 * the SDK skips its own reply shaping and returns Redis's flat `[field, value, …]` array, so
 * both that and the object form are accepted. Values stay strings.
 */
export function hashToRecord(raw: unknown): Record<string, string> | null {
  const out: Record<string, string> = {};
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
  } else if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) out[k] = String(v);
  }
  return Object.keys(out).length === 0 ? null : out;
}

function parseItem(raw: unknown, index: number): StoredItem {
  const j = (typeof raw === "string" ? JSON.parse(raw) : raw) as ItemJson;
  return { ...itemJson(j), index };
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

// KEYS = room hash, items list, item ids hash, pending hash. ARGV[1] = "1" to keep a tombstone.
// The tombstone keeps createdAt, expiresAt and deleted, and the hash's remaining TTL.
const PURGE_ROOM_LUA = `
redis.call("DEL", KEYS[2], KEYS[3], KEYS[4])
if ARGV[1] ~= "1" then
  redis.call("DEL", KEYS[1])
  return 1
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl <= 0 then
  redis.call("DEL", KEYS[1])
  return 0
end
local h = redis.call("HMGET", KEYS[1], "createdAt", "expiresAt", "deleted")
redis.call("DEL", KEYS[1])
redis.call("HSET", KEYS[1], "createdAt", h[1] or "0", "expiresAt", h[2] or "0", "deleted", h[3] or "0",
  "fileCount", "0", "totalBytes", "0", "pendingFiles", "0", "pendingBytes", "0")
redis.call("PEXPIRE", KEYS[1], ttl)
return 1
`;

// KEYS = room hash, items list, item ids hash, pending hash. ARGV = expiresAt, keyTtlUntil, now.
// Moves a live room's expiry forward and every key's TTL with it, in one step.
// Returns {status, expiresAt}.
const EXTEND_ROOM_LUA = `
if redis.call("EXISTS", KEYS[1]) == 0 then return {"not_found", 0} end
local h = redis.call("HMGET", KEYS[1], "expiresAt", "deleted")
if h[2] == "1" then return {"deleted", 0} end
local cur = tonumber(h[1] or "0")
if cur <= tonumber(ARGV[3]) then return {"expired", 0} end
if tonumber(ARGV[1]) <= cur then return {"ok", h[1]} end
redis.call("HSET", KEYS[1], "expiresAt", ARGV[1])
for i = 1, #KEYS do
  local ttl = redis.call("PTTL", KEYS[i])
  if ttl > 0 then redis.call("PEXPIREAT", KEYS[i], ARGV[2]) end
end
return {"ok", ARGV[1]}
`;

// KEYS[1] = room hash. Only touches a hash that exists (never creates one without a TTL).
const MARK_DELETED_LUA = `
if redis.call("EXISTS", KEYS[1]) == 0 then return 0 end
redis.call("HSET", KEYS[1], "deleted", "1")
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
    const h = hashToRecord(await this.redis.hgetall(roomKey(id)));
    if (!h) return null;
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
    const json = itemJson(item);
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

  async getItem(roomId: string, itemId: string): Promise<StoredItem | null> {
    const index = await this.redis.hget<string | number>(itemIdsKey(roomId), itemId);
    if (index === null || index === undefined) return null;
    const raw = await this.redis.lindex(itemsKey(roomId), Number(index));
    return raw === null ? null : parseItem(raw, Number(index));
  }

  async reserveUpload(
    roomId: string,
    upload: PendingUpload,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<ReserveUploadResult> {
    const res = String(
      await this.redis.eval(
        RESERVE_UPLOAD_LUA,
        [roomKey(roomId), pendingKey(roomId), itemIdsKey(roomId)],
        [
          upload.reservationId,
          upload.itemId,
          String(upload.size),
          String(now),
          String(limits.maxFiles),
          String(limits.maxBytes),
          String(keyTtlUntil),
          JSON.stringify(upload),
        ],
      ),
    );
    if (res === "ok") return { ok: true };
    return { ok: false, reason: res === "duplicate" ? "duplicate" : res === "bytes" ? "bytes" : "files" };
  }

  async getUpload(roomId: string, reservationId: string, now: number): Promise<PendingUpload | null> {
    const raw = await this.redis.hget<string>(pendingKey(roomId), reservationId);
    if (raw === null || raw === undefined) return null;
    const p = (typeof raw === "string" ? JSON.parse(raw) : raw) as PendingUpload;
    return p.expiresAt > now ? p : null;
  }

  async commitUpload(
    roomId: string,
    reservationId: string,
    item: NewFileItem,
    limits: QuotaLimits,
    now: number,
    keyTtlUntil: number,
  ): Promise<CommitUploadResult> {
    const json = itemJson(item);
    const res = (await this.redis.eval(
      COMMIT_UPLOAD_LUA,
      [roomKey(roomId), pendingKey(roomId), itemsKey(roomId), itemIdsKey(roomId)],
      [
        reservationId,
        item.id,
        JSON.stringify(json),
        String(item.file.size),
        String(now),
        String(limits.maxFiles),
        String(limits.maxBytes),
        String(keyTtlUntil),
      ],
    )) as [string, number | string];
    const status = String(res[0]);
    const index = Number(res[1]);
    if (status === "ok") return { ok: true, created: true, item: { ...json, index } };
    if (status === "exists") {
      const raw = await this.redis.lindex(itemsKey(roomId), index);
      return { ok: true, created: false, item: parseItem(raw, index) };
    }
    return { ok: false, reason: status === "files" ? "files" : status === "bytes" ? "bytes" : "no_reservation" };
  }

  async releaseUpload(roomId: string, reservationId: string): Promise<void> {
    await this.redis.hdel(pendingKey(roomId), reservationId);
  }

  async extendRoom(roomId: string, expiresAt: number, keyTtlUntil: number, now: number): Promise<ExtendRoomResult> {
    const res = (await this.redis.eval(
      EXTEND_ROOM_LUA,
      [roomKey(roomId), itemsKey(roomId), itemIdsKey(roomId), pendingKey(roomId)],
      [String(expiresAt), String(keyTtlUntil), String(now)],
    )) as [string, number | string];
    const status = String(res[0]);
    if (status === "ok") return { ok: true, expiresAt: Number(res[1]) };
    return { ok: false, reason: status === "deleted" ? "deleted" : status === "expired" ? "expired" : "not_found" };
  }

  async markDeleted(roomId: string): Promise<void> {
    await this.redis.eval(MARK_DELETED_LUA, [roomKey(roomId)], []);
  }

  async purgeRoom(roomId: string, opts: { keepTombstone: boolean }): Promise<void> {
    await this.redis.eval(
      PURGE_ROOM_LUA,
      [roomKey(roomId), itemsKey(roomId), itemIdsKey(roomId), pendingKey(roomId)],
      [opts.keepTombstone ? "1" : "0"],
    );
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

import "server-only";
import { assertLocalDriverAllowed, getEnv } from "@/lib/env";
import { getProcessMemoryRoomStore } from "./memory";
import type { RoomStore } from "./types";
import { UpstashRoomStore } from "./upstash";

export type {
  RoomStore,
  RoomRecord,
  NewRoom,
  RateLimitResult,
  StoredItem,
  NewItem,
  NewFileItem,
  AppendResult,
  PendingUpload,
  QuotaLimits,
} from "./types";

let store: RoomStore | undefined;

export function getRoomStore(): RoomStore {
  if (store) return store;
  const env = getEnv();
  if (env.STORAGE_DRIVER === "upstash") {
    // env validation guarantees both values exist for this driver
    store = UpstashRoomStore.fromEnv(env.UPSTASH_REDIS_REST_URL!, env.UPSTASH_REDIS_REST_TOKEN!);
  } else {
    assertLocalDriverAllowed(env, "STORAGE_DRIVER=memory");
    store = getProcessMemoryRoomStore();
  }
  return store;
}

/** Test helper: use a specific store. */
export function setRoomStoreForTests(s: RoomStore | undefined) {
  store = s;
}

/**
 * On-device store (docs/specs/12-v2-improvements.md §12.1): profile, recent rooms and
 * settings in one IndexedDB database. Everything here stays in this browser: nothing in
 * this module talks to the network.
 *
 * If IndexedDB is unavailable (blocked, private mode) the store falls back to memory for
 * this page, so the app keeps working and simply doesn't remember anything.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { z } from "@/lib/zod";
import { DURATION, LIMITS } from "./limits";
import { NICK_KEY, OWNER_KEY_PREFIX, readStorage, removeStorage } from "./storage-keys";
import { avatarSchema, type Avatar } from "./avatar";

export const DB_NAME = "share-space";
const DB_VERSION = 1;
const PROFILE_KEY = "me";
const SETTINGS_KEY = "settings";

export type Profile = { displayName: string; avatar: Avatar | null };

export type RoomRole = "owner" | "member";
export type StoredRoom = {
  roomId: string;
  /** Room key (link fragment). Null once the room has expired (D-047) or when unknown. */
  key: string | null;
  label?: string;
  role: RoomRole;
  createdAt: number;
  expiresAt: number;
  lastOpenedAt: number;
  ownerToken?: string;
};

export type Settings = {
  rememberRooms: boolean;
  installPromptDismissedAt?: number;
  /** "Same Wi-Fi only" on the direct-transfer PIN screen (spec 13). Off when missing. */
  directLocalOnly?: boolean;
  /** Set once the old localStorage nickname and owner tokens were copied in. */
  migratedAt?: number;
};

export const DEFAULT_SETTINGS: Settings = { rememberRooms: true };

interface StoreSchema extends DBSchema {
  profile: { key: string; value: Profile };
  rooms: { key: string; value: StoredRoom };
  settings: { key: string; value: Settings };
}

const profileSchema = z
  .object({
    displayName: z.string().max(LIMITS.nicknameMaxChars),
    avatar: avatarSchema.nullable(),
  })
  .strict();

/** In-memory fallback when IndexedDB can't be opened. */
type Memory = { profile?: Profile; settings?: Settings; rooms: Map<string, StoredRoom> };

type Backend = { kind: "idb"; db: IDBPDatabase<StoreSchema> } | { kind: "memory"; mem: Memory };

let backendPromise: Promise<Backend> | null = null;

function backend(): Promise<Backend> {
  backendPromise ??= (async (): Promise<Backend> => {
    try {
      if (typeof indexedDB === "undefined") throw new Error("no IndexedDB");
      const db = await openDB<StoreSchema>(DB_NAME, DB_VERSION, {
        upgrade(d) {
          d.createObjectStore("profile");
          d.createObjectStore("rooms", { keyPath: "roomId" });
          d.createObjectStore("settings");
        },
        blocking() {
          // A newer version (another tab) wants to upgrade: let it.
          db.close();
          backendPromise = null;
        },
      });
      return { kind: "idb", db };
    } catch {
      return { kind: "memory", mem: { rooms: new Map() } };
    }
  })();
  return backendPromise;
}

/** Tests only: forget the open connection (after deleting the database). */
export async function resetDeviceStoreForTests() {
  const b = await backendPromise;
  if (b?.kind === "idb") b.db.close();
  backendPromise = null;
}

// Changes are announced so open views (home list, header avatar) re-read the store.
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;
/** Messages from this page are skipped: local listeners were already called. */
const PAGE_ID = Math.random().toString(36).slice(2);
function notify() {
  for (const l of listeners) l();
  try {
    channel ??= typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("share-space:device-store");
    channel?.postMessage(PAGE_ID);
  } catch {
    // ignore: other tabs refresh on their next read
  }
}
export function subscribeDeviceStore(listener: () => void): () => void {
  listeners.add(listener);
  let bc: BroadcastChannel | null = null;
  try {
    bc = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("share-space:device-store");
    if (bc) bc.onmessage = (e: MessageEvent) => e.data !== PAGE_ID && listener();
  } catch {
    bc = null;
  }
  return () => {
    listeners.delete(listener);
    bc?.close();
  };
}

// ---------- profile ----------

export async function getProfile(): Promise<Profile | null> {
  const b = await backend();
  const raw = b.kind === "idb" ? await b.db.get("profile", PROFILE_KEY) : b.mem.profile;
  const parsed = profileSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function saveProfile(profile: Profile): Promise<void> {
  const value = profileSchema.parse(profile);
  const b = await backend();
  if (b.kind === "idb") await b.db.put("profile", value, PROFILE_KEY);
  else b.mem.profile = value;
  notify();
}

/** Keep the avatar, change the name (the nickname step). */
export async function saveDisplayName(displayName: string): Promise<void> {
  const b = await backend();
  if (b.kind === "memory") {
    b.mem.profile = profileSchema.parse({ displayName, avatar: b.mem.profile?.avatar ?? null });
  } else {
    // One transaction, so a navigation right after can't drop the write half-way.
    const tx = b.db.transaction("profile", "readwrite");
    const current = profileSchema.safeParse(await tx.store.get(PROFILE_KEY));
    await tx.store.put(
      profileSchema.parse({ displayName, avatar: current.success ? current.data.avatar : null }),
      PROFILE_KEY,
    );
    await tx.done;
  }
  notify();
}

// ---------- settings ----------

export async function getSettings(): Promise<Settings> {
  const b = await backend();
  const raw = b.kind === "idb" ? await b.db.get("settings", SETTINGS_KEY) : b.mem.settings;
  return { ...DEFAULT_SETTINGS, ...raw };
}

async function putSettings(next: Settings) {
  const b = await backend();
  if (b.kind === "idb") await b.db.put("settings", next, SETTINGS_KEY);
  else b.mem.settings = next;
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const b = await backend();
  let next: Settings;
  if (b.kind === "memory") {
    next = b.mem.settings = { ...DEFAULT_SETTINGS, ...b.mem.settings, ...patch };
  } else {
    // One transaction: two changes at once must not overwrite each other.
    const tx = b.db.transaction("settings", "readwrite");
    next = { ...DEFAULT_SETTINGS, ...(await tx.store.get(SETTINGS_KEY)), ...patch };
    await tx.store.put(next, SETTINGS_KEY);
    await tx.done;
  }
  notify();
  return next;
}

/** Turning remembering off deletes every stored room and key (D-046). */
export async function setRememberRooms(on: boolean): Promise<void> {
  if (!on) await clearRooms();
  await updateSettings({ rememberRooms: on });
}

// ---------- rooms ----------

async function allRooms(): Promise<StoredRoom[]> {
  const b = await backend();
  return b.kind === "idb" ? b.db.getAll("rooms") : [...b.mem.rooms.values()];
}

async function putRoom(room: StoredRoom) {
  const b = await backend();
  if (b.kind === "idb") await b.db.put("rooms", room);
  else b.mem.rooms.set(room.roomId, room);
}

export async function getRoomEntry(roomId: string): Promise<StoredRoom | null> {
  const b = await backend();
  const r = b.kind === "idb" ? await b.db.get("rooms", roomId) : b.mem.rooms.get(roomId);
  return r ?? null;
}

/**
 * An expired room can't be opened, so its key and owner token are dropped (D-047). Its
 * name and dates stay for "Past rooms".
 */
function scrubExpired(room: StoredRoom, now: number): StoredRoom | null {
  if (room.expiresAt > now || (room.key === null && room.ownerToken === undefined)) return null;
  const { ownerToken: _drop, ...rest } = room;
  void _drop;
  return { ...rest, key: null };
}

/** Rooms, newest first, split into live and past. Expired keys are deleted on the way. */
export async function listRooms(now = Date.now()): Promise<{ live: StoredRoom[]; past: StoredRoom[] }> {
  const rooms = await allRooms();
  const out: StoredRoom[] = [];
  for (const r of rooms) {
    const scrubbed = scrubExpired(r, now);
    if (scrubbed) await putRoom(scrubbed);
    out.push(scrubbed ?? r);
  }
  out.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  return {
    // A live room is listed only when it can be opened (migrated owner tokens have no key).
    live: out.filter((r) => r.expiresAt > now && r.key !== null),
    past: out.filter((r) => r.expiresAt <= now),
  };
}

/**
 * Add or refresh a room. Does nothing while "Remember rooms" is off. Fields already stored
 * (owner token, role, created time) are kept unless given.
 */
export async function rememberRoom(
  room: Pick<StoredRoom, "roomId" | "key" | "expiresAt"> & Partial<Omit<StoredRoom, "roomId" | "key" | "expiresAt">>,
  now = Date.now(),
): Promise<boolean> {
  if (!(await getSettings()).rememberRooms) return false;
  const prev = await getRoomEntry(room.roomId);
  const role: RoomRole = room.role ?? (room.ownerToken ?? prev?.ownerToken ? "owner" : (prev?.role ?? "member"));
  const next: StoredRoom = {
    ...prev,
    ...room,
    role,
    createdAt: prev?.createdAt ?? room.createdAt ?? now,
    lastOpenedAt: room.lastOpenedAt ?? now,
  };
  if (next.ownerToken === undefined && prev?.ownerToken) next.ownerToken = prev.ownerToken;
  await putRoom(next);
  notify();
  return true;
}

/** "Forget": remove the entry, key and owner token included. */
export async function forgetRoom(roomId: string): Promise<void> {
  const b = await backend();
  if (b.kind === "idb") await b.db.delete("rooms", roomId);
  else b.mem.rooms.delete(roomId);
  removeStorage("local", OWNER_KEY_PREFIX + roomId);
  notify();
}

/** Drop the owner token only (after the room was deleted). */
export async function dropOwnerToken(roomId: string): Promise<void> {
  const prev = await getRoomEntry(roomId);
  if (prev?.ownerToken) {
    const { ownerToken: _drop, ...rest } = prev;
    void _drop;
    await putRoom(rest);
    notify();
  }
  removeStorage("local", OWNER_KEY_PREFIX + roomId);
}

/** The room expired, was deleted or is gone: move it to "Past rooms" now (key dropped). */
export async function markRoomEnded(roomId: string, now = Date.now()): Promise<void> {
  const prev = await getRoomEntry(roomId);
  if (!prev) return;
  const { ownerToken: _drop, ...rest } = prev;
  void _drop;
  await putRoom({ ...rest, key: null, expiresAt: Math.min(prev.expiresAt, now) });
  notify();
}

/** "Clear" under Past rooms. */
export async function clearPastRooms(now = Date.now()): Promise<void> {
  const b = await backend();
  for (const r of await allRooms()) {
    if (r.expiresAt > now) continue;
    if (b.kind === "idb") await b.db.delete("rooms", r.roomId);
    else b.mem.rooms.delete(r.roomId);
  }
  notify();
}

async function clearRooms() {
  const b = await backend();
  if (b.kind === "idb") await b.db.clear("rooms");
  else b.mem.rooms.clear();
  removeLegacyOwnerTokens();
  notify();
}

/** "Clear everything on this device": profile, rooms, settings, the old keys, leftover received files. */
export async function clearEverything(): Promise<void> {
  const b = await backend();
  if (b.kind === "idb") {
    await Promise.all([b.db.clear("profile"), b.db.clear("rooms"), b.db.clear("settings")]);
  } else {
    b.mem.profile = undefined;
    b.mem.settings = undefined;
    b.mem.rooms.clear();
  }
  // Remembered so the old keys aren't copied in again on the next load.
  await putSettings({ ...DEFAULT_SETTINGS, migratedAt: Date.now() });
  removeStorage("local", NICK_KEY);
  removeLegacyOwnerTokens();
  await import("./direct/received-files").then((m) => m.sweepReceivedFiles());
  notify();
}

// ---------- migration from localStorage ----------

function legacyOwnerTokens(): Array<[roomId: string, token: string]> {
  const out: Array<[string, string]> = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(OWNER_KEY_PREFIX)) continue;
      const v = localStorage.getItem(k);
      if (v) out.push([k.slice(OWNER_KEY_PREFIX.length), v]);
    }
  } catch {
    // storage blocked
  }
  return out;
}

function removeLegacyOwnerTokens() {
  for (const [roomId] of legacyOwnerTokens()) removeStorage("local", OWNER_KEY_PREFIX + roomId);
}

/**
 * Copy the old localStorage nickname and owner tokens in, once. The old keys are left in
 * place and still read for one release (room-view falls back to them).
 *
 * The old owner tokens come without a room key or expiry: they are stored keyless (not
 * listed under live rooms) with the latest possible expiry, so the room is filled in the
 * next time it is opened from its link.
 */
export async function migrateFromLocalStorage(now = Date.now()): Promise<void> {
  const settings = await getSettings();
  if (settings.migratedAt) return;
  const nick = readStorage("local", NICK_KEY);
  if (nick && !(await getProfile())) {
    const parsed = profileSchema.shape.displayName.safeParse(nick.trim());
    if (parsed.success && parsed.data) await saveProfile({ displayName: parsed.data, avatar: null });
  }
  if (settings.rememberRooms) {
    const latestExpiry = now + DURATION.maxMinutesCeiling * 60_000;
    for (const [roomId, token] of legacyOwnerTokens()) {
      if (await getRoomEntry(roomId)) continue;
      await putRoom({
        roomId,
        key: null,
        role: "owner",
        ownerToken: token,
        createdAt: now,
        expiresAt: latestExpiry,
        lastOpenedAt: 0,
      });
    }
  }
  await updateSettings({ migratedAt: now });
}

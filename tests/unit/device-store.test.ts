import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { avatarForMeta, avatarSchema, initialsAvatar } from "@/lib/avatar";
import {
  clearEverything,
  updateSettings,
  clearPastRooms,
  DB_NAME,
  dropOwnerToken,
  forgetRoom,
  getProfile,
  getRoomEntry,
  getSettings,
  listRooms,
  migrateFromLocalStorage,
  rememberRoom,
  resetDeviceStoreForTests,
  saveDisplayName,
  saveProfile,
  setRememberRooms,
  subscribeDeviceStore,
} from "@/lib/device-store";
import { itemMetaSchema } from "@/lib/validation";

/** A tiny localStorage for the node test environment. */
class MemoryStorage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const NOW = 1_800_000_000_000;
const MIN = 60_000;

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
});

afterEach(async () => {
  await resetDeviceStoreForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
});

describe("device store: profile", () => {
  it("is empty at first, then saves and reads back", async () => {
    expect(await getProfile()).toBeNull();
    await saveProfile({ displayName: "Mia", avatar: { kind: "emoji", value: "🦊", color: "teal" } });
    expect(await getProfile()).toEqual({ displayName: "Mia", avatar: { kind: "emoji", value: "🦊", color: "teal" } });
  });

  it("saveDisplayName keeps the avatar", async () => {
    await saveProfile({ displayName: "Mia", avatar: { kind: "emoji", value: "🐼", color: "sky" } });
    await saveDisplayName("Mia R");
    expect(await getProfile()).toEqual({ displayName: "Mia R", avatar: { kind: "emoji", value: "🐼", color: "sky" } });
  });

  it("refuses an invalid avatar", async () => {
    await expect(
      saveProfile({ displayName: "Mia", avatar: { kind: "emoji", value: "abc", color: "teal" } }),
    ).rejects.toThrow();
  });
});

describe("device store: rooms", () => {
  it("lists live rooms newest first and opens them with their key", async () => {
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + 10 * MIN, lastOpenedAt: NOW - 2 }, NOW);
    await rememberRoom({ roomId: "b", key: "kb", expiresAt: NOW + 30 * MIN, lastOpenedAt: NOW - 1, ownerToken: "o" }, NOW);
    const { live, past } = await listRooms(NOW);
    expect(live.map((r) => [r.roomId, r.role, r.key])).toEqual([
      ["b", "owner", "kb"],
      ["a", "member", "ka"],
    ]);
    expect(past).toEqual([]);
  });

  it("keeps the owner token and created time when the room is opened again", async () => {
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN, ownerToken: "o", createdAt: NOW - 5 }, NOW);
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN }, NOW + 1000);
    expect(await getRoomEntry("a")).toMatchObject({ ownerToken: "o", role: "owner", createdAt: NOW - 5, lastOpenedAt: NOW + 1000 });
  });

  it("moves expired rooms to past and deletes their key and owner token", async () => {
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN, ownerToken: "o" }, NOW);
    const { live, past } = await listRooms(NOW + 2 * MIN);
    expect(live).toEqual([]);
    expect(past).toHaveLength(1);
    const stored = await getRoomEntry("a");
    expect(stored?.key).toBeNull();
    expect(stored?.ownerToken).toBeUndefined();
    expect(stored?.expiresAt).toBe(NOW + MIN);
  });

  it("forgets one room, and clears only past rooms", async () => {
    await rememberRoom({ roomId: "live", key: "k", expiresAt: NOW + 10 * MIN }, NOW);
    await rememberRoom({ roomId: "old", key: "k", expiresAt: NOW - MIN }, NOW);
    await rememberRoom({ roomId: "gone", key: "k", expiresAt: NOW + 10 * MIN }, NOW);
    await forgetRoom("gone");
    await clearPastRooms(NOW);
    const { live, past } = await listRooms(NOW);
    expect(live.map((r) => r.roomId)).toEqual(["live"]);
    expect(past).toEqual([]);
  });

  it("drops the owner token after the room is deleted", async () => {
    localStorage.setItem("share-space:owner:a", "o");
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN, ownerToken: "o" }, NOW);
    await dropOwnerToken("a");
    expect((await getRoomEntry("a"))?.ownerToken).toBeUndefined();
    expect(localStorage.getItem("share-space:owner:a")).toBeNull();
  });

  it("remember-rooms is on by default; off deletes rooms and stores no new ones", async () => {
    expect((await getSettings()).rememberRooms).toBe(true);
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN }, NOW);
    await setRememberRooms(false);
    expect(await listRooms(NOW)).toEqual({ live: [], past: [] });
    expect(await rememberRoom({ roomId: "b", key: "kb", expiresAt: NOW + MIN }, NOW)).toBe(false);
    expect(await getRoomEntry("b")).toBeNull();
    await setRememberRooms(true);
    expect(await rememberRoom({ roomId: "b", key: "kb", expiresAt: NOW + MIN }, NOW)).toBe(true);
  });

  it("notifies subscribers on change", async () => {
    let calls = 0;
    const off = subscribeDeviceStore(() => calls++);
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN }, NOW);
    await forgetRoom("a");
    off();
    await rememberRoom({ roomId: "b", key: "kb", expiresAt: NOW + MIN }, NOW);
    expect(calls).toBe(2);
  });
});

describe("device store: migration and clear", () => {
  it("copies the old nickname and owner tokens once, leaving the old keys", async () => {
    localStorage.setItem("share-space:nick", "  Aarav ");
    localStorage.setItem("share-space:owner:room1", "tok1");
    localStorage.setItem("unrelated", "x");
    await migrateFromLocalStorage(NOW);
    expect(await getProfile()).toEqual({ displayName: "Aarav", avatar: null });
    const entry = await getRoomEntry("room1");
    expect(entry).toMatchObject({ role: "owner", ownerToken: "tok1", key: null });
    // Keyless: not listed as a live room until it is opened from its link.
    expect((await listRooms(NOW)).live).toEqual([]);
    expect(localStorage.getItem("share-space:nick")).toBe("  Aarav ");

    // Opening it later fills in the key and expiry and keeps the token.
    await rememberRoom({ roomId: "room1", key: "k1", expiresAt: NOW + 5 * MIN }, NOW);
    expect((await listRooms(NOW)).live).toMatchObject([{ roomId: "room1", role: "owner", ownerToken: "tok1" }]);

    // A second run does nothing (Forget isn't undone).
    await forgetRoom("room1");
    localStorage.setItem("share-space:owner:room1", "tok1");
    await migrateFromLocalStorage(NOW);
    expect(await getRoomEntry("room1")).toBeNull();
  });

  it("does not overwrite an existing profile", async () => {
    await saveProfile({ displayName: "New", avatar: null });
    localStorage.setItem("share-space:nick", "Old");
    await migrateFromLocalStorage(NOW);
    expect((await getProfile())?.displayName).toBe("New");
  });

  it("clear everything removes profile, rooms, settings and the old keys", async () => {
    localStorage.setItem("share-space:nick", "Old");
    localStorage.setItem("share-space:owner:r", "t");
    await saveProfile({ displayName: "Mia", avatar: null });
    await rememberRoom({ roomId: "a", key: "ka", expiresAt: NOW + MIN }, NOW);
    await setRememberRooms(false);
    await clearEverything();
    expect(await getProfile()).toBeNull();
    expect(await listRooms(NOW)).toEqual({ live: [], past: [] });
    expect((await getSettings()).rememberRooms).toBe(true);
    expect(localStorage.length).toBe(0);
    // And the old keys are not copied back in.
    await migrateFromLocalStorage(NOW);
    expect(await getProfile()).toBeNull();
  });

  it("falls back to memory without IndexedDB", async () => {
    await resetDeviceStoreForTests();
    const saved = globalThis.indexedDB;
    // @ts-expect-error -- simulating a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      await saveProfile({ displayName: "Mia", avatar: null });
      expect((await getProfile())?.displayName).toBe("Mia");
    } finally {
      await resetDeviceStoreForTests();
      globalThis.indexedDB = saved;
    }
  });
});

describe("avatar", () => {
  it("fits in 64 bytes and is checked", () => {
    expect(avatarSchema.safeParse({ kind: "emoji", value: "🧑‍🚀", color: "violet" }).success).toBe(true);
    expect(avatarSchema.safeParse({ kind: "emoji", value: "👨‍👩‍👧‍👦👨‍👩‍👧‍👦", color: "violet" }).success).toBe(false);
    expect(avatarSchema.safeParse({ kind: "initials", value: "ABC", color: "amber" }).success).toBe(false);
    expect(avatarSchema.safeParse({ kind: "initials", value: "AB", color: "red" }).success).toBe(false);
    expect(avatarSchema.safeParse({ kind: "initials", value: "AB", color: "amber", url: "x" }).success).toBe(false);
  });

  it("initials follow the nickname used in the room", () => {
    expect(avatarForMeta({ kind: "initials", value: "XX", color: "sky" }, "Aarav Rao")).toEqual({
      kind: "initials",
      value: "AR",
      color: "sky",
    });
    expect(initialsAvatar("!!", "sky").value).toBe("?");
    expect(avatarForMeta(null, "Mia")).toBeUndefined();
  });

  it("item meta drops a malformed avatar but keeps the item", () => {
    const parsed = itemMetaSchema.safeParse({ nickname: "Mia", type: "text", avatar: { kind: "img", value: "x" } });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.avatar).toBeUndefined();
    const ok = itemMetaSchema.parse({ nickname: "Mia", type: "text", avatar: { kind: "emoji", value: "🦊", color: "teal" } });
    expect(ok.avatar).toEqual({ kind: "emoji", value: "🦊", color: "teal" });
  });
});

describe("settings saved at the same time", () => {
  it("keeps both changes", async () => {
    await Promise.all([updateSettings({ directLocalOnly: true }), updateSettings({ installPromptDismissedAt: 5 })]);
    expect(await getSettings()).toMatchObject({ directLocalOnly: true, installPromptDismissedAt: 5 });
  });
});

/** Browser storage keys (docs/specs/02-rooms.md). */
/** Old localStorage keys (before the on-device store, Phase 12): still read for one release. */
export const NICK_KEY = "share-space:nick";
export const OWNER_KEY_PREFIX = "share-space:owner:";
export const ownerKey = (roomId: string) => `${OWNER_KEY_PREFIX}${roomId}`;
/** sessionStorage: the owner token for this tab when "Remember rooms" is off. */
export const sessionOwnerKey = (roomId: string) => `share-space:owner-tab:${roomId}`;
/** sessionStorage: this tab already passed the nickname step for the room. */
export const joinedKey = (roomId: string) => `share-space:joined:${roomId}`;

/** sessionStorage: ids of items this tab posted in the room (shown as "You"). */
export const mineKey = (roomId: string) => `share-space:mine:${roomId}`;

export function readStorage(storage: "local" | "session", key: string): string | null {
  try {
    return (storage === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null; // storage can be blocked (private mode, settings)
  }
}

export function writeStorage(storage: "local" | "session", key: string, value: string) {
  try {
    (storage === "local" ? localStorage : sessionStorage).setItem(key, value);
  } catch {
    // ignore: the app still works, the value just isn't remembered
  }
}

export function removeStorage(storage: "local" | "session", key: string) {
  try {
    (storage === "local" ? localStorage : sessionStorage).removeItem(key);
  } catch {
    // ignore
  }
}

/** sessionStorage: the room key from the link fragment, once it is removed from the address bar (D-009). */
export const roomKeyKey = (roomId: string) => `share-space:key:${roomId}`;

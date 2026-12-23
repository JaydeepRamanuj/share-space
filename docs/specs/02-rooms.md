# 02. Rooms

## User flow

1. **Create** (home): pick a duration (shadcn ToggleGroup: 10 min, 30 min, 1 hour, Custom → shadcn Select or number field with 5–120 min). Tap **Create room**.
   - Browser generates `roomId` (server-side, see below), room key and owner token, then navigates to `/room/<roomId>#<key>`.
   - The owner token is stored in the on-device store's room entry (IndexedDB, spec 12 §12.1), or in this tab's `sessionStorage` while "Remember rooms" is off. Before Phase 12 it was `localStorage["share-space:owner:<roomId>"]`, which is still read for one release.
2. **Invite**: room page shows QR code + copy link (full link with `#key`) and the hint "The part after # is the key".
3. **Join**: opening the link shows the nickname step (Dialog on desktop, full screen on phone). The nickname is saved as the display name in the on-device profile (IndexedDB, spec 12 §12.1) and pre-filled next time (the old `localStorage["share-space:nick"]` is migrated and still read for one release).
4. **Post**: anyone can post text, code snippets and files. Items appear in the shared feed.
5. **Feed**: polls every 3 s while `document.visibilityState === "visible"`; immediate fetch on focus. Newest at the bottom; auto-scroll only if the user is already at the bottom.
6. **Persistence**: items stay after the sender leaves.
7. **Expiry**: a countdown in the header. Under 2 minutes it turns amber. At zero the page shows "This room has expired" with a link home; the API returns 410.
8. **Owner delete**: see [06-cleanup](./06-cleanup.md).

Join box on home: accepts a full room link. If the pasted link has no `#key`, show "This link is missing its key. Ask for the full link." Never send the pasted text to the server. A scan button next to it reads the invite QR code with the camera, decoded on the device, and joins the same way (D-056).

## Room creation details

- Client sends `POST /api/rooms { durationMinutes, accessHash, ownerHash }`.
- Server generates `roomId` = 16 random bytes, base64url (22 chars) and returns it.
- Because the access token is derived with `salt = roomId` (see [03-encryption](./03-encryption.md)), the client needs `roomId` before it can compute `accessHash`. So creation is two calls in one action:
  1. `POST /api/rooms/reserve` → `{ roomId }` (rate-limited; reservation lives 60 s in Redis), then
  2. `POST /api/rooms { roomId, durationMinutes, accessHash, ownerHash }`.
  Both hashes are required (400 otherwise). Every other room route needs the `X-Room-Token` header (D-019).
- `expiresAt = now + durationMinutes`. Duration outside allowed values → 400.

## Redis model

```
room:<id>          HASH  createdAt, expiresAt, accessHash, ownerHash,
                         fileCount, totalBytes, pendingBytes, pendingFiles, deleted
room:<id>:items    LIST  JSON items, RPUSH order (index = list position, D-018)
room:<id>:itemids  HASH  itemId → index (idempotent POST, D-018)
room:<id>:pending  HASH  reservationId → JSON {itemId, size, expiresAt}
room-reserve:<id>  STRING  (60 s TTL)
```

- All keys get `EXPIREAT expiresAt + 2h` (safety net; the cleanup job deletes them earlier).
- API checks `expiresAt` on every request and returns 410 after it, regardless of TTL.

## Item shape

Stored and returned (all `meta`/`body` values are ciphertext strings after phase 3):

```ts
type Item = {
  id: string;            // client-generated, 16 bytes base64url
  index: number;         // position in list, server-assigned
  createdAt: number;     // server time, ms
  kind: "text" | "file";
  meta: string;          // encrypted JSON: { nickname, type: "text"|"snippet"|"file", language?, fileName?, mime?, size?, avatar? }
  body?: string;         // encrypted text, kind = "text"
  file?: { size: number }; // ciphertext size, kind = "file" (blob id is derived server-side)
};
```

`GET /items?since=n` returns `{ items, next }`: items with `index >= n` and `next = lastIndex + 1` (or `n` when there are none). Max 100 per response. Bad `since` → 400.

`POST /items { id, meta, body }` (strict) returns `{ item }`: 201 when stored, 200 when that `id` was already stored (retry; the stored item is returned unchanged, D-018). Rate limit 30/min/IP/room; feed reads 120/min/IP/room (D-016).

## Validation

- `meta` ≤ 4 KB, `body` ≤ base64 size of 500 KB plaintext + overhead (D-005). Oversized → 413.
- Nickname 1–32 chars, trimmed (checked client-side; server can only check the ciphertext size).
- Unknown fields rejected (zod strict).

## UI states to build

Loading room · nickname step · empty feed ("Nothing here yet. Post the first message.") · feed · posting (optimistic item with spinner, error with retry) · offline (banner, polling backs off to 10 s) · expired · deleted by owner · missing key · wrong key (401) · not found (404).

See mockups: `room-desktop.png`, `room-phone-not-joined.png`, `room-phone-joined.png`.

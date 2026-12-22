# 06. Cleanup and owner delete

## One function

`cleanupRoom(roomId)` in `src/lib/server/cleanup.ts`. Idempotent: safe to run many times, on a room that is half-deleted or already gone.

`cleanupRoom(deps, roomId, reason)`, where `reason` is `"expired"` (scheduler) or `"owner"`.

0. A scheduled (`"expired"`) call on a room that is still live and not deleted does nothing and returns `not_due`. An early delivery can never delete a live room; the second sweep catches it later.
1. Owner delete: mark `room:<id>.deleted = 1`, so in-flight requests get 410 at once. A scheduled call doesn't need to: the room has already expired, so requests get 410 anyway.
2. Delete all blobs under `drop/<roomId>/` (Cloudinary: `delete_resources_by_prefix` for `resource_type=raw`, `type=authenticated`, repeated while `next_cursor`; then `delete_folder`, where 404 means no folder and 400 means not empty yet).
3. Delete `room:<id>:items`, `room:<id>:itemids`, `room:<id>:pending`. Replace `room:<id>` with a **tombstone** that keeps only `createdAt`, `expiresAt`, `deleted` and zero counters. It has no token hashes, and it keeps the hash's existing TTL (`expiresAt + 2 h`), so Redis removes it later (D-032). Visitors then still see "expired" or "deleted by owner" (410) instead of "not found".

## Scheduled cleanup

- On room creation, schedule two callbacks to `POST /api/cleanup`:
  - `{ roomId, sweep: 1 }` at `expiresAt`
  - `{ roomId, sweep: 2 }` at `expiresAt + 1 hour` (catches uploads that finished after expiry)
- QStash: `publishJSON` with `notBefore` (unix seconds), retries enabled.
- `/api/cleanup` verifies the `Upstash-Signature` header with `Receiver` (current + next signing keys) against the raw body. Invalid → 401, nothing else.
- Local driver: `setTimeout` in the dev server process calls `cleanupRoom` directly; lost on restart, which is acceptable in development (Redis-style TTLs in the memory store still hide expired rooms).
- QStash messages carry `deduplicationId: cleanup-<roomId>-<sweep>-<at>` and `retries: 3`. The time is in the id because an extended room (spec 12, Phase 13) schedules new sweeps for the same room; the old ones arrive early and return `not_due`. The callback URL is `APP_BASE_URL + /api/cleanup`, and `Receiver.verify` checks it, so a signature made for another endpoint is refused. `devMode: false` means the local QStash dev server's keys are never accepted. A valid signature can be replayed for 5 minutes, which is harmless: cleanup is idempotent and never touches a live room.
- A signed body that doesn't match `{ roomId, sweep }` gets `200 { ok: false }`, so QStash stops retrying a message that can never succeed.
- The local driver never accepts an HTTP callback: `/api/cleanup` always answers 401 with it.
- If scheduling fails during creation, creation fails (500) and the room is removed: a room without cleanup must not exist.

## Owner delete

- UI: "Delete room" in the owner card and the room options menu, only when the owner token exists in `localStorage`. shadcn **AlertDialog**: "Delete this room for everyone? All messages and files are removed now. This can't be undone."
- `DELETE /api/rooms/:id` with `X-Owner-Token`. The order is: exists (404) → not deleted or expired (410) → the token is present and well-formed (401) → `SHA-256(token)` matches `ownerHash` (403) → rate limit (`RATE_LIMITS.roomDelete`, 10 per minute per IP per room) → `cleanupRoom` runs inline → 204.
- After a 204, the owner's browser removes the owner token and shows the "deleted" screen. A 404 or 410 means the room is already gone: the browser re-checks the room and shows what the server reports.
- The UI is shown only when the owner token exists in `localStorage`. It is the "You own this room" card in the desktop sidebar, and a "Room options" (⋯) menu in the header, which is how phones reach it.
- Other members' next poll gets 404/410 → "The owner deleted this room."
- The scheduled jobs later find nothing and return 200.

## Testing aid

Use a 10-minute room (D-004). In local development an env flag `DEV_ALLOW_SHORT_ROOMS=1` additionally allows a 1-minute duration for fast automated tests; it is refused in production.

## Required tests

Unit: `cleanupRoom` twice in a row succeeds; cleanup removes all keys and blobs (memory/local drivers). E2E: expired room shows the expired screen; owner delete removes items for a second browser; `/api/cleanup` without a valid signature → 401 (QStash driver unit test with a test key).

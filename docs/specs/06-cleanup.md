# 06. Cleanup and owner delete

## One function

`cleanupRoom(roomId)` in `src/lib/server/cleanup.ts`. Idempotent: safe to run many times, on a room that is half-deleted or already gone.

1. Mark `room:<id>.deleted = 1` (so in-flight requests get 410/404 immediately).
2. Delete all blobs under `drop/<roomId>/` (Cloudinary: `delete_resources_by_prefix` for `resource_type=raw`, `type=authenticated`, repeated while `next_cursor`; then `delete_folder`).
3. Delete `room:<id>`, `room:<id>:items`, `room:<id>:pending`.

## Scheduled cleanup

- On room creation, schedule two callbacks to `POST /api/cleanup`:
  - `{ roomId, sweep: 1 }` at `expiresAt`
  - `{ roomId, sweep: 2 }` at `expiresAt + 1 hour` (catches uploads that finished after expiry)
- QStash: `publishJSON` with `notBefore` (unix seconds), retries enabled.
- `/api/cleanup` verifies the `Upstash-Signature` header with `Receiver` (current + next signing keys) against the raw body. Invalid → 401, nothing else.
- Local driver: `setTimeout` in the dev server process calls `cleanupRoom` directly; lost on restart, which is acceptable in development (Redis-style TTLs in the memory store still hide expired rooms).
- If scheduling fails during creation, creation fails (500) and the room is removed: a room without cleanup must not exist.

## Owner delete

- UI: "Delete room" in the owner card and the room options menu, only when the owner token exists in `localStorage`. shadcn **AlertDialog**: "Delete this room for everyone? All messages and files are removed now. This can't be undone."
- `DELETE /api/rooms/:id` with `X-Owner-Token`; server checks `SHA-256(token)` against `ownerHash`, then runs `cleanupRoom` inline.
- Other members' next poll gets 404/410 → "The owner deleted this room."
- The scheduled jobs later find nothing and return 200.

## Testing aid

Use a 10-minute room (D-004). In local development an env flag `DEV_ALLOW_SHORT_ROOMS=1` additionally allows a 1-minute duration for fast automated tests; it is refused in production.

## Required tests

Unit: `cleanupRoom` twice in a row succeeds; cleanup removes all keys and blobs (memory/local drivers). E2E: expired room shows the expired screen; owner delete removes items for a second browser; `/api/cleanup` without a valid signature → 401 (QStash driver unit test with a test key).

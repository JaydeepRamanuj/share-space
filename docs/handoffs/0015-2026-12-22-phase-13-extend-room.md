# Handoff 0015: Phase 13: Extend room time

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 13: Extend room time |
| Status | Done (QStash real-service check pending user) |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0015: …"). The code is in `e360e42` and the Phase 13.2 commit after it |
| Previous handoff | [0014](./0014-2026-12-22-phase-12-device-profile.md) |
| Next | Phase 14: Who is connecting (direct transfer) |

## 1. Summary

The room owner can now extend a room's time. The new route is `PATCH /api/rooms/:id` `{ addMinutes }`. It moves the room's expiry and the TTL of every room key in one atomic step, and schedules cleanup for the new time. A room never has more than `ROOM_MAX_MINUTES` (default 120) left (D-049). The feed response now carries `expiresAt`, so other devices see the longer countdown within one poll (3 s). In the UI, the owner gets "Extend time" in the room options menu (desktop and phone) and in the desktop "You own this room" card. There is also a new expiring-soon banner with "Extend" for the owner.

## 2. What was done

- Store: `RoomStore.extendRoom(roomId, expiresAt, keyTtlUntil, now)` → `{ ok, expiresAt } | { ok: false, reason }`.
  - Only a live room changes (it must exist, not be deleted, and not be expired at `now`), and only forward.
  - Upstash: one Lua script sets `expiresAt` and runs `PEXPIREAT` on each existing `room:<id>`, `:items`, `:itemids` and `:pending` key.
  - Memory: the same rules. Test helper `keyTtls()`.
- Route (`src/lib/server/rooms.ts` `extendRoomAsOwner`, `src/app/api/rooms/[roomId]/route.ts` `PATCH`):
  - Order: exists → not deleted → not expired → owner token (401 missing or malformed, 403 wrong; shared `checkOwnerToken` with DELETE) → rate limit `roomExtend` (10 per 10 min per IP per room) → body (zod `.strict()`, 8 KB) → bounds → schedule both sweeps → extend.
  - `target = min(expiresAt + addMinutes, now + max)`. A gain under 1 minute answers `extended: false` and changes and schedules nothing.
  - Scheduling fails → 500 and the room is unchanged.
- `RATE_LIMITS.roomExtend`. `RoomMeta.durationBounds`. `listItemsResponseSchema.expiresAt`. `extendRoomBodySchema` and `extendRoomResponseSchema`.
- QStash dedup id is now `cleanup-<roomId>-<sweep>-<at>`. The old id would have dropped the rescheduled sweeps.
- Client:
  - `api-client.extendRoom`.
  - `useRoomFeed({ onExpiresAt })`, which the room view uses to update `meta.expiresAt`.
  - `components/common/duration-picker.tsx`: the presets and custom ToggleGroup, now shared by the create card and the dialog. Presets above the max are disabled.
  - `components/room/extend-room.tsx`: `ExtendRoomDialog` and `ExpiringBanner`.
  - Owner menu item "Extend time" in `room-header.tsx`, and a button in `OwnerPanel`.
- How it works FAQ "What happens when the timer ends?" now mentions extending.
- Docs: spec 01 (API table), spec 06 (dedup id), spec 12 (as-built), D-053, roadmap.
- Tests:
  - `tests/unit/extend-room.test.ts` (9): auth matrix; minutes added, both sweeps rescheduled and key TTLs moved; the old job returns `not_due` and the room outlives its old TTL; the max cap and the one-minute floor; `ROOM_MAX_MINUTES`; body validation and 413; expired or deleted → 410 with no effect; scheduler failure → 500 with no change; rate limit; feed and meta show the new expiry.
  - Contract test for `extendRoom` in `room-store-contract.test.ts`, plus a cloud-only Upstash PTTL check of all four keys.
  - `tests/e2e/extend.spec.ts` (3):
    - the owner extends from the banner; the guest has no Extend control; the guest's countdown grows on poll; the PATCH body is only `{ addMinutes }`
    - desktop options menu, capped at 2 hours, then "already has the most time"
    - phone options menu, with no sideways scroll

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (213 passed, 14 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (69/69) |
| Route unit tests: auth matrix, bounds, TTLs, reschedule, no effect on expired/deleted rooms | `tests/unit/extend-room.test.ts` | met |
| E2E: the owner extends and the other device's countdown grows | `tests/e2e/extend.spec.ts` | met |
| QStash real-service check | listed in §4 | pending user |
| Look of the dialog and banner (1280 px and Pixel 7) | manual screenshots | checked |

## 4. Manual test checklist (for the user)

- [ ] Computer: create a 10-minute room, then Room options (⋯) → Extend time → 30 min → Extend. The toast says the new time left, and the countdown jumps by 30 minutes.
- [ ] Phone (guest) in the same room: within a few seconds the countdown shows the longer time. Guests have no Extend option.
- [ ] Create a 2-minute room (this needs `DEV_ALLOW_SHORT_ROOMS=1` locally; otherwise wait until under 2 min). An amber banner appears for everyone, and only the owner sees "Extend".
- [ ] Extend again and again: the room never shows more than 2 hours left, and then says "already has the most time".
- [ ] **Pending user (QStash, production)**: extend a room past its first expiry. At the old time the room must stay (the QStash log shows the callback answering `not_due`). At the new time it is cleaned (the feed shows "expired" and the Cloudinary folder is empty).
- [ ] Still pending from earlier: the real-phone checks in handoff 0012 §4 and the deploy checks in handoff 0010 §4.

## 5. Decisions and deviations

- D-053 (Proposed): the response shape, the one-minute floor, scheduling before the store change, the QStash dedup id, `durationBounds` in meta, and the new banner and owner-card button.
- The spec talks about "the expiring-soon banner" as if it already existed; it didn't. It is new, shown to everyone under 2 minutes (`EXPIRY_WARNING_MS`).
- The pending upload reservations keep their own 10-minute `expiresAt`. Only the `:pending` key's TTL moves with the room, which is what "TTLs of pending reservations" needs.

## 6. Known issues and risks

- Every extension adds two QStash messages, so at most about 20 per room per 10 minutes because of the rate limit. Old messages arrive, find a live room, and return `not_due`. This is fine on the free tier but worth knowing.
- Countdown rounding plus the clock-offset estimate can show a second over the max (e.g. 2:00:01). This is cosmetic.
- The phone's room header still has no avatar button (unchanged from Phase 12).
- Carry-overs from handoffs 0010 §6, 0012 §6 and 0014 §6 are unchanged.

## 7. Open questions for the user

- None new. D-049 and D-053 can be confirmed or corrected any time.

## 8. Environment and credentials

- Phase 14 needs no credentials. It is browser and WebRTC only, tested with the local PeerJS server (D-033).
- `npm ci` is needed in a fresh container (Playwright's Chromium is preinstalled).

## 9. Next steps

1. Read spec 12 §Phase 14, D-044 (no location), and the direct-transfer protocol in `src/lib/direct/protocol.ts` and `connection.ts`.
2. Add a small UA parser (`src/lib/direct/device-info.ts`): `navigator.userAgentData` when available, otherwise the UA string → `{ os, browser, deviceType }`, length-capped, with no new dependency.
3. Add `hello { device }` to the protocol (zod `.strict()`), sent by the guest after the data channel opens and before approval. The host validates it and ignores a malformed one.
4. Host: read the selected ICE candidate pair from `RTCPeerConnection.getStats()` and classify the remote address: public (srflx/host), local network (private ranges), via relay (TURN), or nothing for mDNS `.local`.
5. Approval screen (`host-view.tsx` / `security-code.tsx`): "Chrome on Windows · Desktop · 203.0.113.7 (public)", plus the note "Reported by the other device and can be faked. The security code is what proves it's your device." Guest, before connecting: "The phone will see your device type and network address."
6. Update the How it works page (direct steps and the "What the server can and can't see" list).
7. Tests: unit tests for UA parsing, IP classification and the hello schema; e2e that the approval screen shows the browser and OS (`tests/e2e/direct.spec.ts` has the two-context setup). Then handoff 0016.

## 10. Read first

- `docs/specs/12-v2-improvements.md` (Phase 14), `docs/roadmap.md` (Phase 14)
- `docs/specs/07-direct-transfer.md`, `docs/decisions.md` (D-033, D-044, D-053)
- `src/lib/direct/` (protocol, connection, transfer-session), `src/components/direct/` (host-view, guest-view, security-code), `src/hooks/use-direct.ts`
- `tests/e2e/direct.spec.ts`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGXSx8J1x1Bm7G6XP5k
- Next session: started with the kickoff prompt from the `handoff` skill (or sent to the parent session if the depth limit refuses it)

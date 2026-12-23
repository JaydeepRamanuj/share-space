# Handoff 0014: Phase 12: On-device profile and recent rooms

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 12: On-device profile and recent rooms |
| Status | Done |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0014: …"). The code is in `7d723fa` and `4ba877d` |
| Previous handoff | [0013](./0013-2026-12-22-phase-11-markdown-snippets.md) |
| Next | Phase 13: Extend room time |

## 1. Summary

The browser now keeps a small on-device store in IndexedDB: profile (display name and avatar), recent rooms (with keys and owner tokens), and settings. Home has a "Your rooms" card with live rooms (time left, Owner badge, Open, Forget), collapsed Past rooms with Clear, and the "Remember rooms on this device" switch (on by default). A "Your info on this device" panel opens from the header avatar button and from the home card. The avatar goes into the encrypted item meta and shows in the feed on other devices. None of this reaches the server.

## 2. What was done

- `src/lib/device-store.ts`: IndexedDB (`idb`) with stores `profile`, `rooms`, `settings`, and an in-memory fallback when IndexedDB is blocked.
  - Profile: `getProfile`, `saveProfile`, `saveDisplayName` (one transaction).
  - Rooms: `listRooms` (live and past; deletes the key and owner token of expired rooms, D-047), `rememberRoom` (does nothing while remembering is off; keeps the owner token and created time), `forgetRoom`, `dropOwnerToken`, `markRoomEnded`, `clearPastRooms`.
  - Settings: `getSettings`, `updateSettings`, `setRememberRooms` (off → deletes rooms and keys).
  - `clearEverything`, `migrateFromLocalStorage` (once; old keys still read for one release), and change notifications (in-page listeners plus a BroadcastChannel for other tabs).
- `src/lib/avatar.ts`: avatar zod schema (`initials` or `emoji`, 8 named colours, ≤ 64 bytes of JSON), `initialsAvatar`, `avatarForMeta`, `colorForName`. `itemMetaSchema` gains `avatar` (a malformed one is dropped, not the item). `LIMITS.maxAvatarBytes`, `DURATION.maxMinutesCeiling`.
- `src/hooks/use-device-store.ts`: profile, settings and rooms for React views, kept current. It runs the migration once.
- Room flow:
  - `create-room-card.tsx`: stores the created room (owner token, key) before navigating. With remembering off, the owner token goes to this tab's `sessionStorage`. The profile name skips the nickname step.
  - `room-view.tsx`: nickname from the profile, owner token from the store (then the session key, then the old localStorage key). It remembers the room after the nickname step and refreshes its expiry. A room that ended moves to Past rooms. Delete drops the owner token.
  - Avatar passed to `useRoomFeed.send` and `useFileUploads`.
- UI:
  - `components/home/your-rooms-card.tsx` on home.
  - `components/common/profile-panel.tsx`: `ProfileButton`, `ProfilePanel` and `RememberRoomsSwitch`, with the on-device wording, name, Initials/Emoji ToggleGroup, emoji and colour pickers, and "Clear everything on this device" (AlertDialog).
  - `components/common/user-avatar.tsx`, used by the feed.
  - `components/ui/switch.tsx`: shadcn Switch, written by hand on `radix-ui`.
  - Avatar button in the site header and the room header (`sm` and up). Below 400 px the logo wordmark is hidden.
- How it works: new FAQ entry "What's stored on my device?". "What if I lose the link?" mentions Your rooms. "What it can't see" lists avatars.
- Specs: `02-rooms.md` (storage, meta), `12-v2-improvements.md` (as-built notes).
- Tests:
  - `tests/unit/device-store.test.ts` (17, fake-indexeddb): profile, rooms, expiry scrubbing, Forget/Clear, the remember switch, notifications, migration, clear everything, memory fallback, avatar bounds, meta tolerance.
  - `tests/e2e/device-store.spec.ts` (5):
    - create → listed with Owner → Open → Forget
    - join → listed as member after the nickname step, name pre-filled in a new tab
    - remember off → list empty, new rooms not stored, owner can still delete from the tab
    - emoji avatar shown on the other device, with every request URL, header and body checked for no name, avatar, key or plaintext
    - legacy nickname migration, Past rooms + Clear, clear everything
  - `cleanup.spec.ts` now checks the store instead of the old localStorage key. `rooms.spec.ts` matches the room id exactly, because home is kept mounted and also shows it.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (203 passed, 12 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (66/66) |
| Created and joined rooms appear on home and open | e2e | met |
| Forget and remember-off remove them | e2e + unit | met |
| Avatar shows on another device | e2e | met |
| The server never receives name, avatar or keys | e2e records every request's URL, headers and body during profile save, room create, send and the second device's join | met. This is an e2e check, not a unit check: the hooks send through React, and the real requests are the stronger proof |
| Store unit tests | `tests/unit/device-store.test.ts` | met |
| 360/375 px: no sideways scroll on home | e2e (375) + manual screenshot (360) | met |

## 4. Manual test checklist (for the user)

- [ ] Computer: create a room, go back home → "Your rooms" lists it with Owner and the time left; Open goes back into it.
- [ ] Phone: open the link, enter a nickname, go home → the room is listed (no Owner badge).
- [ ] Forget removes one room. Turn "Remember rooms on this device" off → the list empties; create a room → not listed, and Delete room still works in that tab.
- [ ] Header avatar → "Your info on this device": set a name and an emoji, Save → post in a room; the other device shows the emoji next to your name.
- [ ] Wait for a short room to expire → it moves to "Past rooms" with dates only; Clear removes it.
- [ ] "Clear everything on this device" → name, avatar and rooms are gone; the next nickname step is empty.
- [ ] Still pending from earlier: real-phone checks in handoff 0012 §4 and the deploy checks in handoff 0010 §4.

## 5. Decisions and deviations

- D-052 (Proposed): how migration, remember-off owner tokens, ended rooms, the avatar shape and the narrow header work.
- The roadmap asked for a "unit check of request bodies". It is done as an e2e request recorder instead (see §3).
- On phones the avatar button is only in the home header; the room header has no room for it. The panel is a Dialog on every screen size (no Sheet), since there is no mockup.

## 6. Known issues and risks

- IndexedDB writes that run in effects (`rememberRoom` on room open, `markRoomEnded`) can be lost if the user leaves the page within milliseconds. The nickname save and room creation wait for their writes.
- Migrated owner tokens without a key stay hidden. They are cleaned up only by "Clear everything", turning remembering off, or opening the room. Their entry expires after 24 h and then shows under Past rooms as a nameless room id. Low impact: it only applies to rooms created before this release.
- Live rooms show the time left from this device's clock. Opening the room corrects it with the server's clock offset.
- No room labels yet (`label?` exists in the store, but no UI renames a room).
- Carry-overs from handoffs 0010 §6 and 0012 §6 are unchanged.

## 7. Open questions for the user

- None new. D-045, D-047 (drop expired keys), D-048 and D-049 to D-052 can be confirmed or corrected any time.

## 8. Environment and credentials

- Phase 13 needs no new credentials for local work. Its QStash rescheduling check on the real service is for the user (same as Phase 6).
- New dependencies: `idb` (runtime) and `fake-indexeddb` (dev). `npm ci` is needed in a fresh container.

## 9. Next steps

1. Read spec 12 §Phase 13 and D-049, D-032 (cleanup `not_due`).
2. Add `PATCH /api/rooms/:id` `{ addMinutes }` (zod `.strict()`, 8 KB cap). Order: exists → not deleted → not expired → owner token → rate limit `roomExtend` (10 per 10 min per IP per room, add it to `RATE_LIMITS`) → extend. Look at the DELETE route for the auth order.
3. `RoomStore.extendRoom` in both drivers: update `expiresAt` and the TTLs of every `room:<id>*` key (`expiresAt + ROOM_KEY_GRACE_MS`) and of pending upload reservations, atomically (Lua on Upstash). Add contract tests in `tests/unit/room-store-contract.test.ts`.
4. Reschedule cleanup for the new time (old jobs return `not_due`).
5. Add `expiresAt` to the feed response. The room view should take it on each poll, so the countdown updates. `rememberRoom` already refreshes the stored expiry from `readyExpiresAt`.
6. Client: "Extend time" in the owner's room options menu (desktop and phone), a Dialog with the create-room ToggleGroup presets, and "Extend" on the expiring-soon banner for the owner.
7. Tests per spec (route auth matrix, bounds, TTLs, rescheduling; e2e: the owner extends and the other device's countdown grows). Then handoff 0015.

## 10. Read first

- `docs/specs/12-v2-improvements.md` (Phase 13), `docs/roadmap.md` (Phase 13)
- `docs/decisions.md` (D-032, D-049, D-052)
- `src/app/api/rooms/[roomId]/route.ts` (DELETE), `src/lib/server/` (RoomStore drivers, scheduler), `src/lib/limits.ts`
- `src/components/room/room-view.tsx`, `src/components/room/room-header.tsx`, `src/hooks/use-room-feed.ts`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGXcGCydK3h1NCjRhWk
- Next session: started with the kickoff prompt from the `handoff` skill (or sent to the parent session if the depth limit refuses it)

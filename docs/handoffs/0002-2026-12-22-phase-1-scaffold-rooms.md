# Handoff 0002: Phase 1: Scaffold, drivers, create/join room with expiry

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 1: Scaffold, drivers, create/join room with expiry |
| Status | Done |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0002: …"); code in `5bf8553` |
| Previous handoff | [0001](./0001-2026-12-22-phase-0-planning.md) |
| Next | Phase 2: Text messages in the feed |

## 1. Summary

The app now exists: Next.js 16 + shadcn scaffold, design tokens, the `RoomStore` driver layer (memory + Upstash), room reserve/create/get routes with expiry and rate limiting, and the home and room pages (nickname step, live countdown, invite QR and copy link, storage panel, expired and not-found screens). Unit and e2e suites run, and `npm run check` passes. Rooms have no messages yet; that is Phase 2.

## 2. What was done

- Scaffold: Next.js 16.5.3 (Turbopack, Cache Components), TypeScript strict, Tailwind 4, ESLint; `AGENTS.md` comes from Next (Next 16 docs live in `node_modules/next/dist/docs/`).
- shadcn `radix-nova`: Button, Card, Input, Label, ToggleGroup, Select, Dialog, Sonner, Badge, Separator, Skeleton, Tooltip, plus Progress and Sheet. Spec 10 tokens are in `src/app/globals.css` (`brand`, `info`, `warning`, `caption`, `destructive-border` colours). Geist and Geist Mono come from `next/font`.
- Lib: `src/lib/limits.ts` (all limits, durations, rate limits), `env.ts` (zod, validated lazily, `ConfigError`, local-driver guard, duration bounds), `validation.ts` (zod `.strict()` schemas, `parseRoomLink`), `api-client.ts`, `encoding.ts`, `format.ts`, `storage-keys.ts`.
- Server: `src/lib/server/room-store/` (interface, `MemoryRoomStore` on `globalThis`, `UpstashRoomStore` with a Lua create script and `@upstash/ratelimit`), `blob-store/` and `scheduler/` interfaces with local stubs, `http.ts` (error JSON, `handle`, `readJson`), `ratelimit.ts` (hashed IP), `rooms.ts` (reserve, create, `loadLiveRoom`, meta).
- Routes: `POST /api/rooms/reserve`, `POST /api/rooms`, `GET /api/rooms/[roomId]` (404 or 410, `Cache-Control: no-store`).
- UI: `src/app/page.tsx` + `components/home/*` (duration ToggleGroup 10/30/60/Custom, create, join by link with the missing-key message, direct transfer card). `src/app/room/[roomId]/page.tsx` + `components/room/*` (desktop Dialog or phone full-screen nickname step, header countdown that turns amber under 2 min, Invite Dialog on desktop or Sheet on phone, side panel from `lg`). `/direct` and `/how-it-works` are placeholders.
- Tests: `tests/unit/*` (36 tests, plus 3 Upstash contract tests that run only with `RUN_CLOUD_TESTS=1`) and `tests/e2e/rooms.spec.ts`, `rooms-phone.spec.ts` (6 tests). `vitest.config.mts`, `playwright.config.ts`.
- Docs: decisions D-011 to D-015; spec 01 (env vars, GET meta fields), spec 11 (typecheck, e2e); CLAUDE.md Next.js note.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (36 passed, 3 skipped as cloud-only) |
| E2E | `npx playwright test --trace off` | pass (6/6, about 1.2 min, including the 1-minute expiry test) |
| Visual | Screenshots of home, room desktop, the nickname dialog, the phone nickname screen and the invite sheet, compared with the mockups | match the layout and look |
| Create on desktop, open via QR on phone: same countdown | e2e: two contexts, countdowns within 2 s | met in e2e; **pending user** on a real phone |
| 1-minute room shows expired at zero; API 410 | e2e | met |
| `npm run check` passes; e2e create → second context → both see room | as above | met |
| Upstash driver against the real service | `RUN_CLOUD_TESTS=1 npm test` | **pending user** (no credentials) |

## 4. Manual test checklist (for the user)

- [ ] `cp .env.example .env.local && npm install && npm run dev -- -H 0.0.0.0` → open the computer's LAN address on the computer, create a 10-minute room → room page with countdown and QR
- [ ] Scan the QR with a phone on the same Wi-Fi → "Join the room" screen, enter a name → the phone's countdown matches the computer's
- [ ] Add `DEV_ALLOW_SHORT_ROOMS=1` to `.env.local`, restart, create a Custom 1-minute room → timer turns amber, "This room has expired" at 0:00
- [ ] **Pending user**: with Upstash credentials, `STORAGE_DRIVER=upstash` + `RUN_CLOUD_TESTS=1 npm test` → the contract tests pass

## 5. Decisions and deviations

- D-011 (Proposed): IP hash uses the UTC date plus an optional `IP_HASH_SECRET`; the create limit is counted on reserve.
- D-012 (Proposed): `E2E_LOCAL_DRIVERS=1` allows local drivers under `next start` for e2e only; it is refused on Vercel.
- D-013 (Proposed): GET room meta adds `roomId` and `serverNow` (clock-offset countdown) and is rate-limited 60/min/IP/room.
- D-014 (Proposed): Next 16 Cache Components kept on; shadcn `radix-nova`.
- D-015 (Proposed): nickname step once per tab per room; the creator with a saved nickname skips it; the link already carries a random key (unused until phase 3).
- Default duration selection is **10 min** (D-004 "10 min while testing"); the mockup shows 1 hour.
- The "Encrypted" badge and trust row are shown as in the mockups but are not true until Phase 3. Nothing should be deployed for real users before then.
- Room owner token, the owner card and the "…" menu are not built yet (Phases 3 and 6).

## 6. Known issues and risks

- The memory store is per process. Fine for dev and e2e, but `next dev` restarts lose rooms.
- The rate-limit IP comes from `x-forwarded-for` (trustworthy on Vercel, spoofable elsewhere).
- Phase 1 prerenders the home page, so duration bounds (`ROOM_MAX_MINUTES`, `DEV_ALLOW_SHORT_ROOMS`) are fixed at build time. A rebuild is needed after changing them.
- Next.js build telemetry is on by default in this tooling (it is not app analytics). Run `npx next telemetry disable` locally if you want it off.
- No SessionStart hook added (optional task). `npm install` takes about 30 s, so it was not worth it.

## 7. Open questions for the user

- D-004 / D-005 from handoff 0001 are still open (duration options, max text size).
- D-011 to D-015 are Proposed; confirm or correct.

## 8. Environment and credentials

- Phase 2 needs none (memory drivers).
- Upstash credentials (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) are still not available; they are needed only to run the cloud contract tests.

## 9. Next steps

1. Extend `RoomStore` with items: `appendItem(roomId, item)` (atomic index assignment; Lua `RPUSH` + `LLEN` in Upstash), `listItems(roomId, since, limit)`; add to both drivers and to `tests/unit/room-store-contract.test.ts`.
2. Validation in `src/lib/validation.ts`: item POST body `{ id, meta, body }` strict, `meta` ≤ 4 KB, `body` ≤ base64 size of 500 KB (+ overhead) → 413; item response schema.
3. Routes `src/app/api/rooms/[roomId]/items/route.ts`: `GET ?since=` (max 100, `next`), `POST` with the post rate limit (30/min/IP/room, add to `RATE_LIMITS`), using `loadLiveRoom` (410 after expiry).
4. Room UI: composer with shadcn Tabs (Text active; Code snippet / File disabled) per `room-desktop.png` / `room-phone-joined.png`; Enter sends, Shift+Enter is a new line; optimistic item with retry; item cards (initials avatar, name, relative time, copy button).
5. Feed polling: 3 s while visible, immediate on focus, 10 s backoff when offline (banner); auto-scroll only when at the bottom; `aria-live`. The empty state is in `src/components/room/room-view.tsx`; replace its "next update" line.
6. Nickname: until Phase 3 it goes into `meta` as plain JSON. Keep the field names from spec 02 so Phase 3 only adds encryption.
7. Tests: unit tests for item routes (413, 410, 429, `since` paging) and e2e with two contexts exchanging messages within ~3 s, persistence after the sender closes, and posting after expiry failing with a clear message.

## 10. Read first

- `docs/roadmap.md` (Phase 2)
- `docs/specs/02-rooms.md` (items, validation, UI states), `docs/specs/09-security.md` (rate limits), `docs/specs/10-ui.md`
- `docs/design/mockups/screenshots/room-desktop.png`, `room-phone-joined.png`
- `docs/decisions.md` (D-011 to D-015)
- `src/lib/server/room-store/*`, `src/lib/server/rooms.ts`, `src/lib/validation.ts`, `src/components/room/room-view.tsx`, `tests/unit/rooms-api.test.ts`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGVh5sWGCWMbKcAQS7P
- Next session: started with the kickoff prompt from the `handoff` skill (id filled in by the starting session's final message, not here)

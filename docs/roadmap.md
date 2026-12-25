# Roadmap

One phase per agent session. At the end of each phase: run `npm run check`, write a handoff in [`handoffs/`](./handoffs/), commit, push, start the next session (see [`../CLAUDE.md`](../CLAUDE.md) and the `handoff` skill).

Status values: `todo` · `in progress` · `done` · `blocked (reason)`. The agent finishing a phase updates this table in the same commit as its handoff.

| Phase | Title | Status | Handoff |
|---|---|---|---|
| 0 | Planning, specs, agent setup | done | [0001](./handoffs/0001-2026-12-22-phase-0-planning.md) |
| 1 | Scaffold, drivers, create/join room with expiry | done | [0002](./handoffs/0002-2026-12-22-phase-1-scaffold-rooms.md) |
| 2 | Text messages in the feed | done | [0003](./handoffs/0003-2026-12-22-phase-2-text-feed.md) |
| 3 | Encryption | done | [0004](./handoffs/0004-2026-12-22-phase-3-encryption.md) |
| 4 | Files: upload, download, limits | done (Cloudinary CORS spike pending user) | [0005](./handoffs/0005-2026-12-22-phase-4-files.md) |
| 5 | Previews and snippets | done | [0006](./handoffs/0006-2026-12-22-phase-5-previews.md) |
| 6 | Automatic cleanup and owner delete | done (QStash/Cloudinary real-service checks pending user) | [0007](./handoffs/0007-2026-12-22-phase-6-cleanup.md) |
| 7 | Direct transfer | done (manual phone on mobile data ↔ computer test pending user) | [0008](./handoffs/0008-2026-12-22-phase-7-direct-transfer.md) |
| 8 | "How it works" page | done | [0009](./handoffs/0009-2026-12-22-phase-8-how-it-works.md) |
| 9 | Hardening, accessibility, deploy readiness | done (deploy and real-service checks pending user) | [0010](./handoffs/0010-2026-12-22-phase-9-hardening.md) |
| 10 | Phone fixes and small UI bugs | done (real-phone check pending user) | [0012](./handoffs/0012-2026-12-22-phase-10-phone-fixes.md) |
| 11 | Markdown and code snippets | done | [0013](./handoffs/0013-2026-12-22-phase-11-markdown-snippets.md) |
| 12 | On-device profile and recent rooms | done | [0014](./handoffs/0014-2026-12-22-phase-12-device-profile.md) |
| 13 | Extend room time | done (QStash real-service check pending user) | [0015](./handoffs/0015-2026-12-22-phase-13-extend-room.md) |
| 14 | Who is connecting (direct transfer) | done (real-phone check pending user) | [0016](./handoffs/0016-2026-12-22-phase-14-who-is-connecting.md) |
| 15 | Installable app (PWA) | done (real-phone install check pending user) | [0017](./handoffs/0017-2026-12-22-phase-15-pwa.md) |
| 16 | Local transfer: same Wi-Fi only, no size limit | done (real-device checks pending user) | [0018](./handoffs/0018-2026-12-25-phase-16-local-transfer.md) |

---

## Phase 1: Scaffold, drivers, create/join room with expiry

Specs: [01](./specs/01-architecture.md), [02](./specs/02-rooms.md), [10](./specs/10-ui.md), [11](./specs/11-testing.md)

Tasks
- `create-next-app` in the repo root (TypeScript, App Router, Tailwind, ESLint, `src/`, import alias `@/*`), npm.
- shadcn init with the tokens from spec 10; add Button, Card, Input, Label, ToggleGroup, Select, Dialog, Sonner, Badge, Separator, Skeleton, Tooltip.
- Geist fonts via `next/font`; app shell (header with logo, "How it works" link, "Direct transfer" link).
- `src/lib/env.ts`, `limits.ts`, `validation.ts`; `.env.example`.
- `RoomStore` interface + memory driver + Upstash driver; `Scheduler` and `BlobStore` interfaces with stub local drivers (filled in later phases).
- Routes: `POST /api/rooms/reserve`, `POST /api/rooms`, `GET /api/rooms/:id` with expiry (410) and not-found (404). Rate limit on create.
- Home page matching `home.png` (Direct transfer card links to `/direct`, placeholder page OK).
- Room page: nickname step, header with live countdown, invite panel with QR + copy link, expired / not-found states, empty feed placeholder.
- Vitest + Playwright set up; `npm run check` script.
- Optional: SessionStart hook for cloud sessions that runs `npm install` (only if it speeds sessions up; keep it idempotent).

Acceptance
- Create on desktop, open via QR on phone: both see the same countdown.
- A 1-minute dev room (`DEV_ALLOW_SHORT_ROOMS=1`) shows the expired screen at zero; API returns 410.
- `npm run check` passes; e2e: create → open in second context → both see room.

## Phase 2: Text messages in the feed

Specs: [02](./specs/02-rooms.md)

Tasks: items routes (`GET ?since`, `POST`), validation and 500 KB limit, post rate limit; composer (Text tab active, others disabled for now), feed polling every 3 s with visibility pause and offline backoff, optimistic send, item cards (avatar initials, name, relative time, copy), empty/error states.

Acceptance: two browsers exchange messages within ~3 s; items persist after the sender closes the tab; posting after expiry fails with a clear message.

## Phase 3: Encryption

Specs: [03](./specs/03-encryption.md)

Tasks: `crypto.ts` + unit tests; key in fragment, fragment removed and cached (D-009); access token + owner token; server stores hashes and enforces the token on every room route; encrypt text, nickname and meta; "missing key" and "wrong key" screens.

Acceptance: Redis (or memory store dump in a test) holds only ciphertext; a browser with the link minus `#key` can't read or post (401); all crypto unit tests pass.

## Phase 4: Files

Specs: [04](./specs/04-files.md)

Tasks: **first** the Cloudinary CORS spike if credentials are available (else implement with the local driver and mark the spike **Pending user**); sign/verify routes with atomic quota reservation; local blob driver; Cloudinary driver; client encrypt → upload with progress → verify; download route + decrypt + save; drag-and-drop; storage card; error copy.

Acceptance: just-under-10 MB works, over is refused (client and forged-size server check); 21st file and >50 MB refused; downloaded bytes hash-match the original; stored blobs are unreadable.

## Phase 5: Previews and snippets

Specs: [05](./specs/05-previews.md)

Tasks: type detection, image/markdown/code/plain/download-only previews, Shiki lazy bundle, snippet tab with language Select, security headers + CSP (spec 09).

Acceptance: XSS payload set renders inert; HTML/SVG shown as code; 600 KB text is download-only; snippets highlight.

## Phase 6: Automatic cleanup and owner delete

Specs: [06](./specs/06-cleanup.md)

Tasks: `cleanupRoom`, QStash + local schedulers, `/api/cleanup` signature check, schedule two sweeps on create, owner delete with AlertDialog, "deleted by owner" screen.

Acceptance: blobs and keys gone after expiry (local drivers in e2e; QStash/Cloudinary steps as manual checklist if no credentials); forged cleanup call → 401; owner delete clears the room for everyone.

## Phase 7: Direct transfer

Specs: [07](./specs/07-direct-transfer.md)

Tasks: `/direct` host and guest flows per mockups, PIN with collision handling and 2-min rotation, approval, SAS code, chunked transfer with backpressure and SHA-256 check, `/api/ice`, connection timeout message.

Acceptance: two browser contexts transfer a file; second guest on the same PIN is refused; PIN rotates after 2 minutes; manual phone (mobile data) ↔ computer (Wi-Fi) test listed for the user, with TURN recommendation if it fails.

## Phase 8: "How it works" page

Specs: [08](./specs/08-how-it-works-page.md)

Tasks: build the page per the mockup with HTML/CSS diagrams, FAQ accordion, links from header/home/direct screens; check every statement against the implementation.

Acceptance: readable at 375px and 1280px; TOC anchors work; Lighthouse accessibility ≥ 95.

## Phase 9: Hardening and deploy readiness

Specs: [09](./specs/09-security.md), [11](./specs/11-testing.md)

Tasks: security review, header check, rate-limit tuning, accessibility pass (keyboard, screen reader labels, contrast), error boundaries, README with setup and deploy steps (Vercel + Upstash + Cloudinary + QStash), production env validation, final "Done when" walkthrough from [spec 00](./specs/00-overview.md).

Acceptance: all "Done when" items verified or listed as pending user checks with exact steps.

---

# v2 improvements (phases 10–15)

Planned 2026-12-22 from the user's phone testing ([handoff 0011](./handoffs/0011-2026-12-22-v2-planning.md)). All in [spec 12](./specs/12-v2-improvements.md). Decisions D-043 to D-049. One phase per session; a phase may span sessions (handoff says "continued").

## Phase 10: Phone fixes and small UI bugs

Specs: [12 §Phase 10](./specs/12-v2-improvements.md#phase-10-phone-fixes-and-small-ui-bugs)

Tasks: PIN slots fit at 360 px; reset busy states that end in navigation (Create room stuck after delete → home); `DEV_ALLOWED_ORIGINS` + secure-context guard screen + README "Test on your phone"; image preview on the sender's side in direct transfer; compact connectors in the How it works diagrams below `sm`.

Acceptance: no horizontal scroll on `/direct?role=guest` at 360 and 390 px; create → delete → home leaves Create enabled (e2e); FAQ opens at a phone viewport (e2e); insecure context shows the guard screen (unit); sender sees the image preview (e2e); diagrams reviewed at 360 px; `npm run check` and e2e pass.

## Phase 11: Markdown and code snippets

Specs: [12 §Phase 11](./specs/12-v2-improvements.md#phase-11-markdown-and-code-snippets)

Tasks: Markdown snippet language rendered with the safe markdown view; paste detection of markdown on the sender; highlight.js (core + snippet languages, lazy) for language auto-detection; Shiki stays the renderer.

Acceptance: pasted markdown is sent as a Markdown snippet and previews on the other device; pasted TypeScript is detected and highlighted on the other device (e2e); detection fixtures pass (unit); the room page's first-load JS does not grow (highlight.js lazy).

## Phase 12: On-device profile and recent rooms

Specs: [12 §Phase 12](./specs/12-v2-improvements.md#phase-12-on-device-profile-and-recent-rooms)

Tasks: IndexedDB store (profile, rooms, settings) with migration from localStorage; "Your rooms" on home (live + past, Forget, Clear); remember-rooms switch on by default; "Your info on this device" panel (name, initials/emoji avatar, clear all) with clear on-device wording; avatar in encrypted item meta; How it works entry.

Acceptance: e2e: created and joined rooms appear on home and open; Forget and remember-off remove them; avatar shows on another device; the server never receives name, avatar or keys (unit check of request bodies); store unit tests pass.

## Phase 13: Extend room time

Specs: [12 §Phase 13](./specs/12-v2-improvements.md#phase-13-extend-room-time)

Tasks: owner-only `PATCH /api/rooms/:id`; atomic expiry + TTL update in both RoomStore drivers; reschedule cleanup; `expiresAt` in the feed response; "Extend time" dialog in the owner menu and the expiring-soon banner.

Acceptance: route unit tests (auth matrix, bounds, TTLs, reschedule, no effect on expired/deleted rooms); e2e: owner extends and the other device's countdown grows; QStash real-service check listed for the user.

## Phase 14: Who is connecting (direct transfer)

Specs: [12 §Phase 14](./specs/12-v2-improvements.md#phase-14-who-is-connecting-direct-transfer)

Tasks: guest `hello` with OS/browser/device type; host reads the peer IP from ICE stats and classifies it; approval screen shows them with the "can be faked" note; guest-side disclosure; How it works updates. No location.

Acceptance: unit tests (UA parsing, IP classification, schema); e2e: approval screen shows browser and OS; How it works statements match.

## Phase 15: Installable app (PWA)

Specs: [12 §Phase 15](./specs/12-v2-improvements.md#phase-15-installable-app-pwa)

Tasks: manifest and icons; hand-written service worker (static cache-first, navigations network-first, offline page, never cache API/room); install banner (Chromium) and iOS hint; "new version" toast with reload; optional Web Share Target.

Acceptance: e2e: manifest valid, worker registers on the production build, `/api/*` not cached, update toast on a waiting worker; Lighthouse best practices 100; installability checked on a real phone (pending user).

---

## Phase 16: Local transfer

Specs: [13](./specs/13-local-transfer.md). Decisions D-058, D-059.

Tasks: detect the connection's path; "Same Wi-Fi only" switch with refusal before approval and mid-session; path label on both devices; no size limit on a local path (segmented hashing, flow control, received files on disk, cleanup, wake lock); How it works and specs.

Acceptance: unit and e2e tests listed in spec 13 pass; `npm run check` passes; same-Wi-Fi, guest-Wi-Fi, mobile-data and over-1-GB checks on real devices listed for the user.

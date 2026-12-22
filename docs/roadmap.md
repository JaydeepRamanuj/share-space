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

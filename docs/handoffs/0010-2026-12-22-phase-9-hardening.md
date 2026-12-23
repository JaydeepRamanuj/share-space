# Handoff 0010: Phase 9: Hardening, accessibility, deploy readiness

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 9: Hardening, accessibility, deploy readiness |
| Status | Done (deploy and real-service checks pending user) |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0010: …"). The code is in `263c696` |
| Previous handoff | [0009](./0009-2026-12-22-phase-8-how-it-works.md) |
| Next | Wait for user: deploy, run the real-service checks, confirm decisions. This was the last roadmap phase |

## 1. Summary

The app is ready to deploy. A security pass closed two gaps: body caps that chunked requests could bypass, and local drivers that were only refused on the first request. An accessibility pass fixed every axe and Lighthouse finding and the keyboard focus problems it found. There are now 404 and error pages, and a README with local setup and step-by-step deploy instructions. Everything that can be checked without the user's cloud accounts passes. The rest is listed below as exact steps.

## 2. What was done

- **Security review.** A manual review of every route, the drivers, the CSP and logging. The `security-review` skill was not used: it loads the whole branch diff (32k lines).
  - Every room route goes exists → not deleted → not expired → token → rate limit → action. They all use zod `.strict()` and the driver interfaces.
  - Tokens are compared in constant time.
  - Nothing logs `location.href`, keys, tokens or bodies (grep). Server logs carry only error names and config variable names.
- **Body caps** (`src/lib/server/http.ts`):
  - `readBodyText` caps the bytes actually received, not only Content-Length. `readJson` and `parseJson` build on it.
  - Create room now has a cap (it had none).
  - Posts keep their 520 KB cap, and cleanup is capped at 4 KB.
  - `capBody` in `files.ts` is removed.
- **Startup config check** (`src/instrumentation.ts`, `assertProductionConfig` in `src/lib/env.ts`):
  - A production server refuses to start with any local driver or with missing credentials. Its message names the variables, never their values.
  - Checked by hand with `next start`.
  - `E2E_LOCAL_DRIVERS=1` still works off Vercel.
- **CSP**: zod 4's `new Function("")` probe caused a CSP violation on every page. `src/lib/zod.ts` sets `jitless`, and an ESLint rule forces imports through it. All pages now load with no violations (e2e).
- **Error pages**:
  - `src/app/not-found.tsx` (404, with "Go home" and "How it works"), `src/app/error.tsx` (Try again / Go home) and `src/app/global-error.tsx`.
  - The first two use the new `src/components/common/status-screen.tsx`, which `RoomStatusScreen` now uses too.
  - None of them show or log error details.
- **Accessibility**:
  - Headings: the room screen's h1 is "Room abcd…" (`room-header.tsx`). The direct chooser, the host busy/error states and the connected view get an `sr-only` "Direct transfer" h1.
  - The phone nickname step has header and footer landmarks.
  - After joining, focus goes to the message box (`nickname-step.tsx`, `data-composer-input`).
  - Closing the invite dialog or sheet returns focus to the Invite button.
  - `TabsContent` has a focus ring.
- **README.md**:
  - Local setup, including the local PeerJS server and short rooms, and the commands.
  - Deploy steps for Upstash Redis, QStash, Cloudinary and Vercel, with every env var.
  - A "Check the deployment" list.
- **Tests**:
  - `tests/unit/http.test.ts` covers body caps, including a chunked body.
  - `tests/unit/env.test.ts` covers the production config.
  - `tests/unit/files-api.test.ts` checks that every room route answers 401 without the token and changes nothing (the spec 09 checklist item).
  - `tests/e2e/hardening.spec.ts`:
    - the 404 page
    - no CSP violations and one visible h1 on `/`, `/how-it-works`, `/direct`, `/direct?role=guest` and the room
    - a keyboard-only room flow with focus checks
- **Docs**: D-039 to D-042. Spec 01 and spec 09 are updated (startup check, body caps, zod, checklist status). `.env.example` loses its stale phase notes.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (163 passed, 12 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (48/48) |
| Lighthouse accessibility ≥ 95 | Lighthouse 13.9.1, Chromium, mobile and `--preset=desktop`, on `/`, `/direct`, `/how-it-works` | 100 on all; best practices 100 (it was 96 on `/` before the zod fix) |
| Room, direct and 404 accessibility | axe-core (Lighthouse's engine), WCAG 2.1 A/AA and best-practice, injected with Playwright at 1280 px and on an iPhone 13. Lighthouse can't get past the nickname step, and it refuses 404 pages | 0 violations. Covers home, the nickname step (dialog and phone screen), the empty room, a room with a message, the direct chooser, host (error state, since PeerJS is unreachable here), guest, 404 and room-not-found |
| Keyboard only | Playwright Tab walk with a focus-ring check on home, how-it-works, direct guest and the room; create, join, send and invite by keyboard | every stop has a visible ring (the OTP input shows its ring on the slots); the flows work; focus is never lost (e2e) |
| Production refuses local drivers | `E2E_LOCAL_DRIVERS=0 next start` | the server doesn't start and lists the 3 drivers to change |
| Acceptance: "Done when" items verified or listed with exact steps | see below | met |

"Done when" (spec 00):

| Item | Status |
|---|---|
| Two devices share a room; Redis and Cloudinary hold only ciphertext | verified locally (e2e `encryption.spec.ts`, two contexts). The real-service check is **pending user** (§4) |
| A third device without the key can't read or post | verified (e2e plus the unit test that every route returns 401 without the token) |
| Expired rooms are inaccessible and their files are deleted | verified locally (e2e `cleanup.spec.ts`, `rooms.spec.ts`). QStash delivery and Cloudinary deletion are **pending user** |
| Phone and PC transfer by PIN on different networks (or TURN need reported) | verified with a local PeerJS server (e2e). Mobile data ↔ Wi-Fi is **pending user** |
| The "How it works" page explains both modes, encryption, WebRTC, STUN and TURN | verified (phase 8) |

## 4. Manual test checklist (for the user)

All of these need your accounts. The README's "Deploy" section has the setup; its "Check the deployment" list is the same as this one.

- [ ] **Pending user**: deploy to Vercel with the env vars in README step 4 → the site loads. If it doesn't, the runtime log names the missing variable.
- [ ] **Pending user**: computer creates a room, phone opens the invite → both see the same room and countdown.
- [ ] **Pending user**: send a message and a small file from each device → the other side sees and opens them. This is also the Cloudinary CORS spike (D-027).
- [ ] **Pending user**: Upstash Data Browser → `room:*` holds only ids, times, sizes and base64 ciphertext. Cloudinary `drop/<roomId>/` holds files that don't open.
- [ ] **Pending user**: open the room link without the `#…` part in a private window → "This link is missing its key".
- [ ] **Pending user**: make a 5-minute room with a file, wait → "This room has expired"; QStash Logs shows a delivered `/api/cleanup`; the file is gone from Cloudinary.
- [ ] **Pending user**: phone on mobile data, computer on Wi-Fi: Show a PIN / Enter a PIN → they connect and a file transfers. If they don't, TURN is needed (`ICE_SERVERS_JSON`).
- [ ] **Pending user**: `curl -sI https://<domain>/` shows CSP, `referrer-policy: no-referrer`, `nosniff`, `x-frame-options: DENY`, `permissions-policy` and HSTS.
- [ ] **Pending user** (optional): `RUN_CLOUD_TESTS=1 npm test` with a throwaway Upstash database.
- [ ] **Locally**: open `/anything` → "Page not found" with Go home. Tab through home and a room → every focused control shows a ring. After entering a nickname you can type a message right away.

## 5. Decisions and deviations

- D-039 (Proposed):
  - production config checked at startup in `instrumentation.ts`
  - `readBodyText` caps the bytes received on every JSON route
- D-040 (Proposed): zod is jitless via `src/lib/zod.ts`, enforced by lint.
- D-041 (Proposed): rate limits unchanged; only room create is env-tunable (spec 09 says "env-tunable").
- D-042 (Proposed):
  - error and 404 pages share `StatusScreen` and show no details
  - the h1 choices for the room and direct screens
  - focus management after the nickname and invite dialogs
- Deviation: the `security-review` skill was not run (spec 09 checklist); a manual review replaced it. The diff from `main` is the whole app (32k lines). Run `/security-review` before merging if you want a second opinion.

## 6. Known issues and risks

- Next.js 16 keeps visited routes mounted but hidden (React Activity). Hidden headings stay in the DOM but not in the accessibility tree, so tests count `h1:visible`.
- `global-error.tsx` uses plain markup and only the global CSS (no fonts). It shows only if the root layout itself fails.
- Carry-overs, unchanged:
  - no real-network test of direct transfer, and no TURN relay indicator
  - per-request rendering cost (D-028)
  - no per-room cap on text items
  - the decrypted-bytes cache isn't cleared when you leave a room
  - the How it works page must stay in sync with the limits, the tombstone, TURN and the PeerJS broker (spec 08)

## 7. Open questions for the user

- Merging to `main`: this branch has the whole app. May it be merged, or do you want a PR to review first? Nothing goes to `main` without your say.
- Production PeerJS: the public broker (default) or a self-hosted `PEER_SERVER_URL`? A TURN provider if the mobile-data test fails?
- Please confirm or correct the Proposed decisions D-011 to D-042.

## 8. Environment and credentials

- Deploying needs your Vercel, Upstash (Redis and QStash) and Cloudinary accounts. Build sessions don't have them, and they can't reach `0.peerjs.com`.
- `npm ci` is needed in a fresh container.
- In this session the local branch ref started stale, with HEAD detached at the remote tip. `git checkout -B claude/modest-thompson-df2ejs` fixed it (a fast-forward, nothing lost).

## 9. Next steps

There is no Phase 10 in the roadmap. After the user's checks:

1. Fix anything the deployed checks in §4 turn up. Likely areas: Cloudinary CORS for `private_download_url` (D-027) and QStash's callback URL.
2. If TURN is needed: add short-lived TURN credentials (D-036), then update the How it works copy (FAQ and "Strict networks" card) and spec 08.
3. Turn the decisions the user confirms from Proposed to Confirmed in `docs/decisions.md`.
4. Optional backlog from §6: per-room text item cap, clear the decrypted cache on leaving a room, a TURN-in-use indicator.

## 10. Read first

- `README.md` (Deploy and Check the deployment)
- `docs/decisions.md` (D-036, D-039 to D-042)
- `docs/specs/09-security.md`, `docs/specs/00-overview.md` ("Done when")
- `src/instrumentation.ts`, `src/lib/env.ts`, `src/lib/server/http.ts`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGXDs58xmUeRbdjPhi5
- Next session: not started. The roadmap is complete and the next steps need the user's accounts and answers (see §7)

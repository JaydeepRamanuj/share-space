# Handoff 0016: Phase 14: Who is connecting (direct transfer)

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 14: Who is connecting (direct transfer) |
| Status | Done (real-phone check pending user) |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0016: …"); the code is in the "Phase 14" commit before it |
| Previous handoff | [0015](./0015-2026-12-22-phase-13-extend-room.md) |
| Next | Phase 15: Installable app (PWA) |

## 1. Summary

When a computer connects for a direct transfer, the phone's approval screen now says who is asking, e.g. "Chrome on Windows · Desktop · 203.0.113.7 (public)", with the note "Reported by the other device and can be faked. The security code is what proves it's your device." The guest sends its browser, OS and device type in a new `hello` message. The host reads the peer's address from WebRTC stats. Before connecting, the guest is told "The phone will see your device type and network address." There is no location and no third-party lookup (D-044).

## 2. What was done

- `src/lib/direct/device-info.ts` (new):
  - `parseDevice` / `currentDevice`: reads `navigator.userAgentData` (low entropy) and falls back to the UA string. A small parser with no new dependency. It covers Windows, macOS, iOS, iPadOS (a Mac UA with touch), Android, ChromeOS and Linux, and the browsers Chrome, Edge, Firefox, Safari, Opera, Samsung Internet, Brave, Vivaldi, Yandex and Chromium.
  - `helloSchema` / `parseHello`: zod `.strict()`. Labels are 1–32 characters of letters, digits, spaces and `.()-`; `deviceType` is `desktop | phone | tablet`; input is capped at 512 characters.
  - `peerNetworkOf(pc)` reads the selected pair: `transport.selectedCandidatePairId`, then a `selected` pair, then a nominated, succeeded pair.
  - `classifyCandidate` / `isPrivateAddress` / `describeNetwork` / `describeDevice` / `describePeer`.
- `src/lib/direct/connection.ts`:
  - The guest sends `hello` right after the channel opens. The device source is injectable for tests.
  - Host: `approve` state gains `peer: { device, network }`, filled as the hello and stats arrive. Before approval the host accepts only the first valid hello and ignores everything else. The details reset when the guest changes.
- `host-view.tsx`: the details line and the "can be faked" note under the heading, shown only once something is known.
- `guest-view.tsx`: the disclosure line under the PIN form.
- How it works page:
  - step 3 of the direct steps
  - a "can't see" list item: these details go device to device, never through our server
  - the "Why compare the 8-character code?" card: no files before approval, the hello and the address can be faked, no location
- Docs: spec 07 (the pre-approval messages and `hello` in the wire protocol), spec 12 (as built), D-054, roadmap.
- Tests:
  - `tests/unit/device-info.test.ts` (new): UA strings, userAgentData, hello schema accept and reject cases, IP ranges (v4 and v6), candidate classification, the summary line, and `peerNetworkOf` with fake stats.
  - `tests/unit/direct-connection.test.ts`:
    - the guest sends only the hello before approval
    - the host shows the hello and the address, ignores a bad or second hello, and forgets the details after decline
  - `tests/e2e/direct.spec.ts`: a new test. The guest sees the disclosure; with a Windows Chrome UA, the host's approval screen shows "Chrom(e|ium) on Windows · Desktop" and the note, never "(public)" on one machine, and Approve still works.
  - `tests/e2e/how-it-works.spec.ts`: the new statements are on the page.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (261 passed, 14 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (71/71) |
| Unit: UA parsing, IP classification, hello schema | `tests/unit/device-info.test.ts` | met |
| E2E: the approval screen shows browser and OS | `tests/e2e/direct.spec.ts` | met |
| How it works statements match | `tests/e2e/how-it-works.spec.ts` + read-through | met |
| Look of the approval screen (Pixel 7) | manual screenshot | checked |
| Real devices on different networks (public / local / relay labels) | listed in §4 | pending user |

## 4. Manual test checklist (for the user)

- [ ] Phone: Direct transfer → Show a PIN. Computer: Enter a PIN. The computer's PIN screen says "The phone will see your device type and network address."
- [ ] After entering the PIN, the phone shows e.g. "Chrome on Windows · Desktop · 192.168.1.20 (local network)" under "A computer wants to connect", with the "can be faked" note. The codes still match and Approve works.
- [ ] Phone on mobile data, computer on Wi-Fi: the address shows "(public)". With a TURN relay configured and a strict network: "Via relay" with no address. If the browser hides the address (mDNS), only the device part shows.
- [ ] Still pending from earlier: the QStash check in handoff 0015 §4, the real-phone checks in handoff 0012 §4 and the deploy checks in handoff 0010 §4.

## 5. Decisions and deviations

- D-054 (Proposed):
  - the hello schema, and that the hello is the only thing the guest sends before approval
  - userAgentData first
  - the iPadOS and Android tablet rules
  - which ranges count as "local network"
  - TURN shows "Via relay" with no address (the relay's address isn't the device's)
- Spec 07 used to say "Nothing is sent before approval, in either direction". It now says no files or text are sent, and names the two pre-approval messages.
- `hello` is not part of `controlSchema`. If one arrives after approval, the transfer session ignores it, like any unknown message.
- Playwright's Chromium reports the "Chromium" brand through userAgentData, so the e2e accepts "Chrome" or "Chromium". A real Chrome shows "Chrome".

## 6. Known issues and risks

- On one machine, or wherever Chrome hides host candidates behind mDNS names, there is no address to show. This is by design.
- The approval heading still says "A computer wants to connect" even if the hello says phone or tablet. The spec didn't ask to change it.
- Carry-overs from handoffs 0010 §6, 0012 §6, 0014 §6 and 0015 §6 are unchanged.

## 7. Open questions for the user

- None new. D-054 can be confirmed or corrected any time.

## 8. Environment and credentials

- Phase 15 (PWA) needs no credentials. A real phone is needed for the installability check (pending user).
- `npm ci` is needed in a fresh container (Playwright's Chromium is preinstalled).

## 9. Next steps

1. Read spec 12 §Phase 15 and the Next 16 PWA guide in `node_modules/next/dist/docs/` (search for "progressive" / "manifest").
2. Add `src/app/manifest.ts` and icons (192, 512, maskable), `theme_color`, `display: standalone`, `start_url: "/"`.
3. Write `public/sw.js` by hand:
   - static assets cache-first
   - navigations network-first, with an offline page
   - never cache `/api/*` or `/room/*`
   Register it from a client component in production only.
4. Check the CSP in `src/lib/csp.ts` and `src/proxy.ts`: `worker-src 'self'`, and that the nonce flow isn't broken by cached pages.
5. Add the install banner (`beforeinstallprompt`; dismissal stored in `settings` via `device-store`), the iOS hint, and the update toast (a waiting worker → Reload).
6. Tests: an e2e for the manifest, worker registration on the production build, `/api/*` not cached, and the update toast (simulated). Then handoff 0017.

## 10. Read first

- `docs/specs/12-v2-improvements.md` (Phase 15), `docs/roadmap.md` (Phase 15)
- `src/lib/csp.ts`, `src/proxy.ts`, `src/app/layout.tsx`
- `src/lib/device-store.ts` (the `settings` store, for the banner dismissal)
- `tests/e2e/hardening.spec.ts` (CSP checks)

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGVcRpb345Du66Am9sk
- Next session: started with the kickoff prompt from the `handoff` skill (or sent to the parent session if the depth limit refuses it)

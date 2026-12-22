# Handoff 0009: Phase 8: "How it works" page

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 8: "How it works" page |
| Status | Done |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0009: …"). The code is in `9db36d9` |
| Previous handoff | [0008](./0008-2026-12-22-phase-7-direct-transfer.md) |
| Next | Phase 9: Hardening and deploy readiness |

## 1. Summary

`/how-it-works` replaces the placeholder. It follows the `Learn.dc.html` mockup: hero with TOC chips, room steps, direct-transfer steps with small UI visuals, the encryption diagram and room-link anatomy, a list of what the server can and can't see, the WebRTC / STUN / TURN cards, a glossary and a shadcn Accordion FAQ. Every statement was checked against the code and specs. The page is linked from the header, the home page and both direct headers. Lighthouse accessibility scores 100 on mobile and desktop.

## 2. What was done

- **Page** `src/app/how-it-works/page.tsx`. It is a server component; the only client JS is the Accordion.
  - Sections, each with an anchor: `#use-rooms`, `#use-direct`, `#encryption`, `#webrtc`, `#glossary`, `#faq`. They use `scroll-mt-6`, and each `<section>` is `aria-labelledby` its h2.
  - Step cards are `<ol>`/`<li>` with h3 titles. The visuals (PIN, OTP slots, code, progress bar) are `aria-hidden`.
  - A comment at the top lists the sources for the facts on the page.
- **Diagrams** `src/components/how-it-works/flow.tsx` (`Flow`, `FlowNode`, `FlowWire`).
  - HTML/CSS with lucide icons, `aria-hidden`. Each diagram has a `<figcaption>`, visible or `sr-only`.
  - From `sm` up they are rows. Below `sm` they stack vertically, with down arrows and the labels beside the wire.
- **FAQ** `src/components/how-it-works/faq.tsx`: shadcn Accordion (`type="multiple"`) with the 5 questions from spec 08. `npx shadcn add accordion` added `src/components/ui/accordion.tsx`, using the existing `radix-ui` package, so there is no new dependency.
- **Facts stated on the page and where they come from**:
  - The key is in the fragment and removed from the address bar after it is read (D-009).
  - AES-256-GCM.
  - What the server sees: room id, times, counts, sizes, IPs for rate limits (spec 03).
  - Not seen: content, file names and types, nicknames.
  - 10 MB per file, 20 files and 50 MB per room (`limits.ts`).
  - Deleted at expiry, or earlier by the owner. A tombstone keeps only the id and times for a while, so the link shows "This room has expired" (D-032).
  - PIN: a new one every 2 minutes, one device per PIN, released once connected (D-034).
  - PeerJS passes connection details, including network addresses, never files.
  - Google STUN. A TURN relay is used only "when one is set up for this site" (D-036). Otherwise the user sees "Couldn't connect directly" after about 15 s.
  - The security code comes from both DTLS fingerprints. Nothing is sent before approval.
  - Files go in 16 KB pieces, in order, with backpressure and a checksum at the end.
- **Links**:
  - Home: "How it works and what happens to your data →" under the trust row.
  - Desktop direct header: "How does this work?" now points to `#use-direct`.
  - Phone direct header: a new help icon, also labelled "How does this work?".
- **Header** (`site-header.tsx`, `logo.tsx`):
  - The logo and links no longer wrap.
  - Below `sm` the outline button reads "Direct" so the header fits at 375 px.
  - The "How it works" link is 40 px tall.
- **Tests** `tests/e2e/how-it-works.spec.ts` (4 tests):
  - At 375 and 1280 px: no sideways scroll, and every TOC chip changes the hash and scrolls its section to the top (or to the page end).
  - The FAQ opens and closes (`aria-expanded`). Every section has an h2. The encryption figcaption exists.
  - Links from the header, home, and the desktop and phone direct headers.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (156 passed, 12 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (45/45) |
| Readable at 375 px and 1280 px | full-page screenshots, plus the e2e overflow check | met (no console errors) |
| TOC anchors work | e2e at both widths | met |
| Lighthouse accessibility ≥ 95 | Lighthouse 13.9.1, Chromium `/opt/pw-browsers/chromium`, mobile and `--preset=desktop` | met: accessibility 100 / 100, best practices 100, SEO 100 |
| Every statement true of the implementation | manual review against specs 03, 06, 07, `limits.ts`, D-009, D-032, D-034, D-036 | met |

## 4. Manual test checklist (for the user)

- [ ] Open `/how-it-works` on a phone. It reads top to bottom with no sideways scrolling, and the diagrams stack with down arrows
- [ ] Tap each chip under the title → it jumps to that section
- [ ] Open and close the FAQ questions
- [ ] Home → "How it works and what happens to your data" → the page. Direct transfer (phone: the ? icon top right; computer: "How does this work?") → the "Using direct transfer" section
- [ ] **Still pending from earlier phases**:
  - the mobile-data ↔ Wi-Fi direct test, and the TURN decision (handoff 0008)
  - the PeerJS broker on the deployed preview
  - the QStash and Cloudinary real-service checks, and the Cloudinary CORS spike
  - `RUN_CLOUD_TESTS=1` against Upstash

## 5. Decisions and deviations

- D-038 (Proposed):
  - a "Questions" TOC chip and an `#faq` anchor
  - the TURN wording reflects that no relay is configured by default
  - "Tap End session" instead of "Close the tab to end"
  - the shared site header instead of the mockup's "Start sharing" button, with a closing call-to-action card
  - a help icon in the phone direct header
  - "Direct" on the header button below `sm`
- Spec 08 now names the `#faq` anchor and lists the implementation and test files.

## 6. Known issues and risks

- **The page must stay in sync with the code.** If any of these change, update the page in the same phase (spec 08 copy rule):
  - TURN being configured
  - the limits
  - the tombstone duration
  - the PeerJS broker
- The FAQ says "a short while" for the tombstone; it is actually up to 2 h after expiry. This is deliberately vague in user copy.
- Below 640 px the vertical wire labels sit slightly off-centre from the icons. This is cosmetic.
- Carry-overs from 0008:
  - no real-network test of direct transfer
  - no TURN relay indicator
  - per-request rendering cost (D-028)
  - no per-room cap on text items
  - the decrypted-bytes cache isn't cleared when you leave a room

## 7. Open questions for the user

- Should production use the public PeerJS broker or a self-hosted one? If the mobile-data test shows TURN is needed, which provider? If TURN gets configured, the FAQ and the "Strict networks" card can drop the "when one is set up" caveat.
- Please confirm or correct the Proposed decisions D-011 to D-038.

## 8. Environment and credentials

- Phase 9 can be done locally for most items: headers, rate limits, accessibility, error boundaries, README, env validation.
- The deploy walkthrough needs the user's Vercel, Upstash, Cloudinary and QStash accounts. These are not available in build sessions.
- `npm ci` is needed in a fresh container (`node_modules` is not present at start).

## 9. Next steps

1. Read spec 09 and spec 11, and the "Done when" list in spec 00.
2. Security review: run the `security-review` skill on the branch. Check the CSP and headers in `src/proxy.ts` against spec 09. Check that every route uses zod `.strict()`, rate limits and the driver interfaces. Check that nothing logs `location.href`, keys or tokens (grep).
3. Accessibility pass on `/`, `/room/[id]` (desktop and phone) and `/direct`: run Lighthouse as in this handoff (target ≥ 95), and test keyboard-only flows and focus rings.
4. Error boundaries: `error.tsx` and `not-found.tsx` that match the design.
5. A README with local setup and deploy steps (Vercel + Upstash + Cloudinary + QStash, `PEER_SERVER_URL`, `ICE_SERVERS_JSON`). Check that production env validation refuses local drivers.
6. Final "Done when" walkthrough. List the items that need real services as pending user checks, with exact steps.

## 10. Read first

- `docs/roadmap.md` (Phase 9)
- `docs/specs/09-security.md`, `docs/specs/11-testing.md`, `docs/specs/00-overview.md` ("Done when")
- `docs/decisions.md` (D-033 to D-038)
- `src/proxy.ts`, `src/lib/env.ts`, `src/lib/server/` (route wrapper, rate limits)
- `docs/handoffs/0008-2026-12-22-phase-7-direct-transfer.md` §4 and §6 (pending user checks and risks that carry over)

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGXJHyN1UCT66tWHiBK
- Next session: started with the kickoff prompt from the `handoff` skill (its id is in this session's final message, not here)

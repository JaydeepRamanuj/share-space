# Handoff 0008: Phase 7: Direct transfer

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 7: Direct transfer |
| Status | Done (the manual phone-on-mobile-data ↔ computer test is pending the user) |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0008: …"). The code is in `7df77bb` |
| Previous handoff | [0007](./0007-2026-12-22-phase-6-cleanup.md) |
| Next | Phase 8: "How it works" page |

## 1. Summary

`/direct` now works end to end. The phone taps **Show a PIN** and gets a 6-digit PIN that changes every 2 minutes. The computer types it in, both show the same 8-character security code, and the phone approves. Then files (up to 10 MB) and text go straight between the browsers over a WebRTC data channel, with a SHA-256 check at the end.

Only one device can use a PIN. Nothing is sent in either direction before approval. Two browser contexts complete the whole flow in e2e, using a local PeerJS server.

## 2. What was done

- **Protocol** (`src/lib/direct/protocol.ts`):
  - `DIRECT` constants: 2-minute PIN, 5 PIN attempts, 15 s connect timeout, 16 KB chunks, 64 KB inline text, 1 MB / 4 MB buffer thresholds, 10 MB file and 500 KB text limits.
  - Crypto-random PIN without modulo bias, the peer id `share-space-<pin>-v1`, and `formatPin`.
  - zod `.strict()` schemas for `approved`, `offer` (file or text), `done`, `cancel` and `bye`. `parseControl` returns null for anything invalid, so unknown messages are ignored.
- **Security code** (`sas.ts`): reads the `a=fingerprint:` lines from both SDPs, then computes SHA-256 over the sorted pair joined by `|`. The first 8 bytes map to `23456789ABCDEFGHJKMNPQRSTUVWXYZ` and display as `XXXX-XXXX`.
- **Chunker** (`chunker.ts`): `chunks()` yields views without copying. `Reassembler` refuses bytes beyond the declared size.
- **TransferSession** (`transfer-session.ts`) does not depend on PeerJS; it talks to a `DirectChannel` interface.
  - One transfer at a time per direction; the rest queue.
  - Backpressure: it waits for `bufferedamountlow` while more than 4 MB is buffered.
  - The receiver checks the SHA-256 and the exact size.
  - Inline text up to 64 KB, chunked text above that.
  - Cancel works for queued or in-flight outgoing transfers.
  - On close, anything unfinished is marked failed.
  - Received files keep their MIME type only for plain media (D-035).
- **Connection flows** (`connection.ts`). PeerJS is injected through `PeerLike`/`ConnLike`, so these can be unit-tested.
  - `PinHost`:
    - collision retry on `unavailable-id`, at most 5 times
    - 2-minute rotation
    - one device per PIN, and `peer.disconnect()` once the channel opens (D-034)
    - approve or decline
    - 15 s timeout, which logs the ICE candidate types (no addresses) to the console
    - shows a fresh PIN if the guest leaves before approval
  - `PinGuest`:
    - connect with `serialization: "raw"`
    - accepts only `approved` before approval
    - messages for unavailable PIN, declined, timeout and server unreachable
  - `Link`: wraps the approved connection. It handles `bye`, close and End session.
- **`/api/ice`** (`src/app/api/ice/route.ts`, `src/lib/server/ice.ts`):
  - Returns Google STUN plus `ICE_SERVERS_JSON` (zod-validated; the error names no values) and the PeerJS server config.
  - Rate limited to 30/min per IP. It reads the request first, so the build never creates a driver.
- **PeerJS server config** (`src/lib/direct/peer-server.ts`): `PEER_SERVER_URL`, defaulting to `https://0.peerjs.com/`. `src/proxy.ts` adds its origins to the CSP `connect-src` (D-033), and `env.ts` validates it.
- **UI**:
  - `src/app/direct/page.tsx`: `?role=host|guest`. Without a role it shows the Direct transfer card.
  - `src/components/direct/`:
    - `direct-header.tsx`: the desktop breadcrumb, or the phone back arrow
    - `host-view.tsx`: PIN card with a Progress countdown, connecting state, approval screen, error state
    - `guest-view.tsx`: shadcn **InputOTP** with 3+3 slots that auto-submits on the 6th digit, plus the waiting screen with the code and Cancel
    - `connected-view.tsx`:
      - phone: Photos / Files / Text tiles, the Text Sheet and End session
      - desktop: drop zone, Choose files, text box (Enter sends) and the "This session" panel
      - after the session ends: Home / Start again, and received items stay
    - `transfer-item.tsx`: progress, Save, Copy, Cancel and the image preview
  - `src/hooks/use-direct.ts`.
- **Route wrapper**: `handle()` now calls `unstable_rethrow` (D-037). Before this, a parameterless GET's build-time bail-out was turned into a 500.
- **Dependencies**:
  - `peerjs@1.5.5`
  - dev: `peer@1.0.2`, used by `scripts/peer-server.mjs` (local signalling on 127.0.0.1)
  - shadcn `input-otp`
- **Tests**:
  - `tests/unit/direct.test.ts` (22 tests):
    - chunker sizes (0, 1, exact multiples, ±1), and overflow
    - SAS: same in either order, changes with either fingerprint, SDP parsing
    - PIN range and rejection sampling
    - control and offer validation, valid and invalid
    - TransferSession over an in-memory pair:
      - file round trip with matching hash; empty file; inline and chunked text
      - HTML received as octet-stream
      - a corrupted chunk fails the check; missing or extra bytes fail
      - the 10 MB limit; queue and cancel; backpressure; close
    - `ICE_SERVERS_JSON` parsing, and the `/api/ice` response, `no-store` and 429
    - CSP sources
  - `tests/unit/direct-connection.test.ts` (12 tests, fake peers and fake timers):
    - host:
      - the PIN appears once the peer opens
      - **rotation after exactly 2 minutes**
      - 5 collision attempts, then an error
      - **a second and third device refused**, the PIN released on open, no rotation while connected
      - nothing accepted before approval; approve sends `approved`
      - decline gives a fresh PIN; the 15 s timeout; bye
    - guest: waiting then connected; peer-unavailable; declined; timeout
  - `tests/e2e/direct.spec.ts` (4 tests):
    1. Phone context (Pixel 7) and desktop context: PIN → identical codes → approve. Computer → phone 1.5 MB file, with the SHA-256 of the saved download equal to the original. Phone → computer PNG with preview and matching hash. Text both ways. End session from the computer, and the phone sees "Your computer ended the session".
    2. A second guest on the same PIN gets "No phone is showing this PIN". Decline gives the first guest "declined" and the host a new PIN.
    3. `page.clock` fast-forwards 2:01, the PIN changes, and the old PIN is refused.
    4. `/direct` without a role, and `/api/ice` over HTTP.
  - `playwright.config.ts` now starts two web servers: the local PeerJS server on port 3199, and Next with `PEER_SERVER_URL`.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (156 passed, 12 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (41/41) |
| Two browser contexts transfer a file | e2e test 1: hashes of the received downloads match in both directions | met |
| Second guest on the same PIN is refused | e2e test 2 and unit tests (closed at once before the channel opens, peer-unavailable after) | met |
| PIN rotates after 2 minutes | unit test (fake timers, exactly 120 s) and e2e (`page.clock`) | met |
| Manual phone (mobile data) ↔ computer (Wi-Fi), TURN recommendation | needs real devices | pending user (checklist below) |
| Visual | Screenshots at 412×915 (Pixel 7) and 1280×860 of PIN, approve, connected (phone) and enter, wait, connected (desktop) | match the Direct mockups. No console errors |

## 4. Manual test checklist (for the user)

- [ ] Phone: home → **Show a PIN** → a 6-digit PIN, a teal bar and "New PIN in 1:59…"
- [ ] Computer: home → **Enter a PIN** → type the PIN. It connects on the 6th digit and shows "Waiting for your phone to approve…" with a code
- [ ] Phone: "A computer wants to connect" with the **same code** → Approve → both show Connected
- [ ] Computer → phone: drop or choose a file (≤ 10 MB) → it shows progress, then the phone shows **Save**. The saved file opens correctly
- [ ] Phone → computer: Photos → pick a photo → the computer shows a preview and Save. Text → send → the computer shows **Copy**
- [ ] End session on either device → the other shows that the session ended. Received items can still be saved
- [ ] Leave the PIN screen for 2 minutes → a new PIN appears, and the old PIN on the computer says "No phone is showing this PIN"
- [ ] While one computer is waiting for approval, a second computer with the same PIN is refused
- [ ] **Pending user**: phone on **mobile data**, computer on Wi-Fi. If it shows "Couldn't connect directly…" after about 15 s, open the browser console. The line "ICE candidate types seen" says whether only `host`/`srflx` candidates were found, which means TURN is needed. In that case, add a TURN server to `ICE_SERVERS_JSON`, e.g. `[{"urls":"turn:turn.example.com:3478","username":"…","credential":"…"}]`
- [ ] **Pending user**: production uses the public `0.peerjs.com` (not reachable from these build sessions). Check that it connects on the deployed preview, or set `PEER_SERVER_URL` to a self-hosted PeerJS server
- [ ] **Still pending from earlier phases**: the QStash and Cloudinary real-service checks (handoff 0007), the Cloudinary CORS spike, and `RUN_CLOUD_TESTS=1` against Upstash

## 5. Decisions and deviations

- D-033 (Proposed): `PEER_SERVER_URL`, `/api/ice` returns the PeerJS config, the CSP follows it, and e2e uses a local `peer` server. The spec said the e2e test uses the public server. That server is blocked here, and the local one makes the test deterministic.
- D-034 (Proposed): the PIN is released when the data channel opens, not on `connection`, because the answer and the ICE candidates still need signalling. A device that races in before that is closed at once, and sees the timeout message after 15 s.
- D-035 (Proposed):
  - raw serialization; chunked text above 64 KB; only the sender cancels
  - the received-file MIME allow-list; previews only for raster images
  - `byte mod 31` for the code characters
  - received items stay after the session ends
- D-036 (Proposed): `/api/ice` rate limit, and `ICE_SERVERS_JSON` is appended to Google STUN. **Short-lived TURN credentials are not implemented**; static TURN credentials in env are supported.
- D-037 (Proposed): `handle()` calls `unstable_rethrow`. This also fixes a latent issue for any future parameterless GET route.
- The spec is updated to match: 07 (flow step 3, wire details, ICE, tests), 09 (CSP note, ICE rate limit), 01 (`PEER_SERVER_URL`), and `.env.example`.

## 6. Known issues and risks

- **Not tested across real networks.** The e2e runs on one machine with host candidates only. Real NAT traversal, and whether TURN is needed, depend on the manual test.
- **Public PeerJS broker**: it is free and shared, and its uptime is outside our control. If it is down, the host sees "Couldn't reach the connection server". The fix is a self-hosted broker through `PEER_SERVER_URL`.
- **Race window**: a second device that connects in the instant before the first one's channel opens is closed without a message, so it waits for the 15 s timeout. It is harmless but not friendly.
- **Memory**: a received file is held fully in memory, as a buffer and then a Blob (10 MB maximum). Received items are kept until the page is left.
- **Leaving the page mid-session**: there is no `beforeunload` bye. The other side sees the channel close, and the session ends as "ended by the other device".
- **No TURN relay indicator.** Spec 10 lists a warning colour for "TURN relay", but there is no indicator yet.
- Carry-overs:
  - the per-request rendering cost (D-028)
  - no per-room cap on text items
  - the decrypted-bytes cache isn't cleared when you leave a room
  - real-service checks for QStash, Cloudinary and Upstash

## 7. Open questions for the user

- Should production use the public PeerJS broker (`0.peerjs.com`) or a self-hosted one? The default is public, as in the spec.
- After the mobile-data test: if TURN is needed, which provider (for example Cloudflare TURN, Twilio, or a coturn on a small VM)? That decides whether short-lived credentials (D-036) need building.
- Please confirm or correct the Proposed decisions D-011 to D-037. D-033 and D-034 matter most for this phase.

## 8. Environment and credentials

- Phase 8 (the "How it works" page) needs no services.
- Optional: `PEER_SERVER_URL` and `ICE_SERVERS_JSON` in the Vercel env. Local development without internet access to `0.peerjs.com`: run `node scripts/peer-server.mjs` (port 9000) and set `PEER_SERVER_URL=http://127.0.0.1:9000/peerjs` in `.env.local`.

## 9. Next steps

1. Read spec 08 and the `Learn.dc.html` mockup and `how-it-works.png`.
2. Build `/how-it-works` per the mockup: HTML/CSS diagrams, a TOC with anchors, and a shadcn Accordion FAQ. Link it from the header, home and the direct screens (the direct header already links "How does this work?").
3. Check every statement against the implementation. Points to describe accurately:
   - the key is in the fragment (D-009)
   - AES-GCM
   - tombstones (D-032)
   - direct transfer: a PeerJS broker for signalling only, the DTLS fingerprint code, release of the PIN on connect (D-034), and the 10 MB limit
   - nothing stored on any server
4. Acceptance: readable at 375 px and 1280 px, TOC anchors work, Lighthouse accessibility ≥ 95. Lighthouse can use Chromium at `/opt/pw-browsers/chromium` with `--headless --no-sandbox`.

## 10. Read first

- `docs/roadmap.md` (Phase 8)
- `docs/specs/08-how-it-works-page.md`, `docs/specs/10-ui.md`
- `docs/design/README.md`, `docs/design/mockups/source/Learn.dc.html`, `docs/design/mockups/screenshots/how-it-works.png`
- `docs/specs/03-encryption.md`, `docs/specs/07-direct-transfer.md` (for the facts the page states)
- `docs/decisions.md` (D-009, D-032 to D-036)
- `src/app/how-it-works/page.tsx` (current placeholder), `src/components/common/site-header.tsx`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGXy6LqM5pfLvU5pfrU
- Next session: started with the kickoff prompt from the `handoff` skill (its id is in this session's final message, not here)

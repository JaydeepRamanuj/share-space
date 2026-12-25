# 07. Direct transfer (phone ↔ computer)

Nothing is stored. Data goes over a WebRTC data channel (DTLS-encrypted), set up through a PeerJS signaling server: the public one by default, or `PEER_SERVER_URL` (D-033).

**Extended by [13-local-transfer](./13-local-transfer.md)** (phase 16): which path the connection takes, "Same Wi-Fi only", and no size limit on a local path. Where the two differ, spec 13 wins.

Code: `src/lib/direct/` (`protocol.ts`, `sas.ts`, `chunker.ts`, `transfer-session.ts`, `connection.ts`, `peer-factory.ts`, `peer-server.ts`), `src/hooks/use-direct.ts`, `src/components/direct/`, `src/app/api/ice/route.ts`, `src/lib/server/ice.ts`.

## Roles

- **Host** (usually the phone): taps **Show a PIN**.
- **Guest** (usually the computer): taps **Enter a PIN**.
Either device can be either role; the UI copy assumes phone/computer because that's the common case.

## Flow

1. Host generates a 6-digit PIN (crypto random, 100000–999999) and creates `new Peer("share-space-<pin>-v2", { config: { iceServers } })`.
   - On `unavailable-id` error (collision), pick a new PIN and retry (max 5 tries, then show an error).
   - PIN shown as `482 917` with a 2-minute progress bar. At expiry: destroy the peer, generate a new PIN automatically.
2. Guest types the PIN (shadcn **InputOTP**, 6 slots, numeric, auto-submits on the 6th digit) → `peer.connect("share-space-<pin>-v2", { reliable: true })`.
3. Host receives the connection and immediately:
   - stops accepting others (closes any further `connection` events at once) and, as soon as the data channel opens, calls `peer.disconnect()` to release the PIN; the live connection stays up (D-034). The guest also drops its signalling socket once the channel is open,
   - shows the **approval** screen. No files or text are sent before approval, in either direction. The only pre-approval messages are the guest's `hello` (its browser, OS and device type, spec 12 §Phase 14, D-054) and `path` (spec 13), and the host's `approved` or a refusal (`bye` with a reason).
4. Both sides compute the **security code** (D-003, D-007) once the data channel is open:
   - Read `a=fingerprint:` lines from local and remote SDP (`conn.peerConnection.localDescription/remoteDescription`).
   - `code = base32-like(SHA-256(sort([fpLocal, fpRemote]).join("|")))` → first 8 characters from the alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, displayed `XXXX-XXXX`.
5. Host taps **Approve** → sends `{ t: "approved" }`. Decline → closes the connection and shows a fresh PIN. Guest shows "Waiting for your phone to approve…" with the same code until then.
6. Connected screen on both devices: send files, photos (phone), text; list of transfers with progress; **End session** closes everything.

## Wire protocol (JSON control messages + binary chunks)

```
{ t: "hello", device: { os, browser, deviceType } }                   // guest → host, once, before approval
{ t: "approved" }
{ t: "offer", id, kind: "file"|"text", name?, mime?, size, text? }   // text inline if ≤ 64 KB
<binary chunks for id>                                               // 16 KB each, sequential
{ t: "done", id, sha256 }                                            // receiver verifies (SHA-256 over 4 MB segment digests, spec 13)
{ t: "ack", id, bytes } · { t: "received", id } · { t: "reject", id, reason }   // receiver → sender (spec 13)
{ t: "path", path }                                                  // which way the connection runs (spec 13)
{ t: "cancel", id }
{ t: "bye", reason? }
```

- PeerJS `serialization: "raw"`: strings are control messages, ArrayBuffers are chunks (D-035).
- Text over 64 KB is sent as `kind: "text"` with chunks and `done` (max 500 KB). Only the sender sends `cancel`.
- One transfer at a time per direction (queue the rest).
- Backpressure: set `dataChannel.bufferedAmountLowThreshold = 1 MB`; pause sending when `bufferedAmount > 4 MB`, resume on `bufferedamountlow`.
- Receiver stores 4 MB segments (memory, then the browser's private storage; spec 13), checks the SHA-256, then offers Save (always as `application/octet-stream`) and an image preview for PNG/JPEG/GIF/WebP/AVIF (D-035).
- After `bye` or a closed channel both sides show "Session ended"; received items stay until the page or session is left.
- Per-file limit: 10 MB over the internet; none on a local path (D-059, spec 13).

## ICE servers

- Default: public Google STUN (`stun:stun.l.google.com:19302`).
- `GET /api/ice` returns `{ iceServers, peer }`: the default STUN plus the servers in `ICE_SERVERS_JSON` (zod-validated), and the signalling server config. Client fetches it before creating the peer. No TURN secrets in the client bundle. Rate limited 30/min per IP. Short-lived TURN credentials are not built yet (D-036).
- If the connection doesn't reach `connected` within 15 s, show: "Couldn't connect directly. Your network may block peer-to-peer connections." and log (console only) the ICE candidate types seen, to diagnose the TURN need.

## Security notes

- The PeerJS server can't rate-limit PIN guesses, so the approval step and code comparison are mandatory (spec).
- Host accepts at most one connection per PIN.
- All incoming messages are validated with zod; unknown types ignored; size declared in `offer` must match bytes received.

## Required tests

Unit: chunker splits and reassembles (including empty and exact-multiple sizes); SAS code is identical regardless of fingerprint order and differs when one changes; offer validation. E2E: two Playwright browser contexts on the same machine complete PIN → approve → file transfer (uses a local PeerJS server started by `playwright.config.ts`, D-033). Manual: phone on mobile data + computer on Wi-Fi; report whether TURN is needed.

Implemented in `tests/unit/direct.test.ts`, `tests/unit/direct-connection.test.ts` (PIN rotation, collisions, one device per PIN, approval, timeout, with fake peers and fake timers) and `tests/e2e/direct.spec.ts`.

## Mockups

`direct-phone-pin.png`, `direct-phone-approve.png`, `direct-phone-connected.png`, `direct-computer-enter.png`, `direct-computer-wait.png`, `direct-computer-connected.png`.

# 07. Direct transfer (phone ↔ computer)

Nothing is stored. Data goes over a WebRTC data channel (DTLS-encrypted), set up through the public PeerJS signaling server.

## Roles

- **Host** (usually the phone): taps **Show a PIN**.
- **Guest** (usually the computer): taps **Enter a PIN**.
Either device can be either role; the UI copy assumes phone/computer because that's the common case.

## Flow

1. Host generates a 6-digit PIN (crypto random, 100000–999999) and creates `new Peer("share-space-<pin>-v1", { config: { iceServers } })`.
   - On `unavailable-id` error (collision), pick a new PIN and retry (max 5 tries, then show an error).
   - PIN shown as `482 917` with a 2-minute progress bar. At expiry: destroy the peer, generate a new PIN automatically.
2. Guest types the PIN (shadcn **InputOTP**, 6 slots, numeric, auto-submits on the 6th digit) → `peer.connect("share-space-<pin>-v1", { reliable: true })`.
3. Host receives the connection and immediately:
   - stops accepting others (closes any further `connection` events and calls `peer.disconnect()` to release the PIN; the live connection stays up),
   - shows the **approval** screen. Nothing is sent before approval, in either direction.
4. Both sides compute the **security code** (D-003, D-007) once the data channel is open:
   - Read `a=fingerprint:` lines from local and remote SDP (`conn.peerConnection.localDescription/remoteDescription`).
   - `code = base32-like(SHA-256(sort([fpLocal, fpRemote]).join("|")))` → first 8 characters from the alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, displayed `XXXX-XXXX`.
5. Host taps **Approve** → sends `{ t: "approved" }`. Decline → closes the connection and shows a fresh PIN. Guest shows "Waiting for your phone to approve…" with the same code until then.
6. Connected screen on both devices: send files, photos (phone), text; list of transfers with progress; **End session** closes everything.

## Wire protocol (JSON control messages + binary chunks)

```
{ t: "approved" }
{ t: "offer", id, kind: "file"|"text", name?, mime?, size, text? }   // text inline if ≤ 64 KB
<binary chunks for id>                                               // 16 KB each, sequential
{ t: "done", id, sha256 }                                            // receiver verifies
{ t: "cancel", id }
{ t: "bye" }
```

- One transfer at a time per direction (queue the rest).
- Backpressure: set `dataChannel.bufferedAmountLowThreshold = 1 MB`; pause sending when `bufferedAmount > 4 MB`, resume on `bufferedamountlow`.
- Receiver assembles chunks into a `Blob`, checks the SHA-256, then offers Save (and image preview on phone).
- Per-file limit: 10 MB for the MVP (same as rooms; spec "files over 10 MB" is out of scope).

## ICE servers

- Default: public Google STUN (`stun:stun.l.google.com:19302`).
- `GET /api/ice` returns `{ iceServers }` built from `ICE_SERVERS_JSON` and, if configured, short-lived TURN credentials. Client fetches it before creating the peer. No TURN secrets in the client bundle.
- If the connection doesn't reach `connected` within 15 s, show: "Couldn't connect directly. Your network may block peer-to-peer connections." and log (console only) the ICE candidate types seen, to diagnose the TURN need.

## Security notes

- The PeerJS server can't rate-limit PIN guesses, so the approval step and code comparison are mandatory (spec).
- Host accepts at most one connection per PIN.
- All incoming messages are validated with zod; unknown types ignored; size declared in `offer` must match bytes received.

## Required tests

Unit: chunker splits and reassembles (including empty and exact-multiple sizes); SAS code is identical regardless of fingerprint order and differs when one changes; offer validation. E2E: two Playwright browser contexts on the same machine complete PIN → approve → file transfer (uses the public PeerJS server; mark as a networked test that can be skipped offline). Manual: phone on mobile data + computer on Wi-Fi; report whether TURN is needed.

## Mockups

`direct-phone-pin.png`, `direct-phone-approve.png`, `direct-phone-connected.png`, `direct-computer-enter.png`, `direct-computer-wait.png`, `direct-computer-connected.png`.

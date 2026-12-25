# 13. Local transfer (phase 16)

Extends [07-direct-transfer](./07-direct-transfer.md). Two user requests (2026-12-25): direct transfer that is guaranteed to stay on the local network, and no size limit when it does. Decisions: D-058, D-059.

**Why.** Direct transfer already prefers the local network when both devices are on it, but the app neither says so nor prevents the internet path, and it caps files at 10 MB although nothing is uploaded.

**Goals.** Say which path is used. Offer "Same Wi-Fi only". No app limit on file size over a local path, without filling a phone's memory.

**Not goals.** Finding devices without a PIN; working with no internet (the page and the PIN exchange still need it); raising the limit for rooms or for direct transfer over the internet.

## Approaches considered

| Approach | Trade-off | |
|---|---|---|
| Check the real path of the connection, refuse if not local | Small, honest, works with what exists | **Picked by the user** |
| List of nearby devices, no PIN | Server must group people by public IP: strangers on office, café or mobile networks see each other | Not built |
| Fully offline pairing by two-way QR | Page must open offline (against D-055); separate project | Not built |

## 13.1 Which path

`src/lib/direct/path.ts`. A path is `local`, `internet` or `relay`, or unknown (`null`). From the selected ICE pair:

1. Either candidate is `relay` → `relay`.
2. The remote address is visible: private range (spec 12 §Phase 14) → `local`; IPv6 in the same /64 as the local candidate → `local`; otherwise → `internet`.
3. The address is hidden and the remote candidate is `host` → `local`: browsers hide it because it was an mDNS `.local` name, which only resolves on the same network. Exception: the remote SDP lists a host candidate with a public address → unknown.
4. `srflx` → `internet`. A hidden `prflx` address → unknown (Chromium hides these; it usually becomes `host` once the mDNS name resolves).

Each device watches its own path (every second, and at once on `selectedcandidatepairchange`). One side can be unsure where the other is sure, so the guest sends its view (`path`) and the host combines them: any `relay` → relay; else any `local` → local; else any `internet` → internet; else unknown. The host's combined answer is the one both devices show and use; it sends it after `approved` and on each change.

Known limits: a VPN or carrier network with private addresses counts as local. A connection between two devices on one network that goes through the router's public address counts as internet.

## 13.2 "Same Wi-Fi only"

- A switch on the PIN screen, off by default, remembered on this device (`settings.directLocalOnly`). Changing it makes a new PIN, because the ICE servers are fixed when the peer is created.
- On: the host uses no ICE servers. After the channel opens it waits up to 5 s for a `local` path before showing the approval screen. Otherwise it refuses: `bye` with reason `not-local`.
- During the session: a combined path of `internet` or `relay` ends the session at once, and unknown for more than 5 s does too. Data still queued is dropped, not sent (the guest then just sees that the phone ended the session).
- Host message: "These devices aren't on the same local network, or the Wi-Fi blocks devices from reaching each other (common on guest Wi-Fi)." with **Allow internet** (turns the switch off for this visit and shows a new PIN) and **Show a new PIN**. The 15 s timeout shows the same message when the switch is on.
- Guest message: "The phone only accepts devices on the same Wi-Fi. Connect both to the same network and try again."
- The guarantee covers files and text. The page and the PIN exchange still use the internet, and the signalling server sees network addresses.

## 13.3 Path label

The approval screen and the connected screen on both devices: "On your local network", "Over the internet", "Via relay". Nothing while unknown.

## 13.4 No size limit on a local path

- Path `local`: no app limit on file size. Text over 500 KB is sent as `text.txt`. Any other path, or unknown: 10 MB per file, 500 KB of text.
- The receiver checks too: an offer over the limit on a non-local path is answered with `reject` (`size`).
- **Sender** reads the file in 4 MB segments and never holds all of it.
- **Checksum**: SHA-256 over the concatenated SHA-256 digests of the 4 MB segments (WebCrypto can't hash a stream). Replaces the whole-file SHA-256.
- **Receiver storage** (`src/lib/direct/received-files.ts`): in memory while the session's received files total up to 50 MB; beyond that in the browser's private storage (OPFS), so the size is bounded by free disk. If OPFS is missing (some private windows, Safari before 26) it falls back to memory. Private windows that do offer OPFS may keep it in memory too.
- **Not enough space**: `reject` (`space`) before any data, or when a write fails.
- **Flow control**: the receiver acknowledges each segment once stored; the sender keeps at most 16 MB unacknowledged. The sender shows "done" only after `received`, i.e. after the checksum passed.
- **Cleanup**: stored files are deleted when the page or session is left (after a recent Save, deletion waits so the browser can finish copying). Each session holds a Web Lock; every page load deletes stored files whose session no longer holds its lock.
- The screen is kept awake (Wake Lock) while something is being transferred: a locked phone drops the connection.
- Image previews only up to 50 MB.
- Measured (Chromium, both ends on one 4-core machine): 1 GB in 30 s, peak page memory 61 MB sending and 93 MB receiving.

## 13.5 Wire protocol changes

The peer id suffix becomes `-v2`, so an old open tab can't half-talk to a new one.

```
{ t: "path", path: "local"|"internet"|"relay"|null }     // both ways; guest may send it before approval
{ t: "ack", id, bytes }                                 // receiver: stored so far
{ t: "received", id }                                   // receiver: checksum passed
{ t: "reject", id, reason: "size"|"space"|"storage"|"corrupt" }
{ t: "bye", reason?: "not-local" }
```

## Build tasks

1. `path.ts` + tests. 2. Protocol v2, segmented hash, storage, `TransferSession` + tests. 3. `PinHost`/`PinGuest` path and local-only + tests. 4. Screens, setting, wake lock, startup sweep. 5. E2E, How it works, specs.

## Required tests

- Unit: every rule in 13.1 and the combination table; local-only refuses internet, relay and unknown, before approval and mid-session; nothing but `hello`/`path` leaves the guest before approval; a file over 10 MB passes on a local path, is refused by the sender and by the receiver otherwise; the sender never has more than 16 MB unacknowledged; space and checksum failures reach the sender; a file that changes while sending fails.
- E2E: a file over 10 MB (and over the 50 MB memory threshold) with matching hash; the switch persists; the label shows on both devices; stored files are gone after leaving.
- Manual (user): same Wi-Fi, guest Wi-Fi, phone on mobile data, a file over 1 GB each way.

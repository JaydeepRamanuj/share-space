# Decision log

Every decision that changes or adds to [`spec.md`](./spec.md). Newest at the bottom. Agents: add an entry whenever you make a choice the specs do not already cover, and mention it in your handoff. Mark decisions the user has not yet confirmed as **Proposed**.

| ID | Date | Decision | Status | Why |
|---|---|---|---|---|
| D-001 | 2026-12-22 | App name is **share-space** (working name in the spec was "Drop"). | Confirmed | User. |
| D-002 | 2026-12-22 | Package manager is **npm**. | Confirmed | User. |
| D-003 | 2026-12-22 | Direct-transfer security code is **8 alphanumeric characters**, shown as `XXXX-XXXX` from an alphabet with no look-alikes (no 0/O, 1/I/L). | Confirmed | User. About 40 bits; an attacker in the middle cannot match it by chance. |
| D-004 | 2026-12-22 | Room durations: **10 min** while testing; production offers presets **10 min, 30 min, 1 hour** plus **Custom (5 to 120 min)**. Max configurable via `ROOM_MAX_MINUTES`. | Proposed | User said 10 min for testing and that users can set it in production. Exact production options not confirmed. |
| D-005 | 2026-12-22 | Max text item (message or snippet) is **500 KB of plaintext**. Longer text must be sent as a file. Text *files* over 500 KB stay download-only (spec). | Proposed | User answer was "500 1 MB" (unclear). 500 KB keeps the encrypted, base64-encoded item (~670 KB) under Upstash Redis's 1 MB request limit; 1 MB would exceed it. |
| D-006 | 2026-12-22 | Storage, blob storage and the scheduler sit behind small interfaces, with **local in-memory/file drivers** for development and tests, and Upstash/Cloudinary/QStash drivers for production. | Confirmed | Lets every phase be built and tested end to end without cloud credentials. Production always uses the real drivers. |
| D-007 | 2026-12-22 | Short security code is derived from both peers' DTLS fingerprints (from the SDP), not from the PIN. | Confirmed | It detects a man in the middle, including the PeerJS signaling server. |
| D-008 | 2026-12-22 | No analytics of any kind in the MVP. | Confirmed | Spec forbids sending the URL fragment to analytics; simplest guarantee. |
| D-009 | 2026-12-22 | The room key is removed from the address bar after it is read and cached in `sessionStorage` for that room. Copy link / QR rebuild the full link. | Confirmed | Lowers the chance of leaking the key through screenshots, screen sharing or browser history sync. |
| D-010 | 2026-12-22 | Work happens on one long-lived branch, `claude/modest-thompson-df2ejs`, with one handoff file per phase. `main` changes only with the user's explicit permission. | Confirmed | User asked for phase-by-phase sessions with handoffs. |

# share-space: MVP spec

## Goal
Share text, code and files between devices and friends without accounts. Everything is temporary and end-to-end encrypted.

## Stack
- Next.js (App Router) + TypeScript on Vercel
- Tailwind + shadcn/ui (use shadcn components from the start, no native select etc.)
- Upstash Redis (room data), Upstash QStash (delayed cleanup)
- Cloudinary (encrypted file blobs)
- PeerJS / WebRTC (direct transfer)
- Web Crypto API, react-markdown + remark-gfm, Shiki, a QR code library

## Mode 1: Rooms
1. Creator picks 30 or 60 minutes and gets a link + QR code.
2. Friends open it and enter a nickname.
3. **Anyone** can post text, code snippets and files.
4. Items appear in a shared feed (poll every 3 seconds) with a countdown.
5. Items stay available even if the sender leaves.
6. At expiry, or when the owner deletes the room, all data is removed.

### Limits (enforced on the server)
- 10 MB per file, including encryption overhead (so plaintext slightly under 10 MB)
- 20 files and 50 MB per room
- Max length for text items
- Rate limits on room creation, posting and upload signing

## Mode 2: Direct transfer (phone <-> PC)
- Phone shows a fresh 6-digit PIN, valid for 2 minutes. PC enters it.
- Phone must approve the connection before anything is sent.
- One peer per PIN. Handle PIN collisions.
- Text, snippets and files go over a WebRTC data channel, chunked with backpressure. Nothing is stored.
- STUN to start. Some networks will need TURN: make ICE servers configurable.
- PeerJS public server cannot limit wrong PIN attempts, so the approval step is mandatory. Show a matching short code on both screens.

## Encryption (rooms)
- Generate a random 256-bit key in the creator's browser.
- Link format: `/room/<roomId>#<key>`. The fragment must never be sent to the server, logs or analytics.
- AES-GCM with a new random 12-byte IV for every item. Encrypt text, file bytes, file names, MIME types and nicknames.
- Derive a separate access token from the key (HKDF). Server stores only its hash and requires the token for read, post and upload.
- Creator keeps a separate owner token in localStorage, required to delete the room.

## Previews (after decryption, in the browser)
- Images: inline
- Markdown: rendered, with raw toggle. Raw HTML disabled.
- Code (JS, TS, JSX, TSX, JSON, CSS, HTML, Python, etc.): Shiki highlighting, line numbers, copy
- Plain text: as is, with copy
- Pasted snippets: language picker, no file needed
- Never execute shared content. Do not render uploaded HTML or SVG as a document.
- Text over 500 KB and unknown types: download only
- Every item has a download button

## Data and cleanup
- Redis: `room:<id>` (hashes, expiry) and `room:<id>:items`. API rejects requests after `expiresAt`.
- Files upload directly from the browser to `drop/<roomId>/` using a server signature (do not route through Vercel functions).
- After upload, the server verifies the real size in Cloudinary before adding the item.
- On room creation, schedule a QStash job at expiry that deletes everything under the room's prefix. Verify the QStash signature.
- Run a second sweep about 1 hour later to catch late uploads.
- Prefer non-public Cloudinary delivery with short-lived URLs. Check browser CORS behaviour for raw files; report back before falling back to public random URLs.

## Build order
Stop after each step so it can be tested.
1. Project setup, create/join room with expiry
2. Text messages in the feed
3. Encryption
4. File upload, download, limits
5. Previews and snippets
6. Automatic cleanup and owner delete
7. Direct transfer

## Done when
- Two devices can share a room, and Redis/Cloudinary hold only ciphertext
- A third device without the key cannot read or post
- Expired rooms are inaccessible and their files are deleted
- Phone and PC can transfer by PIN on different networks (or the need for TURN is reported)

## Not in MVP
Accounts, friend lists, files over 10 MB, room passwords, view-only rooms, removing members.

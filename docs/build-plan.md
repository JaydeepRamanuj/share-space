# share-space: build plan

Companion to [spec.md](./spec.md). Follows the spec's build order; each step ends with a manual test checklist and a stop for review.

## 1. Architecture at a glance

```
Browser (all crypto here)                    Vercel (Next.js route handlers)        Storage
─────────────────────────                    ───────────────────────────────        ───────
room key (from #fragment)                    /api/rooms            create/delete     Upstash Redis
  ├─ HKDF → access token ──Bearer──────────▶ /api/rooms/[id]/items  read/post  ──▶  room:<id>, room:<id>:items
  └─ AES-GCM encrypt/decrypt                 /api/rooms/[id]/uploads sign/verify ─▶ Cloudinary Admin API
encrypted file bytes ──── direct upload ───────────────────────────────────────────▶ Cloudinary drop/<roomId>/
                                             /api/cleanup  ◀── QStash (signed) ───── QStash schedules
PeerJS / WebRTC ◀──────── data channel ───────────────────────▶ other device (direct transfer, no server storage)
```

The server never sees the room key, plaintext, file names, MIME types or nicknames. It sees only ciphertext, sizes, timestamps and hashed tokens.

## 2. Project layout

```
src/
  app/
    page.tsx                      home: create room / start direct transfer
    room/[roomId]/page.tsx        room UI (client component, reads #key)
    direct/page.tsx               PIN flow (phone: show PIN, PC: enter PIN)
    api/
      rooms/route.ts              POST create
      rooms/[roomId]/route.ts     GET meta, DELETE (owner token)
      rooms/[roomId]/items/route.ts         GET ?since=, POST text item
      rooms/[roomId]/uploads/route.ts       POST sign upload (reserves quota)
      rooms/[roomId]/uploads/verify/route.ts POST verify size, add file item
      rooms/[roomId]/files/[itemId]/route.ts GET short-lived download URL
      cleanup/route.ts            QStash webhook
  components/ui/                  shadcn components (Select, Button, Dialog, Card, Input, Textarea, Tabs, Badge, Progress, Sonner, ...)
  components/room/                Feed, Composer, ItemCard, Countdown, previews/*
  components/direct/              PinDisplay, PinEntry, ApprovalDialog, TransferList
  lib/
    crypto.ts                     key gen, HKDF, AES-GCM, base64url helpers
    api-client.ts                 fetch wrapper adding Bearer token
    server/redis.ts, ratelimit.ts, auth.ts, limits.ts, cloudinary.ts, qstash.ts, cleanup.ts
    validation.ts                 zod schemas shared by client and server
    peer/                         PeerJS session, chunked sender/receiver, SAS code
```

## 3. Key design decisions

### Room identity and tokens
- `roomId`: 16 random bytes, base64url (unguessable, not secret).
- Room key: 32 random bytes from `crypto.getRandomValues`, base64url in the fragment: `/room/<roomId>#<key>`.
- Access token: `HKDF-SHA256(key, salt=roomId, info="share-space/access/v1")` → 32 bytes. On create the client sends `SHA-256(token)`; the server stores that hash. Every read/post/upload sends `Authorization: Bearer <token>`; the server hashes and compares in constant time.
- Owner token: separate 32 random bytes, kept in `localStorage["owner:<roomId>"]`; server stores its hash; required for `DELETE`.
- Fragment hygiene: fragments are never sent in HTTP requests, but we also: add no analytics, set `Referrer-Policy: no-referrer`, never log full URLs client-side, and strip the fragment from the address bar after reading it (key cached in `sessionStorage` so reload still works; the share button rebuilds the full link).

### Encryption format
- Each encrypted field: `base64url(iv[12] || ciphertext+tag)`, new random IV per encryption.
- Item metadata (kind, nickname, file name, MIME, language, size) is one encrypted JSON blob per item, so the server sees nothing but `{id, createdAt, kind:"text"|"file", meta, body|fileRef, size}`.
- Files: whole file encrypted in memory (≤ ~10 MB, fine in browsers) → upload the ciphertext as a raw blob. Plaintext limit = `10 MB − 28 bytes` (IV + tag).
- AAD = `roomId|itemId` so ciphertext cannot be moved between rooms or items.

### Redis model
- `room:<id>` hash: `createdAt, expiresAt, accessHash, ownerHash, fileCount, totalBytes, pendingBytes`.
- `room:<id>:items` list of JSON items (RPUSH). Feed polling: `GET items?since=<index>` → `LRANGE since -1`. Simple, ordered, cheap.
- Both keys get `EXPIREAT expiresAt + 2h` as a safety net; the API itself rejects anything after `expiresAt`.
- Quota changes (sign / verify / release) run in small Lua scripts so concurrent uploads cannot exceed 20 files / 50 MB.

### Uploads (Cloudinary)
- Server signs a direct upload: `resource_type=raw`, `type=authenticated` (non-public), `public_id=drop/<roomId>/<itemId>`, short timestamp. Signing reserves one file slot and the declared size.
- After upload the client calls `verify`; the server reads the real `bytes` via the Admin API, rejects and deletes if > 10 MB or over the room total, otherwise appends the file item and converts the reservation into real usage.
- Unverified reservations expire (TTL'd pending entries) so abandoned uploads free their quota.
- Downloads: server returns a short-lived signed URL for the authenticated asset. **Spike in step 4:** confirm the browser can `fetch()` these raw URLs (CORS) to decrypt them. If it cannot, report back before considering public random URLs (per spec). A fallback worth comparing is streaming through a route handler, which costs Vercel bandwidth.

### Cleanup
- On create: two QStash messages to `/api/cleanup` with `notBefore = expiresAt` and `expiresAt + 1h`.
- `/api/cleanup` verifies the `Upstash-Signature` with `Receiver`, then deletes Cloudinary resources by prefix `drop/<roomId>/` (raw + authenticated), the folder, and both Redis keys. Idempotent, so duplicates and the second sweep are harmless.
- Owner delete runs the same cleanup function inline; the scheduled jobs then no-op.

### Rate limits
`@upstash/ratelimit` keyed by a hash of the client IP (plus roomId where relevant): room creation (e.g. 5/10 min), posting (e.g. 30/min per room+IP), upload signing (e.g. 20/10 min). Exact numbers are tunable env vars.

### Previews and safety
- react-markdown + remark-gfm, no `rehype-raw`, remote images blocked (they would leak viewers' IPs), links get `rel="noopener noreferrer nofollow"`.
- Shiki loaded lazily with a fixed language set; line numbers + copy.
- Images shown via `blob:` URL in `<img>`. HTML is always shown as code. SVG is shown as code, or as an `<img>` only, never inline or in an iframe.
- Strict CSP (no `unsafe-eval`, `img-src 'self' blob: data:`, `connect-src` limited to our origin, Cloudinary and the PeerJS/STUN/TURN hosts).
- Text > 500 KB and unknown types: download only. Every item gets a download button.

### Direct transfer (PeerJS)
- Phone creates a Peer with id `share-space-<6-digit PIN>`; on `unavailable-id` it picks a new PIN (collision handling). PIN rotates after 2 minutes.
- PC enters the PIN and connects. The phone gets an approval dialog; nothing is sent until it approves.
- Short code on both screens: derived from both DTLS fingerprints in the SDP (sorted, hashed → 8 alphanumeric characters shown as `XXXX-XXXX`, using an alphabet without look-alikes such as 0/O and 1/I). Matching codes mean no one in the middle, including the PeerJS server.
- After the first connection the phone rejects others and unregisters the PIN (`peer.disconnect()` keeps the live connection).
- Data: binary channel, small JSON header per item, then 16 KB chunks with `bufferedAmountLowThreshold` backpressure; receiver reassembles into a Blob.
- ICE servers: default public STUN; configurable through `/api/ice`, so TURN credentials can be short-lived instead of baked into the client bundle.

## 4. Steps

Each step: implement → `npm run lint && npm run build` → manual test on two browsers/devices → stop for review.

### Step 1: Project setup, create/join room with expiry
- `create-next-app` (TypeScript, App Router, Tailwind, `src/`), `shadcn init`, add base components. Use shadcn `Select`, `RadioGroup` etc. from the start.
- Env schema with zod (`UPSTASH_REDIS_REST_URL/TOKEN`, later Cloudinary and QStash vars); `.env.example`.
- Redis client, `POST /api/rooms` (duration picked with a shadcn toggle group; a 10-minute option is available while testing, see open questions for production choices), `GET /api/rooms/[id]`, expiry checks, rate limit on create.
- Room page: nickname prompt (Dialog), countdown, share link + QR code (`qrcode.react`), "room expired / not found" states.
- The API takes an `Authorization` header from day one (no-op check until step 3), so routes do not change shape later.
- **Test:** create on desktop, open via QR on phone, both see the same countdown; after expiry both get the expired screen and the API returns 410.

### Step 2: Text messages in the feed
- `POST/GET /api/rooms/[id]/items`, zod validation, max text length, post rate limit.
- Composer (Textarea + send), feed polling every 3 s with `since` cursor (pauses when the tab is hidden), item cards with sender, relative time and the room countdown.
- **Test:** two devices chat; items persist after the sender closes their tab; posting after expiry fails.

### Step 3: Encryption
- `lib/crypto.ts` + unit tests (Vitest): round-trip, wrong key fails, tampered ciphertext fails, AAD mismatch fails.
- Key in fragment, HKDF access token, hashed token storage, owner token in localStorage. Encrypt text and nickname.
- Server enforces the access token on every room route.
- **Test:** inspect Redis in the Upstash console and see only ciphertext; open the link without `#key` (third device) and get "can't read or post", with the API returning 401.

### Step 4: File upload, download, limits
- Cloudinary config, sign / verify routes, Lua quota scripts, client-side encrypt → upload with progress bar → verify.
- Download route returning a short-lived URL; client fetches, decrypts and saves.
- **CORS spike first** (see 3. Uploads); report the result before building the download UI on top of it.
- **Test:** upload just under 10 MB (ok) and just over (rejected); the 21st file and the 51st MB are rejected; a forged size in the sign request is caught by verify; the Cloudinary console shows only unreadable blobs with random names.

### Step 5: Previews and snippets
- Type detection from decrypted MIME + extension. Image, markdown (raw toggle), code (Shiki, line numbers, copy), plain text, download-only fallback.
- Snippet composer: shadcn `Select` language picker, posted as a text item with `language` in encrypted meta.
- CSP and security headers in `next.config`.
- **Test:** upload `.md` containing `<script>` and raw HTML (shown inert), `.svg` and `.html` (never rendered as documents), a 600 KB `.txt` (download only), and snippets in several languages.

### Step 6: Automatic cleanup and owner delete
- QStash scheduling on create, `/api/cleanup` with signature verification, shared `cleanupRoom()`.
- Owner "Delete room" (AlertDialog) visible only when the owner token is present.
- **Test:** a 10-minute test room has its Cloudinary folder and Redis keys gone after expiry; an unsigned or forged call to `/api/cleanup` gets 401; owner delete removes everything immediately and other members see "room deleted".

### Step 7: Direct transfer
- PIN screen (phone) / entry screen (PC), approval dialog, SAS code, chunked transfer with progress, text/snippet/file support, `/api/ice`.
- **Test:** phone on mobile data, PC on Wi-Fi. If the connection fails with STUN only, report that TURN is needed (and recommend a provider). Also check that a second PC entering the same PIN is refused and that the PIN expires after 2 minutes.

### Step 8: "How it works" page
- Static page at `/how-it-works`, linked from the header, the home page and the direct-transfer screens.
- Sections: using rooms (4 steps), using direct transfer (4 steps), what happens to your data (encryption diagram and room link anatomy), WebRTC with signaling, STUN, direct vs TURN-relayed paths, why the 8-character code matters, how a file is chunked, and a glossary.
- Diagrams built from HTML/CSS and inline SVG icons (no images), so they stay responsive and match the theme.
- **Test:** readable on phone and desktop; every link in the page's table of contents scrolls to its section.

## UI direction
Mockups (home, room on computer and phone, direct transfer on phone and computer, "How it works") are on a design canvas for review before building. Look: neutral zinc palette with one teal accent, Geist and Geist Mono type, white cards with thin borders, and large touch targets on phone. Built with shadcn components (ToggleGroup, Tabs, Select, Dialog, AlertDialog, InputOTP for the PIN, Progress, Sonner).

## 5. Accounts and setup you'll need
- Upstash: Redis database + QStash (token and current/next signing keys).
- Cloudinary: cloud name, API key/secret. The free plan's raw-file limit is 10 MB, which matches the spec.
- Vercel project linked to this repo, with the env vars above.
- Later, maybe: a TURN provider.

## 6. Decisions
- Package manager: **npm**.
- Direct-transfer security code: **8 alphanumeric characters**.
- Room duration: **10 minutes while testing**; production lets the user choose.

## 7. Open questions
1. **Max text item length**: answer was "500 1 MB"; needs confirming (see chat).
2. **Production durations**: fixed choices (for example 10 min / 30 min / 1 h) or any value up to a maximum?

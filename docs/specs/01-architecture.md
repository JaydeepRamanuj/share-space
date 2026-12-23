# 01. Architecture

## Stack

- Next.js (latest stable, App Router) + TypeScript (strict) on Vercel
- Tailwind CSS + shadcn/ui. Use shadcn components from the start (Select, ToggleGroup, Tabs, Dialog …); never native `<select>` or hand-rolled equivalents.
- Upstash Redis (room data), Upstash QStash (delayed cleanup), `@upstash/ratelimit`
- Cloudinary (encrypted file blobs)
- PeerJS / WebRTC (direct transfer)
- Web Crypto API, react-markdown + remark-gfm, Shiki, `qrcode.react`
- zod for every request/response shape
- Vitest (unit), Playwright (end to end)

## Data flow

```
Browser (all crypto here)                    Next.js route handlers (Vercel)       Storage
─────────────────────────                    ───────────────────────────────       ───────
room key (from #fragment)                    /api/rooms ...                        RoomStore  → Upstash Redis
  ├─ HKDF → access token ──Bearer──────────▶ validates, rate-limits, enforces  ──▶ BlobStore  → Cloudinary (Admin API)
  └─ AES-GCM encrypt/decrypt                 limits, never sees plaintext          Scheduler  → QStash
encrypted bytes ───── direct upload (signed) ─────────────────────────────────────▶ Cloudinary drop/<roomId>/
PeerJS / WebRTC ◀────────── data channel ───────────────────────────▶ other device (no storage)
```

## Drivers (D-006)

Three interfaces in `src/lib/server/`, chosen by env at startup:

| Interface | Production driver | Local driver | Selected by |
|---|---|---|---|
| `RoomStore` (rooms, items, quotas, rate-limit counters) | Upstash Redis | in-memory Map (single process) | `STORAGE_DRIVER=upstash\|memory` |
| `BlobStore` (sign upload, verify size, signed download URL, delete prefix) | Cloudinary | local files under `.data/blobs/`, uploaded through a dev-only route | `BLOB_DRIVER=cloudinary\|local` |
| `Scheduler` (schedule cleanup at a time, verify callbacks) | QStash | in-process `setTimeout` calling the cleanup function | `SCHEDULER_DRIVER=qstash\|local` |

Rules:
- Route handlers depend only on the interfaces.
- Local drivers are refused when `NODE_ENV=production` (startup error from `src/instrumentation.ts`, D-039), so production can never silently fall back.
- The dev-only local upload route exists only when `BLOB_DRIVER=local`. Production uploads go browser → Cloudinary directly (spec: never through Vercel functions).
- Quota updates must be atomic in both drivers (Lua scripts in Redis, a synchronous critical section in memory).

## Folder layout

```
src/
  app/
    page.tsx                        Home
    room/[roomId]/page.tsx          Room (client component, reads #key)
    direct/page.tsx                 Direct transfer (phone and computer flows)
    how-it-works/page.tsx           Learn page (static)
    api/
      rooms/route.ts                          POST create
      rooms/[roomId]/route.ts                 GET meta · DELETE (owner)
      rooms/[roomId]/items/route.ts           GET ?since= · POST text item
      rooms/[roomId]/uploads/route.ts         POST sign upload (reserves quota)
      rooms/[roomId]/uploads/verify/route.ts  POST verify size, add file item
      rooms/[roomId]/files/[itemId]/route.ts  GET short-lived download URL
      cleanup/route.ts                        Scheduler callback (signature verified)
      ice/route.ts                            GET ICE servers
      dev/blob/[...path]/route.ts             Local blob driver only
  components/ui/                    shadcn (generated)
  components/room/  components/direct/  components/learn/  components/common/
  lib/
    limits.ts  validation.ts  crypto.ts  api-client.ts  env.ts
    server/  room-store/  blob-store/  scheduler/  auth.ts  ratelimit.ts  cleanup.ts
    peer/  session.ts  chunker.ts  sas.ts
tests/
  unit/  e2e/
```

## Environment variables

Validated with zod in `src/lib/env.ts`. `.env.example` lists them all.

| Name | Needed when | Notes |
|---|---|---|
| `STORAGE_DRIVER`, `BLOB_DRIVER`, `SCHEDULER_DRIVER` | always | `memory`/`local` for dev, real drivers in production |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | `STORAGE_DRIVER=upstash` | |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | `BLOB_DRIVER=cloudinary` | secret is server-only |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | `SCHEDULER_DRIVER=qstash` | |
| `APP_BASE_URL` | always | Used for QStash callback URLs |
| `ROOM_MAX_MINUTES` | optional | Default 120 |
| `ICE_SERVERS_JSON` | optional | Extra STUN/TURN servers (JSON array), added to the default public STUN |
| `PEER_SERVER_URL` | optional | PeerJS signalling server (default `https://0.peerjs.com/`). Also added to the CSP `connect-src` (D-033) |
| `TURN_*` | optional | If a TURN provider with short-lived credentials is used |
| `DEV_ALLOW_SHORT_ROOMS` | optional | `1` allows 1-minute rooms (testing expiry); ignored when `VERCEL_ENV=production` |
| `RATE_LIMIT_ROOM_CREATE` | optional | Rooms per IP per 10 min (default 5) |
| `IP_HASH_SECRET` | optional | Extra secret in the daily IP hash used for rate limits (D-011) |
| `DEV_ALLOWED_ORIGINS` | dev only | Comma-separated hosts allowed to load the dev server (e.g. a LAN IP for phone testing), read into `allowedDevOrigins` in `next.config.ts` (spec 12 §10.3) |
| `E2E_LOCAL_DRIVERS` | tests only | `1` lets `next start` use local drivers for e2e; refused on Vercel (D-012) |

Nothing secret is exposed with `NEXT_PUBLIC_`.

## API summary

All room routes except create require `Authorization: Bearer <accessToken>` (from phase 3; before that the header is accepted and ignored). Errors are JSON `{ error: { code, message } }`.

| Method & path | Body / query | Success | Errors |
|---|---|---|---|
| `POST /api/rooms/reserve` | | `201 { roomId }` (valid 60 s) | 429 |
| `POST /api/rooms` | `{ roomId, durationMinutes, accessHash, ownerHash }` | `201 { roomId, expiresAt }` | 400, 409, 429 |
| `GET /api/rooms/:id` | | `{ roomId, expiresAt, createdAt, fileCount, totalBytes, limits, serverNow }` (D-013) | 401, 404, 410, 429 |
| `DELETE /api/rooms/:id` | header `X-Owner-Token` | `204` | 401, 403, 404, 410 |
| `PATCH /api/rooms/:id` | header `X-Owner-Token`, `{ addMinutes }` | `{ expiresAt, serverNow, extended }` | 400, 401, 403, 404, 410, 413, 429 |
| `GET /api/rooms/:id/items?since=n` | | `{ items, next, expiresAt }` | 401, 404, 410 |
| `POST /api/rooms/:id/items` | `{ id, meta, body }` (ciphertext) | `201 { item }` | 400, 401, 410, 413, 429 |
| `POST /api/rooms/:id/uploads` | `{ itemId, size }` | `{ uploadUrl, params, reservationId }` | 401, 410, 413, 429 |
| `POST /api/rooms/:id/uploads/verify` | `{ reservationId, itemId, meta }` | `201 { item }` | 400, 401, 410, 413 |
| `GET /api/rooms/:id/files/:itemId` | | `{ url, expiresAt }` | 401, 404, 410 |
| `POST /api/cleanup` | scheduler payload `{ roomId, sweep }` | `200` | 401 |
| `GET /api/ice` | | `{ iceServers }` | |

404 = never existed or already cleaned up; 410 = known room past `expiresAt`.

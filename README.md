# share-space

Share text, code and files between your devices and friends. No accounts, end-to-end encrypted, gone when the timer runs out.

- **Rooms**: a temporary shared feed at a link that carries its own encryption key. The server stores only ciphertext.
- **Direct transfer**: phone ↔ computer over WebRTC using a 6-digit PIN. Nothing is stored.

Next.js 16 (App Router) + TypeScript, Tailwind + shadcn/ui, Upstash Redis and QStash, Cloudinary, PeerJS. Specs, design and progress are in [`docs/`](docs/README.md). `/how-it-works` in the app explains the encryption and networking for users.

## Run it locally

You need Node.js 22 or newer and npm. No cloud accounts are needed: local drivers stand in for Redis, Cloudinary and QStash (data is lost when the server restarts).

```bash
cp .env.example .env.local   # STORAGE_DRIVER=memory, BLOB_DRIVER=local, SCHEDULER_DRIVER=local
npm install
npm run dev                  # http://localhost:3000
```

Direct transfer needs a PeerJS signalling server. The default is the public `0.peerjs.com`. To work offline, run the local one and point the app at it:

```bash
node scripts/peer-server.mjs 9000                     # in a second terminal
# .env.local: PEER_SERVER_URL=http://127.0.0.1:9000/peerjs
```

### Test on your phone

Two things stop a phone from using `npm run dev` at `http://<laptop-ip>:3000`:

1. **Next.js blocks the dev server's scripts for other hosts**, so nothing on the page reacts (buttons, the FAQ). Add your laptop's address to `.env.local`: `DEV_ALLOWED_ORIGINS=192.168.1.20` (comma-separated, no `http://`, no port), then restart `npm run dev`.
2. **Encryption needs a secure connection.** Browsers expose the Web Crypto API only over HTTPS or on `localhost`. Over plain `http://<ip>`, rooms and the direct-transfer code show "This page needs a secure connection". Use HTTPS:

   ```bash
   npx next dev --experimental-https -H 0.0.0.0   # then open https://<laptop-ip>:3000 on the phone and accept the certificate warning
   ```

   Or use a tunnel that gives you an `https://` address (add its host to `DEV_ALLOWED_ORIGINS`).

Dev mode is also slower than a production build. For a realistic check, run `npm run build && npx next start` with `E2E_LOCAL_DRIVERS=1` behind HTTPS, or deploy a preview.

To test expiry quickly, set `DEV_ALLOW_SHORT_ROOMS=1` in `.env.local`; a 1-minute room is then allowed.

### Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run check` | Lint, typecheck, unit tests and production build. Run before every commit you push |
| `npm test` | Vitest unit tests (route handlers run against the memory drivers) |
| `npm run test:e2e -- --trace off` | Playwright. Builds the app and starts it with local drivers and a local PeerJS server |
| `RUN_CLOUD_TESTS=1 npm test` | Also runs the RoomStore contract tests against a real Upstash database (needs `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the environment; use a throwaway database) |

## Deploy (Vercel + Upstash + Cloudinary + QStash)

A production server **refuses to start** with a local driver or with missing credentials, and logs which variables to set (`src/instrumentation.ts`). Every service below has a free tier that is enough for personal use.

### 1. Upstash Redis (room data, quotas, rate limits)

1. Create a Redis database at [console.upstash.com](https://console.upstash.com). Pick the region closest to your Vercel functions' region. Eviction should stay **off**.
2. From the database's **REST API** section, copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

### 2. Upstash QStash (cleanup at expiry)

1. In the Upstash console, open **QStash**.
2. Copy `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`.

QStash calls `APP_BASE_URL/api/cleanup` when a room expires, and again an hour later. The call is signed for that exact URL, so `APP_BASE_URL` must be the public address QStash can reach (your production domain, not `localhost`, and not a preview URL behind Vercel Deployment Protection).

### 3. Cloudinary (encrypted file blobs)

1. Create an account at [cloudinary.com](https://cloudinary.com).
2. From the dashboard, copy the **cloud name**, **API key** and **API secret**.

No upload preset or other configuration is needed: uploads are signed by the server and stored as `authenticated` raw files under `drop/<roomId>/`, readable only through short-lived signed links. Browsers upload directly to Cloudinary; files never pass through Vercel.

### 4. Vercel

1. Import the repository at [vercel.com/new](https://vercel.com/new). The framework preset is detected (Next.js); keep the default build command.
2. Under **Settings → Environment Variables**, add for **Production** (and Preview if you want previews to work):

   | Variable | Value |
   |---|---|
   | `STORAGE_DRIVER` | `upstash` |
   | `BLOB_DRIVER` | `cloudinary` |
   | `SCHEDULER_DRIVER` | `qstash` |
   | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | from step 1 |
   | `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | from step 2 |
   | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | from step 3 |
   | `APP_BASE_URL` | your public URL, e.g. `https://share.example.com` |
   | `IP_HASH_SECRET` | optional, a long random string (`openssl rand -base64 32`) mixed into the daily IP hash used for rate limits |

   Optional:

   | Variable | Default | What it does |
   |---|---|---|
   | `ROOM_MAX_MINUTES` | `120` | Longest room a user can create (max 1440) |
   | `RATE_LIMIT_ROOM_CREATE` | `5` | Rooms per IP per 10 minutes |
   | `PEER_SERVER_URL` | `https://0.peerjs.com/` | Your own PeerJS server, e.g. `https://peer.example.com/`. It is added to the CSP automatically |
   | `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` | none | Cloudflare TURN key (dashboard → Realtime → TURN Server → Create). `/api/ice` mints 1-hour TURN credentials with it so direct transfer works on mobile data and strict Wi-Fi. Set both or neither |
   | `ICE_SERVERS_JSON` | none | Extra STUN/TURN servers, added to Google's public STUN. A JSON array: `[{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"}]`. Needed only if phones on mobile data can't connect directly |

   Never set `E2E_LOCAL_DRIVERS` or `DEV_ALLOW_SHORT_ROOMS` in production. (`E2E_LOCAL_DRIVERS` is refused on Vercel; short rooms are ignored on the production environment.)
3. Deploy. If the deployment's runtime logs show `Production needs the real drivers` or `Invalid environment`, a variable above is missing; the message names it.
4. Add your domain under **Settings → Domains**, then make sure `APP_BASE_URL` matches it and redeploy.

### 5. Check the deployment

Run these once on the production URL (a phone and a computer):

- [ ] Create a room on the computer, open the invite link on the phone → both see the same room and countdown.
- [ ] Send a message and a small file from each device → the other sees them; the file downloads and opens.
- [ ] Upstash console → **Data Browser** → the `room:*` keys hold only ids, times, sizes and base64 ciphertext; no message text or file names.
- [ ] Cloudinary → **Media Library** → `drop/<roomId>/` holds raw files that don't open as images or documents (they are encrypted).
- [ ] Remove the part after `#` from the room link and open it in a private window → "This link is missing its key".
- [ ] Create a 5-minute room with a file, wait for it to expire → the room shows "This room has expired"; QStash → **Logs** shows a delivered call to `/api/cleanup`; the file is gone from Cloudinary.
- [ ] Phone on mobile data, computer on Wi-Fi: phone `Direct transfer → Show a PIN`, computer `Enter a PIN` → they connect and a file transfers. If it fails with "Couldn't connect directly", check that the Cloudflare TURN variables are set.
- [ ] `curl -sI https://<your-domain>/` shows `content-security-policy`, `referrer-policy: no-referrer`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `permissions-policy` and `strict-transport-security`.

## Privacy rules for contributors

The server never receives the room key or any plaintext. Never log or send `location.href`, the URL fragment, keys or tokens, and don't add analytics. Shared content is never executed. See [`CLAUDE.md`](CLAUDE.md) and [`docs/specs/09-security.md`](docs/specs/09-security.md).

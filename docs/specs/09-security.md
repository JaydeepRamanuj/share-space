# 09. Security

## Threat model (MVP)

| Threat | Mitigation |
|---|---|
| Server/storage breach or curious operator | E2E encryption; server holds only ciphertext and token hashes |
| Someone with the room id but not the key | Access token derived from key required for every room route |
| Link leaks (screenshots, history, referrer) | Key only in fragment, removed from address bar (D-009), `no-referrer`, no analytics |
| Malicious shared content (XSS) | No execution of shared content; HTML/SVG as code; markdown without raw HTML; strict CSP |
| Tracking via markdown images | Remote images blocked in previews and by CSP |
| Abuse: spam rooms, floods, storage filling | Rate limits, quotas, short lifetimes, server-side size verification |
| Forged cleanup calls | QStash signature verification |
| PIN guessing / signaling MITM | One peer per PIN, mandatory approval, 8-char code from DTLS fingerprints |
| Direct transfer leaving the local network unnoticed | Path shown on both devices; "Same Wi-Fi only" checks the real ICE path before approval and during the session (spec 13) |
| Received files left on the device | Large files wait in the browser's private storage; deleted on leaving, swept on every page load and by "Clear everything on this device" (spec 13) |
| Lost owner token | Accepted: room still expires on its own |

Out of scope: a malicious member of a room (anyone with the link can read and post; by design), compromised devices, traffic analysis.

## Rate limits

`@upstash/ratelimit` (sliding window) in production; a simple in-memory equivalent in the memory driver. Key = `SHA-256(ip + daily salt)`; raw IPs are never stored.

| Action | Limit (default, env-tunable) |
|---|---|
| Reserve/create room | 5 per 10 min per IP |
| Post text item | 30 per min per IP per room |
| Sign upload | 40 per 10 min per IP per room (D-023) |
| Verify upload | 30 per min per IP per room |
| Read room meta | 60 per min per IP per room |
| Read feed | 120 per min per IP per room (3 s polling = 20/min per device; D-016) |
| Download URL | 60 per min per IP per room |
| ICE config (`/api/ice`) | 30 per min per IP (D-036) |

Over limit → 429 with `Retry-After`; UI shows "Slow down a little" toast.

## HTTP headers (all routes)

- `Content-Security-Policy`:
  `default-src 'self'; script-src 'self' 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com wss://0.peerjs.com https://0.peerjs.com; media-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'`
  (adjust Cloudinary/PeerJS hosts to the ones actually used; Next.js nonce via `src/proxy.ts`, built by `src/lib/csp.ts`). Implemented in phase 5; phase 7 adds the PeerJS signalling server's origins from `PEER_SERVER_URL` (default `https://0.peerjs.com` + `wss://0.peerjs.com`, D-033). `worker-src 'self' blob:` is added. Every page renders per request so the nonce applies (D-028). Development adds `'unsafe-eval'`.
- `Referrer-Policy: no-referrer`
- `X-Content-Type-Options: nosniff`
- `Permissions-Policy: camera=(self), microphone=(), geolocation=()`
- `X-Frame-Options: DENY` (for old browsers; `frame-ancestors` covers the rest)
- `Strict-Transport-Security` (Vercel default on production domains)
- API responses: `Cache-Control: no-store`

Fonts are self-hosted (`next/font`), so no third-party font requests.

## Logging

- Never log request bodies, tokens, keys, full URLs with fragments (servers never get fragments, but don't log client errors with `location.href` either).
- Log route, status, roomId prefix (first 6 chars) and timing only.

## Server input rules

- zod `.strict()` schemas on every route; body size caps before parsing (`readBodyText` in `src/lib/server/http.ts` counts the bytes received, not just Content-Length; D-039). Import zod from `src/lib/zod.ts` (jitless, so the CSP sees no eval; D-040).
- Constant-time hash comparison for tokens.
- Every room route checks: exists → not deleted → not expired → token valid → rate limit → action.

## Phase 9 checklist

Run `/security-review` on the branch, check headers on the deployed preview (securityheaders-style manual check), confirm Redis/Cloudinary contents are ciphertext, try the XSS payload set from [05-previews](./05-previews.md), and confirm a request without the token is refused on every room route.

Status: done in phase 9 (handoff 0010): code review of every route, body caps, startup config check, unit test that every room route refuses a request without the token, CSP clean on every page (e2e), XSS payload set (e2e since phase 5). Pending user: headers and ciphertext checks on the deployed site (README "Check the deployment").

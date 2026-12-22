# 11. Testing and local development

## Local development without cloud accounts (D-006)

```bash
cp .env.example .env.local   # defaults: STORAGE_DRIVER=memory, BLOB_DRIVER=local, SCHEDULER_DRIVER=local
npm install
npm run dev
```

Everything except direct transfer's PeerJS signaling works offline. Data disappears when the dev server restarts.

## Commands (defined in package.json)

| Command | What |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build (must pass every phase) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `next typegen && tsc --noEmit` (route types such as `PageProps` are generated) |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright against `npm run build && next start` with local drivers (`E2E_LOCAL_DRIVERS=1`, D-012); always starts its own server. Add `--trace off` |
| `npm run check` | lint + typecheck + test + build (run before every handoff) |

Playwright: the environment has Chromium preinstalled; don't run `playwright install`. Run with `--trace off` unless debugging.

## What to test, per layer

| Layer | Tool | Examples |
|---|---|---|
| Pure logic | Vitest | crypto, limits, validation, chunker, SAS code, quota math |
| Route handlers | Vitest (call handlers with `Request` objects, memory drivers) | auth, expiry, 410/404, quotas, rate limits |
| Drivers | Vitest with fakes; real-service tests behind `RUN_CLOUD_TESTS=1` | Upstash Lua quota, Cloudinary verify, QStash signature |
| Flows | Playwright, two browser contexts | create → join → post → see; files; previews; delete; expiry with 1-minute dev room |

Each spec file lists its required tests. A phase is not done until they pass.

## Cloud verification

Real-service checks (Upstash, Cloudinary CORS, QStash delivery, TURN need) require credentials the agent may not have. When they can't be run:
- implement against the documented API,
- cover with unit tests using fakes,
- list the exact manual verification steps in the handoff's "Manual test checklist" and mark them **Pending user**.

## Manual test checklist format (in handoffs)

```
- [ ] Step the user performs → expected result
```
Keep each list short and runnable on a phone and a computer.

# Handoff 0004: Phase 3: Encryption

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 3: Encryption |
| Status | Done |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0004: …"). The code is in `3bb2fda` "Phase 3: end-to-end encryption, access tokens and key screens" |
| Previous handoff | [0003](./0003-2026-12-22-phase-2-text-feed.md) |
| Next | Phase 4: Files: upload, download, limits |

## 1. Summary

Rooms are now end-to-end encrypted. The nickname, item type and text are encrypted in the browser with AES-256-GCM before they are posted, and the server only stores ciphertext plus hashes of the access and owner tokens. Every room route needs the access token derived from the key and answers 401 without it. The key is read from the link once, cached for the tab, and removed from the address bar. A link with no key shows a "missing key" screen, and a link with a wrong or malformed key shows a "wrong key" screen. The "Encrypted before it leaves this device" caption is now true.

## 2. What was done

- `src/lib/crypto.ts`:
  - generate the room key and owner token, and `decodeRoomKey`
  - `deriveAccessToken` (HKDF-SHA256, salt = roomId) and `hashToken`
  - `importRoomKey` returns a non-extractable AES key plus the token
  - `encryptBytes`/`decryptBytes` and `encryptString`/`decryptString` use the format `0x01 || iv || ct || tag` with the spec's AAD
  - `DecryptError` / `InvalidRoomKeyError`, and `encryptedLength`
- `src/lib/encoding.ts`: `base64UrlToBytes` (strict).
- `src/lib/limits.ts`: `ENCRYPTION_OVERHEAD_BYTES` is 29, as spec 03 says (it was 28).
- Server (`src/lib/server/rooms.ts`): `tokenMatches` (SHA-256 then `timingSafeEqual`) and `loadAuthorizedRoom`. The check order is exists → not deleted → not expired → token (401). It runs before the rate limit on GET room, GET items and POST items (`items.ts`).
- Validation (`src/lib/validation.ts`):
  - `accessHash` / `ownerHash` are required on create
  - `meta` / `body` must be base64url
  - `ROOM_TOKEN_HEADER = "x-room-token"`
- `src/lib/api-client.ts`: room calls take `RoomAuth { roomId, accessToken }` and send the header.
- `src/components/home/create-room-card.tsx`: after reserving, it makes K and O, sends the hashes and stores O in `localStorage share-space:owner:<roomId>`.
- `src/lib/room-key.ts`:
  - `takeRoomKey` reads the fragment, caches it in `sessionStorage share-space:key:<roomId>`, and calls `replaceState` to drop it from the address bar
  - `roomLink` rebuilds the full link for Copy link and the QR code
- `src/hooks/use-room-feed.ts`:
  - takes `rc: RoomCrypto`
  - decrypts each item into `FeedItem { meta, text }`; anything it can't decrypt has null fields and renders as "This message couldn't be read"
  - encrypts once per send and keeps the ciphertext in a ref, so a retry resends the same bytes
  - 401 is handled like gone: the room view re-checks and shows the wrong-key screen
- `src/components/room/room-view.tsx`: key intake and import, the 401 → `wrong_key` mapping, and a malformed-key probe (D-020). `room-status-screen.tsx` adds the `missing_key` and `wrong_key` screens (KeyRound icon).
- `next.config.ts`: `Referrer-Policy: no-referrer` and `nosniff` on every path (D-022).
- Tests:
  - `tests/unit/crypto.test.ts` (16): every test spec 03 requires. The HKDF vector is also cross-checked against Node's `hkdfSync`.
  - Items API: 401 without the token or with another key's token, the token checked before the rate limit, and a store `dump()` with no nickname, text, key or tokens.
  - Rooms API: 401 cases, and the hashes required.
  - `tests/e2e/encryption.spec.ts` (5): network traffic carries no plaintext or key; the referrer header is set; the key is dropped from the address bar, survives a reload, and Copy link rebuilds it; a link without `#key` gets the screen and 401 on all three routes; wrong and malformed keys get the wrong-key screen.
  - E2E helpers now rebuild the link from sessionStorage.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (74 passed, 5 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (17/17 before the referrer test was added, then the encryption spec 5/5) |
| Store holds only ciphertext | unit test on the memory store `dump()` + e2e on request and response bodies | met |
| A browser with the link minus `#key` can't read or post (401) | e2e: missing-key screen; GET room, GET items and POST items → 401 | met |
| All crypto unit tests pass | `tests/unit/crypto.test.ts` | met |
| Visual | Screenshot of the missing-key screen (desktop) | same layout as the other status screens |
| Upstash driver against the real service | `RUN_CLOUD_TESTS=1 npm test` | **pending user** (no credentials) |

## 4. Manual test checklist (for the user)

- [ ] Create a room → the address bar shows `/room/<id>` with no `#…` → Copy link still gives the full link with `#key`, and the QR code opens the room on a phone
- [ ] Post from both devices → messages appear as before. In DevTools → Network, the `items` request bodies are unreadable base64 with no nickname or text
- [ ] Reload the room tab → it still opens (key cached for this tab)
- [ ] Open `/room/<id>` without `#…` in a new private window → "This link is missing its key"
- [ ] Change one character of the key in the link → "This key doesn't open the room"
- [ ] **Pending user**: `STORAGE_DRIVER=upstash` + `RUN_CLOUD_TESTS=1 npm test`

## 5. Decisions and deviations

- D-019 (Proposed): `X-Room-Token` header, base64url hashes, and the spec 09 check order (so 410/404 come before 401).
- D-020 (Proposed): handling of a malformed key compared with a missing key.
- D-021 (Proposed): ciphertext must be base64url; retries reuse the same ciphertext; the overhead constant is now 29.
- D-022 (Proposed): Referrer-Policy and nosniff headers now, the rest of the headers in phase 9.
- Specs 02 and 03 now name the header and say both hashes are required.
- The owner token is created and stored, but nothing uses it yet (owner delete is phase 6).

## 6. Known issues and risks

- The room key is also used as HKDF input keying material (as spec 03 says). That is acceptable, but a future v2 could derive a separate encryption key with HKDF.
- Opening a link in a new tab of the same browser works because the full link has the key. A bare `/room/<id>` link opened in a new tab has no key, because sessionStorage is per tab, and shows "missing key". This is by design (D-009).
- The upload/download routes in Phase 4 must use `loadAuthorizedRoom` too.
- Phase 2's carry-overs still apply: there is no per-room item cap, and long messages are not collapsed.

## 7. Open questions for the user

- D-004 and D-005 are still open (duration options, max text size).
- D-011 to D-022 are Proposed; please confirm or correct them.

## 8. Environment and credentials

- Phase 4 wants Cloudinary credentials for the CORS spike (cloud name, API key and secret in the environment's secrets). Without them, build with the local blob driver and mark the spike **Pending user**.
- Upstash credentials are still not available. They are only needed for the cloud contract tests.

## 9. Next steps

1. Read spec 04. Try the Cloudinary CORS spike if credentials exist; otherwise note it as **Pending user**.
2. Add `BlobStore` sign/verify plus atomic quota reservation to `RoomStore` (`pendingBytes` / `pendingFiles`, the 20-file and 50 MB limits) in the memory and Upstash drivers.
3. Add routes: sign upload, verify upload, download URL. Each starts with `loadAuthorizedRoom`, then the rate limit (`RATE_LIMITS` gets `signUpload` and `download`).
4. Client: `encryptBytes(rc, itemId, "file", bytes)`, upload with progress (the local driver first), verify, then post the item with encrypted meta (fileName, mime, size). Download decrypts with the `"file"` field and saves.
5. Extend `itemSchema.kind` to `"file"`, and make the feed show file cards. Enable the File tab, drag-and-drop, and the storage card.
6. Tests: a file just under 10 MB passes and one over is refused (client side and a forged server size); the 21st file and anything over 50 MB are refused; the download's hash matches the original; stored blobs are unreadable.

## 10. Read first

- `docs/roadmap.md` (Phase 4)
- `docs/specs/04-files.md`, `docs/specs/03-encryption.md` (file size rule), `docs/specs/09-security.md`
- `docs/decisions.md` (D-006, D-019 to D-022)
- `src/lib/crypto.ts`, `src/lib/server/rooms.ts` (`loadAuthorizedRoom`), `src/lib/server/blob-store/`, `src/lib/server/room-store/types.ts`, `src/hooks/use-room-feed.ts`, `src/components/room/composer.tsx`, `src/components/room/storage-panel.tsx`

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGTsUtybkDfaRHbqNq2
- Next session: started with the kickoff prompt from the `handoff` skill (id filled in by the starting session's final message, not here)

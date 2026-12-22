# 04. Files

## Upload flow (production, Cloudinary)

1. User picks or drops files (anywhere on the room page). Client checks size ≤ plaintext limit and room quota (from room meta) to fail fast.
2. Client encrypts bytes (AAD field `file`) and meta.
3. `POST /api/rooms/:id/uploads { itemId, size }` (size = ciphertext bytes).
   - Server checks auth, expiry, rate limit, `size ≤ 10 MB`, and atomically reserves: `fileCount + pendingFiles < 20` and `totalBytes + pendingBytes + size ≤ 50 MB`. Reservation expires after 10 minutes.
   - Returns `{ reservationId, expiresAt, upload: { url, fields } }` (D-025). For Cloudinary, `fields` are the signed parameters for `resource_type=raw`, `type=authenticated`, `public_id=drop/<roomId>/<itemId>`, `overwrite=false`, `timestamp`, `signature`, `api_key`. The browser POSTs `fields` + `file` as multipart.
   - Errors: 413 "This room is full (20 files)." / not enough space / over 10 MB; 409 if the item id is already stored or pending.
4. Browser uploads ciphertext directly to Cloudinary with progress (XHR `upload.onprogress`). Never through our functions.
5. `POST /api/rooms/:id/uploads/verify { reservationId, itemId, meta }`.
   - Server reads the real `bytes` from the Cloudinary Admin API for that public id.
   - Missing → 400. Over 10 MB or over the room total → delete the asset, release reservation, 413.
   - Otherwise append the file item, move the reservation into `fileCount`/`totalBytes`.
   - Idempotent on `itemId`: a retry after a lost response returns the stored item with 200 (D-026).
6. Cancel / failure: client calls nothing; the reservation expires and is released by the next quota check (lazy) and by cleanup.

## Download flow

1. `GET /api/rooms/:id/files/:itemId` → `{ url, expiresAt }`, a short-lived URL (5 minutes) for the authenticated raw asset (`private_download_url`, D-027). 404 for unknown or non-file items.
2. Browser `fetch`es the ciphertext, decrypts, then either previews or saves via a `blob:` URL with the decrypted file name.

### CORS spike (first task of the files phase)

Before building the download UI, confirm in a real browser that `fetch()` of the chosen signed URL type for an authenticated **raw** asset works cross-origin and returns the bytes. Try in order:
1. Signed delivery URL (`res.cloudinary.com/.../raw/authenticated/s--sig--/...`)
2. `private_download_url` (`api.cloudinary.com/.../download?...`)

Record results in the handoff. If neither works, **stop and report to the user** before considering public random URLs or proxying through a route handler (spec requirement).

## Local driver (development and tests)

- `BLOB_DRIVER=local`: the sign route returns `uploadUrl = /api/dev/blob/<roomId>/<itemId>` with a one-time token; files are written to `.data/blobs/`. Same verify and download contract.
- Lets e2e tests cover the full flow without Cloudinary.

## UI

- Composer **File** tab and drag-and-drop overlay ("Drop to encrypt and share").
- Per-file progress row: Encrypting → Uploading n% → Verifying → done/error with retry.
- Room storage card: files `n of 20`, space `x of 50 MB`, "Max 10 MB per file".
- Errors in plain words: "This file is 12.3 MB. The limit is 10 MB." / "This room is full (20 files)."

## Required tests

Unit: quota reservation can't exceed limits under concurrent reservations (memory driver). E2E (local driver): upload just under 10 MB succeeds; just over is refused client-side and server-side (forged size); 21st file refused; download decrypts to identical bytes (hash compare).

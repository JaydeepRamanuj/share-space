# 03. Encryption (rooms)

All crypto runs in the browser with the Web Crypto API, in `src/lib/crypto.ts`. The server never receives the room key or any plaintext.

## Keys and tokens

| Value | How it's made | Where it lives | Server sees |
|---|---|---|---|
| Room key `K` | 32 random bytes (`crypto.getRandomValues`) | URL fragment `#<base64url(K)>`, then `sessionStorage` (D-009) | never |
| Encryption key | `K` imported as AES-GCM 256 key, non-extractable | memory | never |
| Access token `T` | `HKDF-SHA256(ikm=K, salt=utf8(roomId), info="share-space/access/v1", 32 bytes)` | memory | `T` on each request in the `X-Room-Token` header (base64url, D-019); stores only `SHA-256(T)` |
| Owner token `O` | 32 random bytes | `localStorage["share-space:owner:<roomId>"]` | `O` on delete; stores only `SHA-256(O)` |

- Server compares hashes in constant time (`crypto.timingSafeEqual`).
- Hashes are `base64url(SHA-256(token bytes))`. Wrong or missing token → 401. Returning 404 for room ids that don't exist is fine, because room ids are unguessable.

## Encrypted value format

```
base64url( version[1] = 0x01 || iv[12] || ciphertext || tag[16] )
```

- AES-256-GCM, fresh random 12-byte IV for every encryption.
- Additional authenticated data (AAD): `utf8("share-space/v1|" + roomId + "|" + itemId + "|" + field)` where `field` is `meta`, `body` or `file`. Ciphertext can't be swapped between rooms, items or fields.
- Overhead per value: 29 bytes before base64 (version + IV + tag).

## What is encrypted

- Text and snippet bodies
- File bytes (whole file, one AES-GCM operation; ≤ 10 MB fits comfortably in memory)
- File name, MIME type, snippet language, nickname, item type: all inside the encrypted `meta` JSON

What the server can see: room id, timestamps, item count, ciphertext sizes, IP addresses (for rate limits; hashed, not stored long-term).

## File size rule

Uploaded ciphertext must be ≤ 10 MB = 10 × 1024 × 1024 bytes. Plaintext limit = `10 MB − 29` bytes. The client checks before encrypting; the server checks the real stored size.

## Fragment hygiene

- Read `location.hash` once on load, then `history.replaceState` to drop it (D-009). Key cached in `sessionStorage["share-space:key:<roomId>"]`.
- `Referrer-Policy: no-referrer` on all pages.
- No analytics (D-008). No error reporting service that captures URLs.
- Never log `location.href`, the key, or tokens, client or server.
- Copy link / QR / share sheet rebuild `origin + /room/<id>#<key>`.

## Required unit tests

Round trip · wrong key fails · tampered byte fails · AAD mismatch (different item/field/room) fails · two encryptions of the same plaintext differ · HKDF output matches a fixed test vector · base64url round trip with all byte values.

# 00. Overview

share-space lets people share text, code and files between their own devices and with friends, without accounts. Everything is temporary and end-to-end encrypted.

Source of truth for intent: [`../spec.md`](../spec.md). These spec files turn it into buildable detail. Changes to intent are logged in [`../decisions.md`](../decisions.md).

## Two modes

| | Rooms | Direct transfer |
|---|---|---|
| For | A group, or your own devices over time | Your phone and computer, right now |
| How | Shared encrypted feed at `/room/<id>#<key>` | 6-digit PIN, approval, WebRTC data channel |
| Stored? | Ciphertext only, until the room expires | Nothing |
| Spec | [02-rooms](./02-rooms.md), [03-encryption](./03-encryption.md), [04-files](./04-files.md), [05-previews](./05-previews.md), [06-cleanup](./06-cleanup.md) | [07-direct-transfer](./07-direct-transfer.md) |

Plus a "How it works" page: [08-how-it-works-page](./08-how-it-works-page.md).

## Limits (all enforced on the server)

| Limit | Value | Source |
|---|---|---|
| File size | 10 MB including encryption overhead (plaintext ≤ 10 MB − 28 bytes). Direct transfer on a local network: no limit | spec, D-059 |
| Files per room | 20 | spec |
| Total per room | 50 MB | spec |
| Text item | 500 KB plaintext | D-005 (proposed) |
| Text preview cutoff | Text files over 500 KB are download-only | spec |
| Room duration | 10 / 30 / 60 min presets, custom 5 to 120 min | D-004 (proposed) |
| Nickname | 1 to 32 characters (plaintext) | this spec |
| PIN | 6 digits, valid 2 minutes, one peer | spec |
| Feed polling | every 3 s while the tab is visible | spec |
| Rate limits | see [09-security](./09-security.md) | spec |

All numeric limits live in one module (`src/lib/limits.ts`) and are shared by client and server.

## Not in MVP

Accounts, friend lists, files over 10 MB (except direct transfer on a local network, D-059), room passwords, view-only rooms, removing members.

## Done when

- Two devices can share a room, and Redis/Cloudinary hold only ciphertext.
- A third device without the key cannot read or post.
- Expired rooms are inaccessible and their files are deleted.
- Phone and PC can transfer by PIN on different networks (or the need for TURN is reported).
- The "How it works" page explains both modes, encryption, WebRTC, STUN and TURN.

## Spec index

| File | Covers |
|---|---|
| [01-architecture](./01-architecture.md) | Stack, folders, drivers, env vars, API list |
| [02-rooms](./02-rooms.md) | Create, join, feed, expiry |
| [03-encryption](./03-encryption.md) | Keys, tokens, formats |
| [04-files](./04-files.md) | Upload, verify, download, quotas |
| [05-previews](./05-previews.md) | Previews and snippets |
| [06-cleanup](./06-cleanup.md) | Expiry jobs and owner delete |
| [07-direct-transfer](./07-direct-transfer.md) | PIN, approval, WebRTC |
| [08-how-it-works-page](./08-how-it-works-page.md) | Learn page |
| [09-security](./09-security.md) | Threat model, headers, rate limits |
| [10-ui](./10-ui.md) | Design tokens, components, screens |
| [11-testing](./11-testing.md) | Test strategy and local development |
| [12-v2-improvements](./12-v2-improvements.md) | Phases 10–15: phone fixes, snippets, on-device profile, extend time, who is connecting, PWA |
| [13-local-transfer](./13-local-transfer.md) | Phase 16: same Wi-Fi only, no size limit on the local network |

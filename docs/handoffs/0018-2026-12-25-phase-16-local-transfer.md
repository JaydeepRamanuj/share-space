# Handoff 0018: Phase 16: Local transfer

| | |
|---|---|
| Date (UTC) | 2026-12-25 |
| Phase | 16: Local transfer |
| Status | Done (real-device checks pending user) |
| Branch | `claude/determined-allen-4f0vqk` |
| Last commit | the commit that adds this file ("Handoff 0018: …") |
| Previous handoff | [0017](./0017-2026-12-22-phase-15-pwa.md) |
| Next | Wait for user: no phase is planned after this one |

## 1. Summary

Direct transfer now says which way the connection runs, can be told to refuse anything that isn't on the same local network ("Same Wi-Fi only"), and has no file size limit on a local path. Over the internet the 10 MB limit stays. Large files are streamed: neither device holds a whole file in memory.

## 2. What was done

- `src/lib/direct/path.ts`: local / internet / relay from the ICE pair in use, both devices' views combined, checked every second.
- `src/lib/direct/connection.ts`: `PinHost.setLocalOnly`, refusal before approval and mid-session, path shared with the guest. Peer ids are now `-v2`.
- `src/lib/direct/transfer-session.ts`, `protocol.ts`: 4 MB segments, checksum over segment digests, 16 MB window with `ack`, `received`, `reject`.
- `src/lib/direct/received-files.ts`: up to 50 MB per session in memory, then OPFS; cleanup, Web Lock and startup sweep (`src/components/common/received-files-sweep.tsx`).
- UI: switch and "Allow internet" (`host-view.tsx`), `path-label.tsx`, size hints (`connected-view.tsx`), screen wake lock (`use-wake-lock.ts`). The PIN no longer wraps on 360 px phones.
- `settings.directLocalOnly` in the device store. "Clear everything on this device" also removes leftover received files.
- `updateSettings` saves in one transaction, so two changes at once no longer lose one.
- Two flaky PWA e2e tests (they also failed now and then on the code before this phase) wait properly: `tests/e2e/pwa.spec.ts`.
- Docs: spec 13 (new), 00, 07, 09; How it works page and FAQ; D-058, D-059.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit | the parts of `npm run check`, run in parallel | pass (331 passed, 14 skipped as cloud-only) |
| Build | `npm run build` | pass |
| E2E | full suite in two parallel shards on that build | pass (83/83) |
| 60 MB file, hash match, nothing left behind | `tests/e2e/direct.spec.ts` | met |
| Refuses a non-local path, offers the internet | `tests/e2e/direct.spec.ts` (path simulated in the browser's stats) | met |
| 1 GB file, memory stays flat | one-off script, two Chromium profiles on one machine | done in 30 s; peak page memory 61 MB sending, 93 MB receiving |
| Real devices | §4 | pending user |

## 4. Manual test checklist (for the user)

Both devices need the new version: reload any open tab first.

- [ ] Phone and computer on the same Wi-Fi, connect by PIN → both show "On your local network".
- [ ] Send a file over 1 GB each way → it arrives, and saves and opens. Try iPhone Safari and Android Chrome.
- [ ] Turn on "Same Wi-Fi only", connect on the same Wi-Fi → works. Close and reopen the page → the switch is still on.
- [ ] Switch on, phone on mobile data → refused with "Not on the same Wi-Fi". "Allow internet" → connects and shows "Over the internet".
- [ ] Switch on, guest Wi-Fi → either works or is refused with the same message.

## 5. Decisions and deviations

- D-058, D-059. The features are confirmed by the user; the details are Proposed.
- No limit applies to every local path, whether or not the switch is on.

## 6. Known issues and risks

- Everything was tested with Chromium on one machine. Safari and Firefox report connection details differently; if they report too little the path stays unknown, which means no label, the 10 MB limit, and a refusal when the switch is on.
- Safari before 26 has no way to write to private storage from the page, so files are held in memory there and very large ones can fail.
- Receiving needs free space for the file, and saving makes a second copy until the page is left.
- A VPN or carrier network with private addresses counts as local.
- Browsers without `selectedcandidatepairchange` notice a path change within a second, not at once.
- Repeating the direct e2e tests many times in one minute runs into the `/api/ice` limit (30 per minute per IP) and they time out waiting for a PIN.
- After an error the computer's PIN field still holds the old PIN, which has to be deleted first (not new).

## 7. Open questions for the user

- None.

## 8. Environment and credentials

- None needed. The site must be served over HTTPS for the real-device checks.

## 9. Next steps

1. Fix what the real-device checks turn up. Start with `pathOfPair` in `path.ts` if a browser shows no label on the same Wi-Fi.

## 10. Read first

- `docs/specs/13-local-transfer.md`, `src/lib/direct/path.ts`, `src/lib/direct/connection.ts`, `src/lib/direct/received-files.ts`

## 11. Session

- Next session: none started. No phase is planned after this one.

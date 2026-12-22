# Handoff 0013: Phase 11: Markdown and code snippets

| | |
|---|---|
| Date (UTC) | 2026-12-22 |
| Phase | 11: Markdown and code snippets |
| Status | Done |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | the commit that adds this file ("Handoff 0013: …"). The code is in `bf0140e` |
| Previous handoff | [0012](./0012-2026-12-22-phase-10-phone-fixes.md) |
| Next | Phase 12: On-device profile and recent rooms |

## 1. Summary

Markdown pasted into the message field is now sent as a Markdown snippet. The other device shows it rendered, with the Rendered/Raw toggle. Code pasted into a snippet gets its language detected by highlight.js, which loads lazily on the first paste. Shiki still renders, so there is no new `dangerouslySetInnerHTML`. The Markdown snippet language and its rendering already existed from Phase 5, so 11.1 only needed the paste detection and the hint.

## 2. What was done

- `src/lib/detect-markdown.ts`: pure `looksLikeMarkdown()` and `markdownSignals()`. It needs at least 3 non-empty lines and 2 of these signals: heading, list, fence, link, table rule, bold.
- `src/lib/detect-language.ts`: `detectLanguage(text)` is lazy. It loads `highlight.js/lib/core` plus 14 grammars that map to the snippet language ids.
  - Under 12 characters → Plain text.
  - Markdown rule first.
  - Otherwise each grammar scores the text (illegal grammars are skipped), with relevance ≥ 5 required.
  - A small marker bonus settles near ties (Java vs TypeScript). See D-051.
- `src/components/room/composer.tsx`:
  - `useSnippetLanguage()`: per-paste detection with a run counter, so a late result never overwrites a newer one. Auto mode stays on until the user picks a language by hand.
  - "Detect automatically" item in the language Select.
  - `MarkdownHint`: "Sent as Markdown · Change".
  - Desktop: the Tabs are now controlled. Pasting markdown in Text moves it to Code snippet as Markdown. Change moves it back as a plain message.
  - Phone: the same, with snippet mode in place of a tab (`snippetMode` replaces the old `language | null` state).
- `highlight.js` 11.11 added to `dependencies`.
- Tests:
  - `tests/unit/detect-language.test.ts` (20): one fixture per detectable language, plus plain-text and short cases and the markdown signals and look-alikes.
  - `tests/e2e/snippets.spec.ts` (6): markdown paste → snippet → rendered on a second device (Raw toggle too); Change → plain message; prose stays a message; TypeScript paste detected and highlighted on a second device, with highlight.js chunks requested only after the paste; a hand-picked language is kept and "Detect automatically" re-detects; phone markdown paste.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass (186 passed, 12 skipped as cloud-only) |
| E2E | `npx playwright test --trace off --workers=4` | pass (61/61) |
| Pasted markdown is sent as a Markdown snippet and previews on the other device | e2e | met |
| Pasted TypeScript is detected and highlighted on the other device | e2e | met |
| Detection fixtures | unit | met |
| Room page first-load JS does not grow (highlight.js lazy) | e2e asserts no highlight.js chunk before paste; measured room page JS: 1,432,079 → 1,434,426 decoded bytes, production build, previous commit vs this one | met for highlight.js (0 bytes before paste). The +2.3 KB is the composer's own paste and hint code |

## 4. Manual test checklist (for the user)

- [ ] Computer: paste a README-like text (a heading and a list) into the message box → it jumps to Code snippet with "Markdown" and "Sent as Markdown · Change"; Send → rendered on the phone.
- [ ] Click Change instead → the text goes back to the Text tab and sends as a normal message.
- [ ] Paste a TypeScript or Python file into Code snippet → the language picker switches to it; the phone sees it highlighted.
- [ ] Pick a language by hand, then paste other code → your choice stays. Pick "Detect automatically" → it re-detects.
- [ ] Phone: paste markdown into the message field → snippet mode with the hint.
- [ ] Still pending from earlier: real-phone checks in handoff 0012 §4 and the deploy checks in handoff 0010 §4.

## 5. Decisions and deviations

- D-051 (Proposed): when detection triggers, thresholds, markers, what Change does, and hand-picked languages being kept.
- Spec 12 §11.2 now names the Select item "Detect automatically" (spec said "Auto") and records that a hand-picked language is kept.
- JSX, TSX and Other are never auto-picked: highlight.js has no separate grammars for them.

## 6. Known issues and risks

- Detection runs only on paste, not on typed text (by design). Large pastes run 14 grammar passes on the main thread, capped at 20,000 characters. That took a few ms on the fixtures, and very large pastes may take longer.
- Short snippets of very generic code may detect as Plain text or a neighbouring language. The user can change it.
- The e2e finds the highlight.js chunks by a string only highlight.js core contains ("Falling back to no-highlight mode"). A major highlight.js upgrade could change that string.
- Carry-overs from handoffs 0010 §6 and 0012 §6 are unchanged.

## 7. Open questions for the user

- None new. D-045, D-047 to D-051 can be confirmed or corrected any time.

## 8. Environment and credentials

- Phase 12 needs no credentials. It may add `idb` (runtime) and `fake-indexeddb` (dev), both from the npm registry, which is reachable.
- `npm ci` is needed in a fresh container.

## 9. Next steps

1. Read spec 12 §Phase 12 and the decisions D-046, D-047, D-048.
2. Read the current nickname and owner-token storage: `src/lib/storage-keys.ts`, `src/components/room/room-header.tsx`, the nickname step and create-room code (`grep -rn localStorage src`).
3. Build the IndexedDB store (`profile`, `rooms`, `settings`) behind a small module in `src/lib/` with unit tests (fake-indexeddb in Vitest). Include the migration from localStorage, and keep reading the old keys for one release.
4. "Your rooms" card on home: live and past rooms, Forget, Clear, and the remember-rooms switch (on by default).
5. "Your info on this device" panel (header avatar button and home): name, initials or emoji avatar, clear everything, and the on-device wording. Put the avatar in the encrypted item meta (≤ 64 bytes, zod `.strict()`) and show it in the feed.
6. How it works: "What's stored on your device" entry.
7. E2E tests per spec; then handoff 0014.

## 10. Read first

- `docs/specs/12-v2-improvements.md` (Phase 12), `docs/roadmap.md` (Phase 12)
- `docs/decisions.md` (D-046 to D-048, D-051)
- `src/lib/storage-keys.ts`, `src/lib/validation.ts` (item meta schema), `src/components/room/feed-item.tsx` (Avatar)

## 11. Session

- This session: https://claude.ai/code/session_01QWHJGX6hiDKkJYdyMJL5eL
- Next session: started with the kickoff prompt from the `handoff` skill (or sent to the parent session if the depth limit refuses it)

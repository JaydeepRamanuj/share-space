# Handoff NNNN: <Phase N: title | task name>

| | |
|---|---|
| Date (UTC) | YYYY-MM-DD |
| Phase | N: title (see `docs/roadmap.md`) |
| Status | Done · Partial (continue phase) · Blocked (needs user) |
| Branch | `claude/modest-thompson-df2ejs` |
| Last commit | `<short sha>` <subject> |
| Previous handoff | [NNNN](./NNNN-....md) |
| Next | Phase N+1: title · or · Phase N (continued) · or · Wait for user |

## 1. Summary

Two to four sentences: what this session set out to do and what is true now.

## 2. What was done

- Bullet per meaningful change, with key file paths.

## 3. Verification

| Check | Command / method | Result |
|---|---|---|
| Lint, types, unit, build | `npm run check` | pass / fail (paste the failing part) |
| E2E | `npm run test:e2e` | pass / fail / not run (why) |
| Acceptance criteria (roadmap) | per item | met / not met / pending user |

## 4. Manual test checklist (for the user)

Short, runnable steps on a phone and a computer. Mark cloud-only steps **Pending user**.

- [ ] Step → expected result

## 5. Decisions and deviations

- New decisions added to `docs/decisions.md` (IDs) and why.
- Any place the implementation differs from the specs, and why.

## 6. Known issues and risks

- Bugs, shortcuts, TODOs left in code (with paths), flaky tests.

## 7. Open questions for the user

- Questions that need the user's answer. "None" if none.

## 8. Environment and credentials

- Env vars / services needed for the next phase, and whether they are available in the session.
- Anything the user must set up (accounts, keys, environment secrets).

## 9. Next steps

Ordered list of the first concrete tasks for the next session, precise enough to start without re-planning.

1. …

## 10. Read first

Files the next session should read before starting (beyond `CLAUDE.md`):

- `docs/roadmap.md` (Phase N+1 section)
- `docs/specs/…`
- Key source files touched this phase

## 11. Session

- This session: <session link if known>
- Next session: started with the kickoff prompt from the `handoff` skill (id filled in by the starting session's final message, not here)

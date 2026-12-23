---
name: handoff
description: End a share-space phase or big task. Verifies the work, writes a new numbered handoff file in docs/handoffs/, updates the roadmap and decision log, commits and pushes, then starts the next agent session with a standard kickoff prompt. Use when a phase from docs/roadmap.md is finished, when a session is about to run out of room mid-phase, or when blocked on the user.
---

# Handoff

Follow every step in order. Do not skip verification.

## 1. Verify

- If `package.json` exists: run `npm run check` (and `npm run test:e2e` if the phase touched user flows). Record exact results.
- Walk through the phase's acceptance criteria in `docs/roadmap.md`. Mark each met / not met / pending user.
- Decide the status:
  - **Done**: all criteria met or only cloud-only checks pending user.
  - **Partial**: work remains in this phase. The next session continues the same phase.
  - **Blocked**: cannot continue without the user (missing credentials needed to proceed, a decision only they can make, failing CORS spike, etc.).

## 2. Update the shared docs

- `docs/roadmap.md`: set the phase status and link the new handoff.
- `docs/decisions.md`: add any decision you made (mark unconfirmed ones **Proposed**).
- `docs/handoffs/README.md`: add a row to the index.
- If behaviour changed, update the relevant `docs/specs/*.md` file in the same commit.

## 3. Write the handoff file

- Number: highest `NNNN` in `docs/handoffs/` plus one, zero-padded to 4.
- Path: `docs/handoffs/NNNN-YYYY-MM-DD-<slug>.md` (UTC date; slug like `phase-2-text-feed` or `phase-2-continued`).
- Copy `docs/handoffs/TEMPLATE.md` and fill **every** section. Write "None" instead of deleting a section.
- Never edit an older handoff (except fixing a broken link). Never append to one.
- No secrets, tokens, keys or personal data in the file.

## 4. Commit and push

```bash
git add -A
git commit -m "Handoff NNNN: <phase/task title>"   # plus any attribution lines your session's instructions require
git push -u origin <working branch>
```

The working branch is named in the latest handoff (currently `claude/modest-thompson-df2ejs`). Never push to `main` without the user's explicit permission. Retry network failures up to 4 times with backoff.

## 5. Start the next session (unless Blocked)

- **Blocked**: do not start a session. Tell the user what is needed, linking the handoff.
- Otherwise call `mcp__claude-code-remote__create_session` with:
  - `source_url`: `https://github.com/JaydeepRamanuj/share-space`
  - `source_revision`: the working branch
  - `outcome_branch`: the working branch (so the next session pushes to the same branch)
  - `title`: `share-space: Phase N – <title>` (or `… (continued)`)
  - `prompt`: the kickoff prompt below, filled in
- If that tool is not available, give the user the filled-in kickoff prompt to paste into a new session.

Kickoff prompt:

```
You are continuing the share-space build.

1. Read CLAUDE.md.
2. Read the latest handoff: docs/handoffs/<NNNN-file>.md
3. Read the files listed in its "Read first" section.

Your task: Phase <N> – <title> (docs/roadmap.md), starting with the handoff's "Next steps".
Follow the session protocol in CLAUDE.md. When the phase is done (or you must stop),
use the handoff skill (.claude/skills/handoff/SKILL.md) to write handoff <NNNN+1>,
commit, push and start the next session.
```

## 6. Tell the user

In your final message: status, link to the handoff file, the manual test checklist (short), open questions, and the new session's id/title (or the prompt to paste).

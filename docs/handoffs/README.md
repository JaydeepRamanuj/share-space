# Handoffs

A handoff is the note one agent session leaves for the next. There is **one file per phase or big task**. Files are never appended to or rewritten later (fixing a broken link is fine). The newest file is where work resumes.

## Naming

```
NNNN-YYYY-MM-DD-<slug>.md
0001-2026-12-22-phase-0-planning.md
0002-2026-12-23-phase-1-scaffold-rooms.md
0003-2026-12-23-phase-1-continued.md      # phase not finished in one session
```

- `NNNN`: next number after the highest existing file, zero-padded to 4.
- Date: UTC date the handoff was written.
- Slug: lowercase, hyphens, `phase-<n>-<short-name>` or a task name.

## How to write one

Use the `handoff` skill (`.claude/skills/handoff/SKILL.md`). In short: copy [`TEMPLATE.md`](./TEMPLATE.md), fill in every section (write "None" rather than deleting a section), update [`../roadmap.md`](../roadmap.md) and [`../decisions.md`](../decisions.md), commit, push, then start the next session with the kickoff prompt from the skill.

## Index

| # | Date | Phase / task | Status |
|---|---|---|---|
| [0001](./0001-2026-12-22-phase-0-planning.md) | 2026-12-22 | Phase 0: planning, specs, agent setup | Done |
| [0002](./0002-2026-12-22-phase-1-scaffold-rooms.md) | 2026-12-22 | Phase 1: scaffold, drivers, create/join room with expiry | Done |
| [0003](./0003-2026-12-22-phase-2-text-feed.md) | 2026-12-22 | Phase 2: text messages in the feed | Done |
| [0004](./0004-2026-12-22-phase-3-encryption.md) | 2026-12-22 | Phase 3: encryption | Done |
| [0005](./0005-2026-12-22-phase-4-files.md) | 2026-12-22 | Phase 4: files, upload, download, limits | Done (Cloudinary spike pending user) |
| [0006](./0006-2026-12-22-phase-5-previews.md) | 2026-12-22 | Phase 5: previews and snippets | Done |
| [0007](./0007-2026-12-22-phase-6-cleanup.md) | 2026-12-22 | Phase 6: automatic cleanup and owner delete | Done (real-service checks pending user) |
| [0008](./0008-2026-12-22-phase-7-direct-transfer.md) | 2026-12-22 | Phase 7: direct transfer | Done (manual mobile-data test pending user) |
| [0009](./0009-2026-12-22-phase-8-how-it-works.md) | 2026-12-22 | Phase 8: "How it works" page | Done |
| [0010](./0010-2026-12-22-phase-9-hardening.md) | 2026-12-22 | Phase 9: hardening, accessibility, deploy readiness | Done (deploy and real-service checks pending user) |
| [0011](./0011-2026-12-22-v2-planning.md) | 2026-12-22 | v2 planning (phases 10–15) | Done |
| [0012](./0012-2026-12-22-phase-10-phone-fixes.md) | 2026-12-22 | Phase 10: phone fixes and small UI bugs | Done (real-phone check pending user) |
| [0013](./0013-2026-12-22-phase-11-markdown-snippets.md) | 2026-12-22 | Phase 11: Markdown and code snippets | Done |
| [0014](./0014-2026-12-22-phase-12-device-profile.md) | 2026-12-22 | Phase 12: On-device profile and recent rooms | Done |
| [0015](./0015-2026-12-22-phase-13-extend-room.md) | 2026-12-22 | Phase 13: Extend room time | Done (QStash real-service check pending user) |
| [0016](./0016-2026-12-22-phase-14-who-is-connecting.md) | 2026-12-22 | Phase 14: Who is connecting (direct transfer) | Done (real-phone check pending user) |
| [0017](./0017-2026-12-22-phase-15-pwa.md) | 2026-12-22 | Phase 15: Installable app (PWA) | Done (real-phone install check pending user) |
| [0018](./0018-2026-12-25-phase-16-local-transfer.md) | 2026-12-25 | Phase 16: Local transfer (same Wi-Fi only, no size limit) | Done (real-device checks pending user) |

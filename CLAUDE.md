# share-space

Share text, code and files between devices and friends without accounts. Temporary, end-to-end encrypted rooms plus direct phone ↔ computer transfer over WebRTC. Next.js (App Router) + TypeScript on Vercel, Tailwind + shadcn/ui, Upstash Redis/QStash, Cloudinary, PeerJS.

## Where things are

- `docs/README.md`: doc index and precedence rules
- `docs/spec.md`: original product spec
- `docs/specs/`: buildable specs per area (start at `00-overview.md`)
- `docs/roadmap.md`: phases, tasks, acceptance criteria, status
- `docs/decisions.md`: decision log
- `docs/design/`: approved mockups (screenshots + sources)
- `docs/handoffs/`: one handoff per phase; the newest is where to resume

## Session protocol

Each agent session does one roadmap phase (or a clearly named part of one).

1. **Start**: read this file, the newest handoff in `docs/handoffs/` (highest number), and its "Read first" list. Check `git log -5` and `git status`.
2. **Work**: follow the phase's tasks and the specs. Commit in small, working steps with clear messages. Push regularly.
3. **Decide**: when the specs don't cover something, pick the simplest option that fits them, record it in `docs/decisions.md` (Proposed if the user hasn't confirmed), and keep going. Stop only for things that are genuinely the user's call.
4. **Finish**: use the `handoff` skill (`.claude/skills/handoff/SKILL.md`): verify → update docs → new handoff file → commit → push → start next session. Do this also when you must stop mid-phase.

## Next.js version

Next.js 16 (App Router, Cache Components on). APIs differ from older versions: check `node_modules/next/dist/docs/` before using an unfamiliar API (see `AGENTS.md`).

## Commands

npm only (D-002).

```bash
npm run dev          # local, uses memory/local drivers from .env.local
npm run check        # lint + typecheck + unit tests + build: must pass before a handoff
npm test             # Vitest
npm run test:e2e     # Playwright (Chromium is preinstalled; never run "playwright install"; pass --trace off)
npx shadcn@latest add <component>
```

## Rules

- **Privacy is the product.** The server never receives the room key or any plaintext. Never log or send `location.href`, the URL fragment, keys or tokens. No analytics.
- **Never execute shared content.** HTML and SVG are shown as code; markdown without raw HTML; no `dangerouslySetInnerHTML` except Shiki output.
- **shadcn components from the start**: Select, ToggleGroup, Tabs, Dialog, AlertDialog, InputOTP, Progress, Sonner… Never a native `<select>` or hand-rolled modal/tabs.
- **Match the mockups** in `docs/design/` for layout and look; specs win on behaviour.
- **Limits live in `src/lib/limits.ts`** and are enforced on the server. Validate every request with zod `.strict()`.
- **Drivers**: route handlers use the `RoomStore` / `BlobStore` / `Scheduler` interfaces only. Local drivers must refuse to run in production.
- **Uploads go browser → Cloudinary directly** in production, never through Vercel functions.
- TypeScript strict, no `any` without a comment explaining why. Server-only code in `src/lib/server/` with `import "server-only"`.
- Tests: each spec lists required tests; a phase isn't done until they pass.
- No secrets or personal data in commits, docs or handoffs. `.env*.local` is gitignored.

## Git

- Working branch: `claude/modest-thompson-df2ejs` (D-010). Never push to `main` without the user's explicit permission.
- Never rewrite pushed history. If a push is rejected, fetch and merge.
- Each handoff is a new file; never append to or rewrite an old one.

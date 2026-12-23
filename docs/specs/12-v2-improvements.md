# 12. v2 improvements (phases 10–15)

Requested by the user after phase 9 (2026-12-22), from testing on a phone. Each section is one roadmap phase. The decisions are D-043 to D-049. The other specs still apply: privacy rules (09), never executing shared content (05), shadcn components and matching the mockups (10). Every phase that changes something the "How it works" page describes updates that page in the same phase (spec 08 copy rule).

## Phase 10: Phone fixes and small UI bugs

### 10.1 PIN boxes overflow on phones
- Today each slot is `size-12` (48 px). Six slots, the gaps, the separator and the card padding are wider than a 360 px screen (screenshot from the user: the slots go past both edges of the card).
- Below `sm`: slots `size-10` (40 px), group gap `gap-1.5`, a narrower separator and less horizontal card padding. `sm` and up stays as it is.
- Test (e2e): at 360×740 and 390×844, `/direct?role=guest` has no horizontal scroll, and every slot's box sits inside the card's box.

### 10.2 Busy states that survive navigation
- Cause: Next.js 16 keeps visited routes mounted but hidden (React Activity). The Create button turns its spinner off only on failure. After a successful `router.push`, the hidden home page keeps `busy = true`. Going back home (for example after deleting a room) shows "Creating…" forever.
- Fix: reset every busy flag that is followed by a navigation, both when the navigation is done and when the route becomes visible again. Simplest: reset in `finally` once `router.push` has been called. Audit every `setBusy`/pending state that ends in navigation: create room, join room form, the direct host/guest start, delete room → home.
- Test (e2e): create a room → delete it → land on home → the Create button is enabled and reads "Create room". Also: create → browser back → Create is enabled.

### 10.3 Testing on a phone from the dev server, and insecure contexts
- `npm run dev` opened from another device (`http://<lan-ip>:3000`) is blocked by Next.js 16's dev-origin check, so the page never hydrates (the FAQ doesn't open, buttons do nothing). Also, `crypto.subtle` exists only in secure contexts (HTTPS or `localhost`), so rooms and the direct security code can't work over plain `http://<lan-ip>`.
- Add `DEV_ALLOWED_ORIGINS` (comma-separated hosts, dev only), read in `next.config.ts` into `allowedDevOrigins`.
- Add a client guard: if `!window.isSecureContext || !crypto.subtle`, the room and direct screens show a `StatusScreen`. Title "This page needs a secure connection". Text: "Open share-space over HTTPS (or on localhost). Encryption isn't available on this connection."
- README "Run it locally": a "Test on your phone" section covering `next dev --experimental-https` with `DEV_ALLOWED_ORIGINS`, or a tunnel. Also say that dev mode is slower and some features need HTTPS.
- Test: unit test for the guard's decision function; e2e that the FAQ opens at a 390 px phone viewport (it exists at desktop only).

### 10.4 Image preview on the sender's side (direct transfer)
- The sender already holds the `File`. Show the same `ImagePreview` for outgoing items once queued, for the same types as the receiver (PNG, JPEG, GIF, WebP, AVIF; D-035). Revoke the object URL on unmount.
- Test (e2e, direct spec): sending a PNG shows a preview on both sides.

### 10.5 Diagram arrows on phones (`/how-it-works`)
- Below `sm`, each `FlowWire` becomes a compact connector centred between the cards: a short line (≈16 px) with a small arrow head, and its label on one or two short lines beside it (not a tall line next to an offset label). Applies to every diagram: encryption, the room steps, direct transfer, STUN/TURN.
- `sm` and up is unchanged.
- Test: the existing overflow e2e at 375 px, plus a 360 px run; a phone screenshot review in the handoff.

## Phase 11: Markdown and code snippets

### 11.1 Markdown messages
- Add **Markdown** to `SNIPPET_LANGUAGES` (`id: "markdown"`, `ext: "md"`). A markdown snippet renders with the existing `MarkdownView` (`skipHtml`, images blocked; D-030), with the same Preview/Raw toggle as `.md` files.
- Detection on paste (sender only): if pasted text is at least 3 lines and matches at least 2 of these signals, the composer switches to snippet mode with Markdown selected and shows a small "Sent as Markdown · Change" hint. The user can switch back to plain text. Signals: a line starting `# `, a list item (`- `/`* `/`1. `), a fenced code block, `[text](url)`, a `|---|` table row, `**bold**`.
- The receiver never guesses: the language travels in the encrypted item meta, as snippets already do.

### 11.2 Automatic language detection with highlight.js (D-045)
- On paste into snippet mode, or when the user picks "Detect automatically" in the language Select, run highlight.js `highlightAuto` on the text, restricted to the languages in `SNIPPET_LANGUAGES`. Pre-select the result if its relevance passes a threshold (tune in tests), otherwise Plain text. The user can always change it; a language picked by hand is kept on later pastes (D-051).
- Load highlight.js **core + only those languages**, lazily (dynamic import on first paste), so the room page's first load doesn't grow.
- Rendering stays with Shiki (`codeToTokens` → React elements, D-030). highlight.js only detects, so no new `dangerouslySetInnerHTML`.
- Test (unit): fixtures for each supported language detect correctly; short or ambiguous text → Plain text. Test (e2e): pasting TypeScript selects TypeScript, and the other device sees it highlighted.

## Phase 12: On-device profile and recent rooms

### 12.1 Local store (IndexedDB)
- One IndexedDB database `share-space` (via the tiny `idb` wrapper, or hand-rolled), stores:
  - `profile`: `{ displayName, avatar: { kind: "initials" | "emoji", value, color } }`
  - `rooms`: `{ roomId, key, label?, role: "owner" | "member", createdAt, expiresAt, lastOpenedAt, ownerToken? }`
  - `settings`: `{ rememberRooms: boolean (default true), installPromptDismissedAt? }`
- **Retention (D-047):** no app-imposed cap. Entries stay as long as the browser keeps them. Expired rooms move to a "Past rooms" section showing name and dates only. Their key is deleted when the room expires, since it can no longer open anything.
- Migrate the existing nickname (`localStorage`) and owner tokens into the store on first load. Keep reading the old keys for one release.

### 12.2 Recent rooms on the home page
- A "Your rooms" card on home: live rooms with time left, "Owner" badge, Open, and Forget (removes the entry). Then "Past rooms" (collapsed) with "Clear".
- Created rooms are added at creation. Joined rooms are added after the nickname step. Opening a room from the list rebuilds `/room/<id>#<key>`.
- "Remember rooms on this device" switch, **on by default** (D-046). Turning it off deletes stored rooms and keys.

### 12.3 "Your info on this device" panel
- Reached from the header (avatar button) and from home. It shows:
  - display name
  - avatar: generated initials with a colour, or an emoji, no uploaded images (D-048)
  - the remember-rooms switch
  - "Clear everything on this device"
- The panel says plainly: "Stored only in this browser. Never sent to our server. Clearing site data removes it."
- The display name pre-fills the nickname step. The avatar goes into each item's **encrypted** meta (≤ 64 bytes: kind, value, colour), and the feed shows it next to the nickname. The server sees neither.
- The How it works page gains a short "What's stored on your device" entry.
- Tests: unit tests for the store (fake-indexeddb in Vitest); e2e for create → listed on home → Forget, remember off → list empty, and the avatar shown on the other device.
- As built (D-052): migrated owner tokens have no key or expiry, so they are stored keyless (not listed) until the room is opened from its link; with "Remember rooms" off the owner token lives in this tab's `sessionStorage`; a room that shows expired, deleted or not found moves to Past rooms at once; below 400 px the site header shows the logo mark without the wordmark; on phones the avatar button is in the home header (the room header has no room for it).

## Phase 13: Extend room time

- New owner-only route `PATCH /api/rooms/:id` `{ addMinutes }` (zod `.strict()`, 8 KB cap). Order: exists → not deleted → not expired → owner token (401/403 as DELETE) → rate limit (`roomExtend`: 10 per 10 min per IP per room) → extend.
- **Limit (D-049):** the new `expiresAt` may be at most `now + ROOM_MAX_MINUTES` (default 120). The owner can extend again and again, but a room never has more than the max left. `addMinutes` is one of the duration presets or a custom value within bounds.
- Storage:
  - update `expiresAt` and the TTLs of every `room:<id>*` key (`expiresAt + ROOM_KEY_GRACE_MS`) and of pending reservations, atomically (Lua on Upstash, the same logic in memory)
  - schedule cleanup for the new time and the second sweep
  - old scheduled jobs are harmless: cleanup does nothing on a still-live room (`not_due`, D-032)
- Clients: the owner gets "Extend time" in the room options menu (desktop and phone), opening a Dialog with the same ToggleGroup presets as create. Other devices pick up the new `expiresAt` on their next feed poll (add `expiresAt` to the feed response) and the countdown updates. The expiring-soon banner offers "Extend" to the owner.
- Tests: unit tests for the route (auth matrix, bounds, TTLs, rescheduling, no effect on expired or deleted rooms); e2e: the owner extends, and the other device's countdown grows.
- As built (D-053): the response is `{ expiresAt, serverNow, extended }`; a gain under one minute changes nothing (`extended: false`, "already has the most time"). Cleanup is scheduled before the store changes, so a failed schedule leaves the room as it was (500). `RoomMeta` gains `durationBounds` so the dialog knows the bounds. The QStash dedup id includes the time. There was no expiring-soon banner yet: it is new, shown to everyone under 2 minutes, with "Extend" for the owner. The desktop "You own this room" card also has "Extend time". The create card and the dialog share `DurationPicker`.

## Phase 14: Who is connecting (direct transfer)

- After the data channel opens and before approval, the guest sends `hello { device: { os, browser, deviceType } }`, parsed from `navigator.userAgentData` when available, otherwise the UA string, with a small parser and no new dependency if feasible. Validated with zod `.strict()`, length-capped.
- The host reads the remote candidate of the selected ICE pair from `RTCPeerConnection.getStats()` and shows its IP:
  - "public" for a server-reflexive or host address
  - "local network" for private ranges
  - "via relay" for TURN
  - nothing for mDNS `.local` names
- The approval screen shows "Chrome on Windows · Desktop · 203.0.113.7 (public)". The note under it reads: "Reported by the other device and can be faked. The security code is what proves it's your device."
- **No location** (D-044). No third-party lookups.
- The guest sees, before connecting: "The phone will see your device type and network address."
- Update the How it works page (direct steps and the "What the server can and can't see" list: these details go device to device, never through our server).
- Tests: unit tests for UA parsing, IP classification and the hello schema; e2e that the approval screen shows the browser and OS.
- As built (D-054): `src/lib/direct/device-info.ts`. `hello` is parsed by its own schema (not part of `controlSchema`): `os` and `browser` are 1–32 letters, digits, spaces and `.()-`, `deviceType` is `desktop | phone | tablet`; the host keeps the first valid one and ignores the rest. Private, loopback, link-local and CGNAT (100.64/10) addresses and IPv6 ULA/link-local count as "local network". A TURN pair shows "Via relay" with no address (the address would be the relay's). The details appear under the heading as soon as they arrive (hello and stats can land after the code); nothing is shown while neither is known. Playwright's Chromium reports the "Chromium" brand, so a real Chrome shows "Chrome" and Chromium builds show "Chromium".

## Phase 15: Installable app (PWA)

- `src/app/manifest.ts`, icons (192, 512, maskable), `theme_color`, `display: standalone`, `start_url: "/"`.
- A hand-written service worker `public/sw.js`, registered from a client component in production only:
  - `/_next/static/*`, icons, fonts: cache-first (the files are versioned and immutable)
  - navigations: network-first, with a cached offline page ("You're offline. Rooms and direct transfer need a connection.")
  - **never cache** `/api/*` or `/room/*` responses
  - follow the Next 16 PWA guide in `node_modules/next/dist/docs/`
  - check the CSP: `worker-src 'self'`, the nonce flow, and that cached pages don't replay stale nonces (navigations aren't served from cache when online)
- Install prompt:
  - Chromium: capture `beforeinstallprompt` and show a dismissible banner, "Install share-space for quick access". The dismissal is remembered in `settings`.
  - iOS Safari: a one-time hint, "Share → Add to Home Screen".
  - Never shown inside the installed app.
- Update prompt: when a new worker is `waiting`, show a Sonner toast "A new version is available" with a Reload action that calls `skipWaiting` and reloads once the new worker takes control.
- Optional, if time allows: the Web Share Target in the manifest, so Android's share menu can send text or files to share-space (opens a "Send to a room / Direct transfer" chooser).
- Tests: e2e that the manifest is served and valid, the worker registers on the production build, `/api/*` isn't cached, and the update toast appears when a new worker is installed (simulated). Lighthouse best practices stay at 100.
- As built (D-055): `public/sw.js` registered by `src/components/common/pwa-manager.tsx` as `/sw.js?v=<build>`; page navigations are never stored (network, else `/offline.html`), so the "network-first" pages never come from cache; only `/_next/static/*` and `/icons/*` are cached. The banner (`src/components/home/install-banner.tsx`) is on the home page only; one dismissal hides both prompts. Web Share Target: not built.

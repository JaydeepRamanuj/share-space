# 08. "How it works" page

Route: `/how-it-works`. Static (server component, no client JS except the optional section tabs). Linked from the header on every page, from the home page, and from the direct-transfer screens ("How does this work?").

Audience: non-technical people who want to know what happens to their files, plus curious technical readers. Plain words first, the technical term second.

## Sections (in order, each with an anchor)

1. **Hero**: "How share-space works", one-sentence summary, table of contents chips.
2. **Using rooms** (`#use-rooms`): 4 step cards: Create a room → Share the link or QR → Friends pick a nickname → Post text, code and files (auto-deleted at expiry).
3. **Using direct transfer** (`#use-direct`): 4 step cards with mini UI: Phone shows a PIN → Computer enters it → Compare the 8-character code, approve → Send either way.
4. **What happens to your data** (`#encryption`):
   - Diagram: Your browser ("see you at 6") → locks with key (AES-256-GCM) → Our server ("q8Zr…xT2=") → unlocks with the same key from the #link → Friend's phone.
   - Room link anatomy: room ID (sent to the server) vs key after `#` (never sent).
   - Short list: what we can see (sizes, times) and what we can't (content, names, file names).
5. **WebRTC, STUN and TURN** (`#webrtc`):
   - Signaling: the introduction (phone ↔ PeerJS server ↔ computer, "here's how to reach me").
   - STUN: "what's my address?" (explain NAT in one sentence).
   - Connect: direct path (most networks) vs TURN relay (strict networks), relay still can't read data. ICE in one sentence.
   - Why compare the 8-character code (fingerprints, someone in the middle).
   - How a file travels (16 KB pieces, in order, sender waits if receiver falls behind).
6. **Glossary** (`#glossary`): WebRTC, Signaling, NAT, STUN, TURN, ICE, DTLS, AES-GCM, End-to-end.
7. **FAQ** (`#faq`, short, accordion; also a TOC chip "Questions"): Can you read my files? · What if I lose the link? · Why is there a 10 MB limit? · What happens when the timer ends? · Does direct transfer work on any network?

## Diagrams

- Built with HTML/CSS (flex rows) and inline SVG icons (lucide-react), not images: responsive, theme-matched, accessible.
- Each diagram has a text equivalent (`<figcaption>` or visually hidden description).
- On phones, horizontal diagrams stack vertically with down arrows.

## Copy rules

- Short sentences, second person ("your phone"), no marketing claims.
- Every claim must be true of the implementation. If an implementation detail changes, update this page in the same phase.

Implementation: `src/app/how-it-works/page.tsx`, `src/components/how-it-works/` (D-038). Tests: `tests/e2e/how-it-works.spec.ts`.

Mockup: `how-it-works.png`.

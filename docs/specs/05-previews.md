# 05. Previews and snippets

All previews render **after decryption, in the browser**. Shared content is never executed.

## Type detection

From decrypted MIME type plus file extension (extension wins when MIME is generic like `application/octet-stream`).

| Kind | Extensions / MIME | Preview |
|---|---|---|
| Image | png, jpg, jpeg, gif, webp, avif | Inline `<img src="blob:…">`, max height 480px, click to open full size in a Dialog |
| SVG | svg | Shown as **code** (XML highlighting). Optional "Show as image" renders `<img src="blob:…">` only (scripts don't run in `<img>`). Never inline `<svg>`, iframe or new tab |
| HTML | html, htm | Shown as **code** only |
| Markdown | md, markdown | Rendered with react-markdown + remark-gfm; "Raw" toggle; raw HTML disabled (no rehype-raw); remote images replaced by a "Remote image blocked" chip; links `rel="noopener noreferrer nofollow" target="_blank"` |
| Code | js, mjs, cjs, ts, jsx, tsx, json, css, scss, html, xml, yaml, yml, py, rb, go, rs, java, kt, swift, c, h, cpp, cs, php, sh, sql, toml, ini, dockerfile | Shiki highlighting, line numbers, Copy |
| Plain text | txt, log, csv, unknown `text/*` | `<pre>` as is, wrap toggle, Copy |
| Too big | any text kind > 500 KB | Download only, "Too large to preview" |
| Other | everything else | Download only, file-type badge |

Every item has a **Download** button.

## Shiki

- Lazy-load (dynamic import) only when a code item is on screen.
- Fine-grained bundle: `shiki/core` with the JavaScript regex engine and only the languages above plus one light theme (`github-light`).
- Code over 50 KB is shown as plain text with line numbers (no worker; D-029).
- Tokens from `codeToTokens` are rendered as React elements, so there is no `dangerouslySetInnerHTML` (D-030).

## Snippets (pasted code, no file)

- Composer **Code snippet** tab: textarea (monospace) + shadcn **Select** language picker (Plain text, JavaScript, TypeScript, JSX, TSX, JSON, CSS, HTML, Python, Markdown, Bash, SQL, Go, Rust, Java, C#, YAML, Other).
- Stored as a text item with `type: "snippet"` and `language` inside encrypted meta.
- Rendered like code files; Markdown snippets get the rendered/raw toggle.
- Download saves as `snippet.<ext>`.

## Safety rules

- No `dangerouslySetInnerHTML` anywhere (Shiki tokens are rendered as React text; D-030).
- Markdown: `skipHtml`, and every image is replaced by a chip (D-030).
- Revoke `blob:` URLs when items unmount.
- CSP (see [09-security](./09-security.md)) blocks inline scripts and remote images as a second line of defence.

## Required tests

E2E: markdown with `<script>`, `<img src=x onerror=…>` and a remote image renders inert; `.html` and `.svg` show as code; a 600 KB `.txt` is download-only; snippet language picker highlights correctly.

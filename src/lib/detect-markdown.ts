/**
 * Markdown detection on paste (docs/specs/12-v2-improvements.md §11.1). Pure, sender only:
 * the receiver never guesses, the language travels in the encrypted item meta.
 *
 * Text counts as markdown when it has at least 3 lines and at least 2 distinct signals.
 */

const SIGNALS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: "heading", re: /^#{1,6} \S/m },
  { name: "list", re: /^[ \t]*(?:[-*] |\d{1,3}\. )\S/m },
  { name: "fence", re: /^[ \t]*(?:```|~~~)/m },
  { name: "link", re: /\[[^\]\n]+\]\([^)\s]+\)/ },
  { name: "table", re: /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|/m },
  { name: "bold", re: /\*\*[^*\n]+\*\*/ },
];

export const MARKDOWN_MIN_LINES = 3;
export const MARKDOWN_MIN_SIGNALS = 2;

/** Names of the markdown signals found in `text` (exported for tests). */
export function markdownSignals(text: string): string[] {
  return SIGNALS.filter((s) => s.re.test(text)).map((s) => s.name);
}

export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
  if (lines < MARKDOWN_MIN_LINES) return false;
  return markdownSignals(text).length >= MARKDOWN_MIN_SIGNALS;
}

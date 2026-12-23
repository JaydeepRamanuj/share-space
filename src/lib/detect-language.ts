import type { HLJSApi, LanguageFn } from "highlight.js";
import { looksLikeMarkdown } from "./detect-markdown";
import type { SnippetLanguageId } from "./preview";

/**
 * Language auto-detection for snippets (spec 12 §11.2, D-045). highlight.js core plus only
 * the snippet languages, loaded on first use with dynamic imports, so none of it is in the
 * room page's first load. highlight.js only detects: rendering stays with Shiki (D-030), and
 * its HTML output is never used.
 */

/** highlight.js grammar name → snippet language id. JSX/TSX are not told apart (D-051). */
const HLJS_LANGS: Record<string, { id: SnippetLanguageId; load: () => Promise<{ default: LanguageFn }> }> = {
  javascript: { id: "javascript", load: () => import("highlight.js/lib/languages/javascript") },
  typescript: { id: "typescript", load: () => import("highlight.js/lib/languages/typescript") },
  json: { id: "json", load: () => import("highlight.js/lib/languages/json") },
  css: { id: "css", load: () => import("highlight.js/lib/languages/css") },
  xml: { id: "html", load: () => import("highlight.js/lib/languages/xml") },
  python: { id: "python", load: () => import("highlight.js/lib/languages/python") },
  markdown: { id: "markdown", load: () => import("highlight.js/lib/languages/markdown") },
  bash: { id: "bash", load: () => import("highlight.js/lib/languages/bash") },
  sql: { id: "sql", load: () => import("highlight.js/lib/languages/sql") },
  go: { id: "go", load: () => import("highlight.js/lib/languages/go") },
  rust: { id: "rust", load: () => import("highlight.js/lib/languages/rust") },
  java: { id: "java", load: () => import("highlight.js/lib/languages/java") },
  csharp: { id: "csharp", load: () => import("highlight.js/lib/languages/csharp") },
  yaml: { id: "yaml", load: () => import("highlight.js/lib/languages/yaml") },
};

/**
 * Unmistakable markers that add to a language's relevance. highlight.js scores Java close to
 * TypeScript (both have `public`, `class`, `static`); these settle such near ties.
 */
const MARKERS: Partial<Record<string, RegExp>> = {
  java: /^package [\w.]+;|\bSystem\.out\.|\bpublic static void main\(String/m,
  csharp: /^using System[\w.]*;|\bConsole\.Write/m,
  typescript: /^(?:export )?(?:interface|type) \w+|:\s*(?:string|number|boolean)\b/m,
};
const MARKER_BONUS = 5;

/** Below this highlight.js relevance the guess is too weak: Plain text. */
export const DETECT_MIN_RELEVANCE = 5;
/** Shorter text is too ambiguous to guess. */
export const DETECT_MIN_CHARS = 12;
/** Detection reads at most this much (it is sync and runs on the main thread). */
const DETECT_MAX_CHARS = 20_000;

let hljsPromise: Promise<HLJSApi> | null = null;

function getHljs(): Promise<HLJSApi> {
  hljsPromise ??= (async () => {
    const { default: hljs } = await import("highlight.js/lib/core");
    const grammars = await Promise.all(Object.entries(HLJS_LANGS).map(async ([name, l]) => [name, (await l.load()).default] as const));
    for (const [name, grammar] of grammars) hljs.registerLanguage(name, grammar);
    return hljs;
  })();
  hljsPromise.catch(() => {
    hljsPromise = null;
  });
  return hljsPromise;
}

/** Best snippet language for `text`, or "plaintext" when unsure. */
export async function detectLanguage(text: string): Promise<SnippetLanguageId> {
  const sample = text.slice(0, DETECT_MAX_CHARS);
  if (sample.trim().length < DETECT_MIN_CHARS) return "plaintext";
  if (looksLikeMarkdown(sample)) return "markdown";
  const hljs = await getHljs();
  let best: { name: string; score: number } | null = null;
  for (const name of Object.keys(HLJS_LANGS)) {
    // Like highlightAuto: text that is illegal in a grammar can't be that language.
    const { relevance, illegal } = hljs.highlight(sample, { language: name, ignoreIllegals: false });
    if (illegal || relevance < DETECT_MIN_RELEVANCE) continue;
    const score = relevance + (MARKERS[name]?.test(sample) ? MARKER_BONUS : 0);
    if (!best || score > best.score) best = { name, score };
  }
  return best ? HLJS_LANGS[best.name].id : "plaintext";
}

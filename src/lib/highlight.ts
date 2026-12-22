import type { HighlighterCore, ThemedToken } from "shiki/core";
import { LIMITS } from "./limits";
import type { HighlightLang } from "./preview";

/**
 * Lazy Shiki (docs/specs/05-previews.md): `shiki/core` with the JavaScript regex engine,
 * one light theme and only the languages in the spec, each loaded on first use. Returns
 * tokens, which React renders as escaped text, so no HTML string is ever injected.
 */

const LANG_LOADERS: Record<HighlightLang, () => Promise<unknown>> = {
  javascript: () => import("shiki/langs/javascript.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  dockerfile: () => import("shiki/langs/dockerfile.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
};

export const HIGHLIGHT_THEME = "github-light";

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Map<HighlightLang, Promise<void>>();

function getHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, theme] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("shiki/themes/github-light.mjs"),
    ]);
    return createHighlighterCore({ themes: [theme.default], langs: [], engine: createJavaScriptRegexEngine() });
  })();
  highlighterPromise.catch(() => {
    highlighterPromise = null;
  });
  return highlighterPromise;
}

async function ensureLang(h: HighlighterCore, lang: HighlightLang): Promise<void> {
  let p = loadedLangs.get(lang);
  if (!p) {
    p = LANG_LOADERS[lang]().then((mod) => {
      // Each module's default export is the grammar list Shiki expects.
      const grammar = (mod as { default: Parameters<HighlighterCore["loadLanguage"]>[0] }).default;
      return h.loadLanguage(grammar);
    });
    p.catch(() => loadedLangs.delete(lang));
    loadedLangs.set(lang, p);
  }
  await p;
}

export type HighlightToken = Pick<ThemedToken, "content" | "color" | "fontStyle">;

/**
 * Tokens per line, or null when the code is too long to highlight on the main thread
 * (the caller shows it as plain text; D-029).
 */
export async function highlightLines(code: string, lang: HighlightLang): Promise<HighlightToken[][] | null> {
  if (code.length > LIMITS.highlightMaxBytes) return null;
  const h = await getHighlighter();
  await ensureLang(h, lang);
  const { tokens } = h.codeToTokens(code, { lang, theme: HIGHLIGHT_THEME });
  return tokens.map((line) => line.map(({ content, color, fontStyle }) => ({ content, color, fontStyle })));
}

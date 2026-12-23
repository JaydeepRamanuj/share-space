import { LIMITS } from "./limits";

/**
 * Type detection for previews (docs/specs/05-previews.md). Pure and shared by the feed and
 * the tests. Everything here runs on decrypted, untrusted metadata: names and MIME types
 * only pick a viewer, they are never trusted to be what they claim.
 */

export type PreviewKind = "image" | "svg" | "html" | "markdown" | "code" | "text" | "too_big" | "other";

/** Shiki language ids we bundle (spec 05 list). */
export type HighlightLang =
  | "javascript"
  | "typescript"
  | "jsx"
  | "tsx"
  | "json"
  | "css"
  | "scss"
  | "html"
  | "xml"
  | "yaml"
  | "python"
  | "ruby"
  | "go"
  | "rust"
  | "java"
  | "kotlin"
  | "swift"
  | "c"
  | "cpp"
  | "csharp"
  | "php"
  | "shellscript"
  | "sql"
  | "toml"
  | "ini"
  | "dockerfile"
  | "markdown";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif"]);
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

const CODE_EXT: Record<string, HighlightLang> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  jsx: "jsx",
  tsx: "tsx",
  json: "json",
  css: "css",
  scss: "scss",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cs: "csharp",
  php: "php",
  sh: "shellscript",
  sql: "sql",
  toml: "toml",
  ini: "ini",
};

const CODE_MIME: Record<string, HighlightLang> = {
  "application/json": "json",
  "text/javascript": "javascript",
  "application/javascript": "javascript",
  "text/css": "css",
  "application/xml": "xml",
  "text/xml": "xml",
  "application/x-yaml": "yaml",
  "text/yaml": "yaml",
  "text/x-python": "python",
};

const PLAIN_EXT = new Set(["txt", "log", "csv"]);

/** Lower-case extension without the dot, or "" (handles "Dockerfile" as a name). */
export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  if (/^dockerfile$/i.test(base)) return "dockerfile";
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(base);
  return m ? m[1].toLowerCase() : "";
}

export type PreviewInfo = { kind: PreviewKind; lang?: HighlightLang };

const TEXT_KINDS: ReadonlySet<PreviewKind> = new Set(["svg", "html", "markdown", "code", "text"]);

/**
 * Pick a viewer from the decrypted name, MIME type and plaintext size. The extension wins;
 * MIME is only used when the extension says nothing (it is generic for many files).
 */
export function detectPreview(file: { name: string; mime?: string; size: number }): PreviewInfo {
  const info = detectKind(fileExtension(file.name), (file.mime ?? "").toLowerCase().split(";")[0].trim());
  if (TEXT_KINDS.has(info.kind) && file.size > LIMITS.textPreviewCutoffBytes) return { kind: "too_big" };
  return info;
}

function detectKind(ext: string, mime: string): PreviewInfo {
  if (ext) {
    if (IMAGE_EXT.has(ext)) return { kind: "image" };
    if (ext === "svg") return { kind: "svg", lang: "xml" };
    if (ext === "html" || ext === "htm") return { kind: "html", lang: "html" };
    if (ext === "md" || ext === "markdown") return { kind: "markdown", lang: "markdown" };
    if (ext === "dockerfile") return { kind: "code", lang: "dockerfile" };
    if (CODE_EXT[ext]) return { kind: "code", lang: CODE_EXT[ext] };
    if (PLAIN_EXT.has(ext)) return { kind: "text" };
  }
  if (IMAGE_MIME.has(mime)) return { kind: "image" };
  if (mime === "image/svg+xml") return { kind: "svg", lang: "xml" };
  if (mime === "text/html") return { kind: "html", lang: "html" };
  if (mime === "text/markdown") return { kind: "markdown", lang: "markdown" };
  if (CODE_MIME[mime]) return { kind: "code", lang: CODE_MIME[mime] };
  if (mime.startsWith("text/")) return { kind: "text" };
  return { kind: "other" };
}

/** MIME type used for the in-memory blob behind an image preview. Never the sender's claim. */
export function imageBlobType(name: string): string {
  const ext = fileExtension(name);
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "svg") return "image/svg+xml";
  if (IMAGE_EXT.has(ext)) return `image/${ext}`;
  return "application/octet-stream";
}

/** Snippet languages offered in the composer (spec 05), in display order. */
export const SNIPPET_LANGUAGES = [
  { id: "plaintext", label: "Plain text", ext: "txt" },
  { id: "javascript", label: "JavaScript", ext: "js", lang: "javascript" },
  { id: "typescript", label: "TypeScript", ext: "ts", lang: "typescript" },
  { id: "jsx", label: "JSX", ext: "jsx", lang: "jsx" },
  { id: "tsx", label: "TSX", ext: "tsx", lang: "tsx" },
  { id: "json", label: "JSON", ext: "json", lang: "json" },
  { id: "css", label: "CSS", ext: "css", lang: "css" },
  { id: "html", label: "HTML", ext: "html", lang: "html" },
  { id: "python", label: "Python", ext: "py", lang: "python" },
  { id: "markdown", label: "Markdown", ext: "md", lang: "markdown" },
  { id: "bash", label: "Bash", ext: "sh", lang: "shellscript" },
  { id: "sql", label: "SQL", ext: "sql", lang: "sql" },
  { id: "go", label: "Go", ext: "go", lang: "go" },
  { id: "rust", label: "Rust", ext: "rs", lang: "rust" },
  { id: "java", label: "Java", ext: "java", lang: "java" },
  { id: "csharp", label: "C#", ext: "cs", lang: "csharp" },
  { id: "yaml", label: "YAML", ext: "yaml", lang: "yaml" },
  { id: "other", label: "Other", ext: "txt" },
] as const satisfies ReadonlyArray<{ id: string; label: string; ext: string; lang?: HighlightLang }>;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];
export type SnippetLanguageId = SnippetLanguage["id"];

/** Look up a snippet language from untrusted meta; unknown ids read as plain text. */
export function snippetLanguage(id: string | undefined): SnippetLanguage {
  return SNIPPET_LANGUAGES.find((l) => l.id === id) ?? SNIPPET_LANGUAGES[0];
}

export function snippetHighlightLang(lang: SnippetLanguage): HighlightLang | undefined {
  return "lang" in lang ? lang.lang : undefined;
}

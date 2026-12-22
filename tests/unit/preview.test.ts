import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/csp";
import { KB } from "@/lib/limits";
import { detectPreview, fileExtension, imageBlobType, snippetLanguage, SNIPPET_LANGUAGES } from "@/lib/preview";

const d = (name: string, mime = "application/octet-stream", size = 100) => detectPreview({ name, mime, size });

describe("detectPreview", () => {
  it("picks viewers from the extension", () => {
    expect(d("a.PNG").kind).toBe("image");
    expect(d("a.jpeg").kind).toBe("image");
    expect(d("a.avif").kind).toBe("image");
    expect(d("a.svg")).toEqual({ kind: "svg", lang: "xml" });
    expect(d("a.htm")).toEqual({ kind: "html", lang: "html" });
    expect(d("README.md")).toEqual({ kind: "markdown", lang: "markdown" });
    expect(d("x.tsx")).toEqual({ kind: "code", lang: "tsx" });
    expect(d("x.yml")).toEqual({ kind: "code", lang: "yaml" });
    expect(d("x.sh")).toEqual({ kind: "code", lang: "shellscript" });
    expect(d("Dockerfile")).toEqual({ kind: "code", lang: "dockerfile" });
    expect(d("data.csv").kind).toBe("text");
    expect(d("a.pdf", "application/pdf").kind).toBe("other");
  });

  it("extension wins over MIME; MIME only fills in when the extension says nothing", () => {
    // An .html file claiming to be an image is still shown as code.
    expect(d("evil.html", "image/png").kind).toBe("html");
    expect(d("evil.png", "text/html").kind).toBe("image");
    expect(d("noext", "text/html").kind).toBe("html");
    expect(d("noext", "image/svg+xml").kind).toBe("svg");
    expect(d("noext", "text/plain; charset=utf-8").kind).toBe("text");
    expect(d("noext", "application/json")).toEqual({ kind: "code", lang: "json" });
    expect(d("noext").kind).toBe("other");
  });

  it("text over 500 KB is download-only; images are not", () => {
    expect(d("a.txt", "text/plain", 500 * KB).kind).toBe("text");
    expect(d("a.txt", "text/plain", 500 * KB + 1).kind).toBe("too_big");
    expect(d("a.md", "text/markdown", 600 * KB).kind).toBe("too_big");
    expect(d("a.svg", "image/svg+xml", 600 * KB).kind).toBe("too_big");
    expect(d("a.png", "image/png", 9_000 * KB).kind).toBe("image");
  });

  it("fileExtension handles paths and odd names", () => {
    expect(fileExtension("dir/a.TS")).toBe("ts");
    expect(fileExtension(".env")).toBe("env");
    expect(fileExtension("noext")).toBe("");
  });

  it("image blobs never take the sender's MIME claim", () => {
    expect(imageBlobType("a.jpg")).toBe("image/jpeg");
    expect(imageBlobType("a.webp")).toBe("image/webp");
    expect(imageBlobType("a.html")).toBe("application/octet-stream");
  });
});

describe("snippet languages", () => {
  it("has the spec's list in order", () => {
    expect(SNIPPET_LANGUAGES.map((l) => l.label)).toEqual([
      "Plain text",
      "JavaScript",
      "TypeScript",
      "JSX",
      "TSX",
      "JSON",
      "CSS",
      "HTML",
      "Python",
      "Markdown",
      "Bash",
      "SQL",
      "Go",
      "Rust",
      "Java",
      "C#",
      "YAML",
      "Other",
    ]);
  });

  it("unknown ids from (untrusted) meta read as plain text", () => {
    expect(snippetLanguage("typescript").ext).toBe("ts");
    expect(snippetLanguage("<script>").id).toBe("plaintext");
    expect(snippetLanguage(undefined).id).toBe("plaintext");
  });
});

describe("buildCsp", () => {
  it("matches spec 09", () => {
    const csp = buildCsp("abc");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'self'");
  });

  it("allows eval only in development", () => {
    expect(buildCsp("abc", { dev: true })).toContain("'unsafe-eval'");
  });
});

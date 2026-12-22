"use client";

import { ImageOff } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** Any image in shared markdown is replaced by a chip: no requests leave the page. */
function BlockedImage({ src, alt }: { src?: unknown; alt?: string }) {
  const remote = typeof src === "string" && /^(https?:)?\/\//i.test(src);
  return (
    <span
      data-testid="blocked-image"
      className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 align-middle text-xs text-muted-foreground"
      title={alt || undefined}
    >
      <ImageOff className="size-3.5" aria-hidden />
      {remote ? "Remote image blocked" : "Image blocked"}
    </span>
  );
}

const components: Components = {
  img: ({ src, alt }) => <BlockedImage src={src} alt={alt} />,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  ),
};

/**
 * Rendered markdown (docs/specs/05-previews.md): GitHub-flavoured, raw HTML skipped (no
 * rehype-raw), unsafe URLs dropped by react-markdown's default URL filter, images blocked.
 */
export function MarkdownView({ source }: { source: string }) {
  return (
    <div data-testid="markdown-view" className="markdown-body max-h-[28rem] overflow-auto px-5 py-4">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}

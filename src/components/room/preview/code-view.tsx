"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useInView } from "@/hooks/use-in-view";
import { highlightLines, type HighlightToken } from "@/lib/highlight";
import type { HighlightLang } from "@/lib/preview";
import { cn } from "@/lib/utils";

/** Shiki fontStyle bit flags. */
const ITALIC = 1;
const BOLD = 2;
const UNDERLINE = 4;

function splitLines(code: string): string[] {
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  // A trailing newline doesn't make an extra numbered line.
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Code with line numbers (docs/specs/05-previews.md). Starts as plain text and is
 * highlighted once it scrolls into view and Shiki has loaded. Tokens are rendered as
 * React text nodes, so shared code is always escaped.
 */
export function CodeView({
  code,
  lang,
  wrap = false,
  lineNumbers = true,
  className,
}: {
  code: string;
  lang?: HighlightLang;
  wrap?: boolean;
  lineNumbers?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLPreElement>(null);
  const inView = useInView(ref);
  const [result, setResult] = useState<{ code: string; lang?: HighlightLang; tokens: HighlightToken[][] | null } | null>(
    null,
  );
  const plain = useMemo(() => splitLines(code), [code]);

  useEffect(() => {
    if (!inView || !lang) return;
    let cancelled = false;
    highlightLines(code, lang).then(
      (tokens) => !cancelled && setResult({ code, lang, tokens }),
      () => !cancelled && setResult({ code, lang, tokens: null }),
    );
    return () => {
      cancelled = true;
    };
  }, [inView, code, lang]);

  const tokens = result && result.code === code && result.lang === lang ? result.tokens : null;
  // Shiki keeps the trailing empty line; drop it to match the plain view.
  const lines: HighlightToken[][] = tokens
    ? tokens.slice(0, plain.length)
    : plain.map((l) => [{ content: l, color: undefined, fontStyle: 0 }]);

  return (
    <pre
      ref={ref}
      data-testid="code-view"
      data-highlighted={tokens ? "true" : "false"}
      data-lang={lang ?? "plain"}
      className={cn(
        "max-h-[28rem] overflow-auto bg-card py-3 font-mono text-[13px] leading-relaxed text-foreground",
        className,
      )}
    >
      <code className="block min-w-fit">
        {lines.map((line, i) => (
          <span key={i} className="flex px-4">
            {lineNumbers && (
              <span aria-hidden className="mr-4 inline-block w-8 shrink-0 text-right text-zinc-400 select-none">
                {i + 1}
              </span>
            )}
            <span className={cn("min-w-0 flex-1", wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre")}>
              {line.length === 0 || (line.length === 1 && line[0].content === "")
                ? "\u200b"
                : line.map((t, j) => (
                    <span
                      key={j}
                      style={
                        t.color || t.fontStyle
                          ? {
                              color: t.color,
                              fontStyle: (t.fontStyle ?? 0) & ITALIC ? "italic" : undefined,
                              fontWeight: (t.fontStyle ?? 0) & BOLD ? 600 : undefined,
                              textDecoration: (t.fontStyle ?? 0) & UNDERLINE ? "underline" : undefined,
                            }
                          : undefined
                      }
                    >
                      {t.content}
                    </span>
                  ))}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}

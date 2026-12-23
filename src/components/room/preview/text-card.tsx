"use client";

import { Check, Copy, Download, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { HighlightLang } from "@/lib/preview";
import { cn } from "@/lib/utils";
import { CodeView } from "./code-view";
import { MarkdownView } from "./markdown-view";

/** "Copy" text button that shows "Copied" on itself for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={onCopy} className="h-9 rounded-lg px-3">
      {copied ? <Check aria-hidden /> : <Copy aria-hidden className="sm:hidden" />}
      <span className={cn(!copied && "max-sm:sr-only")}>{copied ? "Copied" : label}</span>
    </Button>
  );
}

/** "Download" text button with a busy state; errors become a toast. */
export function DownloadButton({
  onDownload,
  label = "Download",
  ariaLabel,
}: {
  onDownload: () => Promise<void> | void;
  label?: string;
  /** Accessible name when the visible label is not specific enough ("Download notes.md"). */
  ariaLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  async function onClick() {
    if (busy) return;
    setBusy(true);
    try {
      await onDownload();
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't download this file. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={busy}
      aria-label={ariaLabel}
      className="h-9 rounded-lg px-3"
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden className="sm:hidden" />}
      <span className="max-sm:sr-only">{label}</span>
    </Button>
  );
}

export type TextView = "code" | "markdown" | "svg" | "plain";

/**
 * Card for text content (room-desktop.png, "TypeScript snippet"): a header with a language
 * badge, a subtitle and actions, then the viewer. Used by snippets and by text-like files.
 * Nothing here executes the content: HTML and SVG are code, markdown skips raw HTML, and
 * "Show as image" for SVG only uses <img> (scripts don't run there).
 */
export function TextCard({
  badge,
  subtitle,
  text,
  view,
  lang,
  onDownload,
  downloadLabel,
  downloadAriaLabel,
  testId,
}: {
  badge: string;
  subtitle: ReactNode;
  text: string;
  view: TextView;
  lang?: HighlightLang;
  onDownload?: () => Promise<void> | void;
  downloadLabel?: string;
  downloadAriaLabel?: string;
  testId?: string;
}) {
  const [mode, setMode] = useState<"main" | "alt">("main");
  const [wrap, setWrap] = useState(true);

  return (
    <div className="w-full min-w-0 overflow-hidden rounded-2xl border bg-card" data-testid={testId ?? "text-card"} data-view={view}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 sm:px-5">
        <span className="rounded-md bg-info-bg px-2 py-0.5 text-sm font-medium text-info" data-testid="text-card-badge">
          {badge}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{subtitle}</span>
        <div className="flex items-center gap-2">
          {(view === "markdown" || view === "svg") && (
            <ToggleGroup
              type="single"
              size="sm"
              value={mode}
              onValueChange={(v) => v && setMode(v as "main" | "alt")}
              aria-label={view === "markdown" ? "Markdown view" : "SVG view"}
              spacing={0}
              className="rounded-lg border"
            >
              <ToggleGroupItem value="main" className="h-8 px-2.5">
                {view === "markdown" ? "Rendered" : "Code"}
              </ToggleGroupItem>
              <ToggleGroupItem value="alt" className="h-8 px-2.5">
                {view === "markdown" ? "Raw" : "Image"}
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          {view === "plain" && (
            <Toggle
              variant="outline"
              size="sm"
              pressed={wrap}
              onPressedChange={setWrap}
              aria-label="Wrap long lines"
              className="h-9 rounded-lg px-3"
            >
              Wrap
            </Toggle>
          )}
          <CopyButton text={text} />
          {onDownload && <DownloadButton onDownload={onDownload} label={downloadLabel} ariaLabel={downloadAriaLabel} />}
        </div>
      </div>
      {view === "markdown" && mode === "main" ? (
        <MarkdownView source={text} />
      ) : view === "svg" && mode === "alt" ? (
        <SvgImage source={text} />
      ) : view === "plain" ? (
        <CodeView code={text} wrap={wrap} lineNumbers={false} />
      ) : (
        <CodeView code={text} lang={lang} />
      )}
    </div>
  );
}

/** SVG drawn through <img> from a blob: URL, never inlined, so its scripts can't run. */
function SvgImage({ source }: { source: string }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([source], { type: "image/svg+xml" })), [source]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="flex justify-center bg-muted/40 p-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL of decrypted content */}
      <img src={url} alt="SVG preview" className="max-h-[480px] max-w-full" data-testid="svg-image" />
    </div>
  );
}

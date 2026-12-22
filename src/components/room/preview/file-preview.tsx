"use client";

import { AlertCircle, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useInView } from "@/hooks/use-in-view";
import { formatBytes } from "@/lib/format";
import { imageBlobType, type HighlightLang, type PreviewInfo } from "@/lib/preview";
import { DownloadButton, TextCard, type TextView } from "./text-card";

type Load = () => Promise<Uint8Array<ArrayBuffer>>;

const LANG_LABELS: Partial<Record<HighlightLang, string>> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  jsx: "JSX",
  tsx: "TSX",
  json: "JSON",
  css: "CSS",
  scss: "SCSS",
  xml: "XML",
  yaml: "YAML",
  python: "Python",
  ruby: "Ruby",
  go: "Go",
  rust: "Rust",
  java: "Java",
  kotlin: "Kotlin",
  swift: "Swift",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  php: "PHP",
  shellscript: "Shell",
  sql: "SQL",
  toml: "TOML",
  ini: "INI",
  dockerfile: "Dockerfile",
};

function badgeFor(info: PreviewInfo): string {
  if (info.kind === "svg") return "SVG";
  if (info.kind === "html") return "HTML";
  if (info.kind === "markdown") return "Markdown";
  if (info.kind === "text") return "Text";
  return (info.lang && LANG_LABELS[info.lang]) ?? "Code";
}

function viewFor(info: PreviewInfo): TextView {
  if (info.kind === "markdown") return "markdown";
  if (info.kind === "svg") return "svg";
  if (info.kind === "text") return "plain";
  return "code";
}

/** Load decrypted bytes once the element is near the viewport. */
function useLazyBytes(load: Load) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const [state, setState] = useState<
    { status: "idle" | "loading" } | { status: "ready"; bytes: Uint8Array<ArrayBuffer> } | { status: "error" }
  >({ status: "idle" });
  const [attempt, setAttempt] = useState(0);
  // Parents pass a new closure on every render; only the latest one matters.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state before an async fetch
    setState({ status: "loading" });
    loadRef.current().then(
      (bytes) => !cancelled && setState({ status: "ready", bytes }),
      () => !cancelled && setState({ status: "error" }),
    );
    return () => {
      cancelled = true;
    };
  }, [inView, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ref, state, retry };
}

function PreviewError({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" role="alert">
      <span className="inline-flex items-center gap-1.5 text-destructive">
        <AlertCircle className="size-4" aria-hidden />
        Couldn&apos;t load the preview of {name}.
      </span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        <RotateCcw aria-hidden />
        Retry
      </Button>
    </div>
  );
}

/** Text-like file (code, markdown, HTML, SVG, plain text) shown in a TextCard. */
export function TextFilePreview({
  name,
  size,
  info,
  load,
  onDownload,
}: {
  name: string;
  size: number;
  info: PreviewInfo;
  load: Load;
  onDownload: () => Promise<void>;
}) {
  const { ref, state, retry } = useLazyBytes(load);
  const subtitle = (
    <>
      <span data-testid="file-name" title={name}>
        {name}
      </span>{" "}
      · {formatBytes(size)}
    </>
  );

  if (state.status === "ready") {
    const text = new TextDecoder("utf-8").decode(state.bytes);
    return (
      <TextCard
        testId="file-text-card"
        badge={badgeFor(info)}
        subtitle={subtitle}
        text={text}
        view={viewFor(info)}
        lang={info.lang}
        onDownload={onDownload}
        downloadAriaLabel={`Download ${name}`}
      />
    );
  }

  return (
    <div ref={ref} className="w-full min-w-0 overflow-hidden rounded-2xl border bg-card" data-testid="file-text-card" data-view="loading">
      <div className="flex items-center gap-2 border-b px-4 py-2.5 sm:px-5">
        <span className="rounded-md bg-info-bg px-2 py-0.5 text-sm font-medium text-info">{badgeFor(info)}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{subtitle}</span>
        <DownloadButton onDownload={onDownload} ariaLabel={`Download ${name}`} />
      </div>
      {state.status === "error" ? (
        <PreviewError name={name} onRetry={retry} />
      ) : (
        <div className="flex flex-col gap-2 px-5 py-4" aria-busy="true" aria-label={`Loading preview of ${name}`}>
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      )}
    </div>
  );
}

/** Image card (room-desktop.png, "whiteboard.jpg"): picture, then name, size and Download. */
export function ImagePreview({
  name,
  size,
  load,
  onDownload,
}: {
  name: string;
  size: number;
  load: Load;
  onDownload: () => Promise<void>;
}) {
  const { ref, state, retry } = useLazyBytes(load);
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const bytes = state.status === "ready" ? state.bytes : null;

  // One blob: URL per decrypted image, revoked on unmount (spec 05).
  useEffect(() => {
    if (!bytes) return;
    const u = URL.createObjectURL(new Blob([bytes], { type: imageBlobType(name) }));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- object URL lives with the component
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bytes, name]);

  return (
    <div ref={ref} className="w-full max-w-sm overflow-hidden rounded-2xl border bg-card" data-testid="image-card">
      {state.status === "error" ? (
        <PreviewError name={name} onRetry={retry} />
      ) : url && !broken ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type="button"
              className="block w-full cursor-zoom-in bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label={`Open ${name} full size`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL of decrypted content */}
              <img
                src={url}
                alt={name}
                onError={() => setBroken(true)}
                className="mx-auto max-h-[480px] w-full object-contain"
                data-testid="image-preview"
              />
            </button>
          </DialogTrigger>
          <DialogContent className="max-h-[95dvh] w-auto max-w-[95vw] p-2 sm:max-w-[95vw]">
            <DialogTitle className="sr-only">{name}</DialogTitle>
            <DialogDescription className="sr-only">Full-size image</DialogDescription>
            {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL of decrypted content */}
            <img src={url} alt={name} className="max-h-[90dvh] max-w-full object-contain" data-testid="image-full" />
          </DialogContent>
        </Dialog>
      ) : broken ? (
        <p className="px-4 py-6 text-center text-sm text-caption">This image can&apos;t be shown. Download it instead.</p>
      ) : (
        <Skeleton className="h-48 w-full rounded-none" aria-label={`Loading ${name}`} />
      )}
      <div className="flex items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={name} data-testid="file-name">
            {name}
          </p>
          <p className="text-sm text-caption">{formatBytes(size)}</p>
        </div>
        <DownloadButton onDownload={onDownload} ariaLabel={`Download ${name}`} />
      </div>
    </div>
  );
}

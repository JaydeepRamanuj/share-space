"use client";

import { AlertCircle, Check, Copy, Download, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { UploadStage } from "@/hooks/use-file-uploads";
import { saveBytes } from "@/lib/file-download";
import { fileBadge, formatBytes, formatRelativeTime, initials } from "@/lib/format";
import { detectPreview, snippetHighlightLang, snippetLanguage, type PreviewKind } from "@/lib/preview";
import { cn } from "@/lib/utils";
import { ImagePreview, TextFilePreview } from "./preview/file-preview";
import { TextCard } from "./preview/text-card";

/** Avatar colours for other people, picked from the nickname so everyone sees the same one. */
const AVATAR_COLORS = [
  "bg-amber-100 text-amber-800",
  "bg-pink-100 text-pink-800",
  "bg-sky-100 text-sky-800",
  "bg-violet-100 text-violet-800",
  "bg-lime-100 text-lime-800",
  "bg-orange-100 text-orange-800",
];

function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name, mine }: { name: string; mine: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold sm:size-11",
        mine ? "bg-brand-bg text-brand" : avatarColor(name),
      )}
    >
      {initials(mine ? "You" : name)}
    </span>
  );
}

function CopyTextButton({ text }: { text: string }) {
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
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={onCopy}
      aria-label={copied ? "Copied" : "Copy message"}
      className="size-9 shrink-0 rounded-lg"
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
  );
}

export type FeedFile = { name: string; size: number; mime: string };

export type FeedEntry = {
  id: string;
  nickname: string;
  mine: boolean;
  /** Client-clock ms. */
  createdAt: number;
  status: "sent" | "sending" | "failed";
  error?: string;
} & (
  | {
      kind: "text";
      /** null when the item could not be read. */
      text: string | null;
      /** Set for code snippets: the language id from the encrypted meta (untrusted). */
      snippet?: string;
    }
  | {
      kind: "file";
      /** null when the item could not be read. */
      file: FeedFile | null;
      /** Set while this tab is still uploading it. */
      upload?: { stage: UploadStage; progress: number; canRetry: boolean };
    }
);

const BADGE_COLORS: Record<string, string> = {
  PDF: "bg-red-50 text-red-700",
  JPG: "bg-sky-50 text-sky-700",
  JPEG: "bg-sky-50 text-sky-700",
  PNG: "bg-sky-50 text-sky-700",
  GIF: "bg-sky-50 text-sky-700",
  WEBP: "bg-sky-50 text-sky-700",
  ZIP: "bg-amber-50 text-amber-800",
};

function stageLabel(stage: UploadStage, progress: number): string {
  if (stage === "encrypting") return "Encrypting…";
  if (stage === "uploading") return `Uploading ${Math.round(progress * 100)}%`;
  if (stage === "verifying") return "Verifying…";
  return "Upload failed";
}

/** File card (room-desktop.png, "team-slides.pdf"): extension tile, name, size, download. */
function FileCard({
  entry,
  onDownload,
  note,
}: {
  entry: Extract<FeedEntry, { kind: "file" }>;
  onDownload?: () => Promise<void>;
  /** "download only" / "too large to preview" after the size. */
  note?: string;
}) {
  const [busy, setBusy] = useState(false);
  const file = entry.file;
  if (!file) {
    return (
      <div className="w-full max-w-md rounded-2xl border bg-card px-5 py-4">
        <p className="text-sm text-caption italic">This file couldn&apos;t be read.</p>
      </div>
    );
  }
  const badge = fileBadge(file.name);
  const upload = entry.upload;

  async function onClick() {
    if (!onDownload || busy) return;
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
    <div
      className={cn(
        "flex w-full max-w-md flex-col gap-3 rounded-2xl border bg-card p-3 sm:p-4",
        entry.status === "failed" && "border-destructive-border",
      )}
    >
      <div className="flex items-center gap-3 sm:gap-4">
        <span
          aria-hidden
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-xl text-xs font-bold sm:size-14 sm:text-sm",
            BADGE_COLORS[badge] ?? "bg-muted text-muted-foreground",
          )}
        >
          {badge}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-foreground" data-testid="file-name" title={file.name}>
            {file.name}
          </p>
          <p className="text-sm text-caption">
            {formatBytes(file.size)}
            {upload && entry.status !== "failed" && <> · {stageLabel(upload.stage, upload.progress)}</>}
            {!upload && note && <span data-testid="file-note"> · {note}</span>}
          </p>
        </div>
        {entry.status === "sent" && onDownload && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onClick}
            disabled={busy}
            aria-label={`Download ${file.name}`}
            className="size-10 shrink-0 rounded-lg"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
          </Button>
        )}
      </div>
      {upload && entry.status === "sending" && (
        <Progress
          value={upload.stage === "uploading" ? upload.progress * 100 : upload.stage === "verifying" ? 100 : 0}
          aria-label={`Uploading ${file.name}`}
          className="h-1.5 [&>[data-slot=progress-indicator]]:bg-brand"
        />
      )}
    </div>
  );
}

const NOTES: Partial<Record<PreviewKind, string>> = {
  other: "download only",
  too_big: "too large to preview",
};

/** A stored file: a preview when the type allows one (spec 05), else the plain file card. */
function FileItem({
  entry,
  onDownload,
  onLoadFile,
}: {
  entry: Extract<FeedEntry, { kind: "file" }>;
  onDownload?: () => Promise<void>;
  onLoadFile?: () => Promise<Uint8Array<ArrayBuffer>>;
}) {
  const file = entry.file;
  const info = file ? detectPreview(file) : null;
  let body: ReactNode;
  if (!file || !info || entry.upload || entry.status !== "sent" || !onLoadFile || !onDownload) {
    body = <FileCard entry={entry} onDownload={onDownload} />;
  } else if (info.kind === "image") {
    body = <ImagePreview name={file.name} size={file.size} load={onLoadFile} onDownload={onDownload} />;
  } else if (info.kind === "too_big" || info.kind === "other") {
    body = <FileCard entry={entry} onDownload={onDownload} note={NOTES[info.kind]} />;
  } else {
    body = <TextFilePreview name={file.name} size={file.size} info={info} load={onLoadFile} onDownload={onDownload} />;
  }
  return (
    <div className="min-w-0" data-testid="file-card" data-preview={info?.kind ?? "unreadable"}>
      {body}
    </div>
  );
}

/** Code snippet card (room-desktop.png): language badge, "snippet", Copy and Download. */
function SnippetCard({ text, languageId }: { text: string; languageId: string }) {
  const lang = snippetLanguage(languageId);
  const hl = snippetHighlightLang(lang);
  return (
    <TextCard
      testId="snippet-card"
      badge={lang.label}
      subtitle="snippet"
      text={text}
      view={lang.id === "markdown" ? "markdown" : hl ? "code" : "plain"}
      lang={hl}
      onDownload={() => saveBytes(text, `snippet.${lang.ext}`)}
      downloadAriaLabel="Download snippet"
    />
  );
}

export function FeedItem({
  entry,
  now,
  compact,
  onRetry,
  onDiscard,
  onDownload,
  onLoadFile,
}: {
  entry: FeedEntry;
  now: number;
  compact: boolean;
  onRetry?: () => void;
  onDiscard?: () => void;
  onDownload?: () => Promise<void>;
  onLoadFile?: () => Promise<Uint8Array<ArrayBuffer>>;
}) {
  const name = entry.mine ? "You" : entry.nickname;
  const time = entry.status === "sent" ? formatRelativeTime(entry.createdAt, now, compact ? "short" : "long") : null;

  return (
    <article
      className="flex gap-3 sm:gap-4"
      data-testid="feed-item"
      data-status={entry.status}
      aria-label={`${name}${time ? `, ${time}` : ""}`}
    >
      <Avatar name={entry.nickname} mine={entry.mine} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="truncate font-semibold text-foreground sm:text-base">{name}</span>
          {time && <span className="shrink-0 text-caption">{time}</span>}
          {entry.status === "sending" && entry.kind === "text" && (
            <span className="inline-flex shrink-0 items-center gap-1 text-caption">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              Sending…
            </span>
          )}
        </p>
        {entry.kind === "file" ? (
          <FileItem entry={entry} onDownload={onDownload} onLoadFile={onLoadFile} />
        ) : entry.snippet !== undefined && entry.text !== null ? (
          <div className={cn("min-w-0", entry.status === "sending" && "opacity-70")}>
            <SnippetCard text={entry.text} languageId={entry.snippet} />
          </div>
        ) : (
        <div
          className={cn(
            "flex items-start gap-3 rounded-2xl border bg-card px-4 py-3 sm:px-5 sm:py-4",
            entry.status === "sending" && "opacity-70",
            entry.status === "failed" && "border-destructive-border",
          )}
        >
          {entry.text === null ? (
            <p className="flex-1 text-sm text-caption italic">This message couldn&apos;t be read.</p>
          ) : (
            <p
              className="min-w-0 flex-1 break-words whitespace-pre-wrap text-foreground"
              data-testid="feed-item-text"
            >
              {entry.text}
            </p>
          )}
          {entry.text !== null && entry.status === "sent" && <CopyTextButton text={entry.text} />}
        </div>
        )}
        {entry.status === "failed" && (
          <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
            <span className="inline-flex items-center gap-1.5 text-destructive">
              <AlertCircle className="size-4" aria-hidden />
              {entry.error ?? "Couldn't send."}
            </span>
            {onRetry && (
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RotateCcw aria-hidden />
                Retry
              </Button>
            )}
            {onDiscard && (
              <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>
                <X aria-hidden />
                Discard
              </Button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

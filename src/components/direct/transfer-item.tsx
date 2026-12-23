"use client";

import { Check, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { Transfer } from "@/lib/direct/transfer-session";
import { saveBytes } from "@/lib/file-download";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

const PREVIEWABLE = /^image\/(png|jpeg|gif|webp|avif)$/;

export function TransferItem({
  transfer: t,
  peerLabel,
  onCancel,
}: {
  transfer: Transfer;
  peerLabel: "phone" | "computer";
  onCancel?: (id: string) => void;
}) {
  const active = t.status === "sending" || t.status === "receiving";
  const pct = t.size > 0 ? Math.floor((t.bytes / t.size) * 100) : 100;
  const title = t.kind === "text" ? `Text: ${(t.text ?? "").replace(/\s+/g, " ").trim()}` : t.name;
  const from = t.direction === "in" ? `Received from ${peerLabel}` : `Sent to ${peerLabel}`;

  return (
    <li
      data-testid="transfer"
      data-direction={t.direction}
      data-status={t.status}
      className="rounded-xl border bg-card p-4"
    >
      <div className="flex items-center gap-3">
        {t.status === "done" && t.kind === "file" && (
          <Check className="size-5 shrink-0 text-brand" aria-label="Done" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p
              className={cn("font-medium", t.kind === "text" ? "line-clamp-3 break-words" : "truncate")}
              title={t.kind === "file" ? t.name : undefined}
            >
              {title}
            </p>
            {active && (
              <span className="shrink-0 text-sm text-caption">
                {t.status === "sending" ? "Sending" : "Receiving"} · {pct}%
              </span>
            )}
          </div>
          <p className={cn("truncate text-sm", t.status === "failed" ? "text-destructive" : "text-caption")}>
            {subtitle(t, from)}
          </p>
        </div>
        {t.status === "done" && t.direction === "in" && t.kind === "file" && t.blob && (
          <Button
            variant="outline"
            className="h-10 shrink-0 px-4"
            onClick={() => saveBytes(t.blob as Blob, t.name)}
            aria-label={`Save ${t.name}`}
          >
            Save
          </Button>
        )}
        {t.status === "done" && t.kind === "text" && t.text !== undefined && <CopyButton text={t.text} />}
        {t.direction === "out" && (t.status === "queued" || t.status === "sending") && onCancel && (
          <Button
            variant="ghost"
            size="icon"
            className="size-10 shrink-0"
            aria-label={`Cancel ${t.kind === "file" ? t.name : "text"}`}
            onClick={() => onCancel(t.id)}
          >
            <X aria-hidden />
          </Button>
        )}
      </div>
      {active && (
        <Progress
          value={pct}
          aria-label={`${t.status === "sending" ? "Sending" : "Receiving"} ${t.name}`}
          className="mt-3 h-1.5 [&>[data-slot=progress-indicator]]:bg-brand"
        />
      )}
      {showPreview(t) && t.blob && <ImagePreview blob={t.blob} name={t.name} />}
    </li>
  );
}

/**
 * Received images preview once verified. The sender previews its own image from the start
 * (spec 12 §10.4), unless the send was cancelled. Same image types on both sides (D-035).
 */
function showPreview(t: Transfer): boolean {
  if (t.kind !== "file" || !t.blob || !PREVIEWABLE.test(t.blob.type)) return false;
  return t.direction === "in" ? t.status === "done" : t.status !== "cancelled";
}

function subtitle(t: Transfer, from: string): string {
  switch (t.status) {
    case "queued":
      return "Waiting to send…";
    case "sending":
    case "receiving":
      return `${formatMB1(t.bytes)} of ${formatMB1(t.size)}`;
    case "done":
      return t.kind === "text" ? from : `${from} · ${formatBytes(t.size)}`;
    case "failed":
      return `Failed: ${t.error ?? "something went wrong"}`;
    case "cancelled":
      return "Cancelled";
  }
}

function formatMB1(bytes: number): string {
  return bytes < 1024 * 1024 ? formatBytes(bytes) : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <Button
      variant="outline"
      className="h-10 shrink-0 px-4"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          toast.error("Couldn't copy. Select the text and copy it yourself.");
        }
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function ImagePreview({ blob, name }: { blob: Blob; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- object URL lives with the component
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  if (!url) return null;
  // eslint-disable-next-line @next/next/no-img-element -- local blob: URL, nothing to optimise
  return <img src={url} alt={name} className="mt-3 max-h-64 w-full rounded-lg bg-muted object-contain" />;
}

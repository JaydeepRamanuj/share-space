"use client";

import { AlertCircle, Check, Copy, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatRelativeTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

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

export type FeedEntry = {
  id: string;
  nickname: string;
  mine: boolean;
  /** Client-clock ms. */
  createdAt: number;
  /** null when the item could not be read. */
  text: string | null;
  status: "sent" | "sending" | "failed";
  error?: string;
};

export function FeedItem({
  entry,
  now,
  compact,
  onRetry,
  onDiscard,
}: {
  entry: FeedEntry;
  now: number;
  compact: boolean;
  onRetry?: () => void;
  onDiscard?: () => void;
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
          {entry.status === "sending" && (
            <span className="inline-flex shrink-0 items-center gap-1 text-caption">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              Sending…
            </span>
          )}
        </p>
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

"use client";

import { MessageSquareDashed, WifiOff } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { LIMITS } from "@/lib/limits";
import { FeedItem, type FeedEntry } from "./feed-item";

/** Distance from the bottom (px) that still counts as "at the bottom". */
const BOTTOM_SLACK = 120;

function isAtBottom() {
  const doc = document.documentElement;
  return window.innerHeight + window.scrollY >= doc.scrollHeight - BOTTOM_SLACK;
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function Feed({
  entries,
  loaded,
  offline,
  compact,
  nickname,
  onRetry,
  onDiscard,
  onDownload,
  onLoadFile,
}: {
  entries: FeedEntry[];
  loaded: boolean;
  offline: boolean;
  compact: boolean;
  nickname: string;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  onDownload: (entry: FeedEntry) => Promise<void>;
  onLoadFile: (entry: FeedEntry) => Promise<Uint8Array<ArrayBuffer>>;
}) {
  const now = useNow(15_000);
  const atBottomRef = useRef(true);
  const lastCountRef = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      atBottomRef.current = isAtBottom();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Follow new items only if the reader is already at the bottom (or just sent one).
  useLayoutEffect(() => {
    const grew = entries.length > lastCountRef.current;
    lastCountRef.current = entries.length;
    if (!grew) return;
    const last = entries[entries.length - 1];
    if (atBottomRef.current || (last?.mine && last.status === "sending")) {
      window.scrollTo({ top: document.documentElement.scrollHeight });
      atBottomRef.current = true;
    }
  }, [entries]);

  return (
    <div className="flex flex-1 flex-col gap-4">
      {offline && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-warning/20 bg-warning-bg px-4 py-3 text-sm text-warning"
          data-testid="feed-offline"
        >
          <WifiOff className="size-4 shrink-0" aria-hidden />
          You seem to be offline. Trying again every {LIMITS.feedPollOfflineMs / 1000} seconds.
        </div>
      )}

      {!loaded && entries.length === 0 ? (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading messages">
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="size-11 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-14 w-full rounded-2xl" />
              </div>
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-card/50 px-6 py-16 text-center"
          data-testid="feed-empty"
        >
          <MessageSquareDashed className="size-8 text-caption" aria-hidden />
          <p className="font-medium">Nothing here yet. Post the first message.</p>
          {nickname && <p className="text-sm text-caption">You&apos;re in as {nickname}.</p>}
        </div>
      ) : null}

      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Messages"
        className="flex flex-col gap-6"
        data-testid="feed"
      >
        {entries.map((e) => (
          <FeedItem
            key={e.id}
            entry={e}
            now={now}
            compact={compact}
            onRetry={
              e.status === "failed" && !(e.kind === "file" && e.upload && !e.upload.canRetry)
                ? () => onRetry(e.id)
                : undefined
            }
            onDiscard={e.status === "failed" ? () => onDiscard(e.id) : undefined}
            onDownload={e.kind === "file" && e.status === "sent" && e.file ? () => onDownload(e) : undefined}
            onLoadFile={e.kind === "file" && e.status === "sent" && e.file ? () => onLoadFile(e) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

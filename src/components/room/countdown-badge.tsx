import { Clock } from "lucide-react";
import { EXPIRY_WARNING_MS } from "@/lib/limits";
import { formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";

export function CountdownBadge({ remainingMs, className }: { remainingMs: number; className?: string }) {
  const warn = remainingMs < EXPIRY_WARNING_MS;
  return (
    <span
      role="timer"
      aria-label={`Room time left: ${formatRemaining(remainingMs)}`}
      data-testid="room-countdown"
      data-warning={warn || undefined}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-lg px-3 font-mono text-sm tabular-nums",
        warn ? "bg-warning-bg text-warning" : "bg-muted text-foreground",
        className,
      )}
    >
      <Clock className="size-4" aria-hidden />
      <span>{formatRemaining(remainingMs)}</span>
      <span className="hidden sm:inline">left</span>
    </span>
  );
}

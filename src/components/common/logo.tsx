import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-5">
        <rect x="4" y="4" width="8" height="8" rx="2" />
        <rect x="10" y="10" width="10" height="10" rx="2.5" />
      </svg>
    </span>
  );
}

export function Logo({ className, wordmarkClassName }: { className?: string; wordmarkClassName?: string }) {
  return (
    <Link
      href="/"
      aria-label="share-space home"
      className={cn("inline-flex shrink-0 items-center gap-2.5 rounded-lg font-semibold tracking-tight whitespace-nowrap", className)}
    >
      <LogoMark />
      <span aria-hidden className={cn("text-lg", wordmarkClassName)}>
        share-space
      </span>
    </Link>
  );
}

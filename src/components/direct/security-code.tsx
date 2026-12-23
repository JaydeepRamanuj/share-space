import { cn } from "@/lib/utils";

/** The 8-character code both devices compare, e.g. 7KQ4-M2XP. */
export function SecurityCode({ code, className }: { code: string; className?: string }) {
  return (
    <p
      data-testid="security-code"
      aria-label={`Security code ${code.split("").join(" ")}`}
      className={cn("font-mono text-4xl font-bold tracking-[0.12em] sm:text-5xl", className)}
    >
      {code}
    </p>
  );
}

export function StatusDot({ tone = "warning" }: { tone?: "warning" | "brand" }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full", tone === "warning" ? "bg-amber-500" : "bg-brand")}
    />
  );
}

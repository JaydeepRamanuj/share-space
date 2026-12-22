import { ArrowDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small HTML/CSS flow diagrams for /how-it-works (spec 08): nodes joined by wires.
 * A row from `sm` up; on phones it stacks vertically and the wires point down.
 * The diagram itself is aria-hidden; the caller supplies a text equivalent.
 */

export function Flow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("flex flex-col items-center gap-1 sm:flex-row sm:items-start", className)}
    >
      {children}
    </div>
  );
}

type Tone = "neutral" | "brand" | "pink" | "amber" | "white" | "white-amber";

const TONES: Record<Tone, string> = {
  neutral: "bg-muted text-zinc-700",
  brand: "bg-brand-bg text-brand",
  pink: "bg-pink-100 text-pink-800",
  amber: "bg-amber-100 text-warning",
  white: "bg-card text-zinc-700",
  "white-amber": "bg-card text-warning",
};

export function FlowNode({
  icon: Icon,
  label,
  value,
  tone = "neutral",
  size = "md",
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  tone?: Tone;
  size?: "md" | "sm";
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center gap-2 text-center text-[13px] text-zinc-700",
        size === "md" ? "w-32" : "w-20",
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded-[14px]",
          size === "md" ? "size-14" : "size-11",
          TONES[tone],
        )}
      >
        <Icon className={size === "md" ? "size-6" : "size-5"} />
      </div>
      <span className={cn(size === "md" && "font-semibold text-foreground")}>{label}</span>
      {value && <span className="rounded-[5px] bg-muted px-1.5 py-0.5 font-mono text-xs">{value}</span>}
    </div>
  );
}

type WireStyle = "solid" | "thick" | "dashed" | "amber";

export function FlowWire({
  label,
  sublabel,
  variant = "solid",
  labelTone = "muted",
  className,
}: {
  label?: string;
  sublabel?: string;
  variant?: WireStyle;
  labelTone?: "muted" | "brand";
  /** From `sm` up: top padding that lines the wire up with the middle of the icons. */
  className?: string;
}) {
  const line = {
    solid: "bg-brand sm:h-0.5 w-0.5",
    thick: "bg-brand rounded-sm sm:h-[3px] w-[3px]",
    dashed: "w-0 border-zinc-400 border-l-2 border-dashed sm:h-0 sm:border-l-0 sm:border-t-2",
    amber: "bg-amber-600 rounded-sm sm:h-[3px] w-[3px]",
  }[variant];
  return (
    <div
      className={cn(
        "flex min-w-10 flex-1 flex-row items-center justify-center gap-3 py-1 text-xs text-muted-foreground sm:flex-col sm:gap-1.5 sm:py-0 sm:text-center",
        labelTone === "brand" && "font-medium text-teal-800",
        className,
      )}
    >
      <div className="flex flex-col items-center sm:order-2 sm:w-full">
        <div className={cn("h-6 sm:w-full", line)} />
        <ArrowDown className="-mt-1 size-4 text-zinc-400 sm:hidden" />
      </div>
      {(label || sublabel) && (
        <div className="flex flex-col gap-1 sm:contents">
          {label && <span className={variant === "dashed" ? "sm:order-3" : "sm:order-1"}>{label}</span>}
          {sublabel && <span className="font-mono text-[11px] sm:order-3">{sublabel}</span>}
        </div>
      )}
    </div>
  );
}

import { ArrowDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small HTML/CSS flow diagrams for /how-it-works (spec 08): nodes joined by wires.
 * A row from `sm` up. On phones it stacks vertically and each wire is a small centred arrow
 * with its label underneath (spec 12 §10.5).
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
    solid: "h-0.5 bg-brand",
    thick: "h-[3px] rounded-sm bg-brand",
    dashed: "h-0 border-t-2 border-dashed border-zinc-400",
    amber: "h-[3px] rounded-sm bg-amber-600",
  }[variant];
  const arrowTone = { solid: "text-brand", thick: "text-brand", dashed: "text-zinc-400", amber: "text-amber-600" }[
    variant
  ];
  return (
    <>
      {/* Phones: a small arrow centred between the cards, label below it. */}
      <div
        className={cn(
          "flex flex-col items-center gap-0.5 pt-1 pb-2 text-center text-xs text-muted-foreground sm:hidden",
          labelTone === "brand" && "font-medium text-teal-800",
        )}
      >
        <ArrowDown className={cn("size-5", arrowTone)} strokeWidth={variant === "thick" || variant === "amber" ? 2.5 : 2} />
        {label && <span>{label}</span>}
        {sublabel && <span className="font-mono text-[11px]">{sublabel}</span>}
      </div>
      {/* From sm: a horizontal wire with the label above and the sublabel below. */}
      <div
        className={cn(
          "hidden min-w-10 flex-1 flex-col items-center justify-center gap-1.5 text-center text-xs text-muted-foreground sm:flex",
          labelTone === "brand" && "font-medium text-teal-800",
          className,
        )}
      >
        <div className={cn("order-2 w-full", line)} />
        {label && <span className={variant === "dashed" ? "order-3" : "order-1"}>{label}</span>}
        {sublabel && <span className="order-3 font-mono text-[11px]">{sublabel}</span>}
      </div>
    </>
  );
}

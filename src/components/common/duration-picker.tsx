"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DURATION, isAllowedDuration, type DurationBounds } from "@/lib/limits";

const PRESET_LABELS: Record<number, string> = { 10: "10 min", 30: "30 min", 60: "1 hour" };

const ITEM_CLASS =
  "h-11 rounded-lg! text-base text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm";

/** What the picker holds: a preset in minutes as a string, or "custom" with its typed value. */
export type DurationChoice = { choice: string; custom: string };

export const defaultDurationChoice = (): DurationChoice => ({
  choice: String(DURATION.defaultMinutes),
  custom: "15",
});

/** Minutes picked, and whether they are allowed for `bounds`. */
export function durationMinutes(value: DurationChoice, bounds: DurationBounds) {
  const minutes = value.choice === "custom" ? Number(value.custom) : Number(value.choice);
  return { minutes, valid: isAllowedDuration(minutes, bounds) };
}

/**
 * Room duration presets plus a custom value (the create card and the owner's "Extend time"
 * dialog, docs/specs/12-v2-improvements.md Phase 13).
 */
export function DurationPicker({
  label,
  value,
  onChange,
  bounds,
}: {
  label: string;
  value: DurationChoice;
  onChange: (value: DurationChoice) => void;
  bounds: DurationBounds;
}) {
  const labelId = useId();
  const customId = useId();
  const customInvalid = value.choice === "custom" && !durationMinutes(value, bounds).valid;

  return (
    <div className="space-y-3">
      <Label id={labelId} className="text-sm font-medium">
        {label}
      </Label>
      <ToggleGroup
        type="single"
        aria-labelledby={labelId}
        value={value.choice}
        onValueChange={(v) => v && onChange({ ...value, choice: v })}
        spacing={0}
        className="grid w-full grid-cols-4 gap-1 rounded-xl bg-muted p-1"
      >
        {DURATION.presets.map((p) => (
          <ToggleGroupItem key={p} value={String(p)} disabled={p > bounds.max} className={ITEM_CLASS}>
            {PRESET_LABELS[p]}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="custom" className={ITEM_CLASS}>
          Custom
        </ToggleGroupItem>
      </ToggleGroup>

      {value.choice === "custom" && (
        <div className="flex flex-wrap items-center gap-3">
          <Label htmlFor={customId} className="shrink-0 text-sm text-muted-foreground">
            Minutes
          </Label>
          <Input
            id={customId}
            type="number"
            inputMode="numeric"
            min={bounds.min}
            max={bounds.max}
            step={1}
            value={value.custom}
            onChange={(e) => onChange({ ...value, custom: e.target.value })}
            aria-invalid={customInvalid || undefined}
            aria-describedby={`${customId}-hint`}
            className="h-11 w-28 bg-card text-base"
          />
          <span id={`${customId}-hint`} className={customInvalid ? "text-sm text-destructive" : "text-sm text-caption"}>
            {bounds.min} to {bounds.max} minutes
          </span>
        </div>
      )}
    </div>
  );
}

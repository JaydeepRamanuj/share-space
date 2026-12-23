"use client";

import { Loader2, TimerReset } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  defaultDurationChoice,
  DurationPicker,
  durationMinutes,
  type DurationChoice,
} from "@/components/common/duration-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, extendRoom } from "@/lib/api-client";
import { formatMinutesLeft } from "@/lib/format";
import type { DurationBounds } from "@/lib/limits";
import type { ExtendRoomResponse } from "@/lib/validation";

/**
 * Owner's "Extend time" dialog (docs/specs/12-v2-improvements.md, Phase 13). A room never
 * has more than the max duration left (D-049), so a longer pick is capped by the server.
 */
export function ExtendRoomDialog({
  open,
  onOpenChange,
  roomId,
  ownerToken,
  bounds,
  onExtended,
  onGone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  ownerToken: string;
  bounds: DurationBounds;
  /** The server's answer, with its clock, so the caller can update the countdown. */
  onExtended: (res: ExtendRoomResponse) => void;
  /** The room ended or was deleted meanwhile (404/410). */
  onGone: () => void;
}) {
  const [duration, setDuration] = useState<DurationChoice>(defaultDurationChoice);
  const [busy, setBusy] = useState(false);
  const { minutes, valid } = durationMinutes(duration, bounds);

  async function confirm() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const res = await extendRoom(roomId, ownerToken, minutes);
      onExtended(res);
      onOpenChange(false);
      const left = formatMinutesLeft(res.expiresAt - res.serverNow);
      if (res.extended) toast.success(`Room time extended: ${left} left.`);
      else toast.info(`This room already has the most time it can have (${left} left).`);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        onOpenChange(false);
        onGone();
        return;
      }
      toast.error(err instanceof ApiError ? err.message : "Couldn't extend the room. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Extend room time</DialogTitle>
          <DialogDescription>
            Add time for everyone in the room. A room never has more than {formatMinutesLeft(bounds.max * 60_000)}{" "}
            left.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <DurationPicker label="Add" value={duration} onChange={setDuration} bounds={bounds} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              Extend
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shown under the header when the room is about to end; the owner can extend from it. */
export function ExpiringBanner({ onExtend }: { onExtend?: () => void }) {
  return (
    <div role="status" data-testid="expiring-banner" className="border-b bg-warning-bg text-warning">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6">
        <p>This room ends in under 2 minutes. Everything in it will be deleted.</p>
        {onExtend && (
          <Button size="sm" variant="outline" className="h-8 border-warning/30 bg-card" onClick={onExtend}>
            <TimerReset aria-hidden />
            Extend
          </Button>
        )}
      </div>
    </div>
  );
}

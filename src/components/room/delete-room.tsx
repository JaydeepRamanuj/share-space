"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ApiError, deleteRoom } from "@/lib/api-client";

/** Owner delete confirmation (docs/specs/06-cleanup.md). */
export function DeleteRoomDialog({
  open,
  onOpenChange,
  roomId,
  ownerToken,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  ownerToken: string;
  /** The room is gone: `"deleted"` after a 204, or the status the server reported instead. */
  onDeleted: (result: "deleted" | "gone") => void;
}) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await deleteRoom(roomId, ownerToken);
      onDeleted("deleted");
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        onDeleted("gone");
        return;
      }
      toast.error(err instanceof ApiError ? err.message : "Couldn't delete the room. Try again.");
    } finally {
      // Reset on every path: a hidden (kept-mounted) room view must not come back busy.
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this room for everyone?</AlertDialogTitle>
          <AlertDialogDescription>
            All messages and files are removed now. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(e) => {
              // Keep the dialog open until the server answers.
              e.preventDefault();
              void confirm();
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            Delete room
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Desktop side card from the mockup: "You own this room". */
export function OwnerPanel({ onDelete, onExtend }: { onDelete: () => void; onExtend?: () => void }) {
  return (
    <section aria-labelledby="owner-title" className="rounded-2xl border bg-card p-6" data-testid="owner-panel">
      <h2 id="owner-title" className="mb-2 text-lg font-semibold">
        You own this room
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Give everyone more time, or delete it now to remove every message and file for everyone.
      </p>
      {onExtend && (
        <Button variant="outline" className="mb-3 h-10 w-full" onClick={onExtend}>
          Extend time
        </Button>
      )}
      <Button
        variant="outline"
        className="h-10 w-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
        onClick={onDelete}
      >
        Delete room
      </Button>
    </section>
  );
}

import { CircleAlert, Clock, KeyRound, Loader2, SearchX, ShieldAlert, Trash2 } from "lucide-react";
import Link from "next/link";
import { StatusScreen } from "@/components/common/status-screen";
import { INSECURE_TEXT, INSECURE_TITLE } from "@/lib/secure-context";
import { Button } from "@/components/ui/button";

export type RoomStatus = "expired" | "deleted" | "not_found" | "missing_key" | "wrong_key" | "insecure" | "error";

const CONTENT: Record<RoomStatus, { icon: typeof Clock; title: string; text: string }> = {
  expired: {
    icon: Clock,
    title: "This room has expired",
    text: "Its messages and files are deleted. Create a new room to keep sharing.",
  },
  deleted: {
    icon: Trash2,
    title: "This room was deleted",
    text: "The owner deleted it, along with every message and file.",
  },
  not_found: {
    icon: SearchX,
    title: "Room not found",
    text: "This room doesn't exist or was already cleaned up. Check that you have the full link.",
  },
  missing_key: {
    icon: KeyRound,
    title: "This link is missing its key",
    text: "The part after # in the link is the key that unlocks the room. Ask for the full link.",
  },
  wrong_key: {
    icon: KeyRound,
    title: "This key doesn't open the room",
    text: "The link's key doesn't match this room, so nothing here can be read. Ask for the full link again.",
  },
  insecure: { icon: ShieldAlert, title: INSECURE_TITLE, text: INSECURE_TEXT },
  error: {
    icon: CircleAlert,
    title: "Couldn't open this room",
    text: "Check your connection and try again.",
  },
};

export function RoomStatusScreen({ status, onRetry }: { status: RoomStatus; onRetry?: () => void }) {
  const { icon, title, text } = CONTENT[status];
  return (
    <StatusScreen
      icon={icon}
      title={title}
      text={text}
      testId={`room-status-${status}`}
      actions={
        <>
          {onRetry && (
            <Button variant="outline" className="h-11 px-5" onClick={onRetry}>
              Try again
            </Button>
          )}
          <Button asChild className="h-11 px-5">
            <Link href="/">Go home</Link>
          </Button>
        </>
      }
    />
  );
}

export function RoomLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status">
      <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />
      <span className="sr-only">Opening room…</span>
    </div>
  );
}

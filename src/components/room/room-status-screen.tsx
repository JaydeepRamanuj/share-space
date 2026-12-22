import { CircleAlert, Clock, KeyRound, Loader2, SearchX, Trash2 } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/common/logo";
import { Button } from "@/components/ui/button";

export type RoomStatus = "expired" | "deleted" | "not_found" | "missing_key" | "wrong_key" | "error";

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
  error: {
    icon: CircleAlert,
    title: "Couldn't open this room",
    text: "Check your connection and try again.",
  },
};

export function RoomStatusScreen({ status, onRetry }: { status: RoomStatus; onRetry?: () => void }) {
  const { icon: Icon, title, text } = CONTENT[status];
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-7xl items-center px-4 sm:px-6">
          <Logo />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="flex max-w-md flex-col items-center gap-4 text-center" data-testid={`room-status-${status}`}>
          <span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <Icon className="size-7" aria-hidden />
          </span>
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          <p className="text-muted-foreground">{text}</p>
          <div className="mt-2 flex gap-3">
            {onRetry && (
              <Button variant="outline" className="h-11 px-5" onClick={onRetry}>
                Try again
              </Button>
            )}
            <Button asChild className="h-11 px-5">
              <Link href="/">Go home</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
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

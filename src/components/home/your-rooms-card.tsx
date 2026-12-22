"use client";

import { History, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ON_DEVICE_TEXT, ProfilePanel, RememberRoomsSwitch } from "@/components/common/profile-panel";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDeviceStore } from "@/hooks/use-device-store";
import { clearPastRooms, forgetRoom, type StoredRoom } from "@/lib/device-store";
import { formatMinutesLeft, shortRoomId } from "@/lib/format";

const dateTime = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function roomName(r: StoredRoom) {
  return r.label ?? `Room ${shortRoomId(r.roomId)}`;
}

/** Re-render every 15 s so "time left" stays current. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** "Your rooms" on home (docs/specs/12-v2-improvements.md §12.2). Everything here is read from this browser. */
export function YourRoomsCard() {
  const { loaded, live, past, settings } = useDeviceStore();
  const now = useNow();
  const [profileOpen, setProfileOpen] = useState(false);
  if (!loaded) return null;

  return (
    <section aria-labelledby="your-rooms-title" className="flex flex-col gap-5 rounded-2xl border bg-card p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-bg text-brand">
            <History className="size-6" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 id="your-rooms-title" className="text-2xl font-semibold tracking-tight">
              Your rooms
            </h2>
            <p className="text-muted-foreground">{ON_DEVICE_TEXT}</p>
          </div>
        </div>
        <Button variant="outline" className="h-10" onClick={() => setProfileOpen(true)}>
          <UserRound aria-hidden />
          Your info on this device
        </Button>
      </div>

      {live.length > 0 ? (
        <ul aria-label="Live rooms" className="divide-y rounded-xl border">
          {live.map((r) => (
            <li key={r.roomId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-0 sm:flex-1">
                <span className="truncate font-medium">{roomName(r)}</span>
                {r.role === "owner" && <Badge variant="secondary">Owner</Badge>}
              </div>
              <span className="flex-1 text-sm text-muted-foreground tabular-nums sm:flex-none">
                {formatMinutesLeft(Math.max(0, r.expiresAt - now))} left
              </span>
              <div className="flex gap-2">
                <Button asChild size="sm" className="h-9">
                  <Link href={`/room/${r.roomId}#${r.key}`} aria-label={`Open ${roomName(r)}`}>
                    Open
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-9"
                  aria-label={`Forget ${roomName(r)}`}
                  onClick={() => void forgetRoom(r.roomId)}
                >
                  Forget
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed px-4 py-5 text-center text-muted-foreground">
          {settings.rememberRooms
            ? "Rooms you create or join on this device show up here."
            : "Rooms aren't remembered on this device."}
        </p>
      )}

      {past.length > 0 && (
        <Accordion type="single" collapsible>
          <AccordionItem value="past" className="border-b-0">
            <AccordionTrigger className="py-2 text-base">Past rooms ({past.length})</AccordionTrigger>
            <AccordionContent className="flex flex-col gap-3">
              <ul aria-label="Past rooms" className="divide-y rounded-xl border">
                {past.map((r) => (
                  <li key={r.roomId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="font-medium">{roomName(r)}</span>
                    <span className="text-muted-foreground">
                      {dateTime(r.createdAt)} – {dateTime(r.expiresAt)}
                    </span>
                  </li>
                ))}
              </ul>
              <Button variant="outline" size="sm" className="h-9 self-start" onClick={() => void clearPastRooms()}>
                Clear
              </Button>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      <RememberRoomsSwitch />
      <ProfilePanel open={profileOpen} onOpenChange={setProfileOpen} />
    </section>
  );
}

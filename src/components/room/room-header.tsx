"use client";

import { Ellipsis, Lock, Share, TimerReset, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Logo, LogoMark } from "@/components/common/logo";
import { ProfileButton } from "@/components/common/profile-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { shortRoomId } from "@/lib/format";
import Link from "next/link";
import { CountdownBadge } from "./countdown-badge";
import { InviteContent } from "./invite-panel";

export function RoomHeader({
  roomId,
  remainingMs,
  link,
  onDelete,
  onExtend,
}: {
  roomId: string;
  remainingMs: number;
  link: string;
  /** Set only for the room's owner (owner token in localStorage). */
  onDelete?: () => void;
  /** Set only for the room's owner, like onDelete. */
  onExtend?: () => void;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  // The dialog is opened from state, not a Radix trigger, so return focus to the button by hand.
  const inviteButton = useRef<HTMLButtonElement>(null);
  const returnFocus = (e: Event) => {
    e.preventDefault();
    inviteButton.current?.focus();
  };
  const isDesktop = useMediaQuery("(min-width: 768px)");

  return (
    <header className="sticky top-0 z-20 border-b bg-card">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Logo className="hidden md:inline-flex" />
          <Link href="/" aria-label="share-space home" className="rounded-lg md:hidden">
            <LogoMark />
          </Link>
          <span aria-hidden className="hidden text-2xl font-light text-border md:inline">
            /
          </span>
          {/* The page's h1: the room screen has no other title. */}
          <h1 className="truncate text-base font-normal text-muted-foreground">
            Room <span className="font-mono">{shortRoomId(roomId)}</span>
          </h1>
          <span className="hidden items-center gap-1.5 rounded-full border border-brand-border bg-brand-bg px-3 py-1 text-sm text-brand sm:inline-flex">
            <Lock className="size-3.5" aria-hidden />
            Encrypted
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <CountdownBadge remainingMs={remainingMs} />
          <Button ref={inviteButton} className="h-10 px-4" onClick={() => setInviteOpen(true)}>
            <Share aria-hidden />
            Invite
          </Button>
          {onDelete && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-10" aria-label="Room options">
                  <Ellipsis aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onExtend && (
                  <DropdownMenuItem onSelect={onExtend}>
                    <TimerReset aria-hidden />
                    Extend time
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 aria-hidden />
                  Delete room
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <ProfileButton className="hidden sm:inline-flex" />
        </div>
      </div>

      {isDesktop ? (
        <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
          <DialogContent className="sm:max-w-md" onCloseAutoFocus={returnFocus}>
            <DialogHeader>
              <DialogTitle>Invite people</DialogTitle>
              <DialogDescription>Scan the code with a phone, or copy the link.</DialogDescription>
            </DialogHeader>
            <InviteContent link={link} roomId={roomId} />
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet open={inviteOpen} onOpenChange={setInviteOpen}>
          <SheetContent side="bottom" className="rounded-t-2xl px-4 pb-8" onCloseAutoFocus={returnFocus}>
            <SheetHeader className="px-0">
              <SheetTitle>Invite people</SheetTitle>
              <SheetDescription>Scan the code with another phone, or copy the link.</SheetDescription>
            </SheetHeader>
            <InviteContent link={link} roomId={roomId} />
          </SheetContent>
        </Sheet>
      )}
    </header>
  );
}

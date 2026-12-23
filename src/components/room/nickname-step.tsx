"use client";

import { useId, useState, type FormEvent } from "react";
import { Logo } from "@/components/common/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMinutesLeft } from "@/lib/format";
import { nicknameSchema } from "@/lib/validation";

type Props = {
  initialNickname: string;
  remainingMs: number;
  onJoin: (nickname: string) => void;
};

function NicknameForm({ initialNickname, onJoin, autoFocus }: Omit<Props, "remainingMs"> & { autoFocus?: boolean }) {
  const id = useId();
  const [value, setValue] = useState(initialNickname);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = nicknameSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a nickname");
      return;
    }
    onJoin(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="space-y-2">
        <Label htmlFor={id}>Your nickname</Label>
        <Input
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          maxLength={64}
          autoComplete="nickname"
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-12 rounded-xl bg-card px-4 text-base"
        />
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" className="h-12 rounded-xl text-base">
        Enter room
      </Button>
    </form>
  );
}

function InvitedBadge({ remainingMs }: { remainingMs: number }) {
  return (
    <p className="inline-flex w-fit rounded-full border border-brand-border bg-brand-bg px-3 py-1 text-sm text-brand">
      You&apos;ve been invited · {formatMinutesLeft(remainingMs)} left
    </p>
  );
}

const BLURB = "Pick a name so others know who posted what. It's encrypted too.";

/** Desktop: a dialog over the room. It can't be dismissed without a nickname. */
export function NicknameDialog({ initialNickname, remainingMs, onJoin }: Props) {
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          // After joining, put keyboard focus in the message box instead of on <body>.
          const box = document.querySelector<HTMLElement>("[data-composer-input]");
          if (box) {
            e.preventDefault();
            box.focus();
          }
        }}
        className="gap-5 p-8 sm:max-w-md"
      >
        <InvitedBadge remainingMs={remainingMs} />
        <DialogHeader className="gap-2 text-left">
          <DialogTitle className="text-3xl font-bold tracking-tight">Join the room</DialogTitle>
          <DialogDescription className="text-base">{BLURB}</DialogDescription>
        </DialogHeader>
        <NicknameForm initialNickname={initialNickname} onJoin={onJoin} />
      </DialogContent>
    </Dialog>
  );
}

/** Phone: a full-screen step (room-phone-not-joined.png). */
export function NicknameScreen({ initialNickname, remainingMs, onJoin }: Props) {
  return (
    <div className="flex min-h-dvh flex-col px-6 pt-12 pb-8">
      <header>
        <Logo />
      </header>
      <main className="flex flex-1 flex-col justify-center gap-5">
        <InvitedBadge remainingMs={remainingMs} />
        <div className="space-y-2">
          <h1 className="text-4xl font-bold tracking-tight">Join the room</h1>
          <p className="text-lg text-muted-foreground">{BLURB}</p>
        </div>
        <NicknameForm initialNickname={initialNickname} onJoin={onJoin} />
      </main>
      <footer>
        <p className="text-center text-sm text-caption">Everything here is deleted when the timer ends.</p>
      </footer>
    </div>
  );
}

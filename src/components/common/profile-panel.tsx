"use client";

import { Lock } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDeviceStore } from "@/hooks/use-device-store";
import {
  AVATAR_COLOR_CLASSES,
  AVATAR_COLORS,
  AVATAR_EMOJI,
  colorForName,
  initialsAvatar,
  type Avatar,
  type AvatarColor,
} from "@/lib/avatar";
import { clearEverything, saveProfile, setRememberRooms } from "@/lib/device-store";
import { cn } from "@/lib/utils";
import { nicknameSchema } from "@/lib/validation";
import { UserAvatar } from "./user-avatar";

export const ON_DEVICE_TEXT = "Stored only in this browser. Never sent to our server. Clearing site data removes it.";

/** The header button: your avatar, opening "Your info on this device". */
export function ProfileButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const { profile } = useDeviceStore();
  const name = profile?.displayName ?? "";
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={cn("size-10 rounded-full p-0", className)}
        aria-label="Your info on this device"
        onClick={() => setOpen(true)}
      >
        <UserAvatar name={name || "You"} avatar={profile?.avatar} mine={!name} className="size-9 text-xs" />
      </Button>
      <ProfilePanel open={open} onOpenChange={setOpen} />
    </>
  );
}

export function ProfilePanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your info on this device</DialogTitle>
          <DialogDescription className="flex items-start gap-2">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            {ON_DEVICE_TEXT}
          </DialogDescription>
        </DialogHeader>
        {open && <ProfileForm onSaved={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ProfileForm({ onSaved }: { onSaved: () => void }) {
  const id = useId();
  const device = useDeviceStore();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Avatar["kind"]>("initials");
  const [emoji, setEmoji] = useState<string>(AVATAR_EMOJI[0]);
  const [color, setColor] = useState<AvatarColor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);

  // Fill the form once the store has been read.
  useEffect(() => {
    if (!device.loaded || filled) return;
    const p = device.profile;
    /* eslint-disable react-hooks/set-state-in-effect -- one-time fill from IndexedDB */
    setName(p?.displayName ?? "");
    if (p?.avatar) {
      setKind(p.avatar.kind);
      if (p.avatar.kind === "emoji") setEmoji(p.avatar.value);
      setColor(p.avatar.color);
    }
    setFilled(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [device.loaded, device.profile, filled]);

  const trimmed = name.trim();
  const shownColor = color ?? colorForName(trimmed || "You");
  const preview: Avatar =
    kind === "emoji" ? { kind, value: emoji, color: shownColor } : initialsAvatar(trimmed || "You", shownColor);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = nicknameSchema.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a name");
      return;
    }
    try {
      await saveProfile({ displayName: parsed.data, avatar: preview.kind === "initials" ? initialsAvatar(parsed.data, shownColor) : preview });
      toast.success("Saved on this device");
      onSaved();
    } catch {
      toast.error("Couldn't save. Your browser may be blocking site storage.");
    }
  }

  async function onClearAll() {
    await clearEverything();
    setName("");
    setKind("initials");
    setColor(null);
    toast.success("Everything on this device was cleared");
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <UserAvatar name={trimmed || "You"} avatar={preview} className="size-14 text-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <Label htmlFor={`${id}-name`}>Display name</Label>
            <Input
              id={`${id}-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              maxLength={64}
              autoComplete="nickname"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : `${id}-hint`}
              className="h-11 bg-card"
            />
            {error ? (
              <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : (
              <p id={`${id}-hint`} className="text-sm text-caption">
                Fills in the nickname when you join a room.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Label id={`${id}-kind`}>Avatar</Label>
          <ToggleGroup
            type="single"
            aria-labelledby={`${id}-kind`}
            value={kind}
            onValueChange={(v) => v && setKind(v as Avatar["kind"])}
            variant="outline"
            className="w-full"
          >
            <ToggleGroupItem value="initials" className="flex-1">
              Initials
            </ToggleGroupItem>
            <ToggleGroupItem value="emoji" className="flex-1">
              Emoji
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {kind === "emoji" && (
          <ToggleGroup
            type="single"
            aria-label="Emoji"
            value={emoji}
            onValueChange={(v) => v && setEmoji(v)}
            spacing={1}
            className="grid w-full grid-cols-6 gap-1"
          >
            {AVATAR_EMOJI.map((e) => (
              <ToggleGroupItem key={e} value={e} aria-label={e} className="h-11 text-xl data-[state=on]:ring-2 data-[state=on]:ring-ring">
                {e}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}

        <div className="space-y-2">
          <Label id={`${id}-color`}>Colour</Label>
          <ToggleGroup
            type="single"
            aria-labelledby={`${id}-color`}
            value={shownColor}
            onValueChange={(v) => v && setColor(v as AvatarColor)}
            spacing={1}
            className="flex flex-wrap gap-2"
          >
            {AVATAR_COLORS.map((c) => (
              <ToggleGroupItem
                key={c}
                value={c}
                aria-label={c}
                className={cn(
                  "size-9 min-w-0 rounded-full! p-0 data-[state=on]:ring-2 data-[state=on]:ring-ring data-[state=on]:ring-offset-2",
                  AVATAR_COLOR_CLASSES[c],
                )}
              />
            ))}
          </ToggleGroup>
        </div>

        <Button type="submit" className="h-11">
          Save
        </Button>
      </form>

      <Separator />

      <RememberRoomsSwitch />

      <Separator />

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" className="h-11 text-destructive hover:text-destructive">
            Clear everything on this device
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear everything on this device?</AlertDialogTitle>
            <AlertDialogDescription>
              Your name, avatar, saved rooms and their keys are removed from this browser. Rooms themselves keep
              running until their timer ends.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void onClearAll()}>
              Clear everything
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "Remember rooms on this device" (D-046: on by default; off deletes stored rooms and keys). */
export function RememberRoomsSwitch() {
  const id = useId();
  const { loaded, settings } = useDeviceStore();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-1">
        <Label htmlFor={id}>Remember rooms on this device</Label>
        <p id={`${id}-hint`} className="text-sm text-caption">
          Turning this off deletes the rooms and keys saved here.
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        disabled={!loaded}
        checked={settings.rememberRooms}
        onCheckedChange={(on) => void setRememberRooms(on)}
        className="mt-0.5"
      />
    </div>
  );
}

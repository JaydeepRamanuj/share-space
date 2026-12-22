"use client";

import { encryptionUnavailable, INSECURE_TEXT } from "@/lib/secure-context";
import { Loader2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ApiError, createRoom, reserveRoom } from "@/lib/api-client";
import { decodeRoomKey, deriveAccessToken, generateOwnerToken, generateRoomKey, hashToken } from "@/lib/crypto";
import { DURATION, isAllowedDuration, type DurationBounds } from "@/lib/limits";
import { getProfile, rememberRoom } from "@/lib/device-store";
import { joinedKey, NICK_KEY, readStorage, sessionOwnerKey, writeStorage } from "@/lib/storage-keys";
import { JoinRoomForm } from "./join-room-form";

const PRESET_LABELS: Record<number, string> = { 10: "10 min", 30: "30 min", 60: "1 hour" };

export function CreateRoomCard({ bounds }: { bounds: DurationBounds }) {
  const router = useRouter();
  const customId = useId();
  const [choice, setChoice] = useState<string>(String(DURATION.defaultMinutes));
  const [custom, setCustom] = useState("15");
  const [working, setWorking] = useState(false);
  // The navigation runs in a transition, so its pending state ends on its own. A plain flag
  // left `true` after router.push stays stuck: Next.js keeps this page mounted while hidden
  // and shows it again on the way back (docs/specs/12-v2-improvements.md §10.2).
  const [navigating, startNavigation] = useTransition();
  const busy = working || navigating;

  const minutes = choice === "custom" ? Number(custom) : Number(choice);
  const customInvalid = choice === "custom" && !isAllowedDuration(minutes, bounds);

  async function onCreate() {
    if (customInvalid || busy) return;
    if (encryptionUnavailable(window)) {
      toast.error(INSECURE_TEXT);
      return;
    }
    setWorking(true);
    try {
      const { roomId } = await reserveRoom();
      // The room key lives only in the link fragment, which browsers never send to servers.
      // The server gets hashes of the access token (derived from the key) and the owner token.
      const key = generateRoomKey();
      const ownerToken = generateOwnerToken();
      const [accessHash, ownerHash] = await Promise.all([
        deriveAccessToken(decodeRoomKey(key), roomId).then(hashToken),
        hashToken(ownerToken),
      ]);
      const t0 = Date.now();
      await createRoom({ roomId, durationMinutes: minutes, accessHash, ownerHash });
      // Stored only on this device. With "Remember rooms" off, the owner token lives in
      // this tab only, so the owner can still delete the room from here.
      const remembered = await rememberRoom({
        roomId,
        key,
        role: "owner",
        ownerToken,
        // Client clock; the room view corrects it with the server's clock on open.
        expiresAt: t0 + minutes * 60_000,
      }).catch(() => false);
      if (!remembered) writeStorage("session", sessionOwnerKey(roomId), ownerToken);
      const profile = await getProfile().catch(() => null);
      if (profile?.displayName || readStorage("local", NICK_KEY)) writeStorage("session", joinedKey(roomId), "1");
      startNavigation(() => router.push(`/room/${roomId}#${key}`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create the room. Try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section
      aria-labelledby="create-room-title"
      className="flex flex-col gap-6 rounded-2xl border bg-card p-6 sm:p-8"
    >
      <div className="flex gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-bg text-brand">
          <Users className="size-6" aria-hidden />
        </span>
        <div className="space-y-1">
          <h2 id="create-room-title" className="text-2xl font-semibold tracking-tight">
            Create a room
          </h2>
          <p className="text-muted-foreground">
            A temporary space anyone with the link can post to. Works across any devices.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <Label id="duration-label" className="text-sm font-medium">
          Room lasts
        </Label>
        <ToggleGroup
          type="single"
          aria-labelledby="duration-label"
          value={choice}
          onValueChange={(v) => v && setChoice(v)}
          spacing={0}
          className="grid w-full grid-cols-4 gap-1 rounded-xl bg-muted p-1"
        >
          {DURATION.presets.map((p) => (
            <ToggleGroupItem
              key={p}
              value={String(p)}
              className="h-11 rounded-lg! text-base text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm"
            >
              {PRESET_LABELS[p]}
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem
            value="custom"
            className="h-11 rounded-lg! text-base text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm"
          >
            Custom
          </ToggleGroupItem>
        </ToggleGroup>

        {choice === "custom" && (
          <div className="flex items-center gap-3">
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
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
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

      <Button size="lg" className="h-12 rounded-xl text-base" onClick={onCreate} disabled={busy || customInvalid}>
        {busy && <Loader2 className="animate-spin" aria-hidden />}
        {busy ? "Creating room…" : "Create room"}
      </Button>

      <div className="flex items-center gap-4 text-xs font-medium tracking-wide text-caption uppercase">
        <span className="h-px flex-1 bg-border" />
        or join one
        <span className="h-px flex-1 bg-border" />
      </div>

      <JoinRoomForm />
    </section>
  );
}

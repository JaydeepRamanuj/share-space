"use client";

import { ScanQrCode } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseRoomLink } from "@/lib/validation";
import { QrScanDialog } from "./qr-scan-dialog";

/**
 * Join by pasted link or by scanning the room's QR code. The link is parsed here and never sent
 * to the server; the key after # only goes into the address bar's fragment.
 */
export function JoinRoomForm() {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  function openRoom(roomId: string, key: string) {
    router.push(`/room/${roomId}#${key}`);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseRoomLink(value);
    if (!parsed.ok) {
      setError(
        parsed.reason === "missing_key"
          ? "This link is missing its key. Ask for the full link."
          : "That doesn't look like a room link. Paste the full link you were sent.",
      );
      return;
    }
    setError(null);
    // Clear the field: this page stays mounted (hidden) after navigating, and the link holds the key.
    setValue("");
    openRoom(parsed.roomId, parsed.key);
  }

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="space-y-2">
        <div className="flex gap-3">
          <label htmlFor={id} className="sr-only">
            Room link
          </label>
          <Input
            id={id}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Paste a room link"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="h-12 rounded-xl bg-card px-4 text-base"
          />
          <Button
            type="button"
            variant="outline"
            className="size-12 shrink-0 rounded-xl"
            aria-label="Scan QR code"
            title="Scan QR code"
            onClick={() => setScanning(true)}
          >
            <ScanQrCode className="size-5" aria-hidden />
          </Button>
          <Button type="submit" variant="outline" className="h-12 rounded-xl px-5 text-base">
            Join
          </Button>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
      <QrScanDialog
        open={scanning}
        onOpenChange={setScanning}
        onRoomLink={({ roomId, key }) => {
          setScanning(false);
          setError(null);
          openRoom(roomId, key);
        }}
      />
    </>
  );
}

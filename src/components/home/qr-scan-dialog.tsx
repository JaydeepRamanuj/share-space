"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CAMERA_ERROR_TEXT, cameraErrorKind, createQrDecoder, type CameraError } from "@/lib/qr-decode";
import { parseRoomLink } from "@/lib/validation";

/** Time between decode attempts. */
const SCAN_INTERVAL_MS = 150;

type Status =
  | { kind: "starting" }
  | { kind: "scanning"; hint: string | null }
  | { kind: "error"; error: CameraError };

/**
 * Camera QR scanner for room links. Frames are decoded on the device and the decoded link,
 * which holds the room key after #, is only handed to `onRoomLink`. The camera stops when the
 * dialog closes.
 */
export function QrScanDialog({
  open,
  onOpenChange,
  onRoomLink,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRoomLink: (room: { roomId: string; key: string }) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "starting" });
  // Latest callback without restarting the camera when the parent re-renders.
  const onRoomLinkRef = useRef(onRoomLink);
  useEffect(() => {
    onRoomLinkRef.current = onRoomLink;
  }, [onRoomLink]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stop = () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus({ kind: "error", error: "unsupported" });
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (err) {
        if (!cancelled) setStatus({ kind: "error", error: cameraErrorKind(err) });
        return;
      }
      const video = videoRef.current;
      if (cancelled || !video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay of a muted inline video is allowed; ignore a play() interrupted by closing.
      }

      let decode;
      try {
        decode = await createQrDecoder();
      } catch {
        if (!cancelled) setStatus({ kind: "error", error: "failed" });
        stop();
        return;
      }
      if (cancelled) return;
      setStatus({ kind: "scanning", hint: null });

      let lastText: string | null = null;
      const tick = async () => {
        if (cancelled) return;
        let text: string | null = null;
        try {
          text = await decode(video);
        } catch {
          // A frame that can't be read (e.g. not ready yet): try the next one.
        }
        if (cancelled) return;
        if (text && text !== lastText) {
          lastText = text;
          const parsed = parseRoomLink(text);
          if (parsed.ok) {
            stop();
            onRoomLinkRef.current({ roomId: parsed.roomId, key: parsed.key });
            return;
          }
          setStatus({
            kind: "scanning",
            hint:
              parsed.reason === "missing_key"
                ? "This QR code's link is missing its key."
                : "That QR code isn't a room link.",
          });
        }
        timer = setTimeout(tick, SCAN_INTERVAL_MS);
      };
      tick();
    })();

    return stop;
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setStatus({ kind: "starting" });
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Scan a room QR code</DialogTitle>
          <DialogDescription>
            Point your camera at the QR code on the other device. It&apos;s read on this device only.
          </DialogDescription>
        </DialogHeader>

        <div className="relative mx-auto aspect-square w-full max-w-80 overflow-hidden rounded-xl bg-muted">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            aria-label="Camera preview"
            data-testid="qr-scan-video"
            className="size-full object-cover"
          />
          {status.kind === "scanning" && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-[15%] rounded-lg border-2 border-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]"
            />
          )}
          {status.kind === "starting" && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Starting camera…
            </div>
          )}
        </div>

        <p
          role={status.kind === "error" || (status.kind === "scanning" && status.hint) ? "alert" : "status"}
          className={
            status.kind === "error" || (status.kind === "scanning" && status.hint)
              ? "text-sm text-destructive"
              : "text-sm text-caption"
          }
        >
          {status.kind === "error"
            ? CAMERA_ERROR_TEXT[status.error]
            : status.kind === "scanning" && status.hint
              ? status.hint
              : "The room opens as soon as the code is read."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

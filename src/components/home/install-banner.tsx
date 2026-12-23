"use client";

import { Download, Share, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getSettings, updateSettings } from "@/lib/device-store";
import { installPromptKind, isIosSafari, isStandalone, type BeforeInstallPromptEvent, type InstallPromptKind } from "@/lib/pwa";

/**
 * "Install share-space" banner (docs/specs/12-v2-improvements.md §Phase 15): Chromium's
 * install prompt, or a one-time "Share → Add to Home Screen" hint on iOS Safari. Never shown
 * in the installed app; closing it is remembered on this device (settings).
 */
export function InstallBanner() {
  const [kind, setKind] = useState<InstallPromptKind>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    let cancelled = false;
    let dismissed: boolean | null = null;
    let event: BeforeInstallPromptEvent | null = null;
    const standalone = isStandalone();
    const iosSafari = isIosSafari(navigator.userAgent, navigator.maxTouchPoints);

    const decide = () => {
      if (cancelled || dismissed === null) return;
      setKind(installPromptKind({ standalone, dismissed, hasInstallEvent: event !== null, iosSafari }));
    };
    const onPrompt = (e: Event) => {
      e.preventDefault(); // keep Chrome's mini-infobar away; we show our own banner
      event = e as BeforeInstallPromptEvent;
      setInstallEvent(event);
      decide();
    };
    const onInstalled = () => {
      event = null;
      setKind(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    getSettings()
      .then((s) => {
        dismissed = s.installPromptDismissedAt !== undefined;
        decide();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!kind) return null;

  const dismiss = () => {
    setKind(null);
    void updateSettings({ installPromptDismissedAt: Date.now() });
  };

  const install = async () => {
    if (!installEvent) return;
    setKind(null);
    try {
      await installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      // Declining Chrome's own dialog counts as "no thanks" too.
      if (outcome === "dismissed") void updateSettings({ installPromptDismissedAt: Date.now() });
    } catch {
      // The event can only be used once; nothing else to do.
    }
    setInstallEvent(null);
  };

  return (
    <section
      aria-label="Install share-space"
      className="mx-auto mt-8 flex max-w-3xl items-center gap-3 rounded-xl border bg-card p-3 pl-4 text-sm sm:mt-10"
    >
      {kind === "chromium" ? (
        <>
          <Download className="size-5 shrink-0 text-brand" aria-hidden />
          <p className="flex-1">Install share-space for quick access</p>
          <Button size="sm" onClick={install}>
            Install
          </Button>
        </>
      ) : (
        <>
          <Share className="size-5 shrink-0 text-brand" aria-hidden />
          <p className="flex-1">
            Install share-space: tap <span className="font-medium">Share</span>, then{" "}
            <span className="font-medium">Add to Home Screen</span>.
          </p>
        </>
      )}
      <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Dismiss" onClick={dismiss}>
        <X className="size-4" aria-hidden />
      </Button>
    </section>
  );
}

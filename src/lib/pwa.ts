/**
 * Installable-app helpers (docs/specs/12-v2-improvements.md §Phase 15). Pure where possible so
 * they can be unit-tested; nothing here talks to the network.
 */

/** The `beforeinstallprompt` event (Chromium only, not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** True inside the installed app (any OS), where no install prompt is shown. */
export function isStandalone(win: Pick<Window, "matchMedia" | "navigator"> = window): boolean {
  const media = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some(
    (m) => win.matchMedia?.(`(display-mode: ${m})`).matches,
  );
  // iOS Safari's own flag.
  return media || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * iPhone / iPad Safari, the one browser where "Add to Home Screen" must be done by hand.
 * Chrome, Firefox, Edge… on iOS add their own token (CriOS, FxiOS, EdgiOS…) and can't install
 * from their own menu reliably, so they get no hint.
 */
export function isIosSafari(ua: string, maxTouchPoints = 0): boolean {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (!ios) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|GSA\/|DuckDuckGo|Brave/.test(ua)) return false;
  return /Safari\//.test(ua) && /Version\//.test(ua);
}

export type InstallPromptKind = "chromium" | "ios" | null;

/** Which install prompt to show, if any. Never in the installed app or once dismissed. */
export function installPromptKind(opts: {
  standalone: boolean;
  dismissed: boolean;
  hasInstallEvent: boolean;
  iosSafari: boolean;
}): InstallPromptKind {
  if (opts.standalone || opts.dismissed) return null;
  if (opts.hasInstallEvent) return "chromium";
  if (opts.iosSafari) return "ios";
  return null;
}

/** Service worker URL for this build (a new URL per deploy makes browsers install the update). */
export function serviceWorkerUrl(version: string | undefined): string {
  const v = (version ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return v ? `/sw.js?v=${v}` : "/sw.js";
}

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { installPromptKind, isIosSafari, isStandalone, serviceWorkerUrl } from "@/lib/pwa";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  ipadDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
};

describe("isIosSafari", () => {
  it("is true for iPhone Safari and iPad Safari in desktop mode", () => {
    expect(isIosSafari(UA.iphoneSafari)).toBe(true);
    expect(isIosSafari(UA.ipadDesktop, 5)).toBe(true);
  });
  it("is false for other iOS browsers, a real Mac and Android", () => {
    expect(isIosSafari(UA.iphoneChrome)).toBe(false);
    expect(isIosSafari(UA.iphoneFirefox)).toBe(false);
    expect(isIosSafari(UA.ipadDesktop, 0)).toBe(false);
    expect(isIosSafari(UA.androidChrome, 5)).toBe(false);
  });
});

describe("isStandalone", () => {
  const win = (modes: string[], standalone?: boolean) =>
    ({
      matchMedia: (q: string) => ({ matches: modes.some((m) => q === `(display-mode: ${m})`) }),
      navigator: { standalone },
    }) as unknown as Window;
  it("detects the installed app by display mode or iOS's flag", () => {
    expect(isStandalone(win(["standalone"]))).toBe(true);
    expect(isStandalone(win(["window-controls-overlay"]))).toBe(true);
    expect(isStandalone(win([], true))).toBe(true);
    expect(isStandalone(win(["browser"]))).toBe(false);
  });
});

describe("installPromptKind", () => {
  const base = { standalone: false, dismissed: false, hasInstallEvent: false, iosSafari: false };
  it("shows the Chromium banner when the browser offered an install", () => {
    expect(installPromptKind({ ...base, hasInstallEvent: true })).toBe("chromium");
  });
  it("shows the iOS hint on iOS Safari", () => {
    expect(installPromptKind({ ...base, iosSafari: true })).toBe("ios");
  });
  it("shows nothing in the installed app, once dismissed, or without a way to install", () => {
    expect(installPromptKind({ ...base, hasInstallEvent: true, standalone: true })).toBeNull();
    expect(installPromptKind({ ...base, iosSafari: true, dismissed: true })).toBeNull();
    expect(installPromptKind(base)).toBeNull();
  });
});

describe("serviceWorkerUrl", () => {
  it("adds a cleaned build version", () => {
    expect(serviceWorkerUrl("abc123")).toBe("/sw.js?v=abc123");
    expect(serviceWorkerUrl("a/b?c=d")).toBe("/sw.js?v=abcd");
    expect(serviceWorkerUrl(undefined)).toBe("/sw.js");
  });
});

describe("manifest", () => {
  it("is installable: name, standalone, start_url, theme colour and the three icons", () => {
    const m = manifest();
    expect(m.name).toBe("share-space");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    const icons = m.icons ?? [];
    expect(icons.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
  });
});

describe("sw.js", () => {
  const src = readFileSync("public/sw.js", "utf8");
  it("never caches API or room responses and never stores pages", () => {
    expect(src).toMatch(/pathname\.startsWith\("\/api\/"\)/);
    expect(src).toMatch(/pathname\.startsWith\("\/room\/"\)/);
    // The only cache.put is in cacheFirst, used for static files.
    expect(src.match(/cache\.put\(/g)).toHaveLength(1);
  });
  it("waits for the user before activating an update", () => {
    expect(src).toMatch(/type === "SKIP_WAITING"/);
    expect(src).not.toMatch(/install[\s\S]{0,200}skipWaiting\(\)/);
  });
});

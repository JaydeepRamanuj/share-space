import { devices, expect, test, type Page } from "@playwright/test";

/** Phase 15: installable app (docs/specs/12-v2-improvements.md §Phase 15). Runs on the production build. */

async function waitForControl(page: Page) {
  // expect.poll awaits each check; waitForFunction could return before the async one had settled.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          return !!reg?.active && !!navigator.serviceWorker.controller;
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

test("the manifest is served and installable", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toContain("application/manifest+json");
  const m = await res.json();
  expect(m).toMatchObject({ name: "share-space", start_url: "/", display: "standalone", theme_color: "#fafafa" });
  for (const icon of m.icons as { src: string; sizes: string; type: string }[]) {
    const img = await request.get(icon.src);
    expect(img.ok(), icon.src).toBe(true);
    expect(img.headers()["content-type"]).toBe("image/png");
  }
  expect(m.icons.map((i: { purpose: string }) => i.purpose)).toContain("maskable");
});

test("the home page links the manifest and the worker script is never HTTP-cached", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  const sw = await request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toContain("no-store");
  expect(sw.headers()["content-type"]).toContain("javascript");
});

test("the worker registers, caches static files and never caches API or room responses", async ({ page }) => {
  await page.goto("/");
  await waitForControl(page);
  // Load again under the worker's control so static files go through it, then call the API.
  await page.reload();
  await page.waitForLoadState("networkidle");
  const status = await page.evaluate(async () => (await fetch("/api/rooms/nope0000000000000000/items")).status);
  expect(status).toBeGreaterThanOrEqual(400);
  await page.goto("/room/nope0000000000000000");
  await page.waitForLoadState("networkidle");

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cached).toContain("/offline.html");
  expect(cached.some((u) => u.startsWith("/_next/static/"))).toBe(true);
  expect(cached.filter((u) => u.startsWith("/api") || u.startsWith("/room") || u === "/")).toEqual([]);
});

test("offline navigations show the offline page", async ({ page, context }) => {
  await page.goto("/");
  await waitForControl(page);
  await context.setOffline(true);
  await page.goto("/how-it-works");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.getByText("Rooms and direct transfer need a connection.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("You're offline");
});

test("a waiting worker shows the update toast and Reload switches to it", async ({ page }) => {
  await page.goto("/");
  await waitForControl(page);
  const before = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  // Simulate a new deploy: a new worker URL installs and waits.
  await page.evaluate(() => navigator.serviceWorker.register("/sw.js?v=e2enext", { scope: "/", updateViaCache: "none" }));
  const toast = page.locator("[data-sonner-toast]", { hasText: "A new version is available" });
  await expect(toast).toBeVisible({ timeout: 30_000 });
  await Promise.all([page.waitForEvent("load"), toast.getByRole("button", { name: "Reload" }).click()]);
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ""))
    .toContain("v=e2enext");
  expect(before).not.toContain("v=e2enext");
});

test("Chromium install banner appears on beforeinstallprompt and stays dismissed", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const fire = () =>
    page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(e, {
        prompt: () => Promise.resolve(),
        userChoice: Promise.resolve({ outcome: "accepted" }),
      });
      window.dispatchEvent(e);
    });
  await fire();
  const banner = page.getByRole("region", { name: "Install share-space" });
  await expect(banner).toContainText("Install share-space for quick access");
  await expect(banner.getByRole("button", { name: "Install" })).toBeVisible();
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toBeHidden();

  await page.reload();
  await page.waitForLoadState("networkidle");
  await fire();
  await page.waitForTimeout(500);
  await expect(banner).toBeHidden();
});

test.describe("iOS Safari", () => {
  test.use({ userAgent: devices["iPhone 15"].userAgent });
  test("shows a one-time Add to Home Screen hint", async ({ page }) => {
    await page.goto("/");
    const banner = page.getByRole("region", { name: "Install share-space" });
    await expect(banner).toContainText("Add to Home Screen");
    await banner.getByRole("button", { name: "Dismiss" }).click();
    // The choice is saved asynchronously: reloading before that would test nothing.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise((resolve, reject) => {
              const open = indexedDB.open("share-space");
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const get = open.result.transaction("settings").objectStore("settings").get("settings");
                get.onsuccess = () => {
                  open.result.close();
                  resolve(get.result?.installPromptDismissedAt ?? null);
                };
              };
            }),
        ),
      )
      .not.toBeNull();
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(banner).toBeHidden();
  });
});

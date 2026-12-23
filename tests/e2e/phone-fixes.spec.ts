import { expect, test } from "@playwright/test";

/** Phase 10 (docs/specs/12-v2-improvements.md): phone fixes and small UI bugs. */

test.describe("busy states reset after navigation (10.2)", () => {
  test("create → delete → Go home leaves Create room enabled", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Create room" }).click();
    await page.waitForURL(/\/room\//);
    await page.getByLabel("Your nickname").fill("Ann");
    await page.getByRole("button", { name: "Enter room" }).click();
    await page.getByTestId("owner-panel").getByRole("button", { name: "Delete room" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete room" }).click();
    await expect(page.getByTestId("room-status-deleted")).toBeVisible();
    await page.getByRole("link", { name: "Go home" }).click();
    await expect(page).toHaveURL(/\/$/);
    const create = page.getByRole("button", { name: "Create room" });
    await expect(create).toBeVisible();
    await expect(create).toBeEnabled();
  });

  test("create → browser back leaves Create room enabled", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Create room" }).click();
    await page.waitForURL(/\/room\//);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("button", { name: "Create room" })).toBeEnabled();
  });
});

test.describe("PIN slots fit on phones (10.1)", () => {
  for (const width of [320, 360, 390]) {
    test(`at ${width} px every slot is inside the card and nothing scrolls sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 });
      await page.goto("/direct?role=guest");
      await expect(page.getByRole("heading", { name: "Enter the PIN from your phone" })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const card = await page.locator("main > div").first().boundingBox();
      const slots = page.locator('[data-slot="input-otp-slot"]');
      await expect(slots).toHaveCount(6);
      for (const box of await Promise.all((await slots.all()).map((s) => s.boundingBox()))) {
        expect(box!.x).toBeGreaterThanOrEqual(card!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(card!.x + card!.width);
      }
    });
  }
});

test.describe("insecure context and phone FAQ (10.3)", () => {
  test("without crypto.subtle, room and direct screens explain HTTPS is needed", async ({ page }) => {
    // Simulate plain http://<lan-ip>: not a secure context, no crypto.subtle.
    await page.addInitScript(() => {
      Object.defineProperty(window, "isSecureContext", { value: false });
      Object.defineProperty(window.crypto, "subtle", { value: undefined });
    });
    await page.goto(`/room/${"A".repeat(22)}#${"A".repeat(43)}`);
    await expect(page.getByTestId("room-status-insecure")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "This page needs a secure connection" })).toBeVisible();
    await page.goto("/direct?role=guest");
    await expect(page.getByTestId("insecure-context")).toBeVisible();
    await page.goto("/");
    await page.getByRole("button", { name: "Create room" }).click();
    await expect(page.getByText(/Encryption isn't available on this connection/)).toBeVisible();
  });

  test("the FAQ opens and closes on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/how-it-works#faq");
    const q = page.getByRole("button", { name: "Can you read my files?" });
    await q.click();
    await expect(q).toHaveAttribute("aria-expanded", "true");
    await q.click();
    await expect(q).toHaveAttribute("aria-expanded", "false");
  });
});

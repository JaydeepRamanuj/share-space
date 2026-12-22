import { devices, expect, test, type Page } from "@playwright/test";
import { createRoom, enterNickname } from "./helpers";

/** Seconds shown by the header countdown ("01:58", "1:05:09"). */
async function countdownSeconds(page: Page) {
  const text = await page.getByTestId("room-countdown").innerText();
  return text
    .match(/[\d:]+/)![0]
    .split(":")
    .map(Number)
    .reduce((acc, n) => acc * 60 + n, 0);
}

test("the owner extends from the expiring banner and the other device's countdown grows", async ({ browser }) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  const link = await createRoom(ownerPage, 2);
  await enterNickname(ownerPage, "Aarav");

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await enterNickname(guestPage, "Mia");

  // Under 2 minutes: both see the banner, only the owner can extend.
  const ownerBanner = ownerPage.getByTestId("expiring-banner");
  const guestBanner = guestPage.getByTestId("expiring-banner");
  await expect(ownerBanner).toBeVisible();
  await expect(guestBanner).toBeVisible();
  await expect(guestBanner.getByRole("button", { name: "Extend" })).toHaveCount(0);
  await expect(guestPage.getByRole("button", { name: "Room options" })).toHaveCount(0);
  expect(await countdownSeconds(guestPage)).toBeLessThanOrEqual(120);

  // Record what the owner's browser sends: the extend request carries the owner token only.
  const bodies: string[] = [];
  ownerPage.on("request", (r) => {
    if (r.method() === "PATCH") bodies.push(r.postData() ?? "");
  });

  await ownerBanner.getByRole("button", { name: "Extend" }).click();
  const dialog = ownerPage.getByRole("dialog", { name: "Extend room time" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "10 min" }).click();
  await dialog.getByRole("button", { name: "Extend" }).click();
  await expect(dialog).toBeHidden();
  await expect(ownerPage.getByText(/Room time extended/)).toBeVisible();
  expect(bodies).toEqual([JSON.stringify({ addMinutes: 10 })]);

  // 2 + 10 minutes, minus the seconds this test took.
  expect(await countdownSeconds(ownerPage)).toBeGreaterThan(11 * 60);
  await expect(ownerBanner).toBeHidden();
  // The guest picks up the new expiry on its next feed poll (every 3 s).
  await expect.poll(() => countdownSeconds(guestPage), { timeout: 10_000 }).toBeGreaterThan(11 * 60);
  await expect(guestBanner).toBeHidden();

  await owner.close();
  await guest.close();
});

test("the owner extends from the room options menu on desktop", async ({ page }) => {
  await createRoom(page, 10);
  await enterNickname(page, "Aarav");
  await expect(page.getByTestId("expiring-banner")).toHaveCount(0);
  await page.getByRole("button", { name: "Room options" }).click();
  await page.getByRole("menuitem", { name: "Extend time" }).click();
  const dialog = page.getByRole("dialog", { name: "Extend room time" });
  // 10 + 120 would pass the 2-hour max: the server caps it and says so.
  await dialog.getByRole("radio", { name: "Custom" }).click();
  await dialog.getByLabel("Minutes").fill("120");
  await dialog.getByRole("button", { name: "Extend" }).click();
  await expect(page.getByText(/Room time extended: 2 hours left/)).toBeVisible();
  const s = await countdownSeconds(page);
  expect(s).toBeGreaterThan(119 * 60);
  // Up to a second or two over, from rounding up and the clock-offset estimate.
  expect(s).toBeLessThanOrEqual(120 * 60 + 2);

  // Already at the max.
  await page.getByRole("button", { name: "Room options" }).click();
  await page.getByRole("menuitem", { name: "Extend time" }).click();
  await dialog.getByRole("button", { name: "Extend" }).click();
  await expect(page.getByText(/already has the most time/)).toBeVisible();
});

// The phone's viewport and touch, without its browser type (that would need its own worker).
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
const pixel7 = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch };

test.describe("phone", () => {
  test.use(pixel7);

  test("the owner extends from the room options menu", async ({ page }) => {
    await createRoom(page, 5);
    await enterNickname(page, "Aarav");
    await page.getByRole("button", { name: "Room options" }).click();
    await page.getByRole("menuitem", { name: "Extend time" }).click();
    const dialog = page.getByRole("dialog", { name: "Extend room time" });
    await dialog.getByRole("radio", { name: "30 min" }).click();
    await dialog.getByRole("button", { name: "Extend" }).click();
    await expect(dialog).toBeHidden();
    expect(await countdownSeconds(page)).toBeGreaterThan(34 * 60);
    // No sideways scroll with the dialog's picker on a narrow screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

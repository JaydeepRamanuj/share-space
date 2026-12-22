import { expect, test, type Page } from "@playwright/test";

async function createRoom(page: Page, minutes?: number) {
  await page.goto("/");
  if (minutes !== undefined) {
    await page.getByRole("radio", { name: "Custom" }).click();
    await page.getByLabel("Minutes").fill(String(minutes));
  }
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/room\/[A-Za-z0-9_-]{22}#.+/);
  return page.url();
}

async function enterNickname(page: Page, name: string) {
  await expect(page.getByRole("heading", { name: "Join the room" })).toBeVisible();
  await page.getByLabel("Your nickname").fill(name);
  await page.getByRole("button", { name: "Enter room" }).click();
  await expect(page.getByRole("heading", { name: "Join the room" })).toBeHidden();
}

test("create a room, open it in a second browser, both see the same room and countdown", async ({ browser }) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  const link = await createRoom(ownerPage);
  await enterNickname(ownerPage, "Aarav");
  await expect(ownerPage.getByTestId("feed-empty")).toBeVisible();
  await expect(ownerPage.getByTestId("invite-qr")).toBeVisible();

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await expect(guestPage.getByText(/You've been invited · 10 min left/)).toBeVisible();
  await enterNickname(guestPage, "Mia");
  await expect(guestPage.getByTestId("feed-empty")).toBeVisible();

  const roomId = new URL(link).pathname.split("/").pop()!;
  const short = `${roomId.slice(0, 4)}…${roomId.slice(-2)}`;
  await expect(ownerPage.getByText(short)).toBeVisible();
  await expect(guestPage.getByText(short)).toBeVisible();

  // Both countdowns agree to within a couple of seconds.
  const toSeconds = (s: string) => {
    const parts = s.match(/[\d:]+/)![0].split(":").map(Number);
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  };
  const [a, b] = await Promise.all([
    ownerPage.getByTestId("room-countdown").innerText(),
    guestPage.getByTestId("room-countdown").innerText(),
  ]);
  expect(Math.abs(toSeconds(a) - toSeconds(b))).toBeLessThanOrEqual(2);
  expect(toSeconds(a)).toBeGreaterThan(9 * 60);

  // The nickname is remembered for next time.
  const guestPage2 = await guest.newPage();
  await guestPage2.goto(link);
  await expect(guestPage2.getByLabel("Your nickname")).toHaveValue("Mia");

  await owner.close();
  await guest.close();
});

test("the invite link copies with its key", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const link = await createRoom(page);
  await enterNickname(page, "Owner");
  await page.getByRole("complementary").getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("complementary").getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await ctx.close();
});

test("unknown room shows not found", async ({ page }) => {
  await page.goto("/room/AbCdEfGhIjKlMnOpQrSt_-#key");
  await expect(page.getByTestId("room-status-not_found")).toBeVisible();
});

test("join box rejects a link without its key", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Room link").fill("https://share-space.app/room/AbCdEfGhIjKlMnOpQrSt_-");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText("This link is missing its key. Ask for the full link.")).toBeVisible();
});

test("a 1-minute room shows the expired screen at zero and the API returns 410", async ({ page, request }) => {
  test.setTimeout(150_000);
  const link = await createRoom(page, 1);
  await enterNickname(page, "Tester");
  await expect(page.getByTestId("room-countdown")).toHaveAttribute("data-warning", "true");
  await expect(page.getByTestId("room-status-expired")).toBeVisible({ timeout: 75_000 });
  await expect(page.getByRole("heading", { name: "This room has expired" })).toBeVisible();

  const roomId = new URL(link).pathname.split("/").pop()!;
  const res = await request.get(`/api/rooms/${roomId}`);
  expect(res.status()).toBe(410);
});

import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["Pixel 7"] });

test("phone: full-screen nickname step, then invite sheet with QR", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/room\//);

  // Full-screen step, not a dialog.
  await expect(page.getByRole("heading", { name: "Join the room", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("Your nickname").fill("Phone");
  await page.getByRole("button", { name: "Enter room" }).click();

  await expect(page.getByTestId("feed-empty")).toBeVisible();
  await page.getByRole("button", { name: "Invite" }).click();
  const sheet = page.getByRole("dialog", { name: "Invite people" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("invite-qr")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Copy link" })).toBeVisible();
});

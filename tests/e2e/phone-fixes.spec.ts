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

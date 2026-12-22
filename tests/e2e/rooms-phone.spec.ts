import { devices, expect, test } from "@playwright/test";
import { createRoom } from "./helpers";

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

test("phone composer sends with the button; Enter adds a line", async ({ page }) => {
  await createRoom(page);
  await page.getByLabel("Your nickname").fill("Phone");
  await page.getByRole("button", { name: "Enter room" }).click();
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("first");
  await box.press("Enter");
  await box.pressSequentially("second");
  await expect(page.getByTestId("feed-item")).toHaveCount(0);
  await page.getByRole("button", { name: "Send" }).click();
  const text = page.getByTestId("feed-item-text");
  await expect(text).toHaveText("first\nsecond");
  await expect(page.getByTestId("feed-item")).toHaveAttribute("data-status", "sent");
  await expect(page.getByText("now", { exact: true })).toBeVisible();
});

test("phone: + menu opens snippet mode with a language picker", async ({ page }) => {
  await createRoom(page);
  await page.getByLabel("Your nickname").fill("Phone");
  await page.getByRole("button", { name: "Enter room" }).click();
  await page.getByRole("button", { name: "Add files or a snippet" }).click();
  await page.getByRole("menuitem", { name: "Code snippet" }).click();
  await page.getByTestId("snippet-language").click();
  await page.getByRole("option", { name: "Python" }).click();
  await page.getByRole("textbox", { name: "Code snippet" }).fill("print('hi')");
  await page.getByRole("button", { name: "Send snippet" }).click();
  const card = page.getByTestId("snippet-card");
  await expect(card.getByTestId("text-card-badge")).toHaveText("Python");
  await expect(card.getByTestId("code-view")).toHaveAttribute("data-highlighted", "true");
});

test("phone: the owner deletes the room from the options menu", async ({ page }) => {
  await createRoom(page);
  await page.getByLabel("Your nickname").fill("Phone");
  await page.getByRole("button", { name: "Enter room" }).click();
  await expect(page.getByTestId("feed-empty")).toBeVisible();
  // The side card is desktop-only; the header menu is how phones reach it.
  await expect(page.getByTestId("owner-panel")).toBeHidden();
  await page.getByRole("button", { name: "Room options" }).click();
  await page.getByRole("menuitem", { name: "Delete room" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete room" }).click();
  await expect(page.getByTestId("room-status-deleted")).toBeVisible();
});

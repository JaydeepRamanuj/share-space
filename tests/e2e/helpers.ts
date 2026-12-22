import { expect, type Page } from "@playwright/test";

export async function createRoom(page: Page, minutes?: number) {
  await page.goto("/");
  if (minutes !== undefined) {
    await page.getByRole("radio", { name: "Custom" }).click();
    await page.getByLabel("Minutes").fill(String(minutes));
  }
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/room\/[A-Za-z0-9_-]{22}/);
  const roomId = roomIdOf(page.url());
  // The key is dropped from the address bar once read (D-009) and kept in sessionStorage.
  await expect(page).toHaveURL(new RegExp(`/room/${roomId}$`));
  const key = await page.evaluate((id) => sessionStorage.getItem(`share-space:key:${id}`), roomId);
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return `${new URL(page.url()).origin}/room/${roomId}#${key}`;
}

export async function enterNickname(page: Page, name: string) {
  await expect(page.getByRole("heading", { name: "Join the room" })).toBeVisible();
  await page.getByLabel("Your nickname").fill(name);
  await page.getByRole("button", { name: "Enter room" }).click();
  await expect(page.getByRole("heading", { name: "Join the room" })).toBeHidden();
}

export const roomIdOf = (link: string) => new URL(link).pathname.split("/").pop()!;

/** Type into the composer and press Enter (desktop sends on Enter). */
export async function sendMessage(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(text);
  await box.press("Enter");
}

export const feedItem = (page: Page, text: string) =>
  page.getByTestId("feed-item").filter({ has: page.getByTestId("feed-item-text").getByText(text, { exact: true }) });

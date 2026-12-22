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

/** Pick files with the desktop composer's File tab. */
export async function pickFiles(page: Page, files: Array<{ name: string; buffer: Buffer; mimeType?: string }>) {
  await page.getByRole("tab", { name: "File" }).click();
  await page.getByTestId("file-input").setInputFiles(
    files.map((f) => ({ name: f.name, mimeType: f.mimeType ?? "application/octet-stream", buffer: f.buffer })),
  );
}

export const fileCard = (page: Page, name: string) =>
  page.getByTestId("file-card").filter({ has: page.getByTestId("file-name").getByText(name, { exact: true }) });

/** Wait until an upload is stored (its download button appears). */
export async function waitStored(page: Page, name: string) {
  await expect(fileCard(page, name).getByRole("button", { name: `Download ${name}` })).toBeVisible({
    timeout: 60_000,
  });
}

/** Read one room entry from the on-device IndexedDB store (Phase 12). */
export function storedRoom(page: Page, roomId: string) {
  return page.evaluate(
    (id) =>
      new Promise<Record<string, unknown> | null>((resolve, reject) => {
        const open = indexedDB.open("share-space");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("rooms")) return resolve(null);
          const req = db.transaction("rooms").objectStore("rooms").get(id);
          req.onsuccess = () => resolve((req.result as Record<string, unknown>) ?? null);
          req.onerror = () => reject(req.error);
        };
      }),
    roomId,
  );
}

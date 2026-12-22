import { randomBytes } from "node:crypto";
import { access } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  createRoom,
  enterNickname,
  feedItem,
  fileCard,
  pickFiles,
  roomIdOf,
  sendMessage,
  storedRoom,
  waitStored,
} from "./helpers";

/** The local blob driver stores a room's blobs under .data/blobs/<roomId>/ (server cwd). */
const blobDir = (roomId: string) => path.join(process.cwd(), ".data", "blobs", roomId);
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

test("a forged cleanup call gets 401 and deletes nothing", async ({ page, request }) => {
  const link = await createRoom(page);
  await enterNickname(page, "Owner");
  await sendMessage(page, "still here");
  await expect(feedItem(page, "still here")).toHaveAttribute("data-status", "sent");
  const roomId = roomIdOf(link);

  const attempts: Array<Record<string, string>> = [{}, { "upstash-signature": "forged.jwt.value" }];
  for (const headers of attempts) {
    const res = await request.post("/api/cleanup", { data: { roomId, sweep: 1 }, headers });
    expect(res.status()).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
  }
  await page.reload();
  await expect(feedItem(page, "still here")).toBeVisible();
});

test("after expiry the room's blobs and data are deleted", async ({ page, request }) => {
  test.setTimeout(150_000);
  const link = await createRoom(page, 1);
  const roomId = roomIdOf(link);
  await enterNickname(page, "Tester");
  await sendMessage(page, "short-lived");
  await pickFiles(page, [{ name: "notes.bin", buffer: randomBytes(2048) }]);
  await waitStored(page, "notes.bin");
  expect(await exists(blobDir(roomId))).toBe(true);

  await expect(page.getByTestId("room-status-expired")).toBeVisible({ timeout: 75_000 });
  // The local scheduler's first sweep runs at expiresAt.
  await expect.poll(() => exists(blobDir(roomId)), { timeout: 15_000 }).toBe(false);
  // Only a tombstone is left, so visitors still learn the room expired.
  const res = await request.get(`/api/rooms/${roomId}`);
  expect(res.status()).toBe(410);
  expect((await res.json()).error.message).toMatch(/expired/i);
});

test("the owner deletes the room for everyone", async ({ browser }) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  const link = await createRoom(ownerPage);
  const roomId = roomIdOf(link);
  await enterNickname(ownerPage, "Owner");
  await sendMessage(ownerPage, "delete me soon");
  await pickFiles(ownerPage, [{ name: "secret.bin", buffer: randomBytes(4096) }]);
  await waitStored(ownerPage, "secret.bin");
  await expect(ownerPage.getByTestId("owner-panel")).toBeVisible();

  // A second browser: a member, not the owner.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await enterNickname(guestPage, "Guest");
  await expect(feedItem(guestPage, "delete me soon")).toBeVisible();
  await expect(fileCard(guestPage, "secret.bin")).toBeVisible();
  await expect(guestPage.getByTestId("owner-panel")).toHaveCount(0);
  await expect(guestPage.getByRole("button", { name: "Room options" })).toHaveCount(0);

  // Cancel first: nothing happens.
  await ownerPage.getByRole("button", { name: "Room options" }).click();
  await ownerPage.getByRole("menuitem", { name: "Delete room" }).click();
  const dialog = ownerPage.getByRole("alertdialog");
  await expect(dialog.getByText("Delete this room for everyone?")).toBeVisible();
  await expect(dialog.getByText("All messages and files are removed now. This can't be undone.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(feedItem(ownerPage, "delete me soon")).toBeVisible();

  // Then delete from the owner card.
  await ownerPage.getByTestId("owner-panel").getByRole("button", { name: "Delete room" }).click();
  await dialog.getByRole("button", { name: "Delete room" }).click();
  await expect(ownerPage.getByTestId("room-status-deleted")).toBeVisible();
  // The owner token is dropped from this device, and the room moves to "Past rooms".
  await expect.poll(async () => (await storedRoom(ownerPage, roomId))?.ownerToken).toBeUndefined();
  expect((await storedRoom(ownerPage, roomId))?.key).toBeNull();
  expect(await exists(blobDir(roomId))).toBe(false);

  // The member's next poll finds the room deleted.
  await expect(guestPage.getByTestId("room-status-deleted")).toBeVisible({ timeout: 20_000 });
  await expect(guestPage.getByRole("heading", { name: "This room was deleted" })).toBeVisible();
  await expect(guestPage.getByText("delete me soon")).toHaveCount(0);

  // Opening the link again shows the same screen.
  const again = await guest.newPage();
  await again.goto(link);
  await expect(again.getByTestId("room-status-deleted")).toBeVisible();
  await owner.close();
  await guest.close();
});

import { expect, test, type Page, type Request } from "@playwright/test";
import { createRoom, enterNickname, feedItem, roomIdOf, sendMessage, storedRoom } from "./helpers";

const yourRooms = (page: Page) => page.getByRole("region", { name: "Your rooms" });

async function openProfile(page: Page) {
  await page.getByRole("button", { name: "Your info on this device" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Your info on this device" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("a created room is listed on home with Owner, opens from the list, and Forget removes it", async ({ page }) => {
  const link = await createRoom(page);
  const roomId = roomIdOf(link);
  const short = `${roomId.slice(0, 4)}…${roomId.slice(-2)}`;
  await enterNickname(page, "Aarav");
  await expect(page.getByTestId("feed-empty")).toBeVisible();

  await page.goto("/");
  const card = yourRooms(page);
  await expect(card.getByText("Stored only in this browser. Never sent to our server. Clearing site data removes it.")).toBeVisible();
  const row = card.getByRole("listitem").filter({ hasText: short });
  await expect(row).toBeVisible();
  await expect(row.getByText("Owner")).toBeVisible();
  await expect(row.getByText(/\d+ min left/)).toBeVisible();

  // Open rebuilds /room/<id>#<key>; the nickname comes from the profile, and the owner
  // token from the store (Room options shows Delete room).
  await row.getByRole("link", { name: /^Open/ }).click();
  await expect(page).toHaveURL(new RegExp(`/room/${roomId}$`));
  await expect(page.getByTestId("feed-empty")).toBeVisible();
  await page.getByRole("button", { name: "Room options" }).click();
  await expect(page.getByRole("menuitem", { name: "Delete room" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/");
  await yourRooms(page).getByRole("button", { name: `Forget Room ${short}` }).click();
  await expect(yourRooms(page).getByText("Rooms you create or join on this device show up here.")).toBeVisible();
  expect(await storedRoom(page, roomId)).toBeNull();
});

test("a joined room is listed after the nickname step, as a member", async ({ browser }) => {
  const owner = await browser.newContext();
  const link = await createRoom(await owner.newPage());
  const roomId = roomIdOf(link);
  const short = `${roomId.slice(0, 4)}…${roomId.slice(-2)}`;

  const guest = await browser.newContext();
  const page = await guest.newPage();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Join the room" })).toBeVisible();
  // Not stored before the nickname step.
  expect(await storedRoom(page, roomId)).toBeNull();
  await enterNickname(page, "Mia");
  await expect.poll(async () => (await storedRoom(page, roomId))?.role).toBe("member");

  // A new tab: the room is listed and opens from the list, and the display name
  // pre-fills its nickname step.
  const tab = await guest.newPage();
  await tab.goto("/");
  const row = yourRooms(tab).getByRole("listitem").filter({ hasText: short });
  await expect(row).toBeVisible();
  await expect(row.getByText("Owner")).toHaveCount(0);
  await row.getByRole("link", { name: /^Open/ }).click();
  await expect(tab.getByLabel("Your nickname")).toHaveValue("Mia");

  await owner.close();
  await guest.close();
});

test("turning remember-rooms off empties the list, and new rooms aren't stored", async ({ page }) => {
  const link = await createRoom(page);
  await enterNickname(page, "Aarav");
  await page.goto("/");
  await expect(yourRooms(page).getByRole("list", { name: "Live rooms" })).toBeVisible();

  const toggle = yourRooms(page).getByRole("switch", { name: "Remember rooms on this device" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(yourRooms(page).getByText("Rooms aren't remembered on this device.")).toBeVisible();
  expect(await storedRoom(page, roomIdOf(link))).toBeNull();

  // A new room is not stored, but its owner can still delete it from this tab.
  const link2 = await createRoom(page);
  await expect(page.getByTestId("feed-empty")).toBeVisible();
  expect(await storedRoom(page, roomIdOf(link2))).toBeNull();
  await page.getByRole("button", { name: "Room options" }).click();
  await expect(page.getByRole("menuitem", { name: "Delete room" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/");
  await expect(yourRooms(page).getByText("Rooms aren't remembered on this device.")).toBeVisible();
  // The setting sticks after a reload.
  await page.reload();
  await expect(yourRooms(page).getByRole("switch", { name: "Remember rooms on this device" })).not.toBeChecked();
});

test("the avatar shows on another device, and the server never sees name, avatar or key", async ({ browser }) => {
  const owner = await browser.newContext();
  const page = await owner.newPage();
  const bodies: string[] = [];
  const urls: string[] = [];
  const record = (r: Request) => {
    urls.push(r.url());
    const body = r.postData();
    if (body) bodies.push(body);
    const headers = Object.values(r.headers()).join("\n");
    bodies.push(headers);
  };
  page.on("request", record);

  await page.goto("/");
  const dialog = await openProfile(page);
  await expect(dialog.getByText("Stored only in this browser. Never sent to our server. Clearing site data removes it.")).toBeVisible();
  await dialog.getByLabel("Display name").fill("Zed Fox");
  await dialog.getByRole("radio", { name: "Emoji" }).click();
  await dialog.getByRole("radio", { name: "🦊" }).click();
  await dialog.getByRole("radio", { name: "teal" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  // The profile name skips the nickname step for the creator.
  const link = await createRoom(page);
  const key = new URL(link).hash.slice(1);
  await expect(page.getByTestId("feed-empty")).toBeVisible();
  await sendMessage(page, "hello from the fox");
  await expect(feedItem(page, "hello from the fox")).toBeVisible();
  await expect(feedItem(page, "hello from the fox").getByText("🦊")).toBeVisible();

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await enterNickname(guestPage, "Mia");
  const item = feedItem(guestPage, "hello from the fox");
  await expect(item).toBeVisible();
  await expect(item.getByText("Zed Fox")).toBeVisible();
  await expect(item.getByText("🦊")).toBeVisible();

  const sent = [...bodies, ...urls].join("\n");
  expect(sent).not.toContain("Zed Fox");
  expect(sent).not.toContain("🦊");
  expect(sent).not.toContain(encodeURIComponent("🦊"));
  expect(bodies.join("\n")).not.toContain("teal");
  expect(sent).not.toContain(key);
  expect(sent).not.toContain("hello from the fox");

  await owner.close();
  await guest.close();
});

test("the old localStorage nickname is migrated; clear everything removes it all", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("share-space:nick", "Legacy Name"));
  // A fresh database: the migration runs on the next load.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase("share-space");
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      }),
  );
  await page.reload();
  let dialog = await openProfile(page);
  await expect(dialog.getByLabel("Display name")).toHaveValue("Legacy Name");
  await page.keyboard.press("Escape");

  // An expired room shows under Past rooms with no key, and Clear removes it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("share-space");
        open.onsuccess = () => {
          const tx = open.result.transaction("rooms", "readwrite");
          tx.objectStore("rooms").put({
            roomId: "pastroom0000000000000x",
            key: "k".repeat(43),
            role: "member",
            createdAt: Date.now() - 3_600_000,
            expiresAt: Date.now() - 60_000,
            lastOpenedAt: Date.now() - 3_600_000,
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  const card = yourRooms(page);
  await card.getByRole("button", { name: "Past rooms (1)" }).click();
  await expect(card.getByRole("list", { name: "Past rooms" }).getByText("Room past…0x")).toBeVisible();
  // The panel really opens: toBeVisible ignores overflow clipping, so check the panel is tall
  // enough to show its Clear button (it once stayed a few pixels high).
  await expect
    .poll(() =>
      card.locator('[data-slot="accordion-content"]').evaluate((panel) => {
        const clear = [...panel.querySelectorAll("button")].find((b) => b.textContent === "Clear");
        return !!clear && clear.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom;
      }),
    )
    .toBe(true);
  expect((await storedRoom(page, "pastroom0000000000000x"))?.key).toBeNull();
  await card.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(card.getByRole("button", { name: /Past rooms/ })).toHaveCount(0);

  dialog = await openProfile(page);
  await dialog.getByRole("button", { name: "Clear everything on this device" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Clear everything" }).click();
  await expect(dialog.getByLabel("Display name")).toHaveValue("");
  expect(await page.evaluate(() => localStorage.getItem("share-space:nick"))).toBeNull();

  // Not migrated back in on the next load.
  await page.reload();
  dialog = await openProfile(page);
  await expect(dialog.getByLabel("Display name")).toHaveValue("");
});

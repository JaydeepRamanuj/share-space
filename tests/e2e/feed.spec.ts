import { expect, test } from "@playwright/test";
import { createRoom, enterNickname, feedItem, roomIdOf, sendMessage } from "./helpers";

test("two browsers exchange messages within about 3 seconds", async ({ browser }) => {
  const a = await browser.newContext();
  const pageA = await a.newPage();
  const link = await createRoom(pageA);
  await enterNickname(pageA, "Aarav");
  await expect(pageA.getByTestId("feed-empty")).toBeVisible();

  const b = await browser.newContext();
  const pageB = await b.newPage();
  await pageB.goto(link);
  await enterNickname(pageB, "Mia Lopez");

  await sendMessage(pageA, "Hello from Aarav");
  const mine = feedItem(pageA, "Hello from Aarav");
  await expect(mine).toHaveAttribute("data-status", "sent");
  await expect(mine.getByText("You", { exact: true })).toBeVisible();
  await expect(pageA.getByRole("textbox", { name: "Message" })).toHaveValue("");

  // Polling every 3 s: allow a little more than one interval.
  const seen = feedItem(pageB, "Hello from Aarav");
  await expect(seen).toBeVisible({ timeout: 4_500 });
  await expect(seen.getByText("Aarav", { exact: true })).toBeVisible();
  await expect(seen.getByText("just now")).toBeVisible();
  await expect(seen.getByText("AA", { exact: true })).toBeVisible();

  // Shift+Enter adds a line; Enter sends.
  const box = pageB.getByRole("textbox", { name: "Message" });
  await box.fill("line one");
  await box.press("Shift+Enter");
  await box.pressSequentially("line two");
  await box.press("Enter");
  const reply = pageA.getByTestId("feed-item-text").filter({ hasText: "line one" });
  await expect(reply).toBeVisible({ timeout: 4_500 });
  expect(await reply.innerText()).toBe("line one\nline two");
  await expect(
    pageA.getByTestId("feed-item").filter({ has: reply }).getByText("ML", { exact: true }),
  ).toBeVisible();

  // Order is the same on both sides.
  const order = async (p: typeof pageA) => p.getByTestId("feed-item-text").allInnerTexts();
  expect(await order(pageA)).toEqual(await order(pageB));

  await a.close();
  await b.close();
});

test("messages persist after the sender closes the tab", async ({ browser }) => {
  const sender = await browser.newContext();
  const page = await sender.newPage();
  const link = await createRoom(page);
  await enterNickname(page, "Sender");
  await sendMessage(page, "Still here after I leave");
  await expect(feedItem(page, "Still here after I leave")).toHaveAttribute("data-status", "sent");
  await sender.close();

  const reader = await browser.newContext();
  const readerPage = await reader.newPage();
  await readerPage.goto(link);
  await enterNickname(readerPage, "Reader");
  const item = feedItem(readerPage, "Still here after I leave");
  await expect(item).toBeVisible();
  await expect(item.getByText("Sender", { exact: true })).toBeVisible();
  await reader.close();
});

test("copy a message", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await createRoom(page);
  await enterNickname(page, "Copier");
  await sendMessage(page, "copy me please");
  const item = feedItem(page, "copy me please");
  await item.getByRole("button", { name: "Copy message" }).click();
  await expect(item.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("copy me please");
  await ctx.close();
});

test("a failed send can be retried, and going offline shows a banner", async ({ page, context }) => {
  await createRoom(page);
  await enterNickname(page, "Flaky");

  await page.route("**/api/rooms/*/items", (route) =>
    route.request().method() === "POST" ? route.abort("internetdisconnected") : route.fallback(),
  );
  await sendMessage(page, "will fail first");
  const item = feedItem(page, "will fail first");
  await expect(item).toHaveAttribute("data-status", "failed");
  await expect(item.getByRole("alert")).toContainText("offline");
  await page.unroute("**/api/rooms/*/items");
  await item.getByRole("button", { name: "Retry" }).click();
  await expect(item).toHaveAttribute("data-status", "sent");
  await expect(page.getByTestId("feed-item")).toHaveCount(1);

  await context.setOffline(true);
  await expect(page.getByTestId("feed-offline")).toBeVisible({ timeout: 5_000 });
  await context.setOffline(false);
  await expect(page.getByTestId("feed-offline")).toBeHidden({ timeout: 12_000 });
});

test("an oversized message is refused before sending", async ({ page }) => {
  await createRoom(page);
  await enterNickname(page, "Big");
  await page.getByRole("textbox", { name: "Message" }).fill("a".repeat(500 * 1024 + 1));
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/This message is too long/)).toBeVisible();
  await expect(page.getByTestId("feed-item")).toHaveCount(0);
});

test("posting after expiry fails with a clear message", async ({ page, request }) => {
  test.setTimeout(150_000);
  const link = await createRoom(page, 1);
  await enterNickname(page, "Late");
  await sendMessage(page, "before expiry");
  await expect(feedItem(page, "before expiry")).toHaveAttribute("data-status", "sent");

  await expect(page.getByTestId("room-status-expired")).toBeVisible({ timeout: 75_000 });
  const res = await request.post(`/api/rooms/${roomIdOf(link)}/items`, {
    data: { id: "AbCdEfGhIjKlMnOpQrSt_-", meta: JSON.stringify({ nickname: "Late", type: "text" }), body: "after" },
  });
  expect(res.status()).toBe(410);
  expect((await res.json()).error.message).toBe("This room has expired.");
});

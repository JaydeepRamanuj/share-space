import { expect, test } from "@playwright/test";
import { createRoom, enterNickname, feedItem, roomIdOf, sendMessage } from "./helpers";

test("only ciphertext leaves the browser; the key never reaches the server", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ""}`);
  });
  const received: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/rooms/")) received.push(await r.text().catch(() => ""));
  });

  const link = await createRoom(page);
  const key = new URL(link).hash.slice(1);
  await enterNickname(page, "Zeynep Secret");
  await sendMessage(page, "plaintext-canary 42");
  await expect(feedItem(page, "plaintext-canary 42")).toHaveAttribute("data-status", "sent");
  // Let a poll or two come back with the item.
  await page.waitForTimeout(3_500);

  const all = [...sent, ...received].join("\n");
  expect(sent.some((s) => s.includes("/items") && s.includes("x-room-token"))).toBe(true);
  for (const secret of ["plaintext-canary", "Zeynep", key]) expect(all).not.toContain(secret);
  await ctx.close();
});

test("pages and API responses send Referrer-Policy: no-referrer", async ({ request }) => {
  for (const path of ["/", "/room/AbCdEfGhIjKlMnOpQrSt_-", "/api/rooms/AbCdEfGhIjKlMnOpQrSt_-"]) {
    const res = await request.get(path);
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  }
});

test("the key is removed from the address bar, survives a reload, and Copy link rebuilds it", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  const link = await createRoom(page);
  await enterNickname(page, "Reloader");
  await sendMessage(page, "before reload");
  await expect(feedItem(page, "before reload")).toHaveAttribute("data-status", "sent");

  await page.reload();
  expect(new URL(page.url()).hash).toBe("");
  await expect(feedItem(page, "before reload")).toBeVisible();

  await page.getByRole("complementary").getByRole("button", { name: "Copy link" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await ctx.close();
});

test("a link without its #key can't read or post", async ({ browser, request }) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  const link = await createRoom(ownerPage);
  await enterNickname(ownerPage, "Owner");
  await sendMessage(ownerPage, "for key holders only");
  await expect(feedItem(ownerPage, "for key holders only")).toHaveAttribute("data-status", "sent");

  const roomId = roomIdOf(link);
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(`/room/${roomId}`);
  await expect(guestPage.getByTestId("room-status-missing_key")).toBeVisible();
  await expect(guestPage.getByRole("heading", { name: "This link is missing its key" })).toBeVisible();
  await expect(guestPage.getByText("for key holders only")).toHaveCount(0);

  // Straight to the API without the token: 401 on every room route.
  expect((await request.get(`/api/rooms/${roomId}`)).status()).toBe(401);
  expect((await request.get(`/api/rooms/${roomId}/items`)).status()).toBe(401);
  const post = await request.post(`/api/rooms/${roomId}/items`, {
    data: { id: "AbCdEfGhIjKlMnOpQrSt_-", meta: "bWV0YQ", body: "Ym9keQ" },
  });
  expect(post.status()).toBe(401);
  await owner.close();
  await guest.close();
});

test("a link with the wrong key shows the wrong-key screen", async ({ browser }) => {
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  const link = await createRoom(ownerPage);
  const roomId = roomIdOf(link);

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  // A well-formed key that isn't this room's.
  await guestPage.goto(`/room/${roomId}#${"A".repeat(43)}`);
  await expect(guestPage.getByTestId("room-status-wrong_key")).toBeVisible();
  // A malformed key.
  const guestPage2 = await guest.newPage();
  await guestPage2.goto(`/room/${roomId}#nope`);
  await expect(guestPage2.getByTestId("room-status-wrong_key")).toBeVisible();
  await owner.close();
  await guest.close();
});

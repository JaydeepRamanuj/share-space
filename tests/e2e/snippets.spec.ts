import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { createRoom, enterNickname } from "./helpers";

/**
 * Markdown and code snippets (docs/specs/12-v2-improvements.md, Phase 11): markdown pasted as
 * a message is sent as a Markdown snippet, pasted code gets its language detected by the lazily
 * loaded highlight.js, and the other device renders what the sender picked.
 */

const MARKDOWN = "# Trip plan\n\n- Pack **light**\n- Read [the guide](https://example.org/guide)\n";

const TYPESCRIPT = `interface Room {
  id: string;
  expiresAt: number;
}

export function timeLeft(room: Room, now: number): number {
  const left: number = room.expiresAt - now;
  return Math.max(0, left);
}
`;

/**
 * Paste `text` like a user would: a paste event with clipboard data, then, unless a handler
 * took it over, the text is inserted at the caret (synthetic paste events insert nothing).
 */
async function paste(page: Page, box: Locator, text: string) {
  await box.focus();
  const handled = await box.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    return !el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
  if (!handled) await page.keyboard.insertText(text);
}

/** Built client chunks that hold highlight.js core (found by a string only it contains). */
function hljsChunks(): string[] {
  const dir = path.join(process.cwd(), ".next", "static", "chunks");
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js") && readFileSync(p, "utf8").includes("Falling back to no-highlight mode"))
        out.push(e.name);
    }
  };
  walk(dir);
  return out;
}

async function newRoom(page: Page) {
  const link = await createRoom(page);
  await enterNickname(page, "Aarav");
  return link;
}

async function openAsSecondDevice(page: Page, link: string) {
  const ctx = await page.context().browser()!.newContext();
  const page2 = await ctx.newPage();
  await page2.goto(link);
  await enterNickname(page2, "Mia");
  return { ctx, page2 };
}

test("pasted markdown is sent as a Markdown snippet and renders on the other device", async ({ page }) => {
  const link = await newRoom(page);
  const message = page.getByRole("textbox", { name: "Message" });
  await paste(page, message, MARKDOWN);

  // The composer switched to the snippet tab with Markdown selected and the hint showing.
  await expect(page.getByRole("tab", { name: "Code snippet" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("snippet-language")).toHaveText("Markdown");
  await expect(page.getByTestId("markdown-hint")).toHaveText("Sent as Markdown · Change");
  const box = page.getByRole("textbox", { name: "Code snippet" });
  await expect(box).toHaveValue(MARKDOWN);
  await page.getByRole("button", { name: "Send snippet" }).click();

  const card = page.getByTestId("snippet-card");
  await expect(card.getByTestId("text-card-badge")).toHaveText("Markdown");
  await expect(card.getByTestId("markdown-view").getByRole("heading", { name: "Trip plan" })).toBeVisible();
  await expect(page.getByTestId("markdown-hint")).toHaveCount(0);

  const { ctx, page2 } = await openAsSecondDevice(page, link);
  const card2 = page2.getByTestId("snippet-card");
  await expect(card2.getByTestId("text-card-badge")).toHaveText("Markdown");
  await expect(card2.getByTestId("markdown-view").getByRole("heading", { name: "Trip plan" })).toBeVisible();
  await expect(card2.getByTestId("markdown-view").locator("strong")).toHaveText("light");
  // Same Rendered/Raw toggle as .md files.
  await card2.getByRole("radio", { name: "Raw" }).click();
  await expect(card2.getByTestId("code-view")).toContainText("# Trip plan");
  await ctx.close();
});

test("Change sends pasted markdown as a plain message instead", async ({ page }) => {
  await newRoom(page);
  await paste(page, page.getByRole("textbox", { name: "Message" }), MARKDOWN);
  await page.getByRole("button", { name: /^Change/ }).click();
  await expect(page.getByRole("tab", { name: "Text" })).toHaveAttribute("aria-selected", "true");
  const message = page.getByRole("textbox", { name: "Message" });
  await expect(message).toHaveValue(MARKDOWN);
  await message.press("Enter");
  await expect(page.getByTestId("feed-item-text")).toContainText("# Trip plan");
  await expect(page.getByTestId("snippet-card")).toHaveCount(0);
});

test("plain text pasted as a message stays a message", async ({ page }) => {
  await newRoom(page);
  const message = page.getByRole("textbox", { name: "Message" });
  await paste(page, message, "Hi,\nsee you at 5.\nBring snacks.");
  await expect(page.getByRole("tab", { name: "Text" })).toHaveAttribute("aria-selected", "true");
  await expect(message).toHaveValue("Hi,\nsee you at 5.\nBring snacks.");
});

test("pasted TypeScript is detected, highlight.js loads only on paste, the other device sees it highlighted", async ({
  page,
}) => {
  const chunks = hljsChunks();
  expect(chunks.length).toBeGreaterThan(0);
  const loaded: string[] = [];
  page.on("request", (r) => {
    const name = r.url().split("/").pop() ?? "";
    if (chunks.includes(name)) loaded.push(name);
  });

  const link = await newRoom(page);
  await page.getByRole("tab", { name: "Code snippet" }).click();
  // Not in the room page's first load.
  expect(loaded).toEqual([]);

  const box = page.getByRole("textbox", { name: "Code snippet" });
  await paste(page, box, TYPESCRIPT);
  await expect(page.getByTestId("snippet-language")).toHaveText("TypeScript");
  expect(loaded.length).toBeGreaterThan(0);
  await expect(box).toHaveValue(TYPESCRIPT);
  await page.getByRole("button", { name: "Send snippet" }).click();
  await expect(page.getByTestId("snippet-card").getByTestId("text-card-badge")).toHaveText("TypeScript");

  const { ctx, page2 } = await openAsSecondDevice(page, link);
  const card2 = page2.getByTestId("snippet-card");
  await expect(card2.getByTestId("text-card-badge")).toHaveText("TypeScript");
  const code = card2.getByTestId("code-view");
  await expect(code).toHaveAttribute("data-highlighted", "true");
  await expect(code).toHaveAttribute("data-lang", "typescript");
  await ctx.close();
});

test("a language picked by hand is kept on the next paste; Detect automatically detects again", async ({ page }) => {
  await newRoom(page);
  await page.getByRole("tab", { name: "Code snippet" }).click();
  const select = page.getByTestId("snippet-language");
  await select.click();
  await page.getByRole("option", { name: "Python" }).click();
  const box = page.getByRole("textbox", { name: "Code snippet" });
  await paste(page, box, TYPESCRIPT);
  await expect(box).toHaveValue(TYPESCRIPT);
  // Give a detection (if one wrongly ran) time to land.
  await page.waitForTimeout(500);
  await expect(select).toHaveText("Python");

  await select.click();
  await page.getByRole("option", { name: "Detect automatically" }).click();
  await expect(select).toHaveText("TypeScript");
});

test.describe("phone", () => {
  // Pixel 7 without defaultBrowserType, which can't be set inside a describe group.
  const pixel: Partial<(typeof devices)["Pixel 7"]> = { ...devices["Pixel 7"] };
  delete pixel.defaultBrowserType;
  test.use(pixel);

  test("pasted markdown switches the phone composer to a Markdown snippet", async ({ page }) => {
    await newRoom(page);
    await paste(page, page.getByRole("textbox", { name: "Message" }), MARKDOWN);
    await expect(page.getByTestId("markdown-hint")).toBeVisible();
    await expect(page.getByTestId("snippet-language")).toHaveText("Markdown");
    await expect(page.getByRole("textbox", { name: "Code snippet" })).toHaveValue(MARKDOWN);
    await page.getByRole("button", { name: "Send snippet" }).click();
    await expect(page.getByTestId("snippet-card").getByTestId("markdown-view")).toBeVisible();
  });
});

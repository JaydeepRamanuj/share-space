import { expect, test, type Page } from "@playwright/test";
import { createRoom, enterNickname, fileCard, pickFiles, sendMessage, waitStored } from "./helpers";

/**
 * Previews and snippets (docs/specs/05-previews.md) and the CSP (docs/specs/09-security.md).
 * Every test also checks that nothing shared ran: payloads set window.__xss if they execute.
 */

const REMOTE_HOST = "tracker.example";

/** The XSS payload set from spec 05 (plus a javascript: link). */
const XSS_MARKDOWN = [
  "# Notes heading",
  "",
  "<script>window.__xss = 'script'</script>",
  "",
  '<img src=x onerror="window.__xss = \'onerror\'">',
  "",
  `![tracking pixel](https://${REMOTE_HOST}/pixel.png)`,
  "",
  "[bad link](javascript:window.__xss='link') and [good link](https://example.org/page)",
  "",
  "- [x] done item",
].join("\n");

/** 1×1 transparent PNG. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

type Watch = { remote: string[]; csp: string[] };

/** Record requests to the fake tracker and any CSP violation printed to the console. */
function watch(page: Page): Watch {
  const w: Watch = { remote: [], csp: [] };
  page.on("request", (r) => {
    if (r.url().includes(REMOTE_HOST)) w.remote.push(r.url());
  });
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) w.csp.push(m.text());
  });
  return w;
}

async function expectInert(page: Page, w: Watch) {
  expect(await page.evaluate(() => (window as unknown as { __xss?: string }).__xss)).toBeUndefined();
  expect(w.remote).toEqual([]);
}

async function newRoom(page: Page) {
  const link = await createRoom(page);
  await enterNickname(page, "Aarav");
  return link;
}

async function upload(page: Page, name: string, content: string | Buffer, mimeType?: string) {
  await pickFiles(page, [{ name, buffer: typeof content === "string" ? Buffer.from(content) : content, mimeType }]);
  await waitStored(page, name);
  return fileCard(page, name);
}

test.describe("previews", () => {
  test("markdown with script, onerror and a remote image renders inert", async ({ page }) => {
    const w = watch(page);
    await newRoom(page);
    const card = await upload(page, "notes.md", XSS_MARKDOWN, "text/markdown");

    await expect(card).toHaveAttribute("data-preview", "markdown");
    const md = card.getByTestId("markdown-view");
    await expect(md.getByRole("heading", { name: "Notes heading" })).toBeVisible();
    await expect(md.locator("script, img, iframe, object, embed")).toHaveCount(0);
    await expect(md.getByTestId("blocked-image")).toHaveText("Remote image blocked");
    // Unsafe URLs are dropped; safe links open in a new tab without a referrer.
    await expect(md.getByText("bad link")).not.toHaveAttribute("href", /javascript:/i);
    const good = md.getByRole("link", { name: "good link" });
    await expect(good).toHaveAttribute("href", "https://example.org/page");
    await expect(good).toHaveAttribute("target", "_blank");
    await expect(good).toHaveAttribute("rel", "noopener noreferrer nofollow");
    await expect(md.getByRole("checkbox")).toBeChecked();

    // Raw shows the source as text.
    await card.getByRole("radio", { name: "Raw" }).click();
    await expect(card.getByTestId("code-view")).toContainText("<script>window.__xss = 'script'</script>");
    await expect(card.locator("script")).toHaveCount(0);

    await expectInert(page, w);
    expect(w.csp).toEqual([]);
  });

  test("the same payloads as a message and a markdown snippet stay inert", async ({ page }) => {
    const w = watch(page);
    await newRoom(page);
    await sendMessage(page, XSS_MARKDOWN);
    await expect(page.getByTestId("feed-item-text")).toContainText("<script>window.__xss = 'script'</script>");

    await page.getByRole("tab", { name: "Code snippet" }).click();
    await page.getByTestId("snippet-language").click();
    await page.getByRole("option", { name: "Markdown" }).click();
    const box = page.getByRole("textbox", { name: "Code snippet" });
    await box.fill(XSS_MARKDOWN);
    await box.press("Control+Enter");
    const snippet = page.getByTestId("snippet-card");
    await expect(snippet.getByTestId("markdown-view").getByRole("heading", { name: "Notes heading" })).toBeVisible();
    await expect(page.getByTestId("feed").locator("script, img")).toHaveCount(0);
    await expectInert(page, w);
  });

  test(".html and .svg files are shown as code", async ({ page }) => {
    const w = watch(page);
    await newRoom(page);
    const html = await upload(
      page,
      "page.html",
      "<!doctype html>\n<h1 id=injected>Injected</h1>\n<script>window.__xss = 'html'</script>\n",
      "text/html",
    );
    await expect(html).toHaveAttribute("data-preview", "html");
    const htmlCode = html.getByTestId("code-view");
    await expect(htmlCode).toContainText("<h1 id=injected>Injected</h1>");
    await expect(htmlCode).toHaveAttribute("data-highlighted", "true");
    await expect(page.locator("#injected")).toHaveCount(0);

    const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="window.__xss='svg-onload'"><script>window.__xss='svg-script'</script><image href="https://${REMOTE_HOST}/svg.png" width="10" height="10"/><rect width="40" height="40" fill="teal"/></svg>`;
    const svg = await upload(page, "logo.svg", svgSource, "image/svg+xml");
    await expect(svg).toHaveAttribute("data-preview", "svg");
    await expect(svg.getByTestId("code-view")).toContainText("<script>window.__xss='svg-script'</script>");
    await expect(page.getByTestId("feed").locator("svg[onload]")).toHaveCount(0);

    // "Image" draws it through <img> from a blob: URL only.
    await svg.getByRole("radio", { name: "Image" }).click();
    const img = svg.getByTestId("svg-image");
    await expect(img).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

    await expectInert(page, w);
    expect(w.csp).toEqual([]);
  });

  test("a 600 KB .txt is download-only", async ({ page }) => {
    await newRoom(page);
    const line = "0123456789 abcdefghij ".repeat(4) + "\n";
    const big = line.repeat(Math.ceil((600 * 1024) / line.length));
    const card = await upload(page, "big.txt", big, "text/plain");
    await expect(card).toHaveAttribute("data-preview", "too_big");
    await expect(card.getByTestId("file-note")).toHaveText(" · too large to preview");
    await expect(card.getByTestId("code-view")).toHaveCount(0);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      card.getByRole("button", { name: "Download big.txt" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("big.txt");
  });

  test("small text, code and unknown files", async ({ page }) => {
    await newRoom(page);
    const txt = await upload(page, "log.txt", "line one\nline two\n", "text/plain");
    await expect(txt).toHaveAttribute("data-preview", "text");
    await expect(txt.getByTestId("code-view")).toContainText("line two");
    await expect(txt.getByRole("button", { name: "Wrap long lines" })).toHaveAttribute("aria-pressed", "true");

    const py = await upload(page, "hello.py", "def hello():\n    return 'hi'\n");
    await expect(py.getByTestId("text-card-badge")).toHaveText("Python");
    await expect(py.getByTestId("code-view")).toHaveAttribute("data-highlighted", "true");

    const bin = await upload(page, "archive.zip", Buffer.from([0x50, 0x4b, 3, 4, 0, 0]));
    await expect(bin).toHaveAttribute("data-preview", "other");
    await expect(bin.getByTestId("file-note")).toHaveText(" · download only");
  });

  test("images preview from a blob: URL and open full size", async ({ page }) => {
    const w = watch(page);
    await newRoom(page);
    const card = await upload(page, "dot.png", PNG_1X1, "image/png");
    await expect(card).toHaveAttribute("data-preview", "image");
    const img = card.getByTestId("image-preview");
    await expect(img).toHaveAttribute("src", /^blob:/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    await card.getByRole("button", { name: "Open dot.png full size" }).click();
    await expect(page.getByRole("dialog").getByTestId("image-full")).toBeVisible();
    expect(w.csp).toEqual([]);
  });
});

test.describe("snippets", () => {
  test("language picker highlights, a second device sees it, download is snippet.ts", async ({ page, browser }) => {
    const w = watch(page);
    const link = await newRoom(page);
    await page.getByRole("tab", { name: "Code snippet" }).click();
    await page.getByTestId("snippet-language").click();
    await page.getByRole("option", { name: "TypeScript" }).click();
    const box = page.getByRole("textbox", { name: "Code snippet" });
    await box.fill("export async function encrypt(key: CryptoKey) {\n  return 42;\n}\n");
    // Enter adds a line in snippets; Ctrl+Enter sends.
    await box.press("Enter");
    await expect(page.getByTestId("snippet-card")).toHaveCount(0);
    await box.press("Control+Enter");

    const card = page.getByTestId("snippet-card");
    await expect(card.getByTestId("text-card-badge")).toHaveText("TypeScript");
    const code = card.getByTestId("code-view");
    await expect(code).toHaveAttribute("data-highlighted", "true");
    await expect(code).toHaveAttribute("data-lang", "typescript");
    // "export" gets a theme colour.
    const color = await code.getByText("export", { exact: true }).first().evaluate((el) => getComputedStyle(el).color);
    expect(color).not.toBe(await code.evaluate((el) => getComputedStyle(el).color));

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      card.getByRole("button", { name: "Download snippet" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("snippet.ts");

    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await page2.goto(link);
    await enterNickname(page2, "Mia");
    const card2 = page2.getByTestId("snippet-card");
    await expect(card2.getByTestId("text-card-badge")).toHaveText("TypeScript");
    await expect(card2.getByTestId("code-view")).toHaveAttribute("data-highlighted", "true");
    await expect(card2.getByTestId("code-view")).toContainText("return 42;");
    await ctx2.close();
    expect(w.csp).toEqual([]);
  });
});

test("pages send a nonce CSP and the security headers", async ({ page, request }) => {
  const res = await request.get("/");
  const csp = res.headers()["content-security-policy"];
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp).toContain("img-src 'self' blob: data:");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["permissions-policy"]).toBe("camera=(self), microphone=(), geolocation=()");
  // A fresh nonce per request.
  const again = (await request.get("/")).headers()["content-security-policy"];
  expect(again).not.toBe(csp);

  // The app hydrates under the policy: no violations, and the home page is interactive.
  const w = watch(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Create room" }).click();
  await page.waitForURL(/\/room\//);
  expect(w.csp).toEqual([]);

  const api = await request.get("/api/rooms/AAAAAAAAAAAAAAAAAAAAAA");
  expect(api.headers()["cache-control"]).toContain("no-store");
});

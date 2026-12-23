import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { devices, expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Direct transfer (docs/specs/07-direct-transfer.md). Two browser contexts on one machine,
 * signalling through the local PeerJS server that playwright.config.ts starts (D-033).
 */

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function openHost(browser: Browser, opts: { clock?: boolean } = {}) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  const page = await ctx.newPage();
  if (opts.clock) await page.clock.install();
  await page.goto("/direct?role=host");
  const pinEl = page.getByTestId("pin");
  await expect(pinEl).toBeVisible({ timeout: 20_000 });
  const pin = (await pinEl.getAttribute("data-pin")) as string;
  expect(pin).toMatch(/^[1-9]\d{5}$/);
  return { ctx, page, pin };
}

async function openGuest(browser: Browser, opts: { userAgent?: string } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...opts });
  const page = await ctx.newPage();
  await page.goto("/direct?role=guest");
  await expect(page.getByRole("heading", { name: "Enter the PIN from your phone" })).toBeVisible();
  return { ctx, page };
}

/** Types the PIN; the 6th digit submits automatically. */
async function enterPin(page: Page, pin: string) {
  await page.getByLabel("6-digit PIN").click();
  await page.keyboard.type(pin);
}

async function connectAndApprove(host: Page, guest: Page, pin: string) {
  await enterPin(guest, pin);
  await expect(guest.getByText("Waiting for your phone to approve…")).toBeVisible({ timeout: 20_000 });
  await expect(host.getByRole("heading", { name: "A computer wants to connect" })).toBeVisible({ timeout: 20_000 });
  const hostCode = await host.getByTestId("security-code").textContent();
  const guestCode = await guest.getByTestId("security-code").textContent();
  expect(hostCode).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  expect(guestCode).toBe(hostCode);
  await host.getByRole("button", { name: "Approve" }).click();
  await expect(host.getByText("Connected to computer")).toBeVisible();
  await expect(guest.getByText("Connected to your phone · direct, nothing stored")).toBeVisible();
}

test("PIN → approve → files and text both ways, hashes match", async ({ browser }) => {
  const host = await openHost(browser);
  const guest = await openGuest(browser);
  await connectAndApprove(host.page, guest.page, host.pin);

  // Computer → phone: a 1.5 MB file (many chunks).
  const big = randomBytes(1_500_000);
  await guest.page.getByLabel("Choose files").setInputFiles({ name: "photo.bin", mimeType: "application/octet-stream", buffer: big });
  const received = host.page.locator('[data-testid="transfer"][data-direction="in"]').filter({ hasText: "photo.bin" });
  await expect(received).toHaveAttribute("data-status", "done", { timeout: 30_000 });
  await expect(guest.page.locator('[data-testid="transfer"][data-direction="out"]')).toHaveAttribute("data-status", "done");
  const [download] = await Promise.all([
    host.page.waitForEvent("download"),
    received.getByRole("button", { name: "Save photo.bin" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("photo.bin");
  expect(sha256(await readFile(await download.path()))).toBe(sha256(big));

  // Phone → computer: a small PNG via Files, then text.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await host.page.getByLabel("Choose files").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
  const gotPng = guest.page.locator('[data-testid="transfer"][data-direction="in"]').filter({ hasText: "dot.png" });
  await expect(gotPng).toHaveAttribute("data-status", "done", { timeout: 20_000 });
  await expect(gotPng.getByRole("img", { name: "dot.png" })).toBeVisible();
  // The sender previews its own image too (spec 12 §10.4).
  const sentPng = host.page.locator('[data-testid="transfer"][data-direction="out"]').filter({ hasText: "dot.png" });
  await expect(sentPng.getByRole("img", { name: "dot.png" })).toBeVisible();
  const [dl2] = await Promise.all([guest.page.waitForEvent("download"), gotPng.getByRole("button", { name: "Save dot.png" }).click()]);
  expect(sha256(await readFile(await dl2.path()))).toBe(sha256(png));

  await host.page.getByRole("button", { name: "Text" }).click();
  await host.page.getByLabel("Text to send").fill("meet at gate 4 at 6:15");
  await host.page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    guest.page.locator('[data-testid="transfer"][data-direction="in"]').filter({ hasText: "Text: meet at gate 4 at 6:15" }),
  ).toHaveAttribute("data-status", "done");

  await guest.page.getByLabel("Text to send").fill("thanks!");
  await guest.page.keyboard.press("Enter");
  await expect(host.page.getByText("Text: thanks!")).toBeVisible();

  // End session from the computer: the phone sees it, received files stay.
  await guest.page.getByRole("button", { name: "End session" }).click();
  await expect(guest.page.getByText("Session ended")).toBeVisible();
  await expect(host.page.getByText("Your computer ended the session")).toBeVisible();
  await expect(received.getByRole("button", { name: "Save photo.bin" })).toBeVisible();

  await host.ctx.close();
  await guest.ctx.close();
});

test("the approval screen shows who is connecting; the guest is told first (spec 12 §Phase 14)", async ({ browser }) => {
  const host = await openHost(browser);
  const guest = await openGuest(browser, { userAgent: devices["Desktop Chrome"].userAgent });
  await expect(guest.page.getByText("The phone will see your device type and network address.")).toBeVisible();
  await enterPin(guest.page, host.pin);
  await expect(host.page.getByRole("heading", { name: "A computer wants to connect" })).toBeVisible({ timeout: 20_000 });
  const details = host.page.getByTestId("peer-details");
  // Playwright's Chromium reports the "Chromium" brand in userAgentData, the UA string says Chrome.
  await expect(details).toContainText(/Chrom(e|ium) on Windows · Desktop/);
  await expect(details).toContainText(
    "Reported by the other device and can be faked. The security code is what proves it's your device.",
  );
  // Same machine: the address is a local one (or hidden behind an mDNS name), never "public".
  await expect(details).not.toContainText("(public)");
  await host.page.getByRole("button", { name: "Approve" }).click();
  await expect(host.page.getByText("Connected to computer")).toBeVisible();
  await Promise.all([host.ctx.close(), guest.ctx.close()]);
});

test("a second device on the same PIN is refused; decline shows a fresh PIN", async ({ browser }) => {
  const host = await openHost(browser);
  const first = await openGuest(browser);
  await enterPin(first.page, host.pin);
  await expect(host.page.getByRole("heading", { name: "A computer wants to connect" })).toBeVisible({ timeout: 20_000 });

  const second = await openGuest(browser);
  await enterPin(second.page, host.pin);
  await expect(second.page.locator("p[role=alert]")).toContainText("No phone is showing this PIN", { timeout: 20_000 });
  // The first connection is unaffected.
  await expect(host.page.getByRole("heading", { name: "A computer wants to connect" })).toBeVisible();

  await host.page.getByRole("button", { name: "Decline" }).click();
  await expect(first.page.locator("p[role=alert]")).toContainText("declined", { timeout: 20_000 });
  await expect(host.page.getByTestId("pin")).toBeVisible({ timeout: 20_000 });
  expect(await host.page.getByTestId("pin").getAttribute("data-pin")).not.toBe(host.pin);

  await Promise.all([host.ctx.close(), first.ctx.close(), second.ctx.close()]);
});

test("the PIN rotates after 2 minutes and the old one stops working", async ({ browser }) => {
  const host = await openHost(browser, { clock: true });
  await expect(host.page.getByText(/New PIN in [12]:\d\d/)).toBeVisible();
  await host.page.clock.fastForward("02:01");
  await expect(async () => {
    const now = await host.page.getByTestId("pin").getAttribute("data-pin");
    expect(now).toMatch(/^[1-9]\d{5}$/);
    expect(now).not.toBe(host.pin);
  }).toPass({ timeout: 20_000 });

  const guest = await openGuest(browser);
  await enterPin(guest.page, host.pin);
  await expect(guest.page.locator("p[role=alert]")).toContainText("No phone is showing this PIN", { timeout: 20_000 });

  await Promise.all([host.ctx.close(), guest.ctx.close()]);
});

test("/direct without a role offers both choices; /api/ice answers", async ({ page, request }) => {
  await page.goto("/direct");
  await expect(page.getByRole("link", { name: "Show a PIN" })).toHaveAttribute("href", "/direct?role=host");
  await expect(page.getByRole("link", { name: "Enter a PIN" })).toHaveAttribute("href", "/direct?role=guest");
  const res = await request.get("/api/ice");
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.iceServers[0]).toEqual({ urls: "stun:stun.l.google.com:19302" });
  expect(body.peer).toMatchObject({ host: "127.0.0.1", path: "/peerjs", secure: false });
});

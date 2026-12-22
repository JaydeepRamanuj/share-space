import { expect, test } from "@playwright/test";

/** "How it works" page (docs/specs/08-how-it-works-page.md). */

const SECTIONS = ["use-rooms", "use-direct", "encryption", "webrtc", "glossary", "faq"];

for (const viewport of [
  { width: 375, height: 812 },
  { width: 1280, height: 860 },
]) {
  test(`readable at ${viewport.width}px: no sideways scroll, TOC anchors scroll to their sections`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/how-it-works");
    await expect(page.getByRole("heading", { level: 1, name: "How share-space works" })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    const toc = page.getByRole("navigation", { name: "On this page" });
    for (const id of SECTIONS) {
      await toc.locator(`a[href="#${id}"]`).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id}`)).toBeInViewport();
      const top = await page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top);
      // Either scrolled to the top (with scroll-margin) or at the end of the page.
      const atBottom = await page.evaluate(
        () => Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight,
      );
      expect(atBottom || Math.abs(top - 24) < 4).toBe(true);
    }
  });
}

test("FAQ accordion opens and closes; every section has a heading", async ({ page }) => {
  await page.goto("/how-it-works");
  for (const id of SECTIONS) {
    await expect(page.locator(`#${id} h2`)).toBeVisible();
  }
  const q = page.getByRole("button", { name: "Can you read my files?" });
  await expect(q).toHaveAttribute("aria-expanded", "false");
  await q.click();
  await expect(q).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("a key that never reaches our server")).toBeVisible();
  await q.click();
  await expect(q).toHaveAttribute("aria-expanded", "false");
  // Diagrams have text equivalents.
  await expect(page.locator("#encryption figcaption")).toContainText("AES-256-GCM");
});

test("linked from the header, home and the direct screens", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "How it works", exact: true })).toHaveAttribute("href", "/how-it-works");
  await page.getByRole("link", { name: /How it works and what happens to your data/ }).click();
  await expect(page).toHaveURL(/\/how-it-works$/);

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/direct?role=guest");
  await page.getByRole("link", { name: "How does this work?" }).click();
  await expect(page).toHaveURL(/\/how-it-works#use-direct$/);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/direct?role=guest");
  await page.getByRole("link", { name: "How does this work?" }).click();
  await expect(page).toHaveURL(/\/how-it-works#use-direct$/);
  await expect(page.locator("#use-direct")).toBeInViewport();
});

test("explains who-is-connecting details: device to device, can be faked, no location (spec 12 §Phase 14)", async ({
  page,
}) => {
  await page.goto("/how-it-works");
  await expect(page.locator("#use-direct")).toContainText("browser, system and network address");
  await expect(page.locator("#encryption")).toContainText("they go device to device, never through our server");
  await expect(page.locator("#webrtc")).toContainText("Both can be faked, so the code is what counts");
  await expect(page.locator("#webrtc")).toContainText("We never look up a location.");
});

import { expect, test, type Page } from "@playwright/test";
import { createRoom, enterNickname } from "./helpers";

/** Phase 9: error pages, CSP cleanliness, headings and keyboard focus. */

async function collectCspViolations(page: Page) {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (m.text().startsWith("CSPV ")) violations.push(m.text());
  });
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.log(`CSPV ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}`),
    ),
  );
  return violations;
}

test("unknown pages show the 404 screen with a way home", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL(/\/$/);
});

// Next.js keeps visited routes mounted but hidden (React Activity), so count visible h1s only.
test("pages load with no CSP violations and exactly one h1", async ({ page }) => {
  const violations = await collectCspViolations(page);
  for (const path of ["/", "/how-it-works", "/direct", "/direct?role=guest"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1:visible"), path).toHaveCount(1);
  }
  const link = await createRoom(page);
  await page.goto(link);
  await enterNickname(page, "Ann");
  await expect(page.locator("h1:visible")).toHaveCount(1);
  expect(violations).toEqual([]);
});

test("keyboard: focus moves to the message box after joining and back to Invite after the dialog", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Create room" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/room\//);
  await expect(page.getByLabel("Your nickname")).toBeFocused();
  await page.keyboard.type("Kay");
  await page.keyboard.press("Enter");
  const box = page.getByRole("textbox", { name: "Message" });
  await expect(box).toBeFocused();
  await page.keyboard.type("sent with the keyboard");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("feed-item-text").getByText("sent with the keyboard")).toBeVisible();

  const invite = page.getByRole("button", { name: "Invite" });
  await invite.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Invite people" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(invite).toBeFocused();
});

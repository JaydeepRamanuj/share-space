import { expect, test, type Page } from "@playwright/test";
import { createRoom, enterNickname, roomIdOf } from "./helpers";

/**
 * Join by scanning the room's QR code. Headless Chromium has no camera, so getUserMedia is
 * replaced with a canvas stream showing the creator's real invite QR code. Linux Chromium has no
 * BarcodeDetector, so this exercises the jsQR path.
 */

/** Replace getUserMedia with a stream of a canvas that shows `svg` (or fail with `errorName`). */
async function fakeCamera(page: Page, opts: { svg?: string; errorName?: string }) {
  await page.addInitScript(({ svg, errorName }) => {
    const w = window as unknown as { __cameraTracks: MediaStreamTrack[] };
    w.__cameraTracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      if (errorName) throw new DOMException("blocked", errorName);
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 480;
      const ctx = canvas.getContext("2d")!;
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg!)}`;
      await img.decode();
      const draw = () => {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 480, 480);
        ctx.drawImage(img, 90, 90, 300, 300);
      };
      draw();
      setInterval(draw, 100);
      const stream = canvas.captureStream(10);
      w.__cameraTracks.push(...stream.getTracks());
      return stream;
    };
  }, opts);
}

async function inviteQrSvg(page: Page) {
  const svg = await page.getByTestId("invite-qr").first().evaluate((el) => el.outerHTML);
  return svg.includes("xmlns=") ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
}

test("scanning a room's QR code opens the room on this device", async ({ page, browser }) => {
  const link = await createRoom(page);
  await enterNickname(page, "Host");
  const roomId = roomIdOf(link);
  const key = new URL(link).hash.slice(1);
  const svg = await inviteQrSvg(page);

  const guest = await browser.newContext();
  const g = await guest.newPage();
  const requests: string[] = [];
  g.on("request", (r) => requests.push(r.url() + (r.postData() ?? "")));
  await fakeCamera(g, { svg });

  await g.goto("/");
  await g.getByRole("button", { name: "Scan QR code" }).click();
  await expect(g.getByRole("heading", { name: "Scan a room QR code" })).toBeVisible();

  await g.waitForURL(new RegExp(`/room/${roomId}`));
  await enterNickname(g, "Guest");
  // The guest got the right key: it can read the room (key cached per D-009).
  expect(await g.evaluate((id) => sessionStorage.getItem(`share-space:key:${id}`), roomId)).toBe(key);

  // The camera is off once the code is read, and the key never left the device.
  const states = await g.evaluate(() =>
    (window as unknown as { __cameraTracks: MediaStreamTrack[] }).__cameraTracks.map((t) => t.readyState),
  );
  expect(states.length).toBeGreaterThan(0);
  expect(states.every((s) => s === "ended")).toBe(true);
  expect(requests.some((r) => r.includes(key))).toBe(false);
  await guest.close();
});

test("a blocked camera explains how to join instead", async ({ page }) => {
  await fakeCamera(page, { errorName: "NotAllowedError" });
  await page.goto("/");
  await page.getByRole("button", { name: "Scan QR code" }).click();
  await expect(page.getByRole("alert")).toContainText("Camera access is blocked");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Scan a room QR code" })).toBeHidden();
  await expect(page.getByPlaceholder("Paste a room link")).toBeVisible();
});

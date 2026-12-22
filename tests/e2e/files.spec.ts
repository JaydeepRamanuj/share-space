import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createRoom, enterNickname, roomIdOf } from "./helpers";

const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
/** Largest plaintext that fits: the stored ciphertext adds 29 bytes. */
const MAX_PLAIN = MAX_FILE - 29;

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Random bytes with a readable marker at the start, to check stored blobs are unreadable. */
function fileBytes(size: number, marker: string): Buffer {
  const buf = randomBytes(size);
  Buffer.from(marker).copy(buf, 0);
  return buf;
}

async function pickFiles(page: Page, files: Array<{ name: string; buffer: Buffer; mimeType?: string }>) {
  await page.getByRole("tab", { name: "File" }).click();
  await page.getByTestId("file-input").setInputFiles(
    files.map((f) => ({ name: f.name, mimeType: f.mimeType ?? "application/octet-stream", buffer: f.buffer })),
  );
}

const fileCard = (page: Page, name: string) =>
  page.getByTestId("file-card").filter({ has: page.getByTestId("file-name").getByText(name, { exact: true }) });

async function waitStored(page: Page, name: string) {
  await expect(fileCard(page, name).getByRole("button", { name: `Download ${name}` })).toBeVisible({
    timeout: 60_000,
  });
}

async function newRoom(page: Page) {
  const link = await createRoom(page);
  await enterNickname(page, "Aarav");
  return link;
}

/**
 * Derive the access token in the page from the cached key (as the app does), so a test
 * can call the API directly with forged values.
 */
async function apiAuth(page: Page, roomId: string) {
  return page.evaluate(async (id) => {
    const key = sessionStorage.getItem(`share-space:key:${id}`)!;
    const b64 = key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (key.length % 4)) % 4);
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ikm = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveBits"]);
    const enc = new TextEncoder();
    const bits = await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: enc.encode(id), info: enc.encode("share-space/access/v1") },
      ikm,
      256,
    );
    let bin = "";
    for (const b of new Uint8Array(bits)) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }, roomId);
}

test.describe("files", () => {
  test("a file just under 10 MB uploads, stays unreadable at rest, and downloads to identical bytes", async ({
    page,
    browser,
  }) => {
    const link = await newRoom(page);
    const roomId = roomIdOf(link);
    const marker = `PLAINTEXT-MARKER-${randomBytes(6).toString("hex")}`;
    const original = fileBytes(MAX_PLAIN, marker);

    const uploadRequests: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/(uploads|dev\/blob)/.test(r.url())) uploadRequests.push(r.url());
    });

    await pickFiles(page, [{ name: "big-notes.pdf", buffer: original, mimeType: "application/pdf" }]);
    await waitStored(page, "big-notes.pdf");
    await expect(fileCard(page, "big-notes.pdf")).toContainText("10.0 MB");
    await expect(page.getByText("1 of 20")).toBeVisible();
    expect(uploadRequests.some((u) => u.includes("/api/dev/blob/"))).toBe(true);

    // The stored blob is ciphertext: 29 bytes longer, no marker, different hash.
    const dir = path.join(process.cwd(), ".data", "blobs", roomId);
    const [blobName] = await readdir(dir);
    const stored = await readFile(path.join(dir, blobName));
    expect(stored.length).toBe(MAX_FILE);
    expect(stored.includes(Buffer.from(marker))).toBe(false);
    expect(sha256(stored)).not.toBe(sha256(original));

    // Someone else in the room downloads it.
    const other = await browser.newContext();
    const page2 = await other.newPage();
    await page2.goto(link);
    await enterNickname(page2, "Mia");
    await waitStored(page2, "big-notes.pdf");
    const [download] = await Promise.all([
      page2.waitForEvent("download"),
      fileCard(page2, "big-notes.pdf").getByRole("button", { name: "Download big-notes.pdf" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("big-notes.pdf");
    const got = await readFile((await download.path())!);
    expect(sha256(got)).toBe(sha256(original));
    await other.close();
  });

  test("a file over the limit is refused before anything is sent", async ({ page }) => {
    await newRoom(page);
    const signs: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/uploads")) signs.push(r.url());
    });
    await pickFiles(page, [{ name: "too-big.bin", buffer: Buffer.alloc(MAX_PLAIN + 1) }]);
    await expect(page.getByText("This file is just over the 10 MB limit.")).toBeVisible();
    await pickFiles(page, [{ name: "way-too-big.bin", buffer: Buffer.alloc(12.3 * MB) }]);
    await expect(page.getByText("This file is 12.3 MB. The limit is 10 MB.")).toBeVisible();
    expect(signs).toEqual([]);
    await expect(page.getByTestId("file-card")).toHaveCount(0);
  });

  test("the server refuses a stored file over 10 MB even when a smaller size was declared", async ({ page }) => {
    const link = await newRoom(page);
    const roomId = roomIdOf(link);
    const token = await apiAuth(page, roomId);
    const result = await page.evaluate(
      async ({ roomId, token, size }) => {
        const id = () => {
          const b = crypto.getRandomValues(new Uint8Array(16));
          return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        };
        const headers = { "content-type": "application/json", "x-room-token": token };
        const itemId = id();
        const sign = await fetch(`/api/rooms/${roomId}/uploads`, {
          method: "POST",
          headers,
          body: JSON.stringify({ itemId, size: 1000 }),
        });
        const s = await sign.json();
        const form = new FormData();
        for (const [k, v] of Object.entries(s.upload.fields as Record<string, string>)) form.append(k, v);
        form.append("file", new Blob([new Uint8Array(size)]), "blob");
        const up = await fetch(s.upload.url, { method: "POST", body: form });
        const verify = await fetch(`/api/rooms/${roomId}/uploads/verify`, {
          method: "POST",
          headers,
          body: JSON.stringify({ reservationId: s.reservationId, itemId, meta: "bWV0YQ" }),
        });
        const room = await (await fetch(`/api/rooms/${roomId}`, { headers })).json();
        return {
          sign: sign.status,
          upload: up.status,
          verify: verify.status,
          message: (await verify.json()).error?.message,
          fileCount: room.fileCount,
        };
      },
      { roomId, token, size: 10 * 1024 * 1024 + 1 },
    );
    expect(result).toEqual({
      sign: 201,
      upload: 201,
      verify: 413,
      message: "This file is just over the 10 MB limit.",
      fileCount: 0,
    });
    await expect(page.getByTestId("file-card")).toHaveCount(0);
  });

  test("the 21st file is refused", async ({ page }) => {
    const link = await newRoom(page);
    const files = Array.from({ length: 20 }, (_, i) => ({ name: `note-${i + 1}.txt`, buffer: randomBytes(1000) }));
    await pickFiles(page, files);
    for (const f of files) await waitStored(page, f.name);
    await expect(page.getByText("20 of 20")).toBeVisible();

    await pickFiles(page, [{ name: "one-more.txt", buffer: randomBytes(10) }]);
    await expect(page.getByText("This room is full (20 files).")).toBeVisible();
    await expect(page.getByTestId("file-card")).toHaveCount(20);

    // Server side too.
    const roomId = roomIdOf(link);
    const token = await apiAuth(page, roomId);
    const status = await page.evaluate(
      async ({ roomId, token }) => {
        const res = await fetch(`/api/rooms/${roomId}/uploads`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-room-token": token },
          body: JSON.stringify({ itemId: "AAAAAAAAAAAAAAAAAAAAAA", size: 100 }),
        });
        return { status: res.status, message: (await res.json()).error.message };
      },
      { roomId, token },
    );
    expect(status).toEqual({ status: 413, message: "This room is full (20 files)." });
  });

  test("anything past 50 MB in a room is refused", async ({ page }) => {
    await newRoom(page);
    const files = Array.from({ length: 5 }, (_, i) => ({ name: `part-${i + 1}.bin`, buffer: randomBytes(MAX_PLAIN) }));
    await pickFiles(page, files);
    for (const f of files) await waitStored(page, f.name);
    await expect(page.getByText("50 of 50 MB")).toBeVisible();
    await pickFiles(page, [{ name: "tiny.txt", buffer: randomBytes(10) }]);
    await expect(page.getByText(/There isn't enough space left in this room/)).toBeVisible();
    await expect(page.getByTestId("file-card")).toHaveCount(5);
  });

  test("files dropped anywhere on the page upload", async ({ page }) => {
    await newRoom(page);
    const dataTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["hello from a drop"], "dropped.txt", { type: "text/plain" }));
      return dt;
    });
    await page.dispatchEvent("main", "dragenter", { dataTransfer });
    await expect(page.getByText("Drop to encrypt and share")).toBeVisible();
    await page.dispatchEvent("main", "drop", { dataTransfer });
    await expect(page.getByTestId("drop-overlay")).toBeHidden();
    await waitStored(page, "dropped.txt");
    await expect(page.getByText("1 of 20")).toBeVisible();
  });
});

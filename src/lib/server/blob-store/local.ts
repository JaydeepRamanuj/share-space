import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, rm, stat } from "node:fs/promises";
import path from "node:path";
import { ROOM_ID_RE, type UploadTarget } from "@/lib/validation";
import type { BlobStore } from "./types";

export type LocalTokenPurpose = "upload" | "download";

const secretKey = Symbol.for("share-space.local-blob-secret");
type GlobalWithSecret = typeof globalThis & { [secretKey]?: Buffer };

/** One random secret per process (kept on globalThis so every route bundle shares it). */
function processSecret(): Buffer {
  const g = globalThis as GlobalWithSecret;
  g[secretKey] ??= randomBytes(32);
  return g[secretKey];
}

function checkIds(roomId: string, itemId: string) {
  if (!ROOM_ID_RE.test(roomId) || !ROOM_ID_RE.test(itemId)) throw new Error("Invalid blob id");
}

function sign(purpose: LocalTokenPurpose, roomId: string, itemId: string, expiresAt: number, secret: Buffer) {
  return createHmac("sha256", secret).update(`${purpose}|${roomId}|${itemId}|${expiresAt}`).digest("base64url");
}

/**
 * Local files under .data/blobs/ for development and tests (D-006). Mirrors the Cloudinary
 * contract: a signed, expiring upload URL served by /api/dev/blob, no overwrite, a measured
 * size for verify and a short-lived signed download URL.
 */
export class LocalBlobStore implements BlobStore {
  constructor(
    private readonly root = path.join(process.cwd(), ".data", "blobs"),
    private readonly secret: Buffer = processSecret(),
  ) {}

  /** `<expiresAt>.<hmac>` */
  token(purpose: LocalTokenPurpose, roomId: string, itemId: string, expiresAt: number): string {
    checkIds(roomId, itemId);
    return `${expiresAt}.${sign(purpose, roomId, itemId, expiresAt, this.secret)}`;
  }

  verifyToken(purpose: LocalTokenPurpose, roomId: string, itemId: string, token: string | null, now = Date.now()) {
    if (!token || !ROOM_ID_RE.test(roomId) || !ROOM_ID_RE.test(itemId)) return false;
    const m = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!m) return false;
    const expiresAt = Number(m[1]);
    if (expiresAt <= now) return false;
    const expected = Buffer.from(sign(purpose, roomId, itemId, expiresAt, this.secret));
    const given = Buffer.from(m[2]);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  path(roomId: string, itemId: string) {
    checkIds(roomId, itemId);
    return path.join(this.root, roomId, itemId);
  }

  async createUpload(roomId: string, itemId: string, { expiresAt }: { expiresAt: number }): Promise<UploadTarget> {
    const token = this.token("upload", roomId, itemId, expiresAt);
    return { url: `/api/dev/blob/${roomId}/${itemId}`, fields: { token } };
  }

  /** Write a blob once. Returns false if it already exists (no overwrite, like Cloudinary). */
  async write(roomId: string, itemId: string, bytes: Uint8Array): Promise<boolean> {
    const file = this.path(roomId, itemId);
    await mkdir(path.dirname(file), { recursive: true });
    let handle;
    try {
      handle = await open(file, "wx");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw err;
    }
    try {
      await handle.writeFile(bytes);
    } finally {
      await handle.close();
    }
    return true;
  }

  async stat(roomId: string, itemId: string): Promise<{ bytes: number } | null> {
    try {
      const s = await stat(this.path(roomId, itemId));
      return { bytes: s.size };
    } catch {
      return null;
    }
  }

  async downloadUrl(roomId: string, itemId: string, expiresAt: number): Promise<string> {
    const token = this.token("download", roomId, itemId, expiresAt);
    return `/api/dev/blob/${roomId}/${itemId}?token=${encodeURIComponent(token)}`;
  }

  async delete(roomId: string, itemId: string): Promise<void> {
    await rm(this.path(roomId, itemId), { force: true });
  }

  async deleteRoom(roomId: string): Promise<void> {
    if (!ROOM_ID_RE.test(roomId)) throw new Error("Invalid room id");
    await rm(path.join(this.root, roomId), { recursive: true, force: true });
  }
}

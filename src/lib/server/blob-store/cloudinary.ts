import "server-only";
import { createHash } from "node:crypto";
import { ROOM_ID_RE, type UploadTarget } from "@/lib/validation";
import type { BlobStore } from "./types";

export type CloudinaryConfig = { cloudName: string; apiKey: string; apiSecret: string };

/**
 * Cloudinary request signature: parameters sorted by name, joined as `k=v&k=v`, the API
 * secret appended, then SHA-1 hex. Empty values are left out (as the official SDKs do).
 */
export function cloudinarySignature(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

export function publicIdFor(roomId: string, itemId?: string): string {
  if (!ROOM_ID_RE.test(roomId) || (itemId !== undefined && !ROOM_ID_RE.test(itemId))) {
    throw new Error("Invalid blob id");
  }
  return itemId === undefined ? `drop/${roomId}/` : `drop/${roomId}/${itemId}`;
}

/**
 * Cloudinary driver (production). Blobs are `raw` assets of type `authenticated`, so they
 * can only be fetched with a signed URL. Uses the REST API directly with fetch.
 */
export class CloudinaryBlobStore implements BlobStore {
  constructor(
    private readonly config: CloudinaryConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private get base() {
    return `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.config.cloudName)}`;
  }

  private get adminAuth() {
    return `Basic ${Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString("base64")}`;
  }

  async createUpload(roomId: string, itemId: string): Promise<UploadTarget> {
    const params = {
      public_id: publicIdFor(roomId, itemId),
      type: "authenticated",
      overwrite: "false",
      timestamp: String(Math.floor(Date.now() / 1000)),
    };
    const signature = cloudinarySignature(params, this.config.apiSecret);
    return {
      url: `${this.base}/raw/upload`,
      fields: { ...params, api_key: this.config.apiKey, signature },
    };
  }

  async stat(roomId: string, itemId: string): Promise<{ bytes: number } | null> {
    const res = await this.fetchImpl(
      `${this.base}/resources/raw/authenticated/${publicIdFor(roomId, itemId)}`,
      { headers: { Authorization: this.adminAuth }, cache: "no-store" },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Cloudinary stat failed: ${res.status}`);
    const data = (await res.json()) as { bytes?: unknown };
    if (typeof data.bytes !== "number") throw new Error("Cloudinary stat: no size");
    return { bytes: data.bytes };
  }

  /** `private_download_url`: a signed API download link that expires at `expiresAt`. */
  async downloadUrl(roomId: string, itemId: string, expiresAt: number): Promise<string> {
    const params = {
      public_id: publicIdFor(roomId, itemId),
      type: "authenticated",
      expires_at: String(Math.floor(expiresAt / 1000)),
      timestamp: String(Math.floor(Date.now() / 1000)),
    };
    const signature = cloudinarySignature(params, this.config.apiSecret);
    const q = new URLSearchParams({ ...params, api_key: this.config.apiKey, signature });
    return `${this.base}/raw/download?${q.toString()}`;
  }

  private async adminDelete(query: URLSearchParams): Promise<{ next_cursor?: string }> {
    const res = await this.fetchImpl(`${this.base}/resources/raw/authenticated?${query.toString()}`, {
      method: "DELETE",
      headers: { Authorization: this.adminAuth },
    });
    if (res.status === 404) return {};
    if (!res.ok) throw new Error(`Cloudinary delete failed: ${res.status}`);
    return ((await res.json().catch(() => ({}))) ?? {}) as { next_cursor?: string };
  }

  async delete(roomId: string, itemId: string): Promise<void> {
    await this.adminDelete(new URLSearchParams([["public_ids[]", publicIdFor(roomId, itemId)]]));
  }

  /**
   * `delete_resources_by_prefix`, repeated while Cloudinary returns `next_cursor` (it deletes
   * at most 1000 per call), then the empty folder. A missing folder is fine.
   */
  async deleteRoom(roomId: string): Promise<void> {
    const prefix = publicIdFor(roomId);
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const q = new URLSearchParams({ prefix });
      if (cursor) q.set("next_cursor", cursor);
      cursor = (await this.adminDelete(q)).next_cursor;
      if (!cursor) break;
    }
    const folder = await this.fetchImpl(`${this.base}/folders/${prefix.replace(/\/$/, "")}`, {
      method: "DELETE",
      headers: { Authorization: this.adminAuth },
    });
    // 404: no folder (fixed folder mode off, or already gone). 400: not empty yet; sweep 2 retries.
    if (!folder.ok && folder.status !== 404 && folder.status !== 400) {
      throw new Error(`Cloudinary folder delete failed: ${folder.status}`);
    }
  }
}

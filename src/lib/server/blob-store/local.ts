import "server-only";
import { rm } from "node:fs/promises";
import path from "node:path";
import { ROOM_ID_RE } from "@/lib/validation";
import type { BlobStore } from "./types";

/** Local files under .data/blobs/ for development and tests (D-006). Filled in by phase 4. */
export class LocalBlobStore implements BlobStore {
  constructor(private readonly root = path.join(process.cwd(), ".data", "blobs")) {}

  async deleteRoom(roomId: string): Promise<void> {
    if (!ROOM_ID_RE.test(roomId)) throw new Error("Invalid room id");
    await rm(path.join(this.root, roomId), { recursive: true, force: true });
  }
}

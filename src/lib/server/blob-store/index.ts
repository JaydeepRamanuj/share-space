import "server-only";
import { assertLocalDriverAllowed, getEnv } from "@/lib/env";
import { CloudinaryBlobStore } from "./cloudinary";
import { LocalBlobStore } from "./local";
import type { BlobStore } from "./types";

export type { BlobStore } from "./types";

let store: BlobStore | undefined;

export function getBlobStore(): BlobStore {
  if (store) return store;
  const env = getEnv();
  if (env.BLOB_DRIVER === "cloudinary") {
    // env validation guarantees the three values exist for this driver
    store = new CloudinaryBlobStore({
      cloudName: env.CLOUDINARY_CLOUD_NAME!,
      apiKey: env.CLOUDINARY_API_KEY!,
      apiSecret: env.CLOUDINARY_API_SECRET!,
    });
    return store;
  }
  assertLocalDriverAllowed(env, "BLOB_DRIVER=local");
  store = new LocalBlobStore();
  return store;
}

/** The local driver, for the /api/dev/blob route. Throws unless BLOB_DRIVER=local is allowed. */
export function getLocalBlobStore(): LocalBlobStore {
  const s = getBlobStore();
  if (!(s instanceof LocalBlobStore)) throw new Error("BLOB_DRIVER is not local");
  return s;
}

/** Test helper: use a specific store. */
export function setBlobStoreForTests(s: BlobStore | undefined) {
  store = s;
}

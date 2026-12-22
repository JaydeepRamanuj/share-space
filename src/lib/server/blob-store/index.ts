import "server-only";
import { assertLocalDriverAllowed, ConfigError, getEnv } from "@/lib/env";
import { LocalBlobStore } from "./local";
import type { BlobStore } from "./types";

export type { BlobStore } from "./types";

let store: BlobStore | undefined;

export function getBlobStore(): BlobStore {
  if (store) return store;
  const env = getEnv();
  if (env.BLOB_DRIVER === "cloudinary") {
    throw new ConfigError("BLOB_DRIVER=cloudinary is implemented in phase 4");
  }
  assertLocalDriverAllowed(env, "BLOB_DRIVER=local");
  store = new LocalBlobStore();
  return store;
}

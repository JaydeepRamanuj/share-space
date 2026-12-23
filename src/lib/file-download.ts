import { fetchBlob, getFileUrl } from "./api-client";
import { decryptBytes, type RoomCrypto } from "./crypto";

/**
 * Decrypted file bytes, kept in memory per item so a preview and a later download share
 * one fetch. Room totals are capped at 50 MB, so this stays small. Failed loads are dropped
 * so they can be retried.
 */
const plaintextCache = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

function cacheKey(rc: RoomCrypto, itemId: string) {
  return `${rc.roomId}/${itemId}`;
}

/** Get a short-lived URL, fetch the ciphertext and decrypt it here. */
export function loadFilePlaintext(rc: RoomCrypto, itemId: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = cacheKey(rc, itemId);
  let p = plaintextCache.get(key);
  if (!p) {
    p = (async () => {
      const { url } = await getFileUrl(rc, itemId);
      const sealed = await fetchBlob(url);
      return decryptBytes(rc, itemId, "file", sealed);
    })();
    p.catch(() => plaintextCache.delete(key));
    plaintextCache.set(key, p);
  }
  return p;
}

/**
 * Save bytes under a name. Always application/octet-stream so the browser never renders
 * shared content (D-026).
 */
export function saveBytes(data: BlobPart, fileName: string): void {
  const href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

/** Download a file item and save it under its decrypted name. */
export async function downloadFile(rc: RoomCrypto, itemId: string, fileName: string): Promise<void> {
  saveBytes(await loadFilePlaintext(rc, itemId), fileName);
}

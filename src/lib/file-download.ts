import { fetchBlob, getFileUrl } from "./api-client";
import { decryptBytes, type RoomCrypto } from "./crypto";

/**
 * Download a file item: get a short-lived URL, fetch the ciphertext, decrypt it here and
 * save it under its decrypted name. Saved as application/octet-stream so the browser never
 * renders shared content.
 */
export async function downloadFile(rc: RoomCrypto, itemId: string, fileName: string): Promise<void> {
  const { url } = await getFileUrl(rc, itemId);
  const sealed = await fetchBlob(url);
  const plain = await decryptBytes(rc, itemId, "file", sealed);
  const href = URL.createObjectURL(new Blob([plain], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

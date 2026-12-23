/** base64url without padding, for ids and keys. Works in browsers and Node. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

const B64URL_RE = /^[A-Za-z0-9_-]*$/;

/** Decode base64url (padding optional). Throws on characters outside the alphabet or a bad length. */
export function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  if (!B64URL_RE.test(text) || text.length % 4 === 1) throw new Error("Invalid base64url");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

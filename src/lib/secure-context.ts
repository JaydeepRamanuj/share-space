/**
 * Rooms (AES-GCM, HKDF) and the direct-transfer security code use `crypto.subtle`, which
 * browsers expose only in secure contexts: HTTPS, or `localhost`. Opened over plain
 * `http://<lan-ip>` (for example the dev server from a phone), they can't work, so the UI
 * says so instead of failing (docs/specs/12-v2-improvements.md §10.3).
 */
export function encryptionUnavailable(g: { isSecureContext?: boolean; crypto?: { subtle?: unknown } }): boolean {
  return g.isSecureContext === false || !g.crypto?.subtle;
}

export const INSECURE_TITLE = "This page needs a secure connection";
export const INSECURE_TEXT =
  "Encryption isn't available on this connection. Open share-space over HTTPS, or on localhost.";

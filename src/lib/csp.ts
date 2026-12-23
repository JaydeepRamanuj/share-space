/**
 * Content-Security-Policy for every page (docs/specs/09-security.md). Built per request by
 * `src/proxy.ts` with a fresh nonce. Pure so it can be unit-tested.
 *
 * - Scripts: only Next.js's own, which carry the nonce ('strict-dynamic' lets them load chunks).
 * - Styles: 'unsafe-inline' (Shiki token colours and Radix positioning use inline styles).
 * - Images: same origin, `blob:` (decrypted previews) and `data:`. Remote images are blocked.
 * - connect-src: Cloudinary for direct uploads/downloads, and the PeerJS signalling server
 *   (HTTPS + WSS origins; `peerSources`, from `peerServerCspSources`, default 0.peerjs.com).
 *   WebRTC media/data traffic itself is not governed by CSP.
 */
export const CSP_CONNECT_HOSTS = ["https://api.cloudinary.com", "https://res.cloudinary.com"] as const;

export function buildCsp(nonce: string, opts: { dev?: boolean; peerSources?: readonly string[] } = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // React needs eval in development only (better error stacks).
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "blob:", "data:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...CSP_CONNECT_HOSTS, ...(opts.peerSources ?? [])],
    "media-src": ["'self'", "blob:"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ");
}

/** Headers set on every response (pages and API) besides the CSP. */
export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

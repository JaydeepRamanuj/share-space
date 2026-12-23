import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/csp";

/**
 * Dev only: hosts (no scheme or port) that may load the dev server, e.g. your laptop's LAN
 * address so a phone can open it. Next.js blocks other origins' dev assets, so the page
 * would never hydrate (docs/specs/12-v2-improvements.md §10.3).
 */
const allowedDevOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

/**
 * Build version for the service worker URL (/sw.js?v=…): a new value per deploy makes browsers
 * install the new worker, which triggers the "new version" toast (Phase 15). Not secret.
 */
const appVersion = (process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36)).slice(0, 12);

const nextConfig: NextConfig = {
  allowedDevOrigins,
  env: { NEXT_PUBLIC_APP_VERSION: appVersion },
  // docs/specs/09-security.md. The CSP (with a per-request nonce) is set in src/proxy.ts.
  async headers() {
    return [
      { source: "/:path*", headers: [...SECURITY_HEADERS] },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      // The worker script must never come from the HTTP cache, or updates are missed.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/csp";

const nextConfig: NextConfig = {
  // docs/specs/09-security.md. The CSP (with a per-request nonce) is set in src/proxy.ts.
  async headers() {
    return [
      { source: "/:path*", headers: [...SECURITY_HEADERS] },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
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

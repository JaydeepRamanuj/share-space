import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";
import { peerServerConfig, peerServerCspSources } from "@/lib/direct/peer-server";

/**
 * Per-request CSP nonce (docs/specs/09-security.md). Next.js reads the nonce from the
 * request's CSP header and puts it on its own scripts. Never logs the URL.
 */
export function proxy(request: NextRequest) {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nonce = btoa(String.fromCharCode(...bytes));
  const csp = buildCsp(nonce, {
    dev: process.env.NODE_ENV === "development",
    peerSources: peerServerCspSources(peerServerConfig(process.env.PEER_SERVER_URL)),
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

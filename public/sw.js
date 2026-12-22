/*
 * share-space service worker (docs/specs/12-v2-improvements.md §Phase 15). Hand-written, no
 * build step. Registered as /sw.js?v=<build> by src/components/common/pwa-manager.tsx, so each
 * deploy installs a new worker (and shows the "new version" toast).
 *
 * - /_next/static/* and /icons/*: cache-first (versioned, immutable files; fonts live here too).
 * - Page navigations: always the network (fresh CSP nonce every time); offline -> /offline.html.
 *   Pages are never stored.
 * - /api/* and /room/* responses are never cached. Everything else, and anything cross-origin
 *   (Cloudinary, PeerJS), is left to the browser untouched.
 * - Never reads or stores URL fragments (the browser never sends them to a worker anyway).
 */
const VERSION = (new URL(self.location.href).searchParams.get("v") || "dev").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
const STATIC_CACHE = `share-space-static-${VERSION}`;
const OFFLINE_CACHE = `share-space-offline-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const OFFLINE_ASSETS = [OFFLINE_URL, "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.addAll(OFFLINE_ASSETS)));
  // No skipWaiting here: an update waits until the user picks Reload in the toast.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, OFFLINE_CACHE]);
      for (const name of await caches.keys()) {
        if (name.startsWith("share-space-") && !keep.has(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isNeverCached(pathname) {
  return pathname.startsWith("/api/") || pathname === "/api" || pathname.startsWith("/room/") || pathname === "/room";
}

function isStatic(pathname) {
  return pathname.startsWith("/_next/static/") || pathname.startsWith("/icons/");
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") await cache.put(request, response.clone());
  return response;
}

async function networkThenOffline(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE });
    return offline || new Response("You're offline.", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Room pages too: shown fresh from the network, the offline page if that fails, never stored.
    event.respondWith(networkThenOffline(request));
    return;
  }
  if (isNeverCached(url.pathname)) return;
  if (isStatic(url.pathname)) event.respondWith(cacheFirst(request));
});

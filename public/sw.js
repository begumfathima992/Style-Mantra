// Eastern Thread service worker.
//
// Rules:
// - Pages, /login, /auth/*, /api/* and every Supabase request are never cached
//   and never touched: the browser handles them directly, cookies and all.
// - Only fingerprinted static assets (/_next/static/, /icons/) are cached.
// - If a page can't load because the phone is offline, show /offline.
const VERSION = "et-v2";
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll([OFFLINE_URL, "/icons/icon-192.png"])).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const NEVER_TOUCH = [/^\/login(\/|$)/, /^\/auth(\/|$)/, /^\/api(\/|$)/];

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase etc.: straight to network
  if (NEVER_TOUCH.some((re) => re.test(url.pathname))) return; // browser handles it, untouched

  if (req.mode === "navigate") {
    // Pass the original request through as-is (cookies included); never cache pages.
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok && res.type === "basic") {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
  // Anything else (RSC payloads, server actions, images): not intercepted.
});

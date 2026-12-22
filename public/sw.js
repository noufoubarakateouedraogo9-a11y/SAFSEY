// Network-first PWA shell. Never cache APIs, credentials, user pages, private images, or HTML containing user data.
const VERSION = "safsey-shell-v9";
const SHELL = ["/", "/stories", "/settings", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: "reload" }))));
    // Precaches only hashed, immutable app assets needed to open the public shell offline.
    const assets = new Set();
    for (const path of ["/", "/stories", "/settings"]) {
      const response = await cache.match(path);
      if (!response) continue;
      const html = await response.text();
      for (const [, path] of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+\.(?:js|css|woff2))"/g)) assets.add(path);
    }
    await Promise.allSettled([...assets].map((path) => cache.add(new Request(path, { cache: "reload" }))));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter((key) => /^(noir|safsey)-/.test(key) && key !== VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || req.headers.get("RSC") || req.headers.get("Next-Router-State-Tree")) return;
  const publicPage = SHELL.includes(url.pathname) && !url.search;
  const asset = url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icon-") || url.pathname === "/manifest.webmanifest";
  if (!publicPage && !asset && req.mode !== "navigate") return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && (publicPage || asset)) {
        const cache = await caches.open(VERSION);
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch {
      const cache = await caches.open(VERSION);
      return (await cache.match(req)) || (req.mode === "navigate" ? await cache.match("/") : undefined) || Response.error();
    }
  })());
});

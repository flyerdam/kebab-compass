// "dev" zamienia workflow Pages na numer commita, więc każde wdrożenie ma własny cache i własne adresy plików.
const VERSION = "dev";
const CACHE = "kebab-compass-" + VERSION;
const SHELL = ["./", "style.css?v=" + VERSION, "app.js?v=" + VERSION, "compass3d.js?v=" + VERSION,
  "icon.svg", "manifest.webmanifest", "data/kebaby.json"];

self.addEventListener("install", (e) => {
  // cache: "reload" omija pamięć HTTP przeglądarki (GitHub Pages każe trzymać pliki 10 minut)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// Sieć najpierw (świeże dane/kod), cache jako zapas offline.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match(e.request, { ignoreSearch: true })))
  );
});

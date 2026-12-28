// Offline support: the app shell is cached on install, then every in-scope
// GET is served network first (fresh code when online), falling back to cache
// when offline or after NETWORK_TIMEOUT_MS on a stalled ("lie-fi") network.
// The library itself is not here: it is cached in IndexedDB (db.js).
const CACHE = "tane-v16";
const NETWORK_TIMEOUT_MS = 2500;
const SHELL = ["./", "index.html", "styles.css", "app.js", "ui.js", "db.js", "backup.js", "library.js", "router.js", "sync.js", "explore-view.js", "data-view.js", "merge.js", "notes.js", "export.js", "mine-view.js", "mine-store.js", "note-sheet.js", "map-model.js", "map-view.js", "nav.js", "collapse.js", "progress.js", "progress-view.js", "today.js", "today-view.js", "collections.js", "collections-view.js", "collect-sheet.js", "verses.js", "memorize.js", "verses-view.js", "verse-sheet.js", "music.js", "music-view.js", "music-sheet.js", "player.js", "widget.js", "account.js", "account-view.js", "account-config.js", "scriptable/tane-quote.js", "demo/library.json", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

// Cache storage is shared by every Pages app on this origin. Only our exact
// numbered names have a version, and a newer worker may already be installing.
function cacheVersion(name) {
  const match = /^tane-v(0|[1-9]\d*)$/.exec(name);
  return match ? Number(match[1]) : NaN;
}

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const current = cacheVersion(CACHE);
    const old = (await caches.keys()).filter((name) => cacheVersion(name) < current);
    await Promise.all(old.map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function fromCache(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit || req.mode !== "navigate") return hit;
  return cache.match("index.html");
}

self.addEventListener("fetch", (e) => {
  // Both URLs are absolute. The registration scope includes the app directory's
  // trailing slash, so even same-origin sibling paths bypass this worker.
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    // no-cache: revalidate with the server, so Pages' max-age never serves stale code.
    const net = fetch(e.request, { cache: "no-cache" }).then((res) => {
      if (res.status === 200) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}));
      }
      return res;
    });
    // Keep the network fetch alive if the cache fallback wins, and absorb rejections.
    e.waitUntil(net.catch(() => {}));
    let timer;
    const fallback = new Promise((resolve) => {
      timer = setTimeout(() => fromCache(e.request).then((hit) => { if (hit) resolve(hit); }, () => {}), NETWORK_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        net.catch(() => fromCache(e.request).then((hit) => hit || Response.error())),
        fallback,
      ]);
    } finally {
      clearTimeout(timer);
    }
  })());
});

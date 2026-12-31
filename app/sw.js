// Version en ligne : toujours la dernière version si le réseau répond, sinon la copie gardée sur le téléphone.
const CACHE = "top4";
const FILES = ["./", "style.css", "app.js", "manifest.webmanifest", "icons/icon-192.png", "data/game.json", "data/stats.json", "content/comps.json", "content/patch.json", "content/heroes.json", "content/artifacts.json", "content/training.json", "content/lessons.json", "content/augments.json", "api/status"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;   // les images du jeu gardent le cache du navigateur
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, {cache: "no-cache"});
      if (r.ok) c.put(u.origin + u.pathname, r.clone());
      return r;
    } catch (err) {
      const kept = await c.match(u.origin + u.pathname);
      if (kept) return kept;
      throw err;
    }
  })());
});

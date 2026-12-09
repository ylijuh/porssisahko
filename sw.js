// Service worker: verkko ensin, välimuisti varalla. Uusi versio näkyy heti kun
// verkko toimii, ja sovellus aukeaa myös ilman yhteyttä viimeisillä hinnoilla.
// Myöhemmin tähän lisätään push-ilmoitusten käsittely (push, notificationclick).
const CACHE = "porssisahko-v2";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === "navigate" });
      if (hit) return hit;
      throw err;
    }
  })());
});

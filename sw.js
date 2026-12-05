// Offline support for Star Defender. Network first, so updates show up right away;
// the cached copy is used only when the phone is offline. Online multiplayer
// traffic (/socket.io/) is never cached.
const CACHE = "star-defender-menu-hangar-1";
const CORE = [
  "./",
  "index.html",
  "styles.css",
  "game.js",
  "scoreboard-core.js",
  "mission-core.js",
  "progression-core.js",
  "armory-core.js",
  "arena-core.js",
  "security-core.js",
  "economy-core.js",
  "cloud-core.js",
  "beat-core.js",
  "boot.js",
  "icons/keyart.webp",
  "i18n.js",
  "lang-pick.js",
  "late-load.js",
  "i18n-data.js",
  "vendor/nacl.min.js",
  "paradox-core.js",
  "cyber-core.js",
  "cyber.js",
  "extras-core.js",
  "extras.js",
  "extras.css",
  "story.js",
  "online-config.js",
  "multiplayer-client.js",
  "meme-sounds.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname === "/ws") return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});

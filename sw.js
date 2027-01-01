// Caches the app shell so it opens instantly (and installs as an app).
// The diary itself always comes live from Home Assistant.
const CACHE = "maddagbog-v105";
const SHELL = ["./", "index.html", "style.css", "app.js", "diary.js", "fructose.js", "calories.js", "garmin.js", "tools.js", "week.js", "pb.js", "foods.js", "label.js", "units.js", "extrafoods.js", "presets.js", "online.js", "recipeparse.js", "foods.json", "manifest.webmanifest", "icon.svg", "icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first, fall back to cache. Only same-origin + the HA websocket library.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const cacheable = e.request.method === "GET" &&
    (url.origin === self.location.origin || url.hostname === "cdn.jsdelivr.net");
  if (!cacheable) return;
  // Same-origin files always revalidate with the server so a new version is never mixed with old files.
  const live = url.origin === self.location.origin ? fetch(url.href, { cache: "no-cache", credentials: "same-origin" }) : fetch(e.request);
  e.respondWith(
    live
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});

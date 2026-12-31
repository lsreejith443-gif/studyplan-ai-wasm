const CACHE = "studyplan-gpu-v10";
const SHELL = ["./", "./index.html", "./qwen-bridge.js?v=10", "./qwen-worker.js?v=10", "./ui-polish.css?v=6"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.includes("/models/") ||
    url.pathname.includes("/api/")
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.open(CACHE).then(async cache => (await cache.match(event.request)) || (event.request.mode === "navigate" ? cache.match("./index.html") : Response.error())))
  );
});

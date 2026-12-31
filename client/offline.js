// Vite prepends the production shell manifest and content revision. This
// worker never handles API, media, user uploads or authentication requests.
const prefix = "dd.web-shell.";
const cacheName = prefix + revision;
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(
        shell.map(
          (path) =>
            new Request(path, {
              cache: path === "/index.html" ? "reload" : "force-cache",
              credentials: "omit",
            }),
        ),
      );
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName)
          await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (
    request.mode === "navigate" &&
    /^\/(?:catalog|entry|recent|compare|settings|me)?(?:\/|$)/.test(
      url.pathname,
    )
  ) {
    event.respondWith(
      fetch(request).catch(async () => {
        const page = await caches.match("/index.html", { cacheName });
        return page ?? Response.error();
      }),
    );
  } else if (
    (url.pathname.startsWith("/assets/") || url.pathname === "/mark.svg") &&
    shell.includes(url.pathname) &&
    !url.search
  ) {
    event.respondWith(
      // Match the anonymous install request, not the module loader's Origin
      // header (static hosts can send Vary: Origin even for same-origin JS).
      caches
        .match(url.pathname, { cacheName })
        .then((hit) => hit ?? fetch(request)),
    );
  }
});

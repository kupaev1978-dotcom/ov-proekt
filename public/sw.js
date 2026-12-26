/* Офлайн service worker приложения «ОВ-Проект» (фаза 10).
 * Кэширует оболочку и статические ресурсы; навигация — сеть с откатом на кэш.
 * Ключи кэша относительные, чтобы работать на GitHub Pages в подкаталоге. */

const CACHE = "ov-proekt-v2";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./fonts/DejaVuSans.ttf"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches
            .open(CACHE)
            .then((cache) => cache.put("./index.html", copy))
            .catch(() => undefined);
          return res;
        })
        .catch(async () => {
          const cached =
            (await caches.match("./index.html")) || (await caches.match("./"));
          return cached || Response.error();
        }),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (
            res &&
            res.ok &&
            (url.pathname.includes("/assets/") ||
              url.pathname.includes("/fonts/") ||
              /\.(?:js|css|svg|webmanifest|woff2?|ttf|otf)$/.test(url.pathname))
          ) {
            const copy = res.clone();
            caches
              .open(CACHE)
              .then((cache) => cache.put(req, copy))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(() => Response.error());
    }),
  );
});

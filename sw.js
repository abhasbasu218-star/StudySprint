
const CACHE = "studysprint-v3-shell";

const CORE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./auth.js",
  "./supabase-config.js",
  "./manifest.json"
];

// Install the new service worker.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

// Activate the new worker and delete old caches.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("studysprint-") && key !== CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch updated HTML and application files from Vercel.
self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  // Always check the network for HTML navigation.
  if (
    request.mode === "navigate" ||
    url.pathname.endsWith(".html")
  ) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) =>
              cache.put(request, copy)
            );
          }

          return response;
        })
        .catch(async () => {
          return (
            await caches.match(request) ||
            await caches.match("./index.html")
          );
        })
    );

    return;
  }

  // Network-first for CSS and JavaScript.
  const isAppFile =
    /\.(css|js|json|svg|png|jpg|jpeg|webp|ico)$/i.test(url.pathname);

  if (isAppFile) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) =>
              cache.put(request, copy)
            );
          }

          return response;
        })
        .catch(async () => {
          return await caches.match(request) ||
            new Response("File unavailable offline", {
              status: 503,
              statusText: "Offline"
            });
        })
    );

    return;
  }

  // Cache-first for other static resources.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();

          caches.open(CACHE).then((cache) =>
            cache.put(request, copy)
          );
        }

        return response;
      });
    })
  );
});

// Display background push notifications when a push provider is configured.
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() || "You have a new StudySprint reminder." };
  }

  const title = payload.title || "StudySprint";
  const options = {
    body: payload.body || "You have a new study reminder.",
    icon: payload.icon || "./favicon.png",
    badge: payload.badge || "./favicon.png",
    data: payload.url || "./",
    tag: payload.tag || "studysprint-push",
    renotify: false
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    typeof event.notification.data === "string"
      ? event.notification.data
      : "./",
    self.location.origin
  ).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }

    if (self.clients.openWindow) {
      await self.clients.openWindow(target);
    }
  })());
});

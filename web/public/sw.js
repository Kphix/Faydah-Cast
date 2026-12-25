// Lets the app open quickly and show itself when offline. Audio and account data are never stored.
const SHELL = "shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add("/")).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== SHELL).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(SHELL).then((cache) => cache.put("/", copy)));
        }
        return response;
      }).catch(() => caches.match("/")),
    );
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(SHELL).then((cache) => cache.put(request, copy)));
        }
        return response;
      })),
    );
  }
});

// The push itself is empty, so ask the app what to show. Something must always be shown, or iPhones withdraw permission.
self.addEventListener("push", (event) => {
  event.waitUntil(
    fetch("/api/reminders/sent")
      .then((response) => (response.ok ? response.json() : []))
      .catch(() => [])
      .then((reminders) => {
        const show = (title, body, url) => self.registration.showNotification(title, { body, tag: url, icon: "/icons/icon-192.png", data: url });
        if (reminders.length === 0) return show("Your listening reminder", "Open the app to see what you saved for now.", "/");
        return Promise.all(reminders.map((episode) => show(episode.title, `You asked to be reminded. From ${episode.showTitle}.`, `/episode/${episode.id}`)));
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(event.notification.data);
      await open.focus();
      open.postMessage({ open: event.notification.data });
    }),
  );
});

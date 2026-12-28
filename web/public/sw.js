// Lets the app open quickly and show itself when offline. Account data is never stored.
const SHELL = "shell-v1";
// The one free track being repeated, put here by web/src/repeat.ts so each round uses no data, and removed afterwards.
const REPEATS = "repeats-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add("/")).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => ![SHELL, REPEATS].includes(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/audio/")) return event.respondWith(audio(request));
  if (url.pathname.startsWith("/api/")) return;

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

/** Players ask for audio a piece at a time, and iPhones insist on getting exactly that piece. */
async function audio(request) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const kept = range && await caches.open(REPEATS).then((cache) => cache.match(request.url));
  if (!kept) return fetch(request);
  const file = await kept.blob();
  const start = Number(range[1]);
  const end = Math.min(range[2] ? Number(range[2]) : Infinity, file.size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: { "content-type": kept.headers.get("content-type"), "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${file.size}`, "accept-ranges": "bytes" },
  });
}

// The notification arrives complete, so it shows with the app closed or signed out.
// Something must always be shown, or iPhones withdraw permission.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((windows) => {
      const notice = read(event.data);
      windows.forEach((open) => open.postMessage({ arrived: true, prayer: notice.ring && notice.navigate }));
      // An app in front of them makes the sound for a prayer itself.
      return show(notice, Boolean(notice.ring) && windows.some((open) => open.visibilityState === "visible"));
    }),
  );
});

function read(data) {
  let notice = { title: "Something new to listen to", body: "Open the app to see it.", navigate: "/" };
  try {
    notice = data.json().notification;
  } catch (error) {
    console.error("A notification couldn't be read:", error);
  }
  return notice;
}

function show(notice, isHeard) {
  return self.registration.showNotification(notice.title, {
    body: notice.body, icon: "/icons/icon-192.png", tag: notice.tag ?? notice.navigate, renotify: Boolean(notice.tag), silent: notice.silent === true || isHeard, data: notice.navigate,
    // Android shows two buttons at most. An episode can start straight from its notification.
    actions: notice.ring === "adhan" ? [{ action: "play", title: "Play the adhan" }, { action: "open", title: "Open" }] : isEpisode(notice.navigate)
      ? [{ action: "play", title: "Play" }, { action: "open", title: "Open" }]
      : [{ action: "open", title: "Open" }, { action: "settings", title: "Notification settings" }],
  });
}

const isEpisode = (address) => new URL(address, location.origin).pathname.startsWith("/episode/");

self.addEventListener("notificationclick", (event) => {
  const page = new URL(event.action === "settings" ? "/notifications" : event.notification.data, location.origin);
  if (event.action === "play") page.searchParams.set("play", "1");
  const address = page.href;
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(address);
      await open.focus();
      open.postMessage({ open: address });
    }),
  );
});

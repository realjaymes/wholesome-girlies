// Wholesome Girlies service worker: lets the installed app (and the site) open the tools without a connection.
// It caches pages and files only. It never reads, stores or sends what she types into a tool; her entries stay
// in her browser's own storage, exactly as on the website.
//
// On install it saves the app home, the offline page, the tools index and every tool linked from it, plus the
// /assets/ files those pages load, so a tool she has never opened still works offline. Pages load from the
// network first and fall back to the saved copy; versioned /assets/ files load from the cache first.
// Bump VERSION when this file's logic changes; the old cache is deleted on activate.
// Paid program pages (phase 8): the site checks her sign-in before it serves them, and pages load from the network
// first, so a phone with no pass is sent to /signin/ whenever it is online. The saved copy is used only when the
// network fails, which is what keeps a program she already opened readable offline. A page that was redirected
// (to /signin/) is never saved under the program's address. Bump VERSION again in the deploy that turns the gate on,
// so pages saved before the gate are cleared.
const VERSION = "wg-20261207e";
// The reminders rule book (assets/js/wg-remind-core.js): the push handler builds the notification from it.
try { importScripts("/assets/js/wg-remind-core.js?v=20261207d"); } catch (e) {}
const CORE = ["/app/", "/offline", "/tools/", "/manifest.webmanifest"];
const SKIP = /^\/go\/|^\/lab\/|^\/programs\/[^/]+$|^\/assets\/video\//; // ad bridges, the private lab, sales pages and video clips always come from the network
const LATER = /^\/assets\/img\/tool-shorts\//; // reel posters are cached when she scrolls to them, so installing costs less data

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE);
    const tools = await (await cache.match("/tools/")).text();
    const pages = [...new Set([...tools.matchAll(/href="(\/[a-z-]+\/tools\/[a-z0-9-]+)"/g)].map((m) => m[1]))];
    const assets = new Set();
    for (const url of ["/app/", "/offline", ...pages]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const html = await res.clone().text();
        await cache.put(url, res);
        for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"#]+)"/g)) if (!SKIP.test(m[1]) && !LATER.test(m[1])) assets.add(m[1]);
      } catch (e) {}
    }
    await Promise.all([...assets].map((a) => cache.add(a).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (url.origin !== self.location.origin && !fonts) return; // analytics, checkout and every other site pass straight through
  if (url.origin === self.location.origin && (SKIP.test(url.pathname) || url.pathname === "/sw.js")) {
    if (req.mode === "navigate") event.respondWith(fetch(req).catch(async () => (await caches.open(VERSION)).match("/offline")));
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const key = url.pathname; // pages are stored without their query string
      try {
        const res = await fetch(req);
        if (res.ok && res.type === "basic" && !res.redirected) cache.put(key, res.clone());
        return res;
      } catch (e) {
        return (await cache.match(key)) || (await cache.match(key.replace(/\/$/, "") || "/")) || (await cache.match("/offline"));
      }
    })());
    return;
  }

  if (fonts || url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") cache.put(req, res.clone());
        return res;
      } catch (e) {
        return hit || Response.error();
      }
    })());
  }
});

// Web Push. The server sends one plain push a day, {kind: "daily", title, body, url}. When she has reminders on, the page keeps
// her next reminders in IndexedDB ("wg-remind", key "state": the day and key of each, the news items and her stage, and the
// day she last opened a page), and this worker writes the notification from that list with WGRemindCore.pick(): today's
// reminder (title "Girlies reminder", a body that never names a period, a pregnancy or a baby), else the weekly news on
// Saturday, else the daily nudge. Without that state it shows the server's text, as before.
function idb(mode, fn) {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open("wg-remind", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onerror = () => resolve(null);
      r.onsuccess = () => {
        const db = r.result;
        try {
          const tx = db.transaction("kv", mode), q = fn(tx.objectStore("kv"));
          tx.oncomplete = () => { db.close(); resolve(q && "result" in q ? q.result : null); };
          tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
        } catch (e) { db.close(); resolve(null); }
      };
    } catch (e) { resolve(null); }
  });
}
async function daily(data) {
  if (data.kind !== "daily" || !self.WGRemindCore) return null;
  const st = await idb("readonly", (s) => s.get("state"));
  if (!st || st.v !== 1) return null;
  const C = self.WGRemindCore, today = C.localIso(new Date());
  const shown = await idb("readonly", (s) => s.get("news_shown"));
  const n = C.pick(Object.assign({}, st, { news: st.news ? Object.assign({}, st.news, { shown: shown || "" }) : null }), today);
  if (n.kind === "news") await idb("readwrite", (s) => s.put(today, "news_shown"));
  return n;
}
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {}
  event.waitUntil((async () => {
    let n = null;
    try { n = await daily(data); } catch (e) {}
    if (!n) n = { title: data.title || "Girlies", body: data.body || "Today’s card is ready.", url: data.url || "/app/" };
    await self.registration.showNotification(n.title, {
      body: n.body,
      icon: "/assets/img/icon-192.png",
      badge: "/assets/img/icon-192.png",
      tag: "wg-daily",
      data: { url: n.url || "/app/" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/app/";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if ("focus" in c) { try { await c.navigate(url); } catch (e) {} return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});

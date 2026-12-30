/* Questa service worker - the app opens from the stored copy, so a weak or
   missing network never delays a start. The browser looks for a new sw.js at
   every start; it stores the new build beside the old one, takes over when that
   is complete, and the next start (or a tap on "Update ready") shows it. */
/* VERSION must equal APP_VERSION (app.js line 3); tests/sw-update.test.js T5
   fails when they differ. The cache is named after the build. Without a new
   stamp NO installed copy ever gets the new files. */
const VERSION = "v2026.12.30-1213";
const CACHE = "questa-" + VERSION;
/* These belong together: they are always answered from one build. */
const SHELL = ["./index.html", "./app.js", "./sync.js", "./lantern.js", "./lantern-store.js", "./lantern-story.js",
  "./lantern-pack.js", "./lantern-pack-store.js", "./lantern-ui.js"];
const LANGS = ["sk"];   // the other languages of the app and The Lantern Road, as in story/files.json
const ASSETS = SHELL.concat(["./manifest.json", "./icon.svg", "./icon-192.png", "./icon-512.png"],
  ["files", "hero-art", "en/book", "en/extras", "en/gear", "en/prologue", "en/shades", "en/stage1", "en/stage2", "en/stage3", "en/stage4", "en/stage5", "en/stage6", "en/stage7", "en/stage8", "en/stage9", "en/stage10", "en/stage11", "en/stage12"]
    .concat(LANGS.map(l => l + "/text")).map(n => "./story/" + n + ".json"),
  LANGS.map(l => "./lantern-ui/" + l + ".json"), LANGS.map(l => "./app-text/" + l + ".json"));
const SCOPE = self.registration.scope;
const at = file => new URL(file, SCOPE).href;

/* A broken cache storage counts as "nothing stored": the network still answers. */
const stored = file => caches.match(at(file), { cacheName: CACHE }).catch(() => undefined);
/* The stored shell, in the order of SHELL, or null when a file is missing. */
async function storedShell() {
  const hits = await Promise.all(SHELL.map(stored));
  return hits.every(Boolean) ? hits : null;
}
/* {cache:"reload"}: past the browser's HTTP cache, where GitHub Pages' files stay
   10 minutes and could belong to different builds. */
async function download(file) {
  const res = await fetch(new Request(at(file), { cache: "reload" }));
  if (!res || !res.ok || res.redirected) throw new Error("bad answer for " + file);
  return res;
}
/* All or nothing: any bad file rejects the install, and the worker and the copy
   in use stay as they are (the browser tries again at a later start). app.js
   comes last. Every shell file must carry this stamp: a server
   that still (or already) has another build for one of them shows here. */
async function storeBuild() {
  if (await storedShell()) return;       // same stamp = same build, possibly in use
  const rest = ASSETS.filter(f => f !== "./app.js");
  const files = await Promise.all(rest.map(async f => [f, await download(f)]));
  files.push(["./app.js", await download("./app.js")]);
  for (const [f, res] of files) {
    if (!SHELL.includes(f)) continue;
    const mark = f === "./app.js" ? 'APP_VERSION = "' + VERSION + '"' : "build: " + VERSION;
    if (!(await res.clone().text()).includes(mark)) throw new Error(f + " is another build");
  }
  try {
    const c = await caches.open(CACHE);
    for (const [f, res] of files) await c.put(at(f), res);
  } catch (err) { await caches.delete(CACHE); throw err; }
}
self.addEventListener("install", e => {
  e.waitUntil(storeBuild().then(() => self.skipWaiting()));
});

/* A page can be half loaded when this worker takes over: its index.html and app.js
   came from the old build, the later scripts would come from this one. Such a page is not in
   `mine`; its script request is answered with a reload instead. `takeover` limits
   that to three pages, so it can never become an endless loop. */
const mine = new Set();
const sentBack = new Set();
let takeover = 0;
self.addEventListener("activate", e => {
  /* 2026-09-26 (D4, F-D4b): only delete Questa's OWN old caches. This worker
     shares the palo007.github.io origin with other apps; deleting every cache
     that is not CACHE used to wipe their offline caches on every Questa
     update too. "lantern-pack-..." are the files of story packages:
     lantern-pack-store.js alone writes and deletes them. */
  e.waitUntil(
    caches.keys()
      .then(keys => {
        const old = keys.filter(k => k.startsWith("questa-") && k !== CACHE);
        if (old.length) takeover = 3;
        return Promise.all(old.map(k => caches.delete(k)));
      })
      .then(() => self.clients.claim())
  );
});

function reloadAnswer() {
  return new Response("location.reload();", { headers: { "Content-Type": "text/javascript" } });
}
let refill = null;
async function answer(e, file) {
  const shell = await storedShell();
  const isNav = e.request.mode === "navigate";
  /* The browser can drop the cache and keep the worker: fill it again. */
  if (isNav && !shell) e.waitUntil(refill || (refill = storeBuild().catch(() => {}).then(() => { refill = null; })));
  if (isNav) {
    if (!e.resultingClientId) takeover = 0;      // old browser: pages cannot be told apart
    else if (shell) mine.add(e.resultingClientId);
  } else if (SHELL.includes(file)) {
    const own = mine.has(e.clientId);
    if (own && !shell) return reloadAnswer();    // the copy vanished under a loading page
    if (!own && e.clientId && sentBack.has(e.clientId)) return reloadAnswer();   // its other scripts cost nothing
    if (!own && takeover > 0) { takeover--; sentBack.add(e.clientId); return reloadAnswer(); }
  }
  const i = SHELL.indexOf(file);
  const hit = i < 0 ? await stored(file) : shell && shell[i];
  /* Without a complete copy everything comes from the network. Only storeBuild
     writes, and only whole builds. */
  return hit || fetch(e.request, { cache: "no-cache" }).catch(() => Response.error());
}
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  /* Every start address (?tab=, ?nr=1, the return from Dropbox) is the same page. */
  const url = e.request.url.split(/[?#]/)[0];
  const file = url === SCOPE ? "./index.html" : ASSETS.find(f => at(f) === url);
  if (file) e.respondWith(answer(e, file));      // anything else: the browser's own way
});
self.addEventListener("message", e => {
  if (e.data && e.data.type === "SHOW_NOTIFICATION") {
    const { title, body, tag, data } = e.data;
    e.waitUntil(
      self.registration.showNotification(title, {
        body: body,
        icon: "./icon-192.png",
        badge: "./icon-192.png",
        tag: tag || "questa-reminder",
        data: data || {},
        vibrate: [100, 50, 100],
        renotify: true
      })
    );
  }
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        /* other apps share this origin: only a Questa window counts */
        if (client.url.startsWith(SCOPE) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow("./");
      }
    })
  );
});

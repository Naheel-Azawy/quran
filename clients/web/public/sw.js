// __CACHE_NAME__ is replaced at build time (see webpack.config.js) with a
// value derived from the Makefile's VERSION and the build timestamp, so every
// build has its own cache and its own sw.js bytes. The browser notices the new
// sw.js on its own and installs it; nothing else has to detect a new build.
//
// Rules this file keeps, because each one was a way to leave a phone showing
// "loading" and then a blank page until the site data was cleared:
//   1. A build's files are one set. They are cached together, and the cache is
//      kept only if every file arrived intact (status 200, not an HTML error
//      or fallback page in place of a .js/.wasm). Otherwise the install fails
//      and the previous build stays in charge.
//   2. Lookups use this build's cache only, never caches.match() across all
//      caches, which would hand out files of an older build next to new ones
//      (a new bundle.js with an old quran.wasm that lacks an export).
//   3. The page, bundle and wasm are served together from that one cache.
//   4. Nothing here may make a request fail that would have worked without a
//      service worker: any error falls back to the network.
//   5. A new build takes over at once (skipWaiting + claim) and the page
//      reloads itself once (see app.js), so a phone never keeps an old build
//      alive for weeks in a tab that is never closed.
const cacheName   = "__CACHE_NAME__";
const cacheAssets = [
    "index.html",
    "bundle.js",
    "style.css",
    "quran.wasm", // built directly into build/web/ by clients/web/web.mk
    "res/fonts/me_quran.woff2",
    "res/header.svg",
    "res/aya.svg",
    "res/icon.png",
    "res/editions.json",
    "about/about.en.txt",
    "about/about.ar.txt",
    "manifest.webmanifest",
];

const log = console.log;

const assetUrls = new Set(cacheAssets.map(f => new URL(f, self.location.href).href));
const indexUrl  = new URL("index.html", self.location.href).href;

// index.html references "bundle.js?v=<version>" and "style.css?v=<version>"
// (cache-busting for the browser's HTTP cache, see VersionAssetUrlsPlugin in
// webpack.config.js) while cacheAssets stores the bare URLs. The version in
// the query is redundant here: the cache itself is already per build.
function cacheKeyFor(url) {
    const bare = url.origin + url.pathname;
    return assetUrls.has(bare) ? bare : url.href;
}

// A response worth keeping: a complete 200, and not an HTML page standing in
// for a file that is not HTML (what a server with a catch-all route sends for
// a missing file).
function intact(response, url) {
    if (!response || response.status !== 200) return false;
    const type = response.headers.get("content-type") || "";
    const wantsHtml = /\.html?$/.test(url) || url.endsWith("/");
    return wantsHtml || !type.startsWith("text/html");
}

self.addEventListener("install", (e) => {
    log(`[Service Worker] Install ${cacheName}`);
    e.waitUntil((async () => {
        const cache = await caches.open(cacheName);
        try {
            for (const f of cacheAssets) {
                // "reload" skips the browser's HTTP cache, so a new build is
                // never assembled from files that are partly old
                const response = await fetch(new Request(f, { cache: "reload" }));
                if (!intact(response, f)) throw new Error(`bad response for ${f}: ${response.status}`);
                await cache.put(f, response);
            }
        } catch (err) {
            await caches.delete(cacheName); // half a build is worse than none
            throw err;                      // install fails; the old build stays
        }
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", (e) => {
    e.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key !== cacheName) {
                log(`[Service Worker] Clearing old cache ${key}`);
                await caches.delete(key);
            }
        }
        await self.clients.claim();
    })());
});

async function respond(request, url) {
    const cache = await caches.open(cacheName);

    // the page itself: the cached one, so it always matches the cached bundle
    const key = request.mode === "navigate" ? indexUrl : cacheKeyFor(url);
    const hit = await cache.match(key);
    if (hit) return hit;

    const response = await fetch(request);
    if (intact(response, url.pathname)) {
        cache.put(key, response.clone()).catch(() => {});
    }
    return response;
}

self.addEventListener("fetch", (e) => {
    const request = e.request;
    if (request.method !== "GET") return;                    // leave to the browser
    if (request.headers.has("range")) return;                // audio/video seeks
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;         // other servers: not ours
    if (url.pathname.endsWith("/version")) return;           // always from the network

    e.respondWith(respond(request, url).catch(err => {
        log("[Service Worker] falling back to the network", err);
        return fetch(request);
    }));
});

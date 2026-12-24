const VERSION = "15e7dc0754";
const PRECACHE_URLS = ["/assets/app.435a857c2a.css","/assets/app.d7bca197bb.js","/assets/delivery.28129d56ac.css","/assets/delivery.6d4e4c532a.js","/assets/privacy.28129d56ac.css","/assets/privacy.8e983a781f.js","/assets/tracking.6c403459f6.js","/assets/tracking.a8247a5586.css","/img/favicon.svg","/img/opt/_shared/background-blur.webp","/offline.html"];
const SHELL_PREFIX = "goel-shell-";
const SHELL_CACHE = SHELL_PREFIX + VERSION;
const HTML_CACHE = "goel-html";
const IMAGE_CACHE = "goel-images";
const OFFLINE_URL = "/offline.html";
const MAX_IMAGE_ENTRIES = 120;
const BACKGROUND_IMAGE_URL = "/img/opt/_shared/background-blur.webp";
const FALLBACK_TEXT = "Нет соединения. Проверьте интернет и попробуйте снова.";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(PRECACHE_URLS.map((url) => (
      url.startsWith("/assets/") ? new Request(url) : new Request(url, { cache: "reload" })
    )));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => {
      if (key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE) return caches.delete(key);
      return Promise.resolve(false);
    }));
    await self.clients.claim();
  })());
});

function isCacheableImage(response) {
  return Boolean(
    response &&
    response.ok &&
    response.status === 200 &&
    response.type === "basic" &&
    (response.headers.get("content-type") || "").startsWith("image/")
  );
}

async function putImage(cache, request, response) {
  try {
    await cache.put(request, response);
    const keys = await cache.keys();
    const excess = keys.length - MAX_IMAGE_ENTRIES;
    for (let index = 0; index < excess; index += 1) await cache.delete(keys[index]);
  } catch (error) {}
}

function htmlCacheKey(url) {
  return new Request(url.origin + url.pathname);
}

async function findHtmlFallback(cache, url) {
  const direct = await cache.match(htmlCacheKey(url));
  if (direct) return direct;
  const alternatePath = url.pathname.endsWith("/")
    ? (url.pathname.slice(0, -1) || "/")
    : url.pathname + "/";
  return cache.match(new Request(url.origin + alternatePath));
}

async function handleNavigation(request, url) {
  const cache = await caches.open(HTML_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      try {
        await cache.put(htmlCacheKey(url), response.clone());
      } catch (error) {}
    }
    return response;
  } catch (error) {
    const cached = await findHtmlFallback(cache, url);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response(FALLBACK_TEXT, {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function handleShellAsset(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") {
    try {
      await cache.put(request, response.clone());
    } catch (error) {}
  }
  return response;
}

function handleImage(event, request) {
  let resolveResponse;
  const responsePromise = new Promise((resolve) => {
    resolveResponse = resolve;
  });
  let responded = false;
  const respond = (response) => {
    if (responded) return;
    responded = true;
    resolveResponse(response);
  };
  const background = (async () => {
    try {
      const cache = await caches.open(IMAGE_CACHE);
      const cached = await cache.match(request);
      if (cached) {
        respond(cached);
        const fresh = await fetch(request).catch(() => null);
        if (isCacheableImage(fresh)) await putImage(cache, request, fresh);
        return;
      }
      const response = await fetch(request);
      respond(response);
      if (isCacheableImage(response)) await putImage(cache, request, response.clone());
    } catch (error) {
      respond(Response.error());
    }
  })();
  event.respondWith(responsePromise);
  event.waitUntil(background);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has("range")) return;
  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(handleNavigation(request, url));
    return;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname === "/img/favicon.svg" ||
    url.pathname === BACKGROUND_IMAGE_URL
  ) {
    event.respondWith(handleShellAsset(request));
    return;
  }
  if (url.pathname.startsWith("/img/opt/")) {
    handleImage(event, request);
  }
});

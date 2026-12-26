import { MARIMO_SW_REWRITE_HELPER_JS } from "./accel.js";

export const MARIMO_SW_FILENAME = "bk-marimo-sw.js";

export const MARIMO_SERVICE_WORKER_JS = `/* Mr Markdown Marimo & Pyodide Cache Service Worker */
const CACHE_NAME = "mr-md-marimo-cache-v6";
const CACHEABLE_PREFIXES = [
  "https://cdn.jsdelivr.net/npm/@marimo-team/islands@",
  "https://cdn.jsdelivr.net/npm/katex@",
  "https://cdn.jsdelivr.net/pyodide/",
  "https://wasm.marimo.app/",
  "https://files.pythonhosted.org/",
  "https://pypi.org/simple/",
  "https://pypi.org/pypi/",
];

${MARIMO_SW_REWRITE_HELPER_JS}

function isMarimoWorkerUrl(url) {
  return url.indexOf("/assets/worker-") !== -1 && url.endsWith(".js") && url.indexOf("@marimo-team/islands@") !== -1;
}

async function maybeTransformResponse(url, response) {
  if (!response || !response.ok || !isMarimoWorkerUrl(url)) return response;
  try {
    const text = await response.text();
    const rewritten = rewriteWorkerSource(text);
    const headers = new Headers(response.headers);
    headers.set("Content-Type", "application/javascript; charset=utf-8");
    headers.delete("Content-Length");
    return new Response(rewritten, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch {
    return response;
  }
}

let cachePromise = null;
function getCache() {
  if (!cachePromise) {
    cachePromise = caches.open(CACHE_NAME);
  }
  return cachePromise;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("mr-md-marimo-cache-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableRequest(url) {
  if (url.startsWith(self.location.origin + "/__bk_marimo/")) return true;
  const scopeBase = self.registration ? self.registration.scope : self.location.href;
  const localAssetsPrefix = new URL("assets/marimo/", scopeBase).href;
  if (url.startsWith(localAssetsPrefix)) return true;
  return CACHEABLE_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function isMutableIndex(url) {
  return url.startsWith("https://pypi.org/simple/") || url.startsWith("https://pypi.org/pypi/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || !isCacheableRequest(req.url)) return;

  event.respondWith(
    getCache().then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) {
        if (isMutableIndex(req.url)) {
          event.waitUntil(
            fetch(req)
              .then((res) => {
                if (res && (res.ok || res.type === "opaque")) {
                  return cache.put(req, res.clone());
                }
              })
              .catch(() => {})
          );
        }
        return cached;
      }
      if (
        isMutableIndex(req.url) &&
        (self.location.hostname === "localhost" || self.location.hostname === "127.0.0.1")
      ) {
        try {
          const proxiedUrl = self.location.origin + "/__bk_marimo/pypi-api/" + req.url.slice("https://pypi.org/".length);
          const proxied = await fetch(proxiedUrl);
          if (proxied && proxied.ok) {
            cache.put(req, proxied.clone()).catch(() => {});
            return proxied;
          }
        } catch {}
      }
      const rawResponse = await fetch(req);
      const response = await maybeTransformResponse(req.url, rawResponse);
      if (response && (response.ok || response.type === "opaque")) {
        cache.put(req, response.clone()).catch(() => {});
      }
      return response;
    })
  );
});
`;

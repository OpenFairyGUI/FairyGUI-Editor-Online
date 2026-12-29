import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

function isNonRuntimePublicFile(fileName: string): boolean {
    return fileName.endsWith(".meta")
        || fileName.endsWith(".map")
        || fileName.endsWith(".d.ts");
}

function isIgnoredPublicFile(fileName: string): boolean {
    return isNonRuntimePublicFile(fileName)
        || fileName === "_headers"
        || fileName === "_redirects"
        || fileName.startsWith(".")
        || fileName === "Thumbs.db"
        || fileName === "desktop.ini";
}

function collectRuntimePublicAssets(rootDir: string, currentDir = rootDir, results: string[] = []): string[] {
    if (!existsSync(currentDir)) return results;
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name.startsWith(".")) continue;
            collectRuntimePublicAssets(rootDir, fullPath, results);
            continue;
        }
        if (!entry.isFile() || isIgnoredPublicFile(entry.name)) continue;
        results.push(path.relative(rootDir, fullPath).replaceAll(path.sep, "/"));
    }
    return results;
}

function computeRuntimeAssetVersions(publicDir: string): Record<string, string> {
    const resolvedRoot = path.resolve(publicDir);
    const versions: Record<string, string> = {};
    for (const relativePath of collectRuntimePublicAssets(resolvedRoot).sort()) {
        const fullPath = path.join(resolvedRoot, relativePath);
        versions[relativePath] = createHash("sha256")
            .update(readFileSync(fullPath))
            .digest("hex")
            .slice(0, 12);
    }
    return versions;
}

function versionIndexHtmlPublicAssets(versions: Record<string, string>): Plugin {
    return {
        name: "version-index-html-public-assets",
        transformIndexHtml: {
            order: "post",
            handler(html: string): string {
                return html.replace(
                    /(<(?:script|link)\b[^>]*?\b(?:src|href)=["'])([^"'?#]+)(["'])/gi,
                    (match, prefix: string, rawUrl: string, suffix: string) => {
                        if (/^[a-z][a-z0-9+.-]*:/i.test(rawUrl) || rawUrl.startsWith("//")) return match;
                        const normalized = rawUrl.replace(/^(?:\.\/|\/)+/, "").replace(/^assets\//, "");
                        const version = versions[normalized];
                        return version ? `${prefix}${rawUrl}?v=${version}${suffix}` : match;
                    },
                );
            },
        },
    };
}

function pruneNonRuntimePublicAssets(outDir: string): Plugin {
    const removeNonRuntimeFiles = (dir: string): void => {
        if (!existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                removeNonRuntimeFiles(fullPath);
                continue;
            }
            if (isNonRuntimePublicFile(entry.name)) {
                rmSync(fullPath, { force: true });
            }
        }
    };
    return {
        name: "prune-non-runtime-public-assets",
        apply: "build",
        closeBundle() {
            removeNonRuntimeFiles(path.resolve(outDir));
        },
    };
}

function isCorePrecacheRuntimeAsset(relPath: string): boolean {
    if (relPath === "manifest.webmanifest") return true;
    if (relPath === "laya/laya.core.js" || relPath === "laya/laya.webgl_2D.js") return true;
    if (relPath === "fairygui/fairygui.js" || relPath === "fairygui/rawinflate.min.js") return true;
    if (relPath.startsWith("resources/ui/")) return true;
    if (relPath === "resources/editor/editor-icon.svg") return true;
    if (relPath === "resources/editor/icons/icon-192.png" || relPath === "resources/editor/icons/apple-touch-icon.png") {
        return true;
    }
    if (relPath === "resources/editor/project-snapshot.json") return true;
    if (relPath === "resources/editor/runtime/openfairygui-backend-browser.js") return true;
    return false;
}

function generatePwaServiceWorker(outDir: string, versions: Record<string, string>): Plugin {
    return {
        name: "generate-pwa-service-worker",
        apply: "build",
        closeBundle() {
            const resolvedOutDir = path.resolve(outDir);
            const builtAssetsDir = path.join(resolvedOutDir, "assets");
            const indexHtmlPath = path.join(resolvedOutDir, "index.html");
            if (!existsSync(indexHtmlPath) || !existsSync(builtAssetsDir)) return;

            const builtAssetUrls = readdirSync(builtAssetsDir, { withFileTypes: true })
                .filter((entry) => entry.isFile() && /\.(?:js|css|wasm)$/.test(entry.name))
                .map((entry) => `./assets/${entry.name}`)
                .sort();

            const versionedCoreUrls = Object.keys(versions)
                .filter(isCorePrecacheRuntimeAsset)
                .sort()
                .map((relPath) => `./${relPath}?v=${versions[relPath]}`);

            const networkFirstPaths = [
                "resources/editor/runtime/image-validation-worker.js",
                "manifest.webmanifest",
            ];

            const precacheUrls = Array.from(
                new Set([
                    "./",
                    ...builtAssetUrls,
                    ...versionedCoreUrls,
                    "./resources/editor/runtime/image-validation-worker.js",
                ]),
            );

            const revisionHasher = createHash("sha256");
            revisionHasher.update(readFileSync(indexHtmlPath));
            const workerPath = path.join(resolvedOutDir, "resources/editor/runtime/image-validation-worker.js");
            if (existsSync(workerPath)) {
                revisionHasher.update(readFileSync(workerPath));
            }
            revisionHasher.update(JSON.stringify(precacheUrls));
            revisionHasher.update(JSON.stringify(versions));
            const revision = revisionHasher.digest("hex").slice(0, 12);

            const swSource = `/* Auto-generated by vite.config.ts (generate-pwa-service-worker). Do not edit manually. */
const PRECACHE_PREFIX = "fairygui-editor-precache-";
const PRECACHE_NAME = PRECACHE_PREFIX + ${JSON.stringify(revision)};
const RUNTIME_CACHE_NAME = "fairygui-editor-runtime-v1";
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};
const PRECACHE_URL_SET = new Set(PRECACHE_URLS);
const NETWORK_FIRST_PATHS = new Set(${JSON.stringify(networkFirstPaths)});
const VALID_ASSET_VERSIONS = ${JSON.stringify(versions)};

function getScopeRelativePath(url) {
  const scopeUrl = new URL(self.registration.scope);
  if (url.origin !== scopeUrl.origin) return null;
  if (!url.pathname.startsWith(scopeUrl.pathname)) return null;
  return url.pathname.slice(scopeUrl.pathname.length).replace(/^\\/+/, "");
}

function isCacheableBasicResponse(response) {
  return Boolean(response && response.status === 200 && response.type === "basic");
}

function stripRedirectFlag(response) {
  if (!response || !response.redirected) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME).then(async (cache) => {
      const scopeUrl = self.registration.scope;
      await Promise.all(
        PRECACHE_URLS.map(async (entry) => {
          const resolvedUrl = new URL(entry, scopeUrl).href;
          const isVersioned = resolvedUrl.includes("?v=") || entry.startsWith("./assets/");
          const request = new Request(resolvedUrl, {
            cache: isVersioned ? "default" : "no-cache",
          });
          const response = await fetch(request);
          if (!isCacheableBasicResponse(response)) {
            throw new Error("PWA precache failed for " + entry + " (HTTP " + response.status + ")");
          }
          await cache.put(resolvedUrl, stripRedirectFlag(response));
        }),
      );
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(PRECACHE_PREFIX) && name !== PRECACHE_NAME)
          .map((name) => caches.delete(name)),
      );

      const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
      const cachedRequests = await runtimeCache.keys();
      await Promise.all(
        cachedRequests.map(async (req) => {
          const url = new URL(req.url);
          const relPath = getScopeRelativePath(url);
          if (!relPath) {
            await runtimeCache.delete(req);
            return;
          }
          if (relPath.startsWith("assets/") && !PRECACHE_URL_SET.has("./" + relPath)) {
            await runtimeCache.delete(req);
            return;
          }
          const expectedVersion = VALID_ASSET_VERSIONS[relPath];
          if (expectedVersion) {
            const actualVersion = url.searchParams.get("v");
            if (actualVersion && actualVersion !== expectedVersion) {
              await runtimeCache.delete(req);
            }
          }
        }),
      );

      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function handleNavigationRequest(request) {
  const precache = await caches.open(PRECACHE_NAME);
  const scopeUrl = new URL("./", self.registration.scope).href;
  try {
    const response = await fetch(request);
    if (isCacheableBasicResponse(response)) {
      const url = new URL(request.url);
      const relPath = getScopeRelativePath(url);
      if ((relPath === "" || relPath === "index.html") && !url.search) {
        await precache.put(scopeUrl, stripRedirectFlag(response.clone()));
      }
      return response;
    }
    if (response && response.status < 500) {
      return response;
    }
  } catch {
    // Offline or network unreachable: fall back to cached shell HTML.
  }
  const cached = await precache.match(scopeUrl, { ignoreVary: true });
  if (cached) return stripRedirectFlag(cached);
  return fetch(request);
}

async function handleNetworkFirst(request, allowIgnoreSearchFallback) {
  const precache = await caches.open(PRECACHE_NAME);
  try {
    const response = await fetch(request);
    if (isCacheableBasicResponse(response)) {
      await precache.put(request.url, response.clone());
    }
    return response;
  } catch {
    const exact = await precache.match(request.url, { ignoreVary: true });
    if (exact) return exact;
    if (allowIgnoreSearchFallback) {
      const relaxed = await precache.match(request.url, { ignoreSearch: true, ignoreVary: true });
      if (relaxed) return relaxed;
    }
    throw new Error("Offline and no cached response available for " + request.url);
  }
}

async function matchStaticAssetCaches(url) {
  const precache = await caches.open(PRECACHE_NAME);
  const precached = await precache.match(url, { ignoreVary: true });
  if (precached) return precached;

  const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
  return runtimeCache.match(url, { ignoreVary: true });
}

async function handleCacheFirst(request) {
  const cached = await matchStaticAssetCaches(request.url);
  if (cached) return cached;

  const runtimeCache = await caches.open(RUNTIME_CACHE_NAME);
  const response = await fetch(request);
  if (isCacheableBasicResponse(response)) {
    await runtimeCache.put(request.url, response.clone());
  }
  return response;
}

async function handleCachedHeadRequest(request) {
  const cached = await matchStaticAssetCaches(request.url);
  if (cached) {
    return new Response(null, {
      status: 200,
      statusText: "OK",
      headers: new Headers(cached.headers),
    });
  }
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" && request.method !== "HEAD") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  const relPath = getScopeRelativePath(url);
  if (relPath === null || relPath === "sw.js") return;

  const isImmutableChunk = relPath.startsWith("assets/");
  const isVersionedRuntimeAsset = url.searchParams.has("v") && Object.prototype.hasOwnProperty.call(VALID_ASSET_VERSIONS, relPath);
  const isStaticIcon = relPath === "resources/editor/editor-icon.svg" || relPath.startsWith("resources/editor/icons/");

  if (request.method === "HEAD") {
    if (isImmutableChunk || isVersionedRuntimeAsset) {
      event.respondWith(handleCachedHeadRequest(request));
    }
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (NETWORK_FIRST_PATHS.has(relPath)) {
    event.respondWith(handleNetworkFirst(request, true));
    return;
  }

  if (isImmutableChunk || isVersionedRuntimeAsset || isStaticIcon) {
    event.respondWith(handleCacheFirst(request));
  }
});
`;

            writeFileSync(path.join(resolvedOutDir, "sw.js"), swSource, "utf8");
        },
    };
}

const runtimeAssetVersions = computeRuntimeAssetVersions("assets");

export default defineConfig(({ command }) => ({
    // UI packages and the frozen Laya/FairyGUI runtime are static inputs.
    publicDir: "assets",
    base: "./",
    optimizeDeps: {
        entries: ["index.html"],
    },
    define: {
        __FAIRYGUI_RUNTIME_ASSET_VERSIONS__: JSON.stringify(runtimeAssetVersions),
        __FAIRYGUI_PWA_ENABLED__: JSON.stringify(command === "build"),
    },
    plugins: [
        versionIndexHtmlPublicAssets(runtimeAssetVersions),
        pruneNonRuntimePublicAssets("vite-dist"),
        generatePwaServiceWorker("vite-dist", runtimeAssetVersions),
    ],
    build: {
        outDir: "vite-dist",
        emptyOutDir: true,
        target: "es2021",
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: "vendor-fflate", test: /[\\/]node_modules[\\/]fflate[\\/]/ },
                        { name: "editor-commands", test: /[\\/]src[\\/]editor[\\/]commands[\\/]/ },
                        { name: "editor-dialogs", test: /[\\/]src[\\/]editor[\\/]dialogs[\\/]/ },
                        { name: "editor-services", test: /[\\/]src[\\/]editor[\\/]services[\\/]/ },
                        { name: "editor-runtime", test: /[\\/]src[\\/]editor[\\/]runtime[\\/]/ },
                        { name: "editor-ui", test: /[\\/]src[\\/]editor[\\/]ui[\\/]/ },
                    ],
                },
            },
        },
    },
}));

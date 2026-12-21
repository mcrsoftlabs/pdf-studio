/* PDF Studio. Change version.js on every deployment and refresh offline-assets.js for file changes. */
importScripts('./version.js', './offline-assets.js');
const VERSION = 'v' + self.PDFSTUDIO_VERSION;
const ROOT = new URL(self.registration.scope);
const PREFIX = 'pdfstudio-' + encodeURIComponent(ROOT.pathname) + '-cache-';
const CACHE = PREFIX + VERSION;
const CORE = [
  'index.html',
  'version.js',
  'css/app.css',
  'manifest.webmanifest',
  'js/theme.js',
  'js/app.js',
  'js/dashboard.js',
  'js/storage.js',
  'js/icons.js',
  'js/core.js',
  'js/fields.js',
  'js/catalog.js',
  'js/stage.js',
  'js/ui.js',
  'js/studio.js',
  'js/workflows.js',
  'offline-assets.js',
];
const OPTIONAL = [
  'js/tools/resize-image.js',
  'js/recognition.js',
  'js/tools/batch.js',
  'js/tools/metadata.js',
  'js/tools/signature-check.js',
  'js/tools/extract-images.js',
  'js/tools/flatten.js',
  'lib/cms/verify.js',
  'lib/cms/LICENSES.txt',
  'js/office/codes.js',
  'js/office/library.js',
  'js/office/dispatch.js',
  'js/office/index.js',
  'lib/office/qrcode.js',
  'lib/office/JsBarcode.code128.min.js',
  'lib/office/LICENSES.txt',
  'js/reader.js',
  'js/reader-output.js',
  'css/reader.css',
  'js/compression.js',
  'js/compression-pro.js',
  'js/tools/compress.js',
  'js/scanner.js',
  'js/print-layout.js',

  'js/seals.js',
  'js/tools/cleanup.js',
  'js/tools/resize-a4.js',
  'js/tools/nup.js',
  'js/tools/booklet.js',
  'js/tools/office.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/favicon.svg',
  'icons/apple-touch-icon.png',
  'icons/toolkit.svg',
  'fonts/Meera-Regular.ttf',
  'fonts/Manjari-400.woff2',
  'fonts/Manjari-700.woff2',
  'fonts/NotoSansMalayalam-Regular.ttf',
  'fonts/NotoSerifMalayalam-400.woff2',
  'fonts/NotoSerifMalayalam-700.woff2',
  'fonts/editor-font-licenses.txt',
  'fonts/inter.woff2',
  'fonts/AnekMalayalam.woff2',
  'fonts/AnekMalayalam-400.ttf',
  'fonts/AnekMalayalam-700.ttf',
  'fonts/AnekMalayalam-OFL.txt',
  'fonts/caslon.woff2',
  'lib/pdf-lib.min.js',
  'lib/pdfjs/pdf.min.js',
  'lib/pdfjs/pdf.worker.min.js',
];
// Editor patch supports existing offline inventories, including those without
// optional translation packs. Cache these dependencies on demand or on prepare.
const EDITOR = [
  'js/tools/edit.js',
  'js/editor/client.js',
  'js/editor/tabs.js',
  'js/editor/adjust.js',
  'js/editor/embedding.js',
  'lib/harfbuzz/index.mjs',
  'lib/harfbuzz/harfbuzz.js',
  'lib/harfbuzz/harfbuzz.wasm',
  'lib/harfbuzz/LICENSE',
  'fonts/Manjari-400.ttf',
  'fonts/Manjari-700.ttf',
  'fonts/NotoSerifMalayalam-400.ttf',
  'fonts/NotoSerifMalayalam-700.ttf',
  'js/editor/fonts.js',
  'js/editor/advanced.js',
  'js/editor/engine.js',
  'js/editor/malayalam.js',
  'js/editor/objects.js',
  'js/editor/toolbar.js',
  'css/editor.css',
  'lib/pdfium/index.browser.js',
  'lib/pdfium/pdfium.wasm',
  'lib/pdfium/LICENSES.txt',
];
// Keep old browser HTTP caches from mixing releases of the editor.
const editorCode = new Set(
  EDITOR.filter((path) => path.startsWith('js/') || path.startsWith('css/'))
);
function editorRequest(key) {
  const url = new URL(key);
  url.searchParams.set('editor', VERSION.slice(1));
  return url.href;
}
async function checkEditor(path, response) {
  const marker = {
    'js/editor/toolbar.js': 'Anek Malayalam',
    'js/tools/edit.js': 'Apply layers',
    'js/editor/advanced.js': 'detectedFace',
    'js/editor/objects.js': 'encodeLines',
    'js/editor/fonts.js': 'Anek Malayalam',
  }[path];
  if (!marker) return;
  const source = await response.clone().text();
  if (!source.includes(marker)) throw Error('Inconsistent editor release');
}
const PREVIEWS = [
  'css/previews.css',
  'js/pages/board.js',
  'js/pages/preview.js',
  'js/pages/compose.js',
];
const known = new Set([...CORE, ...OPTIONAL, ...EDITOR, ...PREVIEWS, ...self.PDFSTUDIO_ASSETS]);
const absolute = (path) => new URL(path, ROOT).href;
const cacheable = (r) =>
  r && r.status === 200 && r.type === 'basic' && !r.redirected && !r.headers.has('Content-Range');
async function storeAsset(cache, path) {
  const key = absolute(path);
  const r = await fetch(editorCode.has(path) ? editorRequest(key) : key, {
    cache: 'reload',
    redirect: 'error',
    credentials: 'same-origin',
  });
  if (!cacheable(r)) throw new Error('Unavailable static file ' + path);
  await checkEditor(path, r);
  await cache.put(key, r);
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const existing = await caches.has(CACHE);
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(CORE.map((path) => storeAsset(cache, path)));
      } catch (error) {
        if (!existing) await caches.delete(CACHE);
        throw error;
      }
      // Prime the small controller and toolbar together. Heavy dependencies remain lazy.
      await Promise.allSettled(
        [...OPTIONAL, 'js/tools/edit.js', 'js/editor/toolbar.js', 'js/editor/fonts.js'].map(
          (path) => storeAsset(cache, path)
        )
      );
      await self.skipWaiting();
    })()
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});
const match = async (cache, key) =>
  (await cache.match(key)) || (await cache.match(key, { ignoreSearch: true }));
async function network(req, timeout) {
  if (!timeout) return fetch(req);
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      fetch(req, { signal: controller.signal }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Error('Timeout'));
        }, timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const unavailable = (nav) =>
  new Response(
    nav
      ? '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PDF Studio offline</title><h1>PDF Studio is offline</h1><p>Reconnect and reopen the app once to save the required files.</p></html>'
      : 'This resource is not available offline.',
    {
      status: 503,
      statusText: 'Offline',
      headers: {
        'Content-Type': (nav ? 'text/html' : 'text/plain') + '; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
async function route(req, path, nav, writes) {
  const cache = await caches.open(CACHE);
  const key = path === '' ? absolute('index.html') : req;
  const asset = /^(lib|fonts|icons)\//.test(path);
  // Dynamic modules and worker scripts are pinned to this release.
  const versioned = !nav && !req.headers.has('Authorization') &&
    (editorCode.has(path) || PREVIEWS.includes(path) ||
     (known.has(path) && !CORE.includes(path) && /^(js|css)\//.test(path)));
  if (asset || versioned) {
    const hit = await match(cache, key);
    if (hit) return hit;
  }
  try {
    const editor = editorCode.has(path);
    const request = editor ? new Request(editorRequest(req.url), req) : req;
    // Network first. A slow connection should not stall an already cached tool.
    // Keep the full timeout for cold loads, navigation and version checks.
    const quick =
      !nav &&
      !req.headers.has('Authorization') &&
      (PREVIEWS.includes(path) || (known.has(path) && path.startsWith('js/')));
    const local = quick ? await match(cache, key) : null;
    let response;
    try {
      response = await network(request, asset ? 0 : local ? 160 : 5000);
    } catch (error) {
      if (local) return local;
      throw error;
    }
    if (editor && !cacheable(response)) {
      return (await match(cache, key)) || unavailable(false);
    }
    if (editor) await checkEditor(path, response);
    if (response.status >= 500) {
      const fallback = await match(cache, key);
      if (fallback) return fallback;
    }
    if (
      cacheable(response) &&
      (known.has(path) || path === '') &&
      !req.headers.has('Authorization')
    ) {
      // Keep query variants out of persistent keys. Only our static inventory may be stored.
      try {
        // Deliver the response without waiting for the disk write.
        writes.push(cache.put(absolute(path || 'index.html'), response.clone()).catch(() => {}));
      } catch {
        /* A full cache should not interrupt a live response. */
      }
    }
    return response;
  } catch {
    return (
      (await match(cache, key)) ||
      (nav && (await match(cache, absolute('index.html')))) ||
      unavailable(nav)
    );
  }
}
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('Range')) return;
  const u = new URL(req.url);
  if (u.origin !== ROOT.origin || !u.pathname.startsWith(ROOT.pathname)) return;
  const path = u.pathname.slice(ROOT.pathname.length),
    nav = req.mode === 'navigate';
  if (!nav && !known.has(path) && !/^(js|css|lib|icons|fonts)\//.test(path)) return;
  const writes = [];
  const response = route(req, path, nav, writes).catch(() => unavailable(nav));
  event.waitUntil(response.then(() => Promise.allSettled(writes)));
  event.respondWith(response);
});
// Explicit full offline preparation. Fetch in small batches to limit mobile peak RAM.
self.addEventListener('message', (event) => {
  if (
    event.data?.type !== 'prepare' ||
    !event.ports[0] ||
    !event.source?.url?.startsWith(ROOT.href)
  )
    return;
  const port = event.ports[0];
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE),
        files = [...known],
        missing = [];
      let count = 0;
      for (let i = 0; i < files.length; i += 4) {
        await Promise.all(
          files.slice(i, i + 4).map(async (path) => {
            try {
              if (!(await match(cache, absolute(path)))) await storeAsset(cache, path);
            } catch {
              missing.push(path);
            } finally {
              port.postMessage({ count: ++count, total: files.length });
            }
          })
        );
      }
      port.postMessage({ done: true, missing });
    })().catch(() => port.postMessage({ done: true, missing: ['Cache unavailable'] }))
  );
});

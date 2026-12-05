/* emu service worker — offline app shell.
 *
 * Strategy
 *   - navigations:      network-first, fall back to the cached shell (so a
 *                       reload with no connection still boots the desktop)
 *   - same-origin assets: stale-while-revalidate (hashed files never change)
 *   - everything else:  passthrough, never cached
 *
 * User data lives in IndexedDB and is none of our business here.
 */

const VERSION = 'emu-v1';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon/favicon.svg',
  '/favicon/favicon.ico',
  '/favicon/favicon-32.png',
  '/favicon/apple-touch-icon.png',
  '/favicon/pwa-192.png',
];

/* Icon sizes the shell actually paints: 16/32 for chrome, 64 for the dock and
 * desktop, 128 for hover magnification. The 256 px files stay on the network —
 * precaching them would cost 2.4 MB for one About screen. */
const ICON_SIZES = ['16', '32', '64', '128'];

/**
 * Precache the shell *and* the entry bundle. The hashed file names are only
 * known after a build, so they are read out of the served index.html instead of
 * being duplicated here — that is what makes a first-load-then-offline reload
 * work, not just a second visit.
 */
async function precacheIcons(cache) {
  // URLs come from the pack manifest, so adding an app needs no SW edit; the
  // ?v= query is the _rev field, which src/icons/registry.ts appends too.
  try {
    const pack = await (await fetch('/icons.json', { cache: 'no-store' })).json();
    const rev = pack._rev ?? '1';
    const urls = [];
    for (const [id, entry] of Object.entries(pack)) {
      if (id.startsWith('_') || !entry || !entry.light) continue;
      for (const set of ['light', 'dark']) {
        for (const size of ICON_SIZES) {
          if (entry[set]?.[size]) urls.push(`/${entry[set][size]}?v=${rev}`);
        }
      }
    }
    await cache.addAll(urls);
  } catch {
    /* icons fall back to the generated tile, and runtime caching still applies */
  }
}

async function precache() {
  const cache = await caches.open(SHELL);
  await cache.addAll(SHELL_URLS).catch(() => undefined);
  await precacheIcons(cache);
  try {
    const html = await (await fetch('/index.html', { cache: 'no-store' })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll([...new Set(assets)]);

    // The stylesheet pulls in the self-hosted fonts; without them the offline
    // desktop still boots, it just falls back to system faces.
    for (const href of assets.filter((a) => a.endsWith('.css'))) {
      try {
        const css = await (await fetch(href, { cache: 'no-store' })).text();
        const fonts = [...css.matchAll(/url\(([^)]*\.(?:woff2|woff))\)/g)]
          .map((m) => m[1].replace(/["']/g, '').replace(/^\.\//, '/'))
          .filter((u) => u.startsWith('/'));
        await cache.addAll([...new Set(fonts)]);
      } catch {
        /* fonts are cosmetic */
      }
    }
  } catch {
    /* the runtime cache still covers a second visit */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !k.startsWith(`${VERSION}-`)).map((k) => caches.delete(k)));
      await self.clients.claim();
      const all = await self.clients.matchAll({ type: 'window' });
      for (const client of all) client.postMessage({ type: 'emu:sw-updated', version: VERSION });
    })(),
  );
});

const isSameOrigin = (url) => url.origin === self.location.origin;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!isSameOrigin(url)) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/')) return;

  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(SHELL);
          cache.put('/index.html', fresh.clone());
          return fresh;
        } catch {
          const cache = await caches.open(SHELL);
          return (
            (await cache.match(req.url, { ignoreVary: true })) ||
            (await cache.match('/index.html')) ||
            Response.error()
          );
        }
      })(),
    );
    return;
  }

  const hashed = /\/assets\/.|\/icons\/|\.png$|\.svg$|\.webmanifest$/.test(url.pathname);
  if (!hashed) return;

  event.respondWith(
    (async () => {
      // Entry assets live in the shell cache (precache); runtime ones in assets.
      const [shell, assets] = await Promise.all([caches.open(SHELL), caches.open(ASSETS)]);
      // ignoreVary: vite's static server answers with Vary: Origin, and a module
      // script request carries an Origin header the precache request did not.
      const hit = (await assets.match(req, { ignoreVary: true })) || (await shell.match(req, { ignoreVary: true }));
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) assets.put(req, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || network || Response.error();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'emu:skip-waiting') self.skipWaiting();
});

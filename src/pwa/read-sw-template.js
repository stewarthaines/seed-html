// READ.html service worker — the reader offline, and its served book.
//
// This file is the SOURCE. The build (`emit-service-worker` plugin in
// vite.config.ts) stamps a version into the placeholder below, inlines the
// shared relay, and emits the result to dist/READ.sw.js. Do not edit
// dist/READ.sw.js directly.
//
// The reader registers this worker beside itself, scoped to its own path
// (read-html's docs/PWA_MANIFEST.md): at readitinabook.com, script
// /READ.sw.js, scope /READ.html. SEED.html's own worker (sw-template.js,
// scope /) controls everything else; a browser gives each page to the
// registration with the longest matching scope. The version is a hash of
// the reader and this worker's sources, not the build time, so an editor
// release that leaves the reader alone does not reinstall it.
// process/READ_OFFLINE_WORKER.md.

const CACHE_VERSION = '__SW_VERSION__';
const CACHE_PREFIX = 'read-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
// On the dev server the worker only serves books: no precache, no caching.
const DEV = CACHE_VERSION.startsWith('dev-');

// The scope is the reader page's path, and the book route sits under it
// (read-html's docs/SERVED_BOOK.md), so both follow the registration.
const SCOPE = new URL(self.registration.scope).pathname;
const READER_PAGE = SCOPE;
const BOOK_ROUTE = `${SCOPE.replace(/\/$/, '')}/__book/`;

// @include book-relay.js

// The page, and what installing it as an app needs: the manifest and the
// icons it names (public/READ.webmanifest).
const PRECACHE_URLS = [
  READER_PAGE,
  '/READ.webmanifest',
  '/icons/read-192.png',
  '/icons/read-512.png',
];

self.addEventListener('install', event => {
  if (!DEV) event.waitUntil(precache());
  self.skipWaiting();
});

// Mandatory: a failure fails the install rather than activate a worker that
// cannot open the reader offline. `reload` skips the HTTP cache.
async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(PRECACHE_URLS.map(url => new Request(url, { cache: 'reload' })));
}

// Only this worker's older caches; SEED.html's (seed-shell-*) are not ours.
// The claim also takes an open reader page from SEED.html's worker, which
// controlled it before this one existed.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// This worker sees every request from the pages it controls, whatever the
// URL: book and catalog downloads, the manifest and icons, and a book
// frame's own references. It answers only what is its own and leaves the
// rest to the network.
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const book = parseBookRoute(url.pathname, BOOK_ROUTE);
  if (book) {
    event.respondWith(
      askPageForBookFile(book.workspaceId, book.path, SCOPE).then(reply =>
        bookFileResponse(request, reply)
      )
    );
    return;
  }
  if (DEV) return;

  // The reader, for any query string (?book=, ?catalog=): network-first so
  // it is fresh when online, refreshing the cached copy, and the cached copy
  // offline.
  if (request.mode === 'navigate' && url.pathname === READER_PAGE) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request);
          if (response.ok && !response.redirected) {
            event.waitUntil(cache.put(READER_PAGE, response.clone()));
          }
          return response;
        } catch {
          return (await cache.match(READER_PAGE)) || Response.error();
        }
      })()
    );
    return;
  }

  // The manifest and icons: cache-first, so the installed app has them offline.
  if (PRECACHE_URLS.includes(url.pathname) && url.search === '') {
    event.respondWith(
      caches
        .open(CACHE_NAME)
        .then(cache => cache.match(url.pathname))
        .then(cached => cached || fetch(request))
    );
  }
});

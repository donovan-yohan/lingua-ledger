/**
 * Keeps a copy of the app on this device, so it opens without a connection. Practice itself is kept by the page.
 * The build fills in the two names below. Any change to the app changes VERSION, which makes a new copy.
 */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const SHELL = `shell-${VERSION}`;
/** Fonts for the languages in use. Their names change with their contents, so they never go stale. */
const FONTS = 'fonts';
/** A connection this slow is treated as none. */
const PATIENCE = 4000;

self.addEventListener('install', (event) => {
  const fill = async () => {
    const cache = await caches.open(SHELL);
    // All of it or none of it. The page and its script have to come from the same build.
    await cache.addAll([new Request('/', { cache: 'reload' }), ...FILES]);
    await self.skipWaiting();
  };
  event.waitUntil(fill());
});

self.addEventListener('activate', (event) => {
  const tidy = async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith('shell-') && name !== SHELL);
    await Promise.all(old.map((name) => caches.delete(name)));
    await self.clients.claim();
  };
  event.waitUntil(tidy());
});

/** The newest page when the site answers, otherwise the copy kept here. */
const page = async (request) => {
  const kept = () => caches.match('/', { cacheName: SHELL });
  const loading = fetch(request);
  loading.catch(() => undefined);
  try {
    const slow = new Promise((resolve) => { setTimeout(resolve, PATIENCE); });
    const response = await Promise.race([loading, slow]);
    if (response && response.status < 500) return response;
    return (await kept()) ?? await loading;
  } catch {
    return (await kept()) ?? Response.error();
  }
};

const file = async (event) => {
  const kept = await caches.match(event.request);
  if (kept) return kept;
  const response = await fetch(event.request);
  if (response.ok && event.request.url.endsWith('.woff2')) {
    const copy = response.clone();
    event.waitUntil(caches.open(FONTS).then((cache) => cache.put(event.request, copy)));
  }
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  // Accounts, practice, sign-in and downloads always go to the server.
  if (request.method !== 'GET' || origin !== self.location.origin || /^\/(api|auth|download|healthz)(\/|$)/.test(pathname)) return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (pathname.startsWith('/assets/')) event.respondWith(file(event));
});

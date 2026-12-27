const CACHE_NAME = 'jeonsunote-v1';

// 오프라인 대비 정적 아이콘/매니페스트만 캐시 (HTML/JS/CSS는 브라우저가 직접 처리)
const urlsToCache = [
  '/manifest.json',
  '/site.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/favicon.png',
  '/favicon-96x96.png',
  '/apple-touch-icon.png',
  '/logo-jeonsunote.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(urlsToCache);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // 미리 캐시한 정적 파일만 오프라인 대비로 처리한다.
  // HTML/JS/CSS와 API 요청에 개입하면 실패 시 빈 응답이 되어 빈 화면의 원인이 된다.
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !urlsToCache.includes(url.pathname)) return;

  event.respondWith(
    fetch(event.request).catch(async () =>
      (await caches.match(event.request)) || Response.error()
    )
  );
});

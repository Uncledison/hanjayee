// 전수노트 서비스 워커 — 배포 뒤 구버전 화면이 PWA 에 남지 않게 하는 캐시 갱신 규칙
//
//   ① 페이지 이동(HTML, request.mode === 'navigate')은 **네트워크 우선(no-store)**.
//        온라인이면 늘 서버의 새 index.html 을 받는다 → 새 배포의 새 JS/CSS 번들(해시 파일명)을 바로 쓴다.
//        받은 HTML 은 오프라인 대비로만 캐시에 덮어 둔다(오래된 HTML 을 먼저 보여 주지 않는다).
//   ② 아이콘·매니페스트 같은 작은 정적 파일만 미리 캐시한다. JS/CSS·API 요청에는 개입하지 않는다.
//   ③ install 에서 self.skipWaiting() — 새 워커가 기다리지 않고 바로 활성화된다.
//      activate 에서 예전 캐시(jeonsunote-v1 등)를 모두 지우고 self.clients.claim() 으로 페이지를 넘겨받는다.

const CACHE_VERSION = 'v2';
const CACHE_NAME = `jeonsunote-${CACHE_VERSION}`;

// 오프라인 대비로 미리 받아 두는 정적 파일 (HTML 은 아래 OFFLINE_HTML_KEY 하나만)
const STATIC_ASSETS = [
  '/manifest.json',
  '/site.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/favicon.png',
  '/favicon-96x96.png',
  '/apple-touch-icon.png',
  '/logo-jeonsunote.png',
];

// 오프라인일 때 돌려줄 HTML 사본의 캐시 키 (온라인 내비게이션마다 새 HTML 로 덮어쓴다)
const OFFLINE_HTML_KEY = '/index.html';

const isHtmlNavigation = (request) => request.mode === 'navigate';

self.addEventListener('install', (event) => {
  // 새 워커가 기다리지 않고 바로 활성화된다 — 배포 직후에도 예전 버전이 남지 않게
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        [...STATIC_ASSETS, OFFLINE_HTML_KEY].map((url) =>
          // 한 파일이 404 여도 설치 전체가 실패하지 않게 하나씩 받는다
          cache.add(url).catch(() => undefined)
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            // 현재 버전 캐시만 남기고 예전 캐시(jeonsunote-v1 · lecture-scheduler-* 등)는 전부 삭제
            if (cacheName !== CACHE_NAME) return caches.delete(cacheName);
            return undefined;
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// 새 워커로 바로 바꾸라고 페이지가 보내는 신호 (필요할 때만)
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data === 'SKIP_WAITING' || (data && data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

// HTML 내비게이션 — 네트워크 우선. 실패(오프라인)할 때만 캐시 사본을 보여 준다.
async function handleNavigation(request) {
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response && response.ok && response.type !== 'opaque') {
      const copy = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(OFFLINE_HTML_KEY, copy))
        .catch(() => undefined);
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(OFFLINE_HTML_KEY);
    if (cached) return cached;
    return new Response(
      '<!doctype html><html lang="ko"><meta charset="utf-8"><title>전수노트</title>' +
        '<p style="padding:40vh 16px 0;text-align:center;color:#5b7375;font-family:sans-serif">' +
        '인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 열어 주세요.</p></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

// 미리 캐시한 정적 파일(아이콘·매니페스트) — 네트워크 우선, 실패하면 캐시
async function handleStatic(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const copy = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(request, copy))
        .catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    return cached || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // ① 페이지 이동(HTML)은 항상 네트워크 우선 — 배포 직후 예전 화면 고착 방지
  if (isHtmlNavigation(request)) {
    event.respondWith(handleNavigation(request));
    return;
  }

  // ② 미리 캐시한 정적 파일만 처리한다. JS/CSS(해시 파일명)와 API 요청은 브라우저에 맡긴다.
  if (!STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith(handleStatic(request));
});

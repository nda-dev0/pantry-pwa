/* =====================================================================
   sw.js — Service Worker: Cache-First للملفات الأساسية + تخزين اختياري لخطوط Google
   عند تعديل أي ملف: غيّر رقم VERSION ليُحدَّث الكاش عند المستخدمين.
   ===================================================================== */
const VERSION = 'pantry-v1';
const CORE_CACHE = VERSION + '-core';
const FONT_CACHE = VERSION + '-fonts';

const CORE_FILES = [
  './',
  './index.html',
  './style.css',
  './storage.js',
  './expiry.js',
  './voice.js',
  './recipes.js',
  './sync.js',
  './app.js',
  './manifest.json'
];

// الخطوط لا تدخل في addAll أبداً: فشل تحميلها (أوفلاين) يجب ألا يُفشل التثبيت
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then(cache => cache.addAll(CORE_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k.indexOf('pantry-') === 0 && k !== CORE_CACHE && k !== FONT_CACHE)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // خطوط Google: Cache-First اختياري (يُخزَّن عند أول تحميل ناجح)
  if (FONT_HOSTS.indexOf(url.hostname) >= 0) {
    event.respondWith(
      caches.open(FONT_CACHE).then(cache =>
        cache.match(req).then(hit => hit || fetch(req).then(res => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        }).catch(() => hit || Response.error()))
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // الملفات المحلية: Cache-First
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CORE_CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => {
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./');
    })
  );
});

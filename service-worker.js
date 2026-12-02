/* SANN Toolbox - service worker (mode offline)
   Naikkan CACHE_VERSION setiap kali ganti daftar file/strategi di sini. */
const CACHE_VERSION = 'b11-20261202';
const CACHE = 'sann-toolbox-' + CACHE_VERSION;

/* File inti yang disimpan saat pertama kali online. Yang gagal diambil dilewati. */
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './favicon.ico',
  './favicon-48.png',
  './favicon-96.png',
  './favicon-192.png',
  './apple-touch-icon.png'
];

/* Host luar yang aman disimpan (skrip, font). Firestore/Auth/proxy TIDAK disimpan. */
const CDN_HOSTS = [
  'cdnjs.cloudflare.com',
  'www.gstatic.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(PRECACHE.map(u => cache.add(new Request(u, { cache: 'reload' }))));
    /* skrip & font luar yang dipakai index.html saat boot */
    const ext = [
      'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/jsqr/1.4.0/jsQR.js',
      'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js',
      'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js',
      'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage-compat.js'
    ];
    await Promise.allSettled(ext.map(async u => {
      const res = await fetch(u, { mode: 'no-cors' });
      await cache.put(u, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('sann-toolbox-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(r => { clearTimeout(t); resolve(r); }, e => { clearTimeout(t); reject(e); });
  });
}

async function putIfOk(req, res) {
  /* 200 biasa atau opaque (skrip/font lintas-origin). 206 (Range audio) tidak bisa disimpan. */
  if (res && (res.status === 200 || res.type === 'opaque')) {
    const cache = await caches.open(CACHE);
    await cache.put(req, res.clone());
  }
}

/* Halaman: coba jaringan dulu (supaya update cepat masuk), jatuh ke cache kalau offline/lemot */
async function handleNavigation(req) {
  try {
    const res = await fetchWithTimeout(req, 4000);
    putIfOk(new Request('./index.html'), res.clone()).catch(() => {});
    return res;
  } catch (e) {
    const cache = await caches.open(CACHE);
    return (await cache.match(req, { ignoreSearch: true }))
        || (await cache.match('./index.html'))
        || (await cache.match('./'))
        || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
}

/* File lain: tampilkan cache dulu, perbarui di belakang layar */
async function handleStatic(req, sameOrigin) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req, { ignoreSearch: sameOrigin });
  const network = fetch(req).then(res => { putIfOk(req, res).catch(() => {}); return res; }).catch(() => null);
  if (cached) { network.catch(() => {}); return cached; }
  const res = await network;
  return res || new Response('', { status: 504 });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return; /* audio/video: biarkan lewat jaringan */
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (req.mode === 'navigate' && sameOrigin) {
    event.respondWith(handleNavigation(req));
    return;
  }
  if (sameOrigin) {
    event.respondWith(handleStatic(req, true));
    return;
  }
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(handleStatic(req, false));
  }
  /* host lain (Firebase API, proxy Vercel, dll): tidak disentuh */
});

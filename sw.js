const CACHE_NAME = 'ayshan-english-v17';
const SHELL = [
  './',
  './index.html',
  './theme.css',
  './ui-shell.js',
  './dashboard.js',
  './series.html',
  './lesson.html',
  './lesson-page.js',
  './dictation-engine.js',
  './cloud-sync.js',
  './practice.html',
  './practice-page.js',
  './progress.html',
  './progress-page.js',
  './lessons.js',
  './manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const currentCache = await caches.open(CACHE_NAME);
    // Preserve audio the learner already saved with an older version of the site.
    for (const key of keys.filter(name => name.startsWith('ayshan-english-') && name !== CACHE_NAME)) {
      const oldCache = await caches.open(key);
      const requests = await oldCache.keys();
      for (const request of requests) {
        if (!/\\.mp3$/i.test(new URL(request.url).pathname)) continue;
        if (await currentCache.match(request)) continue;
        const response = await oldCache.match(request);
        if (response) await currentCache.put(request, response);
      }
    }
    await Promise.all(
      keys.filter(key => key.startsWith('ayshan-english-') && key !== CACHE_NAME)
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

const audioJobs = new Map();

async function downloadAndCacheAudio(url) {
  const key = url.href;
  if (audioJobs.has(key)) return audioJobs.get(key);

  const job = (async () => {
    const request = new Request(url.href, {
      method: 'GET',
      mode: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store'
    });
    const response = await fetch(request);
    if (!response.ok || response.status !== 200) {
      throw new Error('تعذر تنزيل ملف الصوت كاملاً (HTTP ' + response.status + ').');
    }
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response.clone());
    return true;
  })();

  audioJobs.set(key, job);
  try {
    return await job;
  } finally {
    audioJobs.delete(key);
  }
}

async function responseFromCachedAudio(cached, rangeHeader) {
  if (!rangeHeader) return cached;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return new Response(null, {status:416, headers:{'Accept-Ranges':'bytes'}});

  const blob = await cached.blob();
  const total = blob.size;
  let start, end;
  if (match[1] === '') {
    const suffixLength = Number(match[2]);
    if (!suffixLength) return new Response(null, {status:416});
    start = Math.max(0, total - suffixLength);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
  }
  if (start >= total || end < start) {
    return new Response(null, {
      status:416,
      headers:{'Content-Range':'bytes */' + total, 'Accept-Ranges':'bytes'}
    });
  }

  const part = blob.slice(start, end + 1, cached.headers.get('Content-Type') || 'audio/mpeg');
  const headers = new Headers();
  headers.set('Content-Type', cached.headers.get('Content-Type') || 'audio/mpeg');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
  headers.set('Content-Length', String(part.size));
  return new Response(part, {status:206, statusText:'Partial Content', headers:headers});
}

self.addEventListener('message', event => {
  if (!event.data || event.data.type !== 'CACHE_AUDIO') return;
  const port = event.ports && event.ports[0];
  event.waitUntil((async () => {
    try {
      const url = new URL(event.data.url, self.location.href);
      if (url.origin !== self.location.origin || !/\.mp3$/i.test(url.pathname)) {
        throw new Error('رابط ملف الصوت غير صالح أو ليس من نطاق الموقع.');
      }
      await downloadAndCacheAudio(url);
      if (port) port.postMessage({ok:true});
    } catch (error) {
      if (port) port.postMessage({ok:false, error:error.message || 'فشل حفظ الملف.'});
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin && /\.mp3$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url.href);
      if (cached) {
        return responseFromCachedAudio(cached, request.headers.get('Range'));
      }
      try {
        // Return the network response as soon as its headers arrive. Do not await
        // a full Cache.put here: doing so would block progressive audio playback.
        return await fetch(request);
      } catch (_) {
        return new Response('هذا الصوت غير متاح دون اتصال. احفظ الصوت كاملاً أثناء الاتصال أولاً.', {
          status:503,
          headers:{'Content-Type':'text/plain; charset=utf-8'}
        });
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone())));
        }
        return response;
      }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(request, {ignoreSearch:true})) ||
          (await cache.match('./lesson.html')) ||
          (await cache.match('./practice.html')) ||
          (await cache.match('./index.html'));
      })
    );
    return;
  }

  if (/\.(?:js|webmanifest)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return (await cache.match(request)) || Response.error();
      }
    })());
  }
});
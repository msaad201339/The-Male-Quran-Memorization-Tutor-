const PRECACHE_NAME = 'muhaffiz-precache-v2';
const RUNTIME_NAME = 'muhaffiz-runtime-v3';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/favicon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/data/quran-uthmani.json',
  '/data/manifest.json',
  '/data/khareetat-alrabt.json',
];

const TANZIL_BISMILLAH_RE = /^بّ?ِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s+/;

let cachedQuranMemory = null;

function normalizeArabicSw(text) {
  if (!text) return '';
  return String(text)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, 'ا')
    .replace(/\u0649/g, 'ي')
    .replace(/\u0629/g, 'ه')
    .replace(/\u0624/g, 'و')
    .replace(/\u0626/g, 'ي')
    .replace(/\u0621/g, '')
    .replace(/[^\u0621-\u064A0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getCachedQuranData() {
  if (cachedQuranMemory) return cachedQuranMemory;
  const cache = await caches.open(PRECACHE_NAME);
  let resp = await cache.match('/data/quran-uthmani.json');
  if (!resp) {
    resp = await caches.match(new Request('/data/quran-uthmani.json'));
  }
  if (!resp) return null;
  const raw = await resp.json();
  const surahMap = new Map();
  const ayahsBySurah = new Map();
  const ayahsByPage = new Map();
  const allAyahs = [];

  for (const s of raw.surahs || []) {
    surahMap.set(s.number, s);
  }

  (raw.ayahs || []).forEach((a, idx) => {
    let list = ayahsBySurah.get(a.surah);
    if (!list) {
      list = [];
      ayahsBySurah.set(a.surah, list);
    }
    list.push(a);

    let pageList = ayahsByPage.get(a.page);
    if (!pageList) {
      pageList = [];
      ayahsByPage.set(a.page, pageList);
    }
    pageList.push(a);

    const surahName = surahMap.get(a.surah)?.name || `سورة ${a.surah}`;
    const displayText =
      a.surah !== 1 && a.surah !== 9 && a.ayah === 1
        ? String(a.text || '').replace(TANZIL_BISMILLAH_RE, '').trim()
        : String(a.text || '').trim();

    allAyahs.push({
      surah: a.surah,
      ayah: a.ayah,
      text: a.text,
      displayText,
      page: a.page,
      juz: a.juz,
      hizb: a.hizb,
      ruku: a.ruku,
      globalNumber: idx + 1,
      surahName,
      normalizedText: normalizeArabicSw(displayText),
    });
  });

  cachedQuranMemory = {
    surahs: raw.surahs || [],
    surahMap,
    ayahsBySurah,
    ayahsByPage,
    allAyahs,
  };
  return cachedQuranMemory;
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Served-By': 'sw-offline-quran',
    },
  });
}

async function handleOfflineQuranApi(url) {
  const path = url.pathname;
  const store = await getCachedQuranData();
  if (!store) return null;

  if (path === '/api/quran/surahs') {
    const surahs = store.surahs.map((s) => {
      const first = store.ayahsBySurah.get(s.number)?.[0];
      return {
        number: s.number,
        name: s.name,
        englishName: s.englishName,
        revelationType: s.revelationType,
        numberOfAyahs: s.numberOfAyahs,
        juz: first?.juz ?? s.juz,
        startPage: first?.page ?? s.startPage,
      };
    });
    return jsonResponse({ surahs });
  }

  const surahMatch = path.match(/^\/api\/quran\/surah\/(\d+)$/);
  if (surahMatch) {
    const num = Number(surahMatch[1]);
    const meta = store.surahMap.get(num);
    const localAyahs = store.ayahsBySurah.get(num);
    if (!meta || !localAyahs || localAyahs.length === 0) {
      return jsonResponse({ error: 'السورة غير متوفرة في النسخة المحلية.' }, 404);
    }
    const ayahs = localAyahs.map((a, idx) => ({
      numberInSurah: a.ayah,
      text: (num !== 1 && num !== 9 && idx === 0
        ? String(a.text || '').replace(TANZIL_BISMILLAH_RE, '')
        : String(a.text || '')
      ).trim(),
      tafsir: '',
      page: a.page,
      juz: a.juz,
      hizb: a.hizb,
      ruku: a.ruku,
    }));
    return jsonResponse({
      surah: {
        number: meta.number,
        name: meta.name,
        englishName: meta.englishName,
        revelationType: meta.revelationType,
        numberOfAyahs: meta.numberOfAyahs,
        juz: localAyahs[0].juz,
        startPage: localAyahs[0].page,
        bismillahBefore: num !== 1 && num !== 9,
        ayahs,
      },
    });
  }

  const pageMatch = path.match(/^\/api\/quran\/page\/(\d+)$/);
  if (pageMatch) {
    const pageNum = Number(pageMatch[1]);
    const rawPage = store.ayahsByPage.get(pageNum);
    if (!rawPage || rawPage.length === 0) {
      return jsonResponse({ error: 'الصفحة غير متوفرة محلياً.' }, 404);
    }
    const surahNamesSet = new Set();
    const ayahs = rawPage.map((a) => {
      const meta = store.surahMap.get(a.surah);
      const sName = meta?.name || `سورة ${a.surah}`;
      surahNamesSet.add(sName);
      const isSurahStart = a.ayah === 1;
      const bismillahBefore = isSurahStart && a.surah !== 1 && a.surah !== 9;
      const text = (bismillahBefore
        ? String(a.text || '').replace(TANZIL_BISMILLAH_RE, '')
        : String(a.text || '')
      ).trim();
      return {
        globalNumber: 0,
        numberInSurah: a.ayah,
        surahNumber: a.surah,
        surahName: sName,
        revelationType: meta?.revelationType || 'مكية',
        numberOfAyahs: meta?.numberOfAyahs || 0,
        juz: a.juz,
        hizbQuarter: Math.max(1, Math.min(240, (a.hizb || 1) * 4 - 3)),
        page: pageNum,
        text,
        tafsir: '',
        isSurahStart,
        bismillahBefore,
        sajda: false,
      };
    });
    const surahNames = Array.from(surahNamesSet).filter(Boolean);
    return jsonResponse({
      page: {
        pageNumber: pageNum,
        juz: ayahs[0]?.juz || 1,
        hizbQuarter: ayahs[0]?.hizbQuarter || 1,
        primarySurahName: surahNames[0] || '',
        surahNames,
        ayahs,
      },
    });
  }

  if (path === '/api/quran/search') {
    const rawQuery = (url.searchParams.get('q') || '').trim();
    const cleaned = normalizeArabicSw(rawQuery);
    if (!cleaned || cleaned.length < 2) {
      return jsonResponse({ error: 'يرجى إدخال حرفين على الأقل للبحث في القرآن الكريم.' }, 400);
    }
    const matched = [];
    for (const a of store.allAyahs) {
      if (a.normalizedText.includes(cleaned)) {
        matched.push(a);
      }
    }
    return jsonResponse({
      query: rawQuery,
      totalCount: matched.length,
      matches: matched.slice(0, 30).map((a) => ({
        globalNumber: a.globalNumber,
        surahNumber: a.surah,
        surahName: a.surahName,
        numberInSurah: a.ayah,
        page: a.page,
        juz: a.juz,
        uthmaniText: a.text,
        simpleText: a.normalizedText,
      })),
    });
  }

  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== PRECACHE_NAME && k !== RUNTIME_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Skip Vite dev internal endpoints & HMR requests
  if (
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/__vite') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.includes('hot-update')
  ) {
    return;
  }

  // 1. Precached verified local Quran JSON, manifest & Khareetat Alrabt dataset: Cache-First
  if (
    url.pathname === '/data/quran-uthmani.json' ||
    url.pathname === '/data/manifest.json' ||
    url.pathname === '/data/khareetat-alrabt.json'
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(PRECACHE_NAME).then((c) => c.put(req, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  // 2. Local Quran API endpoints: Network-First with offline fallback to precached quran-uthmani.json
  if (
    url.pathname === '/api/quran/surahs' ||
    url.pathname === '/api/quran/search' ||
    /^\/api\/quran\/(surah|page)\/\d+$/.test(url.pathname)
  ) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(RUNTIME_NAME).then((c) => c.put(req, clone));
          }
          return resp;
        })
        .catch(async () => {
          const cachedResp = await caches.match(req);
          if (cachedResp) return cachedResp;
          const offlineBuilt = await handleOfflineQuranApi(url);
          if (offlineBuilt) return offlineBuilt;
          return jsonResponse({ error: 'غير متصل بالإنترنت', offline: true }, 503);
        })
    );
    return;
  }

  // 3. QCF fonts & page layouts: Cache-First for fonts, Network-First+cache for pages
  if (url.pathname.startsWith('/api/quran/qcf/font/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((resp) => {
            if (resp.ok) {
              const clone = resp.clone();
              caches.open(RUNTIME_NAME).then((c) => c.put(req, clone));
            }
            return resp;
          })
          .catch(() => new Response('', { status: 503 }));
      })
    );
    return;
  }

  if (url.pathname.startsWith('/api/quran/qcf/page/')) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(RUNTIME_NAME).then((c) => c.put(req, clone));
          }
          return resp;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          return jsonResponse({ error: 'غير متصل بالإنترنت', offline: true }, 503);
        })
    );
    return;
  }

  // 4. Other API routes: Network only with clean offline JSON error
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).catch(() =>
        jsonResponse({ error: 'أنت غير متصل بالإنترنت حالياً.', offline: true }, 503)
      )
    );
    return;
  }

  // 5. HTML navigations: Network-First with cached app shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(PRECACHE_NAME).then((c) => c.put('/index.html', clone));
          }
          return resp;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return cached || new Response('غير متصل بالإنترنت', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        })
    );
    return;
  }

  // 6. Static app assets (JS/CSS/icons/images): Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(RUNTIME_NAME).then((c) => c.put(req, clone));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

// ---------------------------------------------------------------------------
// Gentle Reading & Dhikr Device Notifications (when app is closed / background)
// ---------------------------------------------------------------------------
const SW_VIRTUE_REMINDERS = [
  {
    title: 'تذكير بقراءة القرآن وفضله',
    body: 'اقرؤوا القرآن فإنه يأتي يوم القيامة شفيعاً لأصحابه — خصّص دقائق لوردك اليوم.',
  },
  {
    title: 'من قرأ حرفاً من كتاب الله',
    body: 'فله به حسنة والحسنة بعشر أمثالها — افتح المصحف وتلُ ولو صفحة يسيرة.',
  },
  {
    title: 'خيركم من تعلّم القرآن وعلّمه',
    body: 'مضى وقت منذ آخر قراءة، جدّد صلتك بكتاب الله واطمئن بذكره.',
  },
];

let pendingBgTimer = null;

function buildNotificationOptions(body, tag, renotify) {
  return {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    dir: 'rtl',
    lang: 'ar',
    silent: false,
    renotify,
    vibrate: [80, 40, 80],
    timestamp: Date.now(),
    data: { url: '/' },
  };
}

async function notifyClientsToPlaySound() {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (client.visibilityState === 'visible') {
        client.postMessage({ type: 'RATTIL_NOTIFICATION_SOUND' });
      }
    }
  } catch {
    // ignore postMessage errors
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'rattil-daily-reminder') {
    const pick = SW_VIRTUE_REMINDERS[Math.floor(Date.now() / 86400000) % SW_VIRTUE_REMINDERS.length];
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(
          pick.title,
          buildNotificationOptions(pick.body, 'rattil-daily-quran-reminder', false)
        ),
        notifyClientsToPlaySound(),
      ])
    );
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || !data.type) return;

  if (data.type === 'CANCEL_BG_NOTIFICATION') {
    if (pendingBgTimer) {
      clearTimeout(pendingBgTimer);
      pendingBgTimer = null;
    }
    return;
  }

  if (data.type === 'SCHEDULE_BG_NOTIFICATION') {
    if (pendingBgTimer) {
      clearTimeout(pendingBgTimer);
      pendingBgTimer = null;
    }
    const delayMs = Math.max(10000, Math.min(24 * 60 * 60 * 1000, Number(data.delayMs) || 120000));
    const title = typeof data.title === 'string' ? data.title : 'تذكير بقراءة القرآن';
    const body = typeof data.body === 'string' ? data.body : '';
    const tag = typeof data.tag === 'string' ? data.tag : 'rattil-bg-reminder';
    pendingBgTimer = setTimeout(() => {
      pendingBgTimer = null;
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        const anyFocused = clients.some((c) => c.visibilityState === 'visible' && c.focused);
        if (anyFocused) return;
        return self.registration.showNotification(
          title,
          buildNotificationOptions(body, tag, true)
        );
      });
    }, delayMs);
    return;
  }

  if (data.type === 'SHOW_DEVICE_NOTIFICATION') {
    const title = typeof data.title === 'string' ? data.title : 'تذكير بقراءة القرآن';
    const body = typeof data.body === 'string' ? data.body : '';
    const tag = typeof data.tag === 'string' ? data.tag : 'rattil-reminder';
    event.waitUntil(
      Promise.all([
        self.registration.showNotification(
          title,
          buildNotificationOptions(body, tag, true)
        ),
        notifyClientsToPlaySound(),
      ])
    );
  }
});

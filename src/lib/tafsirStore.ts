export type TafsirSlug =
  | 'ar-tafsir-al-tabari'
  | 'ar-tafseer-al-qurtubi'
  | 'ar-tafsir-muyassar'
  | 'ar-tafseer-al-saddi';

export const TAFSIR_MISSING_TEXT = 'لا يتوفر نص لهذه الآية في هذا المصدر';

export interface TafsirCatalogItem {
  slug: TafsirSlug;
  resourceId: number;
  name: string;
  translatedName: string;
  shortLabel: string;
  bookTitle: string;
  author: string;
  sourceName: string;
  sourceUrl: string;
  estimatedFullSizeMb: number;
  avgBytesPerAyah: number;
  isLarge: boolean;
}

export interface TafsirAyahPayload {
  slug: TafsirSlug;
  resourceId?: number;
  bookName: string;
  author: string;
  source: string;
  sourceUrl?: string;
  surah: number;
  ayah: number;
  text: string;
  available: boolean;
  fromOfflineStore?: boolean;
}

export interface DownloadedSurahMeta {
  key: string; // `${slug}:${surah}`
  slug: TafsirSlug;
  surah: number;
  bookName: string;
  author: string;
  source: string;
  expectedAyahs: number;
  availableCount: number;
  missingAyahs: number[];
  byteSize: number;
  downloadedAt: number;
}

export interface TafsirDownloadSummary {
  slug: TafsirSlug;
  downloadedSurahsCount: number;
  totalSurahs: number;
  availableAyahsCount: number;
  expectedAyahsInDownloaded: number;
  missingAyahsCount: number;
  totalBytes: number;
  isFullQuranComplete: boolean;
  downloadedSurahs: DownloadedSurahMeta[];
  lastDownloadedAt: number | null;
}

export interface TafsirDownloadProgress {
  slug: TafsirSlug;
  mode: 'surah' | 'full';
  targetSurahs: number[];
  completedSurahs: number;
  totalSurahs: number;
  currentSurah: number;
  availableAyahs: number;
  expectedAyahs: number;
  missingAyahsCount: number;
  totalBytes: number;
  status: 'downloading' | 'paused' | 'completed' | 'error';
  errorMessage?: string;
}

interface StoredTafsirAyahRecord {
  key: string; // `${slug}:${surah}:${ayah}`
  slug: TafsirSlug;
  surah: number;
  ayah: number;
  text: string;
  available: boolean;
  bookName: string;
  author: string;
  source: string;
}

const DB_NAME = 'rattil_tafsir_offline_v1';
const DB_VERSION = 1;
const STORE_AYAHS = 'tafsirs';
const STORE_META = 'surahMeta';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryAyahCache = new Map<string, TafsirAyahPayload>();
let catalogCache: TafsirCatalogItem[] | null = null;

function openTafsirDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_AYAHS)) {
          const ayahStore = db.createObjectStore(STORE_AYAHS, { keyPath: 'key' });
          ayahStore.createIndex('by_slug', 'slug', { unique: false });
          ayahStore.createIndex('by_slug_surah', ['slug', 'surah'], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          const metaStore = db.createObjectStore(STORE_META, { keyPath: 'key' });
          metaStore.createIndex('by_slug', 'slug', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function fetchTafsirCatalog(): Promise<TafsirCatalogItem[]> {
  if (catalogCache && catalogCache.length > 0) return catalogCache;
  const resp = await fetch('/api/tafsirs/catalog');
  const json = (await resp.json()) as { tafsirs?: TafsirCatalogItem[]; error?: string };
  if (!resp.ok || !Array.isArray(json.tafsirs)) {
    throw new Error(json.error || 'تعذر تحميل قائمة التفاسير المعتمدة.');
  }
  catalogCache = json.tafsirs;
  return json.tafsirs;
}

export function getCachedTafsirCatalogSync(): TafsirCatalogItem[] | null {
  return catalogCache;
}

export async function getOfflineTafsirAyah(
  slug: TafsirSlug,
  surah: number,
  ayah: number
): Promise<TafsirAyahPayload | null> {
  const key = `${slug}:${surah}:${ayah}`;
  const memHit = memoryAyahCache.get(key);
  if (memHit?.fromOfflineStore) return memHit;

  const db = await openTafsirDb();
  if (!db) return null;

  return new Promise<TafsirAyahPayload | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_AYAHS, 'readonly');
      const req = tx.objectStore(STORE_AYAHS).get(key);
      req.onsuccess = () => {
        const rec = req.result as StoredTafsirAyahRecord | undefined;
        if (!rec) {
          resolve(null);
          return;
        }
        const payload: TafsirAyahPayload = {
          slug: rec.slug,
          bookName: rec.bookName,
          author: rec.author,
          source: rec.source,
          surah: rec.surah,
          ayah: rec.ayah,
          text: rec.text,
          available: rec.available,
          fromOfflineStore: true,
        };
        memoryAyahCache.set(key, payload);
        resolve(payload);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadTafsirAyah(
  slug: TafsirSlug,
  surah: number,
  ayah: number
): Promise<TafsirAyahPayload> {
  // 1. Always prefer offline IndexedDB first (zero network call when downloaded)
  const offline = await getOfflineTafsirAyah(slug, surah, ayah);
  if (offline) return offline;

  // 2. Check session memory cache
  const key = `${slug}:${surah}:${ayah}`;
  const mem = memoryAyahCache.get(key);
  if (mem) return mem;

  // 3. Respect offline browser state with a clear message
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('أنت غير متصل بالإنترنت، وهذه السورة غير محمّلة محلياً في قسم التحميلات.');
  }

  // 4. Fetch through server proxy (never directly from browser to Quran.com)
  const resp = await fetch(`/api/tafsirs/${encodeURIComponent(slug)}/ayah/${surah}/${ayah}`);
  const data = (await resp.json()) as Partial<TafsirAyahPayload> & { error?: string };
  if (!resp.ok || !data.slug) {
    throw new Error(data.error || 'تعذر جلب التفسير حالياً. يرجى المحاولة لاحقاً.');
  }

  const payload: TafsirAyahPayload = {
    slug: data.slug,
    resourceId: data.resourceId,
    bookName: data.bookName || '',
    author: data.author || '',
    source: data.source || 'Quran.com API v4',
    sourceUrl: data.sourceUrl,
    surah,
    ayah,
    text: typeof data.text === 'string' ? data.text : '',
    available: Boolean(data.available && data.text && data.text.trim()),
    fromOfflineStore: false,
  };
  memoryAyahCache.set(key, payload);
  return payload;
}

export async function saveDownloadedSurahToDb(payload: {
  slug: TafsirSlug;
  surah: number;
  bookName: string;
  author: string;
  source: string;
  expectedAyahs: number;
  missingAyahs: number[];
  byteSize: number;
  ayahs: { ayah: number; text: string }[];
}): Promise<DownloadedSurahMeta> {
  const db = await openTafsirDb();
  const missingSet = new Set(payload.missingAyahs);
  const ayahMap = new Map<number, string>();
  for (const a of payload.ayahs) {
    ayahMap.set(a.ayah, a.text);
  }

  const records: StoredTafsirAyahRecord[] = [];
  for (let ayahNum = 1; ayahNum <= payload.expectedAyahs; ayahNum++) {
    const text = ayahMap.get(ayahNum) || '';
    const available = !missingSet.has(ayahNum) && text.trim().length > 0;
    const rec: StoredTafsirAyahRecord = {
      key: `${payload.slug}:${payload.surah}:${ayahNum}`,
      slug: payload.slug,
      surah: payload.surah,
      ayah: ayahNum,
      text: available ? text : '',
      available,
      bookName: payload.bookName,
      author: payload.author,
      source: payload.source,
    };
    records.push(rec);
    memoryAyahCache.set(rec.key, {
      slug: rec.slug,
      bookName: rec.bookName,
      author: rec.author,
      source: rec.source,
      surah: rec.surah,
      ayah: rec.ayah,
      text: rec.text,
      available: rec.available,
      fromOfflineStore: true,
    });
  }

  const meta: DownloadedSurahMeta = {
    key: `${payload.slug}:${payload.surah}`,
    slug: payload.slug,
    surah: payload.surah,
    bookName: payload.bookName,
    author: payload.author,
    source: payload.source,
    expectedAyahs: payload.expectedAyahs,
    availableCount: payload.expectedAyahs - payload.missingAyahs.length,
    missingAyahs: payload.missingAyahs,
    byteSize: payload.byteSize,
    downloadedAt: Date.now(),
  };

  if (!db) return meta;

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_AYAHS, STORE_META], 'readwrite');
      const ayahStore = tx.objectStore(STORE_AYAHS);
      for (const r of records) {
        ayahStore.put(r);
      }
      tx.objectStore(STORE_META).put(meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('فشل الحفظ في IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });

  return meta;
}

export async function getAllDownloadedSurahMeta(slug?: TafsirSlug): Promise<DownloadedSurahMeta[]> {
  const db = await openTafsirDb();
  if (!db) return [];

  return new Promise<DownloadedSurahMeta[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const store = tx.objectStore(STORE_META);
      const req = slug ? store.index('by_slug').getAll(slug) : store.getAll();
      req.onsuccess = () => {
        const list = (req.result as DownloadedSurahMeta[]) || [];
        list.sort((a, b) => a.surah - b.surah);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getTafsirDownloadSummary(slug: TafsirSlug): Promise<TafsirDownloadSummary> {
  const downloadedSurahs = await getAllDownloadedSurahMeta(slug);
  let availableAyahsCount = 0;
  let expectedAyahsInDownloaded = 0;
  let missingAyahsCount = 0;
  let totalBytes = 0;
  let lastDownloadedAt: number | null = null;

  for (const m of downloadedSurahs) {
    availableAyahsCount += m.availableCount;
    expectedAyahsInDownloaded += m.expectedAyahs;
    missingAyahsCount += m.missingAyahs.length;
    totalBytes += m.byteSize;
    if (!lastDownloadedAt || m.downloadedAt > lastDownloadedAt) {
      lastDownloadedAt = m.downloadedAt;
    }
  }

  return {
    slug,
    downloadedSurahsCount: downloadedSurahs.length,
    totalSurahs: 114,
    availableAyahsCount,
    expectedAyahsInDownloaded,
    missingAyahsCount,
    totalBytes,
    isFullQuranComplete: downloadedSurahs.length === 114,
    downloadedSurahs,
    lastDownloadedAt,
  };
}

export async function deleteDownloadedTafsir(slug: TafsirSlug, surah?: number): Promise<void> {
  const prefix = surah ? `${slug}:${surah}:` : `${slug}:`;
  for (const key of Array.from(memoryAyahCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryAyahCache.delete(key);
    }
  }

  const db = await openTafsirDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_AYAHS, STORE_META], 'readwrite');
      const ayahStore = tx.objectStore(STORE_AYAHS);
      const metaStore = tx.objectStore(STORE_META);

      if (surah !== undefined) {
        metaStore.delete(`${slug}:${surah}`);
        const req = ayahStore.index('by_slug_surah').openCursor(IDBKeyRange.only([slug, surah]));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      } else {
        const metaReq = metaStore.index('by_slug').openCursor(IDBKeyRange.only(slug));
        metaReq.onsuccess = () => {
          const cursor = metaReq.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
        const ayahReq = ayahStore.index('by_slug').openCursor(IDBKeyRange.only(slug));
        ayahReq.onsuccess = () => {
          const cursor = ayahReq.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function formatBytesArabic(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 ك.ب';
  if (bytes < 1024) return `${bytes} بايت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} ك.ب`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} م.ب`;
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

export interface RunDownloadOptions {
  slug: TafsirSlug;
  mode: 'surah' | 'full';
  targetSurahs: number[];
  signal: AbortSignal;
  isPaused: () => boolean;
  onProgress: (progress: TafsirDownloadProgress) => void;
}

/**
 * Downloads one or more surahs via the rate-limited server proxy,
 * persists each surah in IndexedDB, supports pause/resume, and reports completeness.
 */
export async function downloadTafsirSurahs(opts: RunDownloadOptions): Promise<TafsirDownloadProgress> {
  const existingMetas = await getAllDownloadedSurahMeta(opts.slug);
  const existingMap = new Map(existingMetas.map((m) => [m.surah, m]));

  let completedSurahs = 0;
  let availableAyahs = 0;
  let expectedAyahs = 0;
  let missingAyahsCount = 0;
  let totalBytes = 0;

  // Count already downloaded surahs inside the target set so resume picks up cleanly
  const pendingSurahs: number[] = [];
  for (const s of opts.targetSurahs) {
    const existing = existingMap.get(s);
    if (existing && opts.mode === 'full') {
      completedSurahs += 1;
      availableAyahs += existing.availableCount;
      expectedAyahs += existing.expectedAyahs;
      missingAyahsCount += existing.missingAyahs.length;
      totalBytes += existing.byteSize;
    } else {
      pendingSurahs.push(s);
    }
  }

  let progress: TafsirDownloadProgress = {
    slug: opts.slug,
    mode: opts.mode,
    targetSurahs: opts.targetSurahs,
    completedSurahs,
    totalSurahs: opts.targetSurahs.length,
    currentSurah: pendingSurahs[0] ?? opts.targetSurahs[0] ?? 1,
    availableAyahs,
    expectedAyahs,
    missingAyahsCount,
    totalBytes,
    status: 'downloading',
  };
  opts.onProgress(progress);

  for (const surah of pendingSurahs) {
    while (opts.isPaused() && !opts.signal.aborted) {
      if (progress.status !== 'paused') {
        progress = { ...progress, status: 'paused', currentSurah: surah };
        opts.onProgress(progress);
      }
      await waitMs(250, opts.signal);
    }

    if (opts.signal.aborted) {
      return { ...progress, status: 'paused', currentSurah: surah };
    }

    progress = { ...progress, status: 'downloading', currentSurah: surah, errorMessage: undefined };
    opts.onProgress(progress);

    let fetched = false;
    let attempt = 0;
    while (!fetched && attempt < 3) {
      attempt += 1;
      try {
        const resp = await fetch(`/api/tafsirs/${encodeURIComponent(opts.slug)}/surah/${surah}`, {
          signal: opts.signal,
        });
        if (resp.status === 429 && attempt < 3) {
          const retryAfter = Number(resp.headers.get('retry-after')) || 2;
          await waitMs(Math.min(10000, Math.max(1000, retryAfter * 1000)), opts.signal);
          continue;
        }
        const json = (await resp.json()) as {
          slug?: TafsirSlug;
          bookName?: string;
          author?: string;
          source?: string;
          surah?: number;
          expectedAyahs?: number;
          missingAyahs?: number[];
          byteSize?: number;
          ayahs?: { ayah: number; text: string }[];
          error?: string;
        };
        if (!resp.ok || !Array.isArray(json.ayahs)) {
          throw new Error(json.error || `تعذر تحميل السورة رقم ${surah}`);
        }

        const saved = await saveDownloadedSurahToDb({
          slug: opts.slug,
          surah,
          bookName: json.bookName || '',
          author: json.author || '',
          source: json.source || 'Quran.com API v4',
          expectedAyahs: Number(json.expectedAyahs || json.ayahs.length),
          missingAyahs: Array.isArray(json.missingAyahs) ? json.missingAyahs : [],
          byteSize: Number(json.byteSize || 0),
          ayahs: json.ayahs,
        });

        completedSurahs += 1;
        availableAyahs += saved.availableCount;
        expectedAyahs += saved.expectedAyahs;
        missingAyahsCount += saved.missingAyahs.length;
        totalBytes += saved.byteSize;
        fetched = true;

        progress = {
          ...progress,
          completedSurahs,
          currentSurah: surah,
          availableAyahs,
          expectedAyahs,
          missingAyahsCount,
          totalBytes,
          status: 'downloading',
        };
        opts.onProgress(progress);
      } catch (err) {
        if (opts.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return { ...progress, status: 'paused', currentSurah: surah };
        }
        if (attempt >= 3) {
          const errorMessage =
            err instanceof Error ? err.message : `حدث خطأ أثناء تحميل السورة رقم ${surah}`;
          const errored: TafsirDownloadProgress = {
            ...progress,
            status: 'error',
            errorMessage,
          };
          opts.onProgress(errored);
          return errored;
        }
        await waitMs(1200 * attempt, opts.signal);
      }
    }

    // Gentle spacing between surah calls to avoid triggering rate limits
    if (pendingSurahs.length > 1) {
      await waitMs(350, opts.signal);
    }
  }

  const finalState: TafsirDownloadProgress = {
    ...progress,
    status: 'completed',
    completedSurahs,
    availableAyahs,
    expectedAyahs,
    missingAyahsCount,
    totalBytes,
  };
  opts.onProgress(finalState);
  return finalState;
}

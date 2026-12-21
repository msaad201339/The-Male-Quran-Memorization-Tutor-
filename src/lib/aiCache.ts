export const EXPLAIN_PROMPT_VERSION = 'v2';
export const SURAH_INFO_PROMPT_VERSION = 'v1';
export const AI_GENERATED_LABEL =
  'شرح مولَّد آليًا، ليس تفسيرًا معتمدًا، فراجع التفسير المعتمد';
export const TASMI_DISCLAIMER_LABEL =
  'التقييم يقارن الحروف فقط، ولا يكشف أخطاء التشكيل والتجويد، وليس بديلًا عن المعلّم';
export const FRIENDLY_BUSY_MESSAGE =
  'الخدمة مزدحمة مؤقتاً. يرجى إعادة المحاولة بعد لحظات أو عرض التفسير المعتمد.';

const DB_NAME = 'rattil_ai_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

interface StoredCacheRecord<T = unknown> {
  key: string;
  value: T;
  source: 'cache' | 'generated';
  promptVersion?: string;
  updatedAt: number;
}

// Fast in-memory mirror for synchronous session hits and IndexedDB-unavailable fallbacks
const memoryMirror = new Map<string, StoredCacheRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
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

export function getCachedEntrySync<T>(key: string, expectedVersion?: string): T | null {
  const rec = memoryMirror.get(key);
  if (!rec) return null;
  if (expectedVersion && rec.promptVersion && rec.promptVersion !== expectedVersion) {
    return null;
  }
  return rec.value as T;
}

export async function getCachedEntry<T>(
  key: string,
  expectedVersion?: string
): Promise<T | null> {
  const syncHit = getCachedEntrySync<T>(key, expectedVersion);
  if (syncHit !== null) return syncHit;

  const db = await openCacheDb();
  if (!db) return null;

  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const rec = req.result as StoredCacheRecord<T> | undefined;
        if (!rec || rec.value === undefined || rec.value === null) {
          resolve(null);
          return;
        }
        if (expectedVersion && rec.promptVersion && rec.promptVersion !== expectedVersion) {
          resolve(null);
          return;
        }
        memoryMirror.set(key, rec);
        resolve(rec.value);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedEntry<T>(
  key: string,
  value: T,
  meta?: { source?: 'cache' | 'generated'; promptVersion?: string }
): Promise<void> {
  const record: StoredCacheRecord<T> = {
    key,
    value,
    source: meta?.source || 'generated',
    promptVersion: meta?.promptVersion,
    updatedAt: Date.now(),
  };

  memoryMirror.set(key, record);

  const db = await openCacheDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function buildExplainClientKey(params: {
  mode: string;
  scope: string;
  surahNumber: number;
  startAyah?: number;
  endAyah?: number;
  pageNumber?: number;
  audience: string;
}): string {
  return [
    'explain',
    EXPLAIN_PROMPT_VERSION,
    params.mode,
    params.scope,
    params.surahNumber,
    params.scope === 'page' ? `p${params.pageNumber ?? 0}` : `s${params.startAyah ?? 0}-e${params.endAyah ?? 0}`,
    params.audience,
  ].join(':');
}

export function buildSurahInfoClientKey(surahNumber: number): string {
  return `surah_info:${SURAH_INFO_PROMPT_VERSION}:${surahNumber}`;
}

export function sanitizeFriendlyError(status: number, serverError?: string): string {
  if (status === 429) {
    return FRIENDLY_BUSY_MESSAGE;
  }
  if (serverError && typeof serverError === 'string') {
    const trimmed = serverError.trim();
    // Never show raw technical/stack error messages
    if (
      trimmed &&
      trimmed.length <= 220 &&
      !/RESOURCE_EXHAUSTED|Error:|TypeError|SyntaxError|ECONN|status code|429/i.test(trimmed)
    ) {
      return trimmed;
    }
  }
  return FRIENDLY_BUSY_MESSAGE;
}

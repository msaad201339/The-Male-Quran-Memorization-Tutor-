import dotenv from 'dotenv';
dotenv.config();

import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { alignRecitationWords, normalizeArabic } from './src/lib/arabic.ts';
import { getReciterById, RECITERS } from './src/data/reciters.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Shared Gemini client for core text & structured JSON interactions
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for audio transcription & TTS
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Prompt versions (bump any constant to invalidate stale cached entries)
export const EXPLAIN_PROMPT_VERSION = 'v2';
export const SURAH_INFO_PROMPT_VERSION = 'v1';
export const TASMI_PROMPT_VERSION = 'v2';
export const TTS_PROMPT_VERSION = 'v1';

// ---------------------------------------------------------------------------
// Programmatic Quranic Quote Verification & Deterministic SM-2 Scoring
// ---------------------------------------------------------------------------
function cleanForQuoteMatch(text: string, expandDaggerAlef = false): string {
  const prepped = expandDaggerAlef ? text.replace(/\u0670/g, 'ا') : text;
  return normalizeArabic(prepped)
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isQuoteInSource(quote: string, sourceOrNormalized: string, expandedSource?: string): boolean {
  const qCompact = cleanForQuoteMatch(quote, false);
  const qExpanded = cleanForQuoteMatch(quote, true);
  if (!qCompact && !qExpanded) return false;

  const sCompact = sourceOrNormalized;
  const sExpanded = expandedSource ?? sourceOrNormalized;

  const candidates = new Set([qCompact, qExpanded].filter(Boolean));
  const sources = new Set([sCompact, sExpanded].filter(Boolean));

  for (const s of sources) {
    const padded = ` ${s} `;
    for (const q of candidates) {
      if (s.includes(q) || padded.includes(` ${q} `)) return true;
    }
  }
  return false;
}

export function deriveSm2QualityFromAccuracy(accuracy: number): number {
  const pct = Math.max(0, Math.min(100, Number.isFinite(accuracy) ? accuracy : 0));
  if (pct >= 95) return 5;
  if (pct >= 85) return 4;
  if (pct >= 70) return 3;
  if (pct >= 50) return 2;
  if (pct >= 25) return 1;
  return 0;
}

export interface QuoteVerificationSummary {
  checked: true;
  removedWords: number;
  removedTajweed: number;
  clearedAnchors: number;
}

export function sanitizeExplanationQuotes(
  parsed: Record<string, unknown>,
  sourceText: string
): Record<string, unknown> {
  const normalizedSource = cleanForQuoteMatch(sourceText, false);
  const expandedSource = cleanForQuoteMatch(sourceText, true);
  let removedWords = 0;
  let removedTajweed = 0;
  let clearedAnchors = 0;

  const rawWords = Array.isArray(parsed.wordMeanings) ? parsed.wordMeanings : [];
  const wordMeanings = rawWords.filter((item) => {
    const word = typeof (item as { word?: unknown })?.word === 'string'
      ? (item as { word: string }).word.trim()
      : '';
    if (!word) {
      removedWords += 1;
      return false;
    }
    if (!isQuoteInSource(word, normalizedSource, expandedSource)) {
      removedWords += 1;
      return false;
    }
    return true;
  });

  const rawTajweed = Array.isArray(parsed.tajweedHighlights) ? parsed.tajweedHighlights : [];
  const tajweedHighlights = rawTajweed.filter((item) => {
    const example = typeof (item as { example?: unknown })?.example === 'string'
      ? (item as { example: string }).example.trim()
      : '';
    if (!example) {
      removedTajweed += 1;
      return false;
    }
    if (!isQuoteInSource(example, normalizedSource, expandedSource)) {
      removedTajweed += 1;
      return false;
    }
    return true;
  });

  const rawSteps = Array.isArray(parsed.linkMapSteps) ? parsed.linkMapSteps : [];
  const linkMapSteps = rawSteps.map((step) => {
    const s = (step && typeof step === 'object' ? step : {}) as Record<string, unknown>;
    const rawAnchor = typeof s.anchorWords === 'string' ? s.anchorWords.trim() : '';
    if (!rawAnchor) return s;

    // Anchor words may contain separated phrases (e.g., "...") or a single phrase
    const parts = rawAnchor
      .split(/\s*(?:\.{2,}|…|[،,;؛/])\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    const verifiedParts = parts.filter((p) => isQuoteInSource(p, normalizedSource, expandedSource));
    if (verifiedParts.length === 0) {
      clearedAnchors += 1;
      return { ...s, anchorWords: '', anchorVerified: false };
    }
    if (verifiedParts.length < parts.length) {
      clearedAnchors += parts.length - verifiedParts.length;
    }
    return { ...s, anchorWords: verifiedParts.join(' · '), anchorVerified: true };
  });

  const quoteVerification: QuoteVerificationSummary = {
    checked: true,
    removedWords,
    removedTajweed,
    clearedAnchors,
  };

  return {
    ...parsed,
    wordMeanings,
    tajweedHighlights,
    linkMapSteps,
    quoteVerification,
  };
}

export function sanitizeTasmiMistakes(
  mistakes: unknown,
  sourceText: string
): { items: unknown[]; removedCount: number } {
  const normalizedSource = cleanForQuoteMatch(sourceText, false);
  const expandedSource = cleanForQuoteMatch(sourceText, true);
  const rawList = Array.isArray(mistakes) ? mistakes : [];
  let removedCount = 0;

  const items = rawList.filter((item) => {
    const expected = typeof (item as { expectedWord?: unknown })?.expectedWord === 'string'
      ? (item as { expectedWord: string }).expectedWord.trim()
      : '';
    if (!expected) return true; // Allows extra/inserted word notes with empty expectedWord
    if (!isQuoteInSource(expected, normalizedSource, expandedSource)) {
      removedCount += 1;
      return false;
    }
    return true;
  });

  return { items, removedCount };
}

const FRIENDLY_BUSY_ERROR =
  'الخدمة مزدحمة مؤقتاً. يرجى إعادة المحاولة بعد لحظات أو عرض التفسير المعتمد.';
const FRIENDLY_UNAVAILABLE_ERROR =
  'تعذر إتمام الطلب مؤقتاً. يمكنك إعادة المحاولة بعد لحظات أو عرض التفسير المعتمد.';

// ---------------------------------------------------------------------------
// Bounded Shared In-Memory AI Cache (Starter Tier — Firestore rules stay closed)
// ---------------------------------------------------------------------------
interface AiCacheEntry<T> {
  value: T;
  promptVersion: string;
  createdAt: number;
}

class BoundedMap<K, V> {
  private map = new Map<K, V>();
  private readonly maxSize: number;
  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }
  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      // Refresh insertion order for lightweight LRU behavior
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }
  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }
  has(key: K): boolean {
    return this.map.has(key);
  }
  clear(): void {
    this.map.clear();
  }
}

export function computeAiCacheKey(parts: {
  mode: string;
  scope: string;
  surahNumber: number;
  startAyah?: number;
  endAyah?: number;
  pageNumber?: number;
  audience: string;
  promptVersion: string;
}): string {
  const canonical = JSON.stringify({
    mode: parts.mode,
    scope: parts.scope,
    surahNumber: parts.surahNumber,
    startAyah: parts.startAyah ?? 0,
    endAyah: parts.endAyah ?? 0,
    pageNumber: parts.scope === 'page' ? (parts.pageNumber ?? 0) : 0,
    audience: parts.audience,
    promptVersion: parts.promptVersion,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

const aiExplainCache = new BoundedMap<string, AiCacheEntry<Record<string, unknown>>>(2000);
const cachedSurahInfo = new BoundedMap<string, AiCacheEntry<Record<string, unknown>>>(200);
const cachedTtsAudio = new BoundedMap<string, AiCacheEntry<{ audioBase64: string; mimeType: string }>>(300);

// ---------------------------------------------------------------------------
// Gemini Concurrency Queue (max 3 concurrent) + 429 Exponential Backoff/Jitter
// ---------------------------------------------------------------------------
const MAX_CONCURRENT_GEMINI = 3;
let activeGeminiCalls = 0;
const geminiWaitQueue: Array<() => void> = [];

async function acquireGeminiSlot(): Promise<void> {
  if (activeGeminiCalls < MAX_CONCURRENT_GEMINI) {
    activeGeminiCalls += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    geminiWaitQueue.push(() => {
      activeGeminiCalls += 1;
      resolve();
    });
  });
}

function releaseGeminiSlot(): void {
  activeGeminiCalls = Math.max(0, activeGeminiCalls - 1);
  const next = geminiWaitQueue.shift();
  if (next) next();
}

export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const text = String(err || '');
    return text.includes('429') || text.includes('RESOURCE_EXHAUSTED');
  }
  const e = err as { status?: number; code?: number | string; message?: string };
  if (e.status === 429 || e.code === 429 || e.code === 'RESOURCE_EXHAUSTED') return true;
  const msg = typeof e.message === 'string' ? e.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

export function parseRetryAfterMs(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as {
    headers?: { get?: (name: string) => string | null } | Record<string, string | undefined>;
    response?: { headers?: { get?: (name: string) => string | null } | Record<string, string | undefined> };
  };
  const hdrs = e.headers ?? e.response?.headers;
  if (!hdrs) return null;

  let raw: string | null | undefined;
  if (typeof (hdrs as { get?: unknown }).get === 'function') {
    raw = (hdrs as { get: (n: string) => string | null }).get('retry-after');
  } else {
    const rec = hdrs as Record<string, string | undefined>;
    raw = rec['retry-after'] ?? rec['Retry-After'];
  }
  if (!raw) return null;

  const trimmed = String(raw).trim();
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(15000, Math.round(asSeconds * 1000));
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    return Math.min(15000, Math.max(0, asDate - Date.now()));
  }
  return null;
}

export interface GeminiRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  label?: string;
  sleep?: (ms: number) => Promise<void>;
  onLog?: (msg: string) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function runWithGeminiQueueAndRetry<T>(
  task: () => Promise<T>,
  options: GeminiRetryOptions = {}
): Promise<{ value: T; attempts: number }> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 600;
  const label = options.label ?? 'gemini';
  const sleep = options.sleep ?? defaultSleep;
  const log = options.onLog ?? ((msg: string) => console.log(msg));

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    await acquireGeminiSlot();
    let slotReleased = false;
    const releaseOnce = () => {
      if (!slotReleased) {
        slotReleased = true;
        releaseGeminiSlot();
      }
    };
    try {
      log(`[gemini] call label=${label} attempt=${attempt + 1}/${maxRetries + 1} active=${activeGeminiCalls}`);
      const value = await task();
      return { value, attempts: attempt + 1 };
    } catch (err) {
      lastError = err;
      if (isRateLimitError(err) && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(err);
        const expDelay = baseDelayMs * Math.pow(2, attempt);
        const jitter = Math.round(Math.random() * baseDelayMs * 0.4);
        const waitMs = retryAfterMs !== null ? retryAfterMs : Math.min(15000, expDelay + jitter);
        log(
          `[gemini] 429 rate-limited label=${label} retry=${attempt + 1}/${maxRetries} waitMs=${waitMs}${
            retryAfterMs !== null ? ' (Retry-After)' : ' (backoff+jitter)'
          }`
        );
        // Release slot before sleeping so waiting requests can proceed
        releaseOnce();
        await sleep(waitMs);
        continue;
      }
      throw err;
    } finally {
      releaseOnce();
    }
  }
  throw lastError;
}

const app = express();
app.set('trust proxy', 1);

// Per-route body size limits: 8mb strictly for audio on /api/tasmi/evaluate, 100kb everywhere else
const defaultJsonParser = express.json({ limit: '100kb' });
const tasmiJsonParser = express.json({ limit: '8mb' });

app.use((req, res, next) => {
  if (req.path === '/api/tasmi/evaluate') {
    return next();
  }
  return defaultJsonParser(req, res, next);
});

app.use((err: { type?: string; status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'حجم الطلب يتجاوز الحد المسموح به.',
      retryable: false,
      code: 'PAYLOAD_TOO_LARGE',
    });
  }
  return next(err);
});

// Rate limiters (reasonable per-IP cap for /api, stricter cap for Gemini routes)
const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: FRIENDLY_BUSY_ERROR,
    retryable: true,
    code: 'RATE_LIMITED',
    fallbackAvailable: true,
  },
});

const geminiRouteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: FRIENDLY_BUSY_ERROR,
    retryable: true,
    code: 'RATE_LIMITED',
    fallbackAvailable: true,
  },
});

app.use('/api', generalApiLimiter);

// Simple in-memory caches for live Quran API lookups
let cachedSurahsList: any[] | null = null;
const cachedSurahDetails = new Map<number, any>();
const cachedMadinahPages = new Map<number, any>();
const cachedSearchResults = new Map<string, any>();
const cachedQcfPages = new Map<number, any>();

export function formatApiError(err: unknown): {
  status: number;
  message: string;
  retryable: boolean;
  code: 'CONFIG_ERROR' | 'RATE_LIMITED' | 'UNAVAILABLE';
  fallbackAvailable: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'تعذر الوصول إلى خدمة الشرح الذكي حالياً. يمكنك عرض التفسير المعتمد مباشرة.',
      retryable: false,
      code: 'CONFIG_ERROR',
      fallbackAvailable: true,
    };
  }
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message: FRIENDLY_BUSY_ERROR,
      retryable: true,
      code: 'RATE_LIMITED',
      fallbackAvailable: true,
    };
  }
  console.error('[api] upstream failure:', msg.slice(0, 240));
  return {
    status: 503,
    message: FRIENDLY_UNAVAILABLE_ERROR,
    retryable: true,
    code: 'UNAVAILABLE',
    fallbackAvailable: true,
  };
}

// ---------------------------------------------------------------------------
// Local Verified Uthmani Quran Data (loaded & SHA-256 verified at boot)
// ---------------------------------------------------------------------------
interface LocalAyahRecord {
  surah: number;
  ayah: number;
  text: string;
  page: number;
  juz: number;
  hizb: number;
  ruku: number;
}

interface LocalSurahMeta {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation?: string;
  revelationType: 'مكية' | 'مدنية';
  numberOfAyahs: number;
  startPage: number;
  juz: number;
  hizb: number;
  rukus: number;
}

interface LocalSearchAyah extends LocalAyahRecord {
  globalNumber: number;
  surahName: string;
  normalizedText: string;
}

interface LocalQuranStore {
  surahs: LocalSurahMeta[];
  surahMap: Map<number, LocalSurahMeta>;
  ayahsBySurah: Map<number, LocalAyahRecord[]>;
  allAyahs: LocalSearchAyah[];
  sha256: string;
  source: string;
  version: string;
}

let localQuran: LocalQuranStore | null = null;
const TANZIL_BISMILLAH_RE = /^بّ?ِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s+/;

function loadAndVerifyLocalQuran(): LocalQuranStore {
  const dataDir = process.env.QURAN_DATA_DIR
    ? path.resolve(process.env.QURAN_DATA_DIR)
    : path.resolve(__dirname, 'public', 'data');
  const quranPath = path.join(dataDir, 'quran-uthmani.json');
  const manifestPath = path.join(dataDir, 'manifest.json');

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Quran data manifest checksum file not found at ${manifestPath}`);
  }
  if (!fs.existsSync(quranPath)) {
    throw new Error(`Local Quran data file not found at ${quranPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    sha256?: string;
    source?: string;
    version?: string;
  };
  if (!manifest?.sha256) {
    throw new Error('Invalid manifest.json: missing sha256 checksum field.');
  }

  const rawBuffer = fs.readFileSync(quranPath);
  const actualSha = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  if (actualSha !== manifest.sha256) {
    throw new Error(
      `Quran data checksum mismatch! Refusing to start server. Expected SHA-256 ${manifest.sha256}, got ${actualSha}`
    );
  }

  const parsed = JSON.parse(rawBuffer.toString('utf8')) as {
    source?: string;
    version?: string;
    surahs: LocalSurahMeta[];
    ayahs: LocalAyahRecord[];
  };

  if (!Array.isArray(parsed.surahs) || parsed.surahs.length !== 114) {
    throw new Error(`Invalid Quran data: expected 114 surahs, got ${parsed.surahs?.length ?? 0}`);
  }
  if (!Array.isArray(parsed.ayahs) || parsed.ayahs.length !== 6236) {
    throw new Error(`Invalid Quran data: expected 6236 ayahs, got ${parsed.ayahs?.length ?? 0}`);
  }

  const surahMap = new Map<number, LocalSurahMeta>();
  for (const s of parsed.surahs) {
    surahMap.set(s.number, s);
  }

  const ayahsBySurah = new Map<number, LocalAyahRecord[]>();
  const allAyahs: LocalSearchAyah[] = [];

  parsed.ayahs.forEach((a, idx) => {
    const list = ayahsBySurah.get(a.surah) || [];
    list.push(a);
    ayahsBySurah.set(a.surah, list);

    const surahName = surahMap.get(a.surah)?.name || `سورة ${a.surah}`;
    const displayText =
      a.surah !== 1 && a.surah !== 9 && a.ayah === 1
        ? a.text.replace(TANZIL_BISMILLAH_RE, '').trim()
        : a.text;

    allAyahs.push({
      ...a,
      globalNumber: idx + 1,
      surahName,
      normalizedText: normalizeArabic(displayText),
    });
  });

  // Extract juz & startPage directly from the verified ayah records
  const verifiedSurahs: LocalSurahMeta[] = parsed.surahs.map((s) => {
    const firstAyah = ayahsBySurah.get(s.number)?.[0];
    return {
      ...s,
      juz: firstAyah?.juz ?? s.juz,
      startPage: firstAyah?.page ?? s.startPage,
      hizb: firstAyah?.hizb ?? s.hizb,
    };
  });

  return {
    surahs: verifiedSurahs,
    surahMap,
    ayahsBySurah,
    allAyahs,
    sha256: actualSha,
    source: manifest.source || parsed.source || 'Tanzil Project (quran-uthmani)',
    version: manifest.version || parsed.version || '',
  };
}

function getVerifiedQuran(): LocalQuranStore {
  if (!localQuran) {
    throw new Error('Local verified Quran data is not loaded.');
  }
  return localQuran;
}

// ---------------------------------------------------------------------------
// 1. Verified Local Quran Index & Surah Endpoints (All 114 Surahs)
// ---------------------------------------------------------------------------
app.get('/api/quran/surahs', (_req, res) => {
  try {
    if (cachedSurahsList) {
      return res.json({ surahs: cachedSurahsList });
    }
    const store = getVerifiedQuran();
    const surahs = store.surahs.map((s) => ({
      number: s.number,
      name: s.name,
      englishName: s.englishName,
      revelationType: s.revelationType,
      numberOfAyahs: s.numberOfAyahs,
      juz: s.juz,
      startPage: s.startPage,
    }));
    cachedSurahsList = surahs;
    return res.json({ surahs });
  } catch {
    return res.status(500).json({ error: 'تعذر قراءة فهرس السور المحلي.' });
  }
});

app.get('/api/quran/surah/:number', (req, res) => {
  const num = Number(req.params.number);
  if (!Number.isInteger(num) || num < 1 || num > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
  }

  try {
    if (cachedSurahDetails.has(num)) {
      return res.json({ surah: cachedSurahDetails.get(num) });
    }

    const store = getVerifiedQuran();
    const meta = store.surahMap.get(num);
    const localAyahs = store.ayahsBySurah.get(num);

    if (!meta || !localAyahs || localAyahs.length === 0) {
      return res.status(404).json({ error: 'بيانات السورة غير موجودة محلياً.' });
    }

    const ayahs = localAyahs.map((a, idx) => {
      let text = a.text;
      if (num !== 1 && num !== 9 && idx === 0) {
        text = text.replace(TANZIL_BISMILLAH_RE, '').trim();
      }
      return {
        numberInSurah: a.ayah,
        text: text.trim(),
        tafsir: '',
        page: a.page,
        juz: a.juz,
        hizb: a.hizb,
        ruku: a.ruku,
      };
    });

    const surahDetail = {
      number: meta.number,
      name: meta.name,
      englishName: meta.englishName,
      revelationType: meta.revelationType,
      numberOfAyahs: meta.numberOfAyahs,
      juz: localAyahs[0].juz,
      startPage: localAyahs[0].page,
      bismillahBefore: num !== 1 && num !== 9,
      ayahs,
    };

    cachedSurahDetails.set(num, surahDetail);
    return res.json({ surah: surahDetail });
  } catch {
    return res.status(500).json({ error: 'حدث خطأ أثناء قراءة نص السورة من البيانات المحلية.' });
  }
});

// Exact Madinah Mushaf (King Fahd Complex) Page Proxy (Pages 1 - 604)
app.get('/api/quran/page/:pageNumber', async (req, res) => {
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  try {
    if (cachedMadinahPages.has(pageNum)) {
      return res.json({ page: cachedMadinahPages.get(pageNum) });
    }

    const [uthmaniRes, tafsirRes] = await Promise.allSettled([
      fetch(`https://api.alquran.cloud/v1/page/${pageNum}/quran-uthmani`, {
        signal: AbortSignal.timeout(10000),
      }),
      fetch(`https://api.alquran.cloud/v1/page/${pageNum}/ar.muyassar`, {
        signal: AbortSignal.timeout(10000),
      }),
    ]);

    if (uthmaniRes.status !== 'fulfilled' || !uthmaniRes.value.ok) {
      return res.status(502).json({ error: 'تعذر تحميل صفحة المصحف حالياً.' });
    }

    const uthmaniJson = (await uthmaniRes.value.json()) as any;
    const rawAyahs = uthmaniJson?.data?.ayahs;
    if (!Array.isArray(rawAyahs) || rawAyahs.length === 0) {
      return res.status(502).json({ error: 'بيانات صفحة المصحف غير مكتملة.' });
    }

    let tafsirByGlobal = new Map<number, string>();
    if (tafsirRes.status === 'fulfilled' && tafsirRes.value.ok) {
      try {
        const tafsirJson = (await tafsirRes.value.json()) as any;
        const tafsirAyahs = tafsirJson?.data?.ayahs;
        if (Array.isArray(tafsirAyahs)) {
          for (const t of tafsirAyahs) {
            if (typeof t?.number === 'number' && typeof t?.text === 'string') {
              tafsirByGlobal.set(t.number, t.text.trim());
            }
          }
        }
      } catch {
        // Optional tafsir fallback
      }
    }

    const BISMILLAH_PREFIX = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ';
    const surahNamesSet = new Set<string>();

    const ayahs = rawAyahs.map((a: any) => {
      const sNum = Number(a?.surah?.number || 1);
      const sName = String(a?.surah?.name || '');
      const nInSurah = Number(a?.numberInSurah || 1);
      surahNamesSet.add(sName);

      let text: string = String(a?.text || '').replace(/^\uFEFF/, '');
      const isSurahStart = nInSurah === 1;
      const bismillahBefore = isSurahStart && sNum !== 1 && sNum !== 9;

      if (bismillahBefore && text.startsWith(BISMILLAH_PREFIX)) {
        text = text.slice(BISMILLAH_PREFIX.length).trim();
      }

      return {
        globalNumber: Number(a?.number || 0),
        numberInSurah: nInSurah,
        surahNumber: sNum,
        surahName: sName,
        revelationType: a?.surah?.revelationType === 'Meccan' ? 'مكية' : 'مدنية',
        numberOfAyahs: Number(a?.surah?.numberOfAyahs || 0),
        juz: Number(a?.juz || 1),
        hizbQuarter: Number(a?.hizbQuarter || 1),
        page: pageNum,
        text: text.trim(),
        tafsir: tafsirByGlobal.get(Number(a?.number || 0)) || '',
        isSurahStart,
        bismillahBefore,
        sajda: Boolean(a?.sajda),
      };
    });

    const surahNames = Array.from(surahNamesSet).filter(Boolean);
    const pageData = {
      pageNumber: pageNum,
      juz: ayahs[0]?.juz || 1,
      hizbQuarter: ayahs[0]?.hizbQuarter || 1,
      primarySurahName: surahNames[0] || '',
      surahNames,
      ayahs,
    };

    cachedMadinahPages.set(pageNum, pageData);
    return res.json({ page: pageData });
  } catch {
    return res.status(502).json({ error: 'حدث خطأ أثناء جلب صفحة المصحف. حاول مرة أخرى.' });
  }
});

// Official Quran Foundation Character-Level Tajweed Markup Proxy (Pages 1 - 604)
const cachedTajweedPages = new Map<number, Record<string, string>>();
app.get('/api/quran/tajweed/page/:pageNumber', async (req, res) => {
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  if (cachedTajweedPages.has(pageNum)) {
    return res.json({ pageNumber: pageNum, verses: cachedTajweedPages.get(pageNum) });
  }

  try {
    const resp = await fetch(
      `https://api.quran.com/api/v4/quran/verses/uthmani_tajweed?page_number=${pageNum}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (!resp.ok) {
      return res.status(502).json({ error: 'تعذر جلب ألوان التجويد الرسمية للصفحة.' });
    }
    const json = (await resp.json()) as {
      verses?: { verse_key?: string; text_uthmani_tajweed?: string }[];
    };
    const versesMap: Record<string, string> = {};
    for (const v of json.verses || []) {
      if (v.verse_key && v.text_uthmani_tajweed) {
        versesMap[v.verse_key] = v.text_uthmani_tajweed;
      }
    }
    cachedTajweedPages.set(pageNum, versesMap);
    return res.json({ pageNumber: pageNum, verses: versesMap });
  } catch {
    return res.status(502).json({ error: 'حدث خطأ أثناء جلب بيانات التجويد الرسمية.' });
  }
});

// ---------------------------------------------------------------------------
// Mutashabihat (Authoritative Full-Quran Verbal Parallels Index)
// ---------------------------------------------------------------------------
interface IndexedAyah {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  page: number;
  juz: number;
  rawText: string;
  tokens: { norm: string; raw: string }[];
}

interface TrigramPosting {
  ayahIdx: number;
  startTokenIdx: number;
}

interface MutashabihatIndex {
  ayahs: IndexedAyah[];
  ayahsByPage: Map<number, number[]>;
  trigrams: Map<string, TrigramPosting[]>;
}

const BISMILLAH_NORM_PREFIX = ['بسم', 'الله', 'الرحمن', 'الرحيم'];

function normalizeQuranTokenForIndex(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/[\u0671\u0622\u0623\u0625]/g, 'ا')
    .replace(/\u0649/g, 'ي')
    .replace(/\u0629/g, 'ه')
    .replace(/\u0624/g, 'و')
    .replace(/\u0626/g, 'ي')
    .replace(/\u0621/g, '')
    .replace(/[^\u0621-\u064A]/g, '')
    .trim();
}

let mutashabihatIndexData: MutashabihatIndex | null = null;
let mutashabihatIndexPromise: Promise<MutashabihatIndex> | null = null;
const cachedMutashabihatPages = new Map<
  number,
  {
    pageNumber: number;
    totalGroups: number;
    matches: {
      id: string;
      verseKey: string;
      phraseText: string;
      normTokens: string[];
      colorIndex: number;
      totalOccurrences: number;
      occurrences: {
        surahNumber: number;
        surahName: string;
        ayahNumber: number;
        page: number;
        juz: number;
        snippet: string;
      }[];
    }[];
  }
>();

async function getMutashabihatIndex(): Promise<MutashabihatIndex> {
  if (mutashabihatIndexData) return mutashabihatIndexData;
  if (mutashabihatIndexPromise) return mutashabihatIndexPromise;

  mutashabihatIndexPromise = (async () => {
    const resp = await fetch('https://api.alquran.cloud/v1/quran/quran-uthmani', {
      signal: AbortSignal.timeout(25000),
    });
    if (!resp.ok) {
      throw new Error('تعذر تحميل نص المصحف الشريف لبناء فهرس المتشابهات.');
    }
    const json = (await resp.json()) as {
      data?: {
        surahs?: {
          number: number;
          name: string;
          ayahs: { numberInSurah: number; text: string; page: number; juz: number }[];
        }[];
      };
    };

    const ayahs: IndexedAyah[] = [];
    const ayahsByPage = new Map<number, number[]>();
    const trigrams = new Map<string, TrigramPosting[]>();

    for (const s of json.data?.surahs || []) {
      for (const a of s.ayahs || []) {
        const rawWords = (a.text || '').split(/\s+/).filter(Boolean);
        let tokens = rawWords
          .map((raw) => ({ raw: raw.replace(/[\u06D6-\u06ED]/g, '').trim(), norm: normalizeQuranTokenForIndex(raw) }))
          .filter((t) => t.norm.length > 0 && t.raw.length > 0);

        // Strip opening Bismillah from ayah 1 of surahs 2–114 (except 9) so it is not flagged as a Mutashabih
        if (
          a.numberInSurah === 1 &&
          s.number !== 1 &&
          s.number !== 9 &&
          tokens.length > 4 &&
          BISMILLAH_NORM_PREFIX.every((p, idx) => tokens[idx]?.norm === p)
        ) {
          tokens = tokens.slice(4);
        }

        const ayahIdx = ayahs.length;
        ayahs.push({
          surahNumber: s.number,
          surahName: s.name,
          ayahNumber: a.numberInSurah,
          page: a.page,
          juz: a.juz,
          rawText: a.text,
          tokens,
        });

        const pageList = ayahsByPage.get(a.page) || [];
        pageList.push(ayahIdx);
        ayahsByPage.set(a.page, pageList);

        for (let i = 0; i <= tokens.length - 3; i++) {
          const key = `${tokens[i].norm}|${tokens[i + 1].norm}|${tokens[i + 2].norm}`;
          let arr = trigrams.get(key);
          if (!arr) {
            arr = [];
            trigrams.set(key, arr);
          }
          arr.push({ ayahIdx, startTokenIdx: i });
        }
      }
    }

    const built: MutashabihatIndex = { ayahs, ayahsByPage, trigrams };
    mutashabihatIndexData = built;
    return built;
  })();

  try {
    return await mutashabihatIndexPromise;
  } finally {
    mutashabihatIndexPromise = null;
  }
}

app.get('/api/quran/mutashabihat/page/:pageNumber', async (req, res) => {
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  const cached = cachedMutashabihatPages.get(pageNum);
  if (cached) {
    return res.json({ data: cached });
  }

  try {
    const index = await getMutashabihatIndex();
    const pageAyahIndices = index.ayahsByPage.get(pageNum) || [];

    const matches: {
      id: string;
      verseKey: string;
      phraseText: string;
      normTokens: string[];
      colorIndex: number;
      totalOccurrences: number;
      occurrences: {
        surahNumber: number;
        surahName: string;
        ayahNumber: number;
        page: number;
        juz: number;
        snippet: string;
      }[];
    }[] = [];

    let colorCounter = 0;

    for (const aIdx of pageAyahIndices) {
      const ayah = index.ayahs[aIdx];
      const tokens = ayah.tokens;
      if (tokens.length < 3) continue;

      const verseKey = `${ayah.surahNumber}:${ayah.ayahNumber}`;
      const used = new Array<boolean>(tokens.length).fill(false);

      // Build candidate maximal spans (>= 3 tokens) that repeat in at least one OTHER distinct ayah
      interface CandidateSpan {
        start: number;
        length: number;
        otherMatches: { ayahIdx: number; startTokenIdx: number; len: number }[];
      }
      const candidates: CandidateSpan[] = [];

      for (let i = 0; i <= tokens.length - 3; i++) {
        const key = `${tokens[i].norm}|${tokens[i + 1].norm}|${tokens[i + 2].norm}`;
        const postings = index.trigrams.get(key);
        if (!postings || postings.length < 2) continue;

        // Collect matching occurrences in OTHER distinct ayahs and compute max contiguous match length
        const otherByAyah = new Map<number, { startTokenIdx: number; len: number }>();
        for (const p of postings) {
          if (p.ayahIdx === aIdx) continue;
          const otherTokens = index.ayahs[p.ayahIdx].tokens;
          let len = 3;
          while (
            len < 12 &&
            i + len < tokens.length &&
            p.startTokenIdx + len < otherTokens.length &&
            tokens[i + len].norm === otherTokens[p.startTokenIdx + len].norm
          ) {
            len += 1;
          }
          const prev = otherByAyah.get(p.ayahIdx);
          if (!prev || len > prev.len) {
            otherByAyah.set(p.ayahIdx, { startTokenIdx: p.startTokenIdx, len });
          }
        }

        if (otherByAyah.size === 0) continue;

        // Choose the longest span length shared by at least one other ayah (preferring rich phrases)
        let bestLen = 3;
        for (const v of otherByAyah.values()) {
          if (v.len > bestLen) bestLen = v.len;
        }

        // If the max match is very long, check if keeping the longest shared span yields exact parallels
        const exactLongMatches: { ayahIdx: number; startTokenIdx: number; len: number }[] = [];
        for (const [oAyahIdx, info] of otherByAyah.entries()) {
          if (info.len >= bestLen) {
            exactLongMatches.push({ ayahIdx: oAyahIdx, startTokenIdx: info.startTokenIdx, len: info.len });
          }
        }

        candidates.push({
          start: i,
          length: bestLen,
          otherMatches: exactLongMatches,
        });

        // Also keep the 3-word base span when many more ayahs share the shorter core phrase
        if (bestLen > 3 && otherByAyah.size > exactLongMatches.length + 1) {
          const baseList = Array.from(otherByAyah.entries()).map(([oAyahIdx, info]) => ({
            ayahIdx: oAyahIdx,
            startTokenIdx: info.startTokenIdx,
            len: 3,
          }));
          candidates.push({ start: i, length: 3, otherMatches: baseList });
        }
      }

      // Greedy selection: longest phrases first, then earlier start, strictly non-overlapping
      candidates.sort((a, b) => b.length - a.length || a.start - b.start);

      for (const cand of candidates) {
        let overlap = false;
        for (let k = cand.start; k < cand.start + cand.length; k++) {
          if (used[k]) {
            overlap = true;
            break;
          }
        }
        if (overlap) continue;

        for (let k = cand.start; k < cand.start + cand.length; k++) {
          used[k] = true;
        }

        const normTokens = tokens.slice(cand.start, cand.start + cand.length).map((t) => t.norm);
        const phraseText = tokens
          .slice(cand.start, cand.start + cand.length)
          .map((t) => t.raw)
          .join(' ');

        const totalOccurrences = cand.otherMatches.length + 1;

        const occurrences = cand.otherMatches
          .slice(0, 24)
          .map((m) => {
            const oAyah = index.ayahs[m.ayahIdx];
            const snippetStart = Math.max(0, m.startTokenIdx - 2);
            const snippetEnd = Math.min(oAyah.tokens.length, m.startTokenIdx + cand.length + 3);
            const snippet = oAyah.tokens
              .slice(snippetStart, snippetEnd)
              .map((t) => t.raw)
              .join(' ');
            return {
              surahNumber: oAyah.surahNumber,
              surahName: oAyah.surahName,
              ayahNumber: oAyah.ayahNumber,
              page: oAyah.page,
              juz: oAyah.juz,
              snippet: `${snippetStart > 0 ? '... ' : ''}${snippet}${snippetEnd < oAyah.tokens.length ? ' ...' : ''}`,
            };
          });

        matches.push({
          id: `${verseKey}:${cand.start}:${cand.length}`,
          verseKey,
          phraseText,
          normTokens,
          colorIndex: colorCounter % 5,
          totalOccurrences,
          occurrences,
        });
        colorCounter += 1;
      }
    }

    const result = {
      pageNumber: pageNum,
      totalGroups: matches.length,
      matches,
    };
    cachedMutashabihatPages.set(pageNum, result);
    return res.json({ data: result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذر بناء فهرس المتشابهات حالياً.';
    return res.status(502).json({ error: msg });
  }
});

// High-Resolution Transparent Hafs Madinah Pages Proxy (maknon/Quran pages-hafs-high / pages-hafs)
app.get('/api/quran/image/:quality/:pageNumber', async (req, res) => {
  const quality = req.params.quality === 'std' ? 'std' : 'high';
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  const folders =
    quality === 'high' ? ['pages-hafs-high', 'pages-hafs'] : ['pages-hafs', 'pages-hafs-high'];

  for (const folder of folders) {
    const url = `https://raw.githubusercontent.com/maknon/Quran/main/${folder}/${pageNum}.png`;
    try {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (upstream.ok) {
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Content-Length', String(buffer.length));
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('X-Mushaf-Source', folder);
        return res.send(buffer);
      }
    } catch {
      // try next folder
    }
  }

  return res.status(502).json({ error: 'تعذر جلب صورة الصفحة المصوّرة حالياً.' });
});

// Official Quran Foundation API v4 — QCF V2 Exact 15-Line Word-by-Word Page Layout (Pages 1 - 604)
app.get('/api/quran/qcf/page/:pageNumber', async (req, res) => {
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  if (cachedQcfPages.has(pageNum)) {
    return res.json({ page: cachedQcfPages.get(pageNum) });
  }

  try {
    const qdcUrl = `https://api.qurancdn.com/api/qdc/verses/by_page/${pageNum}?mushaf=1&words=true&word_fields=code_v2,code_v1,line_number,text_uthmani,position,page_number,char_type_name&per_page=50`;
    let resp = await fetch(qdcUrl, { signal: AbortSignal.timeout(12000) });
    if (!resp.ok) {
      const fallbackUrl = `https://api.quran.com/api/v4/verses/by_page/${pageNum}?words=true&word_fields=code_v2,code_v1,line_number,text_uthmani,position,page_number,v2_page,char_type_name&per_page=50`;
      resp = await fetch(fallbackUrl, { signal: AbortSignal.timeout(12000) });
    }
    if (!resp.ok) {
      return res.status(502).json({ error: 'تعذر جلب إحداثيات الصفحة من واجهة Quran Foundation.' });
    }
    const json = (await resp.json()) as any;
    const verses: any[] = Array.isArray(json?.verses) ? json.verses : [];
    if (verses.length === 0) {
      return res.status(502).json({ error: 'لا توجد بيانات لهذه الصفحة.' });
    }

    const lineWordsMap = new Map<number, any[]>();
    const seenTokens = new Set<string>();
    const surahNumbersSet = new Set<number>();
    const specialLines = new Map<number, { type: 'surah_header' | 'bismillah'; surah_number: number }>();
    let splitSurahTop: number | undefined;

    // Exact 18 Madinah Mushaf (1421 AH / QCF V2 / mushaf=1) pages where line 15 holds the surah header banner
    // of the NEXT page's surah (verified across all 114 surahs: ayah 1 begins on line 2 of page+1, bismillah on line 1).
    const SPLIT_HEADER_NEXT_SURAH_BY_PREV_PAGE: Record<number, number> = {
      76: 4,   // النساء
      207: 10, // يونس
      331: 22, // الحج
      341: 23, // المؤمنون
      349: 24, // النور
      366: 26, // الشعراء
      376: 27, // النمل
      414: 32, // السجدة
      417: 33, // الأحزاب
      445: 37, // الصافات
      452: 38, // ص
      498: 45, // الجاثية
      506: 47, // محمد
      525: 53, // النجم
      548: 60, // الممتحنة
      555: 64, // التغابن
      557: 65, // الطلاق
      584: 80, // عبس
    };

    let firstActualVerseOnPage: any = null;

    for (const v of verses) {
      const verseKey: string = String(v?.verse_key || '1:1');
      const [sStr, aStr] = verseKey.split(':');
      const surahNumber = Number(sStr || 1);
      const ayahNumber = Number(aStr || 1);

      const rawWords: any[] = Array.isArray(v?.words) ? v.words : [];
      // Strictly keep ONLY words belonging to this exact QCF V2 page number (prevents cross-page overflow!)
      const wordsOnThisPage = rawWords.filter((w) => {
        const wPage = Number(w?.v2_page || w?.page_number || pageNum);
        return wPage === pageNum;
      });
      if (wordsOnThisPage.length === 0) continue;

      if (!firstActualVerseOnPage) firstActualVerseOnPage = v;
      surahNumbersSet.add(surahNumber);

      if (ayahNumber === 1) {
        const firstWordOnPage = wordsOnThisPage[0];
        // Only treat as Surah start if word #1 is actually on this page
        if (Number(firstWordOnPage?.position || 1) === 1) {
          const firstLine = Number(firstWordOnPage?.line_number || 1);
          const hasBismillah = surahNumber !== 1 && surahNumber !== 9;
          if (hasBismillah) {
            if (firstLine - 2 >= 1) {
              specialLines.set(firstLine - 2, { type: 'surah_header', surah_number: surahNumber });
            } else if (firstLine === 2 && pageNum > 1) {
              // Surah header sits on line 15 of the preceding page; expose split_surah_top for single-page mobile view
              splitSurahTop = surahNumber;
            }
            if (firstLine - 1 >= 1) {
              specialLines.set(firstLine - 1, { type: 'bismillah', surah_number: surahNumber });
            }
          } else if (firstLine - 1 >= 1) {
            specialLines.set(firstLine - 1, { type: 'surah_header', surah_number: surahNumber });
          }
        }
      }

      for (const w of wordsOnThisPage) {
        const lineNum = Number(w?.line_number || 1);
        const dedupeKey = `${verseKey}:${w?.position}:${w?.id}`;
        if (seenTokens.has(dedupeKey)) continue;
        seenTokens.add(dedupeKey);

        const token = {
          id: Number(w?.id || 0),
          position: Number(w?.position || 0),
          line_number: lineNum,
          page_number: pageNum,
          verse_key: verseKey,
          surah_number: surahNumber,
          ayah_number: ayahNumber,
          code_v2: String(w?.code_v2 || ''),
          code_v1: String(w?.code_v1 || ''),
          text_uthmani: String(w?.text_uthmani || w?.text || ''),
          char_type_name: String(w?.char_type_name || 'word'),
        };
        if (!lineWordsMap.has(lineNum)) lineWordsMap.set(lineNum, []);
        lineWordsMap.get(lineNum)!.push(token);
      }
    }

    // Place next page's surah header banner on empty line 15 (matches printed Madinah Mushaf 1421 AH)
    const nextSurahHeaderOnLine15 = SPLIT_HEADER_NEXT_SURAH_BY_PREV_PAGE[pageNum];
    if (nextSurahHeaderOnLine15 && !(lineWordsMap.get(15)?.length)) {
      specialLines.set(15, { type: 'surah_header', surah_number: nextSurahHeaderOnLine15 });
    }

    const isOpeningPage = pageNum === 1 || pageNum === 2;
    const maxLine = 15;
    const lines: any[] = [];

    for (let ln = 1; ln <= maxLine; ln++) {
      const sp = specialLines.get(ln);
      const words = lineWordsMap.get(ln) || [];
      if (sp && words.length === 0) {
        lines.push({
          line_number: ln,
          type: sp.type,
          surah_number: sp.surah_number,
          words: [],
        });
      } else if (words.length > 0) {
        words.sort(
          (a, b) =>
            a.surah_number - b.surah_number ||
            a.ayah_number - b.ayah_number ||
            a.position - b.position
        );
        lines.push({
          line_number: ln,
          type: 'words',
          words,
        });
      } else if (isOpeningPage) {
        // Omit empty top lines on illuminated opening pages 1–2 so content centers naturally
      } else {
        lines.push({
          line_number: ln,
          type: 'empty',
          words: [],
        });
      }
    }

    const firstVerse = firstActualVerseOnPage || verses[0];
    const pageData = {
      page_number: pageNum,
      juz_number: Number(firstVerse?.juz_number || 1),
      hizb_number: Number(firstVerse?.hizb_number || 1),
      rub_el_hizb_number: Number(firstVerse?.rub_el_hizb_number || 1),
      surah_numbers: Array.from(surahNumbersSet),
      is_opening_page: isOpeningPage,
      total_lines: lines.length,
      ...(splitSurahTop ? { split_surah_top: splitSurahTop } : {}),
      lines,
    };

    cachedQcfPages.set(pageNum, pageData);
    return res.json({ page: pageData });
  } catch {
    return res.status(502).json({ error: 'حدث خطأ أثناء جلب بيانات سطور مصحف المدينة (QCF V2).' });
  }
});

// Official King Fahd Complex Per-Page QCF V2 WOFF2 Font Proxy (p1.woff2 - p604.woff2)
app.get('/api/quran/qcf/font/:pageNumber', async (req, res) => {
  const pageNum = Number(req.params.pageNumber);
  if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 604) {
    return res.status(400).send('Invalid page number');
  }

  const urls = [
    `https://verses.quran.foundation/fonts/quran/hafs/v2/woff2/p${pageNum}.woff2`,
    `https://static.qurancdn.com/fonts/quran/hafs/v2/woff2/p${pageNum}.woff2`,
    `https://verses.quran.com/fonts/quran/hafs/v2/woff2/p${pageNum}.woff2`,
  ];

  for (const u of urls) {
    try {
      const upstream = await fetch(u, { signal: AbortSignal.timeout(10000) });
      if (upstream.ok) {
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Type', 'font/woff2');
        res.setHeader('Content-Length', String(buffer.length));
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.send(buffer);
      }
    } catch {
      // try fallback CDN
    }
  }

  return res.status(502).send('Unable to load QCF V2 font');
});

// Full-Quran Search (local verified Tanzil Uthmani dataset, instant offline search)
app.get('/api/quran/search', (req, res) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const cleaned = normalizeArabic(rawQuery);
  if (!cleaned || cleaned.length < 2) {
    return res.status(400).json({ error: 'يرجى إدخال حرفين على الأقل للبحث في القرآن الكريم.' });
  }

  const cacheKey = cleaned.slice(0, 80);
  if (cachedSearchResults.has(cacheKey)) {
    return res.json(cachedSearchResults.get(cacheKey));
  }

  try {
    const store = getVerifiedQuran();
    const matched: LocalSearchAyah[] = [];
    for (const a of store.allAyahs) {
      if (a.normalizedText.includes(cleaned)) {
        matched.push(a);
      }
    }

    const totalCount = matched.length;
    const matches = matched.slice(0, 30).map((a) => ({
      globalNumber: a.globalNumber,
      surahNumber: a.surah,
      surahName: a.surahName,
      numberInSurah: a.ayah,
      page: a.page,
      juz: a.juz,
      uthmaniText: a.text,
      simpleText: a.normalizedText,
    }));

    const payload = { query: rawQuery, totalCount, matches };
    cachedSearchResults.set(cacheKey, payload);
    return res.json(payload);
  } catch {
    return res.status(500).json({ error: 'حدث خطأ أثناء البحث في نص القرآن الكريم المحلي.' });
  }
});

// Scholarly Surah Info (Sabab al-Tasmiyah, Revelation Context, Themes)
app.get('/api/surah/info/:number', geminiRouteLimiter, async (req, res) => {
  const num = Number(req.params.number);
  if (!Number.isInteger(num) || num < 1 || num > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
  }

  const cacheKey = computeAiCacheKey({
    mode: 'surah_info',
    scope: 'surah',
    surahNumber: num,
    audience: 'default',
    promptVersion: SURAH_INFO_PROMPT_VERSION,
  });

  const cached = cachedSurahInfo.get(cacheKey);
  if (cached && cached.promptVersion === SURAH_INFO_PROMPT_VERSION) {
    console.log(`[ai-cache] HIT route=/api/surah/info/${num} key=${cacheKey.slice(0, 12)}`);
    return res.json({
      info: cached.value,
      source: 'cache',
      promptVersion: SURAH_INFO_PROMPT_VERSION,
    });
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: FRIENDLY_UNAVAILABLE_ERROR,
        retryable: false,
        code: 'CONFIG_ERROR',
        fallbackAvailable: true,
      });
    }

    const localMeta = localQuran?.surahMap.get(num);
    const rawName = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 60) : '';
    const surahName = rawName || localMeta?.name || `سورة رقم ${num}`;

    const { value: interaction } = await runWithGeminiQueueAndRetry(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: `قدّم بطاقة تعريفية علمية موجزة وموثوقة عن ${surahName} (رقم ${num} في المصحف الشريف) تتضمن:
1. reasonForName: سبب تسميتها المعتمد في كتب التفسير.
2. revelationContext: سياق نزولها (مكية أو مدنية، وأبرز سبب للنزول إن صحّ).
3. mainThemes: قائمة من 3 إلى 4 محاور رئيسية للسورة.
4. virtueOrNote: فضيلة ثابتة أو فائدة مهمة عند تلاوتها وتدبرها.
اكتب بأسلوب عربي فصيح واضح ودقيق.`,
          system_instruction: 'أنت عالم بالتفسير وعلوم القرآن تلتزم بالمعلومات الموثوقة المعتمدة وتبتعد عن الروايات الضعيفة.',
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                reasonForName: { type: 'string' },
                revelationContext: { type: 'string' },
                mainThemes: { type: 'array', items: { type: 'string' } },
                virtueOrNote: { type: 'string' },
              },
              required: ['reasonForName', 'revelationContext', 'mainThemes', 'virtueOrNote'],
            },
          },
        }),
      { label: `surah_info:${num}` }
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    const info = {
      surahNumber: num,
      reasonForName: parsed.reasonForName || '',
      revelationContext: parsed.revelationContext || '',
      mainThemes: Array.isArray(parsed.mainThemes) ? parsed.mainThemes : [],
      virtueOrNote: parsed.virtueOrNote || '',
    };
    cachedSurahInfo.set(cacheKey, {
      value: info,
      promptVersion: SURAH_INFO_PROMPT_VERSION,
      createdAt: Date.now(),
    });
    console.log(`[ai-cache] WRITE route=/api/surah/info/${num} key=${cacheKey.slice(0, 12)}`);
    return res.json({
      info,
      source: 'generated',
      promptVersion: SURAH_INFO_PROMPT_VERSION,
    });
  } catch (err) {
    if (cached) {
      return res.json({
        info: cached.value,
        source: 'cache',
        promptVersion: cached.promptVersion,
      });
    }
    const formatted = formatApiError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      retryable: formatted.retryable,
      code: formatted.code,
      fallbackAvailable: formatted.fallbackAvailable,
    });
  }
});

// ---------------------------------------------------------------------------
// 1b. Authentic Quran Recitation Audio Proxy (Al-Husary & Selected Reciters)
// ---------------------------------------------------------------------------
app.get('/api/quran/reciters', (_req, res) => {
  res.json({
    reciters: RECITERS.map(({ id, name, shortName, style, bestFor }) => ({
      id,
      name,
      shortName,
      style,
      bestFor,
    })),
  });
});

app.get('/api/quran/audio/:reciterId/:surah/:ayah', async (req, res) => {
  const { reciterId } = req.params;
  const surahNum = Number(req.params.surah);
  const ayahNum = Number(req.params.ayah);

  if (!Number.isInteger(surahNum) || surahNum < 1 || surahNum > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح.' });
  }
  if (!Number.isInteger(ayahNum) || ayahNum < 1 || ayahNum > 286) {
    return res.status(400).json({ error: 'رقم الآية غير صحيح.' });
  }

  const matched = RECITERS.find((r) => r.id === reciterId) || getReciterById('husary_muallim');
  const sss = String(surahNum).padStart(3, '0');
  const aaa = String(ayahNum).padStart(3, '0');

  const candidateFolders =
    matched.folder === 'Husary_128kbps'
      ? [matched.folder]
      : [matched.folder, 'Husary_128kbps'];

  for (const folder of candidateFolders) {
    const url = `https://everyayah.com/data/${folder}/${sss}${aaa}.mp3`;
    try {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (upstream.ok) {
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(buffer.length));
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('X-Reciter-Folder', folder);
        return res.send(buffer);
      }
    } catch {
      // try fallback folder
    }
  }

  return res.status(502).json({ error: 'تعذر جلب التلاوة الصوتية حالياً.' });
});

// ---------------------------------------------------------------------------
// 2. Smart Tasmi' Evaluation & Muhaffiz Correction
// ---------------------------------------------------------------------------
const MAX_TASMI_AUDIO_BASE64_LEN = 7_000_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/=\s]+$/;

app.post('/api/tasmi/evaluate', geminiRouteLimiter, tasmiJsonParser, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: FRIENDLY_UNAVAILABLE_ERROR,
        retryable: false,
        code: 'CONFIG_ERROR',
        fallbackAvailable: true,
      });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'بيانات الطلب غير صالحة.' });
    }

    const {
      surahName,
      surahNumber,
      ayahRange,
      expectedText,
      recitedText,
      audioBase64,
      audioMimeType,
      audience = 'adults',
      tasmiLevel = 'intermediate',
    } = req.body as Record<string, unknown>;

    if (typeof expectedText !== 'string' || !expectedText.trim() || expectedText.length > 12000) {
      return res.status(400).json({ error: 'النص القرآني المطلوب تسميعه غير صالح أو طويل جداً.' });
    }

    const safeAudience: 'kids' | 'adults' = audience === 'kids' ? 'kids' : 'adults';
    const safeTasmiLevel: 'beginner' | 'intermediate' | 'pro' =
      tasmiLevel === 'beginner' || tasmiLevel === 'pro' ? tasmiLevel : 'intermediate';
    const safeSurahName = typeof surahName === 'string' ? surahName.trim().slice(0, 60) : '';
    const safeAyahRange = typeof ayahRange === 'string' ? ayahRange.trim().slice(0, 40) : '';
    const safeSurahNumber =
      surahNumber !== undefined && surahNumber !== null
        ? Number(surahNumber)
        : undefined;
    if (
      safeSurahNumber !== undefined &&
      (!Number.isInteger(safeSurahNumber) || safeSurahNumber < 1 || safeSurahNumber > 114)
    ) {
      return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
    }

    if (recitedText !== undefined && (typeof recitedText !== 'string' || recitedText.length > 12000)) {
      return res.status(400).json({ error: 'نص التلاوة المُدخل غير صالح أو طويل جداً.' });
    }

    let finalTranscript = typeof recitedText === 'string' ? recitedText.trim() : '';
    let inputMode: 'audio' | 'text' = 'text';

    // Step 1: Transcribe voice recitation if audio provided
    if (audioBase64 !== undefined && audioBase64 !== null && audioBase64 !== '') {
      if (
        typeof audioBase64 !== 'string' ||
        audioBase64.length > MAX_TASMI_AUDIO_BASE64_LEN ||
        !BASE64_PATTERN.test(audioBase64)
      ) {
        return res.status(400).json({ error: 'ملف التسجيل الصوتي غير صالح أو يتجاوز الحجم المسموح.' });
      }
      inputMode = 'audio';
      const rawMime = typeof audioMimeType === 'string' ? audioMimeType.split(';')[0].trim().slice(0, 60) : '';
      const safeMime = rawMime.startsWith('audio/') ? rawMime : 'audio/webm';

      const transcribePrompt =
        safeTasmiLevel === 'beginner'
          ? 'اكتب ما تسمعه من تلاوة قرآنية باللغة العربية فقط دون إضافة كلمات من عندك. لا تكتب أي مقدمة أو شرح، فقط نص التلاوة المسموعة. إن كان التسجيل صامتاً تماماً أرجع عبارة فارغة.'
          : 'اكتب ما تسمعه من تلاوة قرآنية باللغة العربية فقط مع التشكيل الكامل (الفتحة والضمة والكسرة والشدة والسكون والتنوين) كما نطقها القارئ فعلاً وبأمانة تامة دون تصحيح أخطاء القارئ في الحروف أو الحركات ودون إضافة كلمات من عندك. لا تكتب أي مقدمة أو شرح، فقط نص التلاوة المسموعة. إن كان التسجيل صامتاً تماماً أرجع عبارة فارغة.';

      const { value: transcription } = await runWithGeminiQueueAndRetry(
        () =>
          audioAi.interactions.create({
            model: 'gemini-3.5-transcribe',
            input: [
              {
                type: 'audio',
                data: audioBase64,
                mime_type: safeMime,
              },
              {
                type: 'text',
                text: transcribePrompt,
              },
            ],
            store: false,
          }),
        { label: `tasmi_transcribe:${safeSurahNumber ?? 0}` }
      );

      const transcribedText = (transcription.output_text || '').trim();
      if (!transcribedText) {
        return res.status(422).json({
          error: 'لم نتمكن من سماع تلاوة واضحة في التسجيل. يرجى الاقتراب من الميكروفون والمحاولة مجدداً.',
          retryable: true,
        });
      }
      finalTranscript = transcribedText;
    }

    if (!finalTranscript) {
      return res.status(400).json({ error: 'يرجى تسجيل التلاوة صوتياً أو كتابة الآيات أولاً.' });
    }

    // Step 2: Deterministic word-by-word (and tashkeel for intermediate/pro) Arabic alignment
    const alignment = alignRecitationWords(expectedText.trim(), finalTranscript, safeTasmiLevel);
    const mistakeItems = alignment.alignedWords
      .filter((w) => w.status !== 'correct')
      .slice(0, 12);

    // Step 3: Muhaffiz coaching & Tajweed guidance via Gemini
    const audienceLabel =
      safeAudience === 'kids'
        ? 'طفل (استخدم أسلوباً لطيفاً، مشجعاً، دافئاً، وبسيطاً يبعث الفرح والحب لكتاب الله)'
        : 'بالغ / شاب (استخدم أسلوب محفظ قرآن كريم متمكن، رصين، مشجع، وعملي يجمع بين الطرق القديمة والحديثة)';

    const levelInstructions =
      safeTasmiLevel === 'beginner'
        ? 'مستوى التصحيح: مبتدئ — اعتبر مجرد نطق الكلمة إنجازاً حقيقياً ومحل تشجيع كبير، ولا تشدد في أخطاء التشكيل أو أحكام التجويد؛ ركّز فقط على الكلمات المفقودة أو المستبدلة تماماً بأسلوب تحفيزي دافئ.'
        : safeTasmiLevel === 'pro'
        ? 'مستوى التصحيح: احترافي — قيّم كَمُقرئ متقن يهتم بالنطق السليم للحروف والهمزات والتشكيل الدقيق (الرفع/النصب/الجر/الشدة/السكون/التنوين) مع تطبيق أحكام التجويد العملية لهذه الآيات (المدود، الغنة، القلقلة، الإدغام، الإخفاء، الإقلاب، التفخيم والترقيق، ومخارج الحروف).'
        : 'مستوى التصحيح: متوسط — أكّد على نطق الكلمة بالتشكيل المنضبط (الحركات والشدة والسكون والتنوين)، ووضّح بدقة كل خطأ تشكيل إن وُجد (موضوعه issueKind = "tashkeel").';

    const evalPrompt = `
أنت محفظ قرآن كريم خبير بأصول التلقين التقليدي وأحدث طرق التدريس العالمية (التكرار المتباعد، الاسترجاع النشط، الربط الذهني).
الفئة المستهدفة: ${audienceLabel}
${levelInstructions}
السورة: ${safeSurahName} (رقم ${safeSurahNumber ?? ''}) — النطاق: ${safeAyahRange}

النص القرآني الصحيح:
${expectedText.trim()}

ما قرأه / كتبه المتعلم:
${finalTranscript}

نتيجة المطابقة الدقيقة حسب المستوى (${safeTasmiLevel}):
- نسبة الدقة: ${alignment.accuracy}%
- عدد الكلمات الصحيحة: ${alignment.correctCount} من أصل ${alignment.totalExpectedWords}
- عدد أخطاء التشكيل المرصودة: ${alignment.diacriticIssuesCount}
- المواضع التي بها اختلاف أو نقص أو زيادة أو خطأ تشكيل:
${mistakeItems.length > 0 ? JSON.stringify(mistakeItems) : 'لا توجد أخطاء مرصودة في الكلمات — التسميع متقن!'}

مهمتك:
1. قدّم تقييماً أميناً ودقيقاً باللغة العربية الفصحى السلسة موافقاً لمستوى التصحيح المحدد.
2. لا تغيّر ولا تخترع أي نص قرآني؛ استشهد بالكلمات كما هي في النص الصحيح فقط.
3. قيّم الحفظ بدرجة sm2Quality من 0 إلى 5 متسقة مع الدقة (${alignment.accuracy}%).
4. وضّح أسباب الأخطاء إن وُجدت (في مستوى المبتدئ تجاوز الهفوات البسيطة، في المتوسط ركّز على أخطاء التشكيل والكلمات، في الاحترافي ركّز على النطق السليم والتشكيل والتجويد).
5. قدّم ملاحظتين إلى ثلاث ملاحظات تجويدية عملية تخص هذه الآيات تحديداً (مبسطة جداً للمبتدئ، متوسطة للمتوسط، ومفصلة ومُتقنة للاحترافي).
6. أعطِ نصيحة عملية للخطوة التالية تجمع بين طريقة السلف (التكرار والربط) والطريقة الحديثة (المراجعة المتباعدة أو الإخفاء المتدرج).
`.trim();

    const { value: interaction } = await runWithGeminiQueueAndRetry(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: evalPrompt,
          system_instruction:
            'أنت محفظ قرآن كريم أمين، لطيف، دقيق في التصحيح اللغوي والتجويدي، وتلتزم التزاماً تاماً بسلامة النص القرآني.',
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                overallRating: { type: 'string' },
                sm2Quality: { type: 'integer' },
                teacherPraise: { type: 'string' },
                summaryFeedback: { type: 'string' },
                mistakesExplanation: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      expectedWord: { type: 'string' },
                      spokenWord: { type: 'string' },
                      errorType: { type: 'string' },
                      tip: { type: 'string' },
                    },
                    required: ['expectedWord', 'spokenWord', 'errorType', 'tip'],
                  },
                },
                tajweedTips: {
                  type: 'array',
                  items: { type: 'string' },
                },
                nextStepAdvice: { type: 'string' },
              },
              required: [
                'overallRating',
                'sm2Quality',
                'teacherPraise',
                'summaryFeedback',
                'mistakesExplanation',
                'tajweedTips',
                'nextStepAdvice',
              ],
            },
          },
        }),
      { label: `tasmi_eval:${safeSurahNumber ?? 0}` }
    );

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    // Deterministic SM-2 quality derived strictly from alignment accuracy (ignores model value)
    const deterministicQuality = deriveSm2QualityFromAccuracy(alignment.accuracy);
    const { items: verifiedMistakes, removedCount: removedMistakeQuotes } = sanitizeTasmiMistakes(
      parsed.mistakesExplanation,
      expectedText.trim()
    );
    if (removedMistakeQuotes > 0) {
      console.log(
        `[quote-check] route=/api/tasmi/evaluate removedUnverifiedMistakes=${removedMistakeQuotes}`
      );
    }

    return res.json({
      source: 'generated',
      promptVersion: TASMI_PROMPT_VERSION,
      result: {
        transcript: finalTranscript,
        accuracy: alignment.accuracy,
        alignedWords: alignment.alignedWords,
        correctCount: alignment.correctCount,
        totalExpectedWords: alignment.totalExpectedWords,
        diacriticIssuesCount: alignment.diacriticIssuesCount,
        tasmiLevel: safeTasmiLevel,
        overallRating: parsed.overallRating || (alignment.accuracy >= 90 ? 'ممتاز ومتقن' : 'جيد جداً'),
        sm2Quality: deterministicQuality,
        teacherPraise: parsed.teacherPraise || 'بارك الله في همتك ومحاولتك الطيبة!',
        summaryFeedback: parsed.summaryFeedback || `بلغت دقة تسميعك ${alignment.accuracy}%.`,
        mistakesExplanation: verifiedMistakes,
        tajweedTips: Array.isArray(parsed.tajweedTips) ? parsed.tajweedTips : [],
        nextStepAdvice: parsed.nextStepAdvice || 'كرر الآيات ثلاث مرات متصلة ثم أعد التسميع غيباً.',
        inputMode,
      },
    });
  } catch (err) {
    const formatted = formatApiError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      retryable: formatted.retryable,
      code: formatted.code,
      fallbackAvailable: formatted.fallbackAvailable,
    });
  }
});

// ---------------------------------------------------------------------------
// 3. Modern Meaning Explanation, Storytelling, Word Breakdown & Memory Anchors
// ---------------------------------------------------------------------------
const ALLOWED_EXPLAIN_MODES = new Set(['modern', 'story', 'words', 'tajweed', 'mindmap']);
const ALLOWED_EXPLAIN_SCOPES = new Set(['ayah', 'surah', 'page', 'passage']);

app.post('/api/explain', geminiRouteLimiter, async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'بيانات الطلب غير صالحة.' });
  }

  const {
    surahName,
    surahNumber,
    ayahNumber,
    ayahText,
    audience = 'adults',
    mode = 'modern',
    scope = 'ayah',
    pageNumber,
    startAyah,
    endAyah,
    ayahsText,
  } = req.body as Record<string, unknown>;

  if (typeof mode !== 'string' || !ALLOWED_EXPLAIN_MODES.has(mode)) {
    return res.status(400).json({ error: 'نوع الشرح المطلوب غير مدعوم.' });
  }
  if (audience !== 'kids' && audience !== 'adults') {
    return res.status(400).json({ error: 'الفئة المستهدفة غير صالحة.' });
  }
  if (typeof scope !== 'string' || !ALLOWED_EXPLAIN_SCOPES.has(scope)) {
    return res.status(400).json({ error: 'نطاق الشرح غير صالح.' });
  }
  if (surahName !== undefined && (typeof surahName !== 'string' || surahName.length > 60)) {
    return res.status(400).json({ error: 'اسم السورة غير صالح.' });
  }
  if (ayahText !== undefined && (typeof ayahText !== 'string' || ayahText.length > 4000)) {
    return res.status(400).json({ error: 'نص الآية يتجاوز الطول المسموح.' });
  }
  if (ayahsText !== undefined && (typeof ayahsText !== 'string' || ayahsText.length > 25000)) {
    return res.status(400).json({ error: 'نص النطاق يتجاوز الطول المسموح.' });
  }

  const normalizedScope: 'ayah' | 'surah' | 'page' | 'passage' =
    mode === 'mindmap' && (scope === 'surah' || scope === 'page' || scope === 'passage')
      ? scope
      : 'ayah';

  const numericSurah = Number(surahNumber);
  if (!Number.isInteger(numericSurah) || numericSurah < 1 || numericSurah > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
  }

  const numericAyah = ayahNumber !== undefined ? Number(ayahNumber) : 1;
  if (!Number.isInteger(numericAyah) || numericAyah < 1 || numericAyah > 286) {
    return res.status(400).json({ error: 'رقم الآية غير صحيح.' });
  }

  const numericPage = pageNumber !== undefined ? Number(pageNumber) : 0;
  if (normalizedScope === 'page' && (!Number.isInteger(numericPage) || numericPage < 1 || numericPage > 604)) {
    return res.status(400).json({ error: 'رقم الصفحة غير صحيح (1 - 604).' });
  }

  const numericStart =
    normalizedScope === 'passage'
      ? Number(startAyah) || 1
      : normalizedScope === 'surah'
        ? 1
        : numericAyah;
  const numericEnd =
    normalizedScope === 'passage'
      ? Number(endAyah) || numericStart
      : normalizedScope === 'surah'
        ? (localQuran?.surahMap.get(numericSurah)?.numberOfAyahs ?? 286)
        : numericAyah;

  if (
    !Number.isInteger(numericStart) ||
    !Number.isInteger(numericEnd) ||
    numericStart < 1 ||
    numericEnd < numericStart ||
    numericEnd > 286
  ) {
    return res.status(400).json({ error: 'نطاق الآيات غير صحيح.' });
  }

  const cacheKey = computeAiCacheKey({
    mode,
    scope: normalizedScope,
    surahNumber: numericSurah,
    startAyah: numericStart,
    endAyah: numericEnd,
    pageNumber: normalizedScope === 'page' ? numericPage : undefined,
    audience,
    promptVersion: EXPLAIN_PROMPT_VERSION,
  });

  // Check shared cache BEFORE calling Gemini
  const cached = aiExplainCache.get(cacheKey);
  if (cached && cached.promptVersion === EXPLAIN_PROMPT_VERSION) {
    console.log(
      `[ai-cache] HIT route=/api/explain mode=${mode} scope=${normalizedScope} surah=${numericSurah} key=${cacheKey.slice(0, 12)}`
    );
    return res.json({
      explanation: cached.value,
      source: 'cache',
      promptVersion: EXPLAIN_PROMPT_VERSION,
    });
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: FRIENDLY_UNAVAILABLE_ERROR,
        retryable: false,
        code: 'CONFIG_ERROR',
        fallbackAvailable: true,
      });
    }

    let targetText =
      typeof ayahsText === 'string' && ayahsText.trim()
        ? ayahsText.trim()
        : typeof ayahText === 'string'
          ? ayahText.trim()
          : '';

    // Load authoritative Uthmani text from local verified Quran store for surah/passage/page mindmaps
    if (
      mode === 'mindmap' &&
      (normalizedScope === 'surah' || normalizedScope === 'passage') &&
      !targetText &&
      localQuran
    ) {
      const list = localQuran.ayahsBySurah.get(numericSurah) || [];
      const filtered =
        normalizedScope === 'passage'
          ? list.filter((a) => a.ayah >= numericStart && a.ayah <= numericEnd)
          : list;
      if (filtered.length > 0) {
        targetText = filtered.map((a) => `(${a.ayah}) ${a.text}`).join(' ');
      }
    }

    if (
      mode === 'mindmap' &&
      normalizedScope === 'page' &&
      !targetText &&
      localQuran
    ) {
      const pageAyahs = localQuran.allAyahs.filter((a) => a.page === numericPage);
      if (pageAyahs.length > 0) {
        targetText = pageAyahs.map((a) => `(${a.surahName} ${a.ayah}) ${a.text}`).join(' ');
      }
    }

    if (!targetText && localQuran && normalizedScope === 'ayah') {
      const found = localQuran.ayahsBySurah.get(numericSurah)?.find((a) => a.ayah === numericAyah);
      if (found) targetText = found.text;
    }

    if (!targetText) {
      return res.status(400).json({ error: 'يرجى تحديد الآية أو النطاق المراد شرحه.' });
    }

    const safeSurahName =
      typeof surahName === 'string' && surahName.trim()
        ? surahName.trim()
        : localQuran?.surahMap.get(numericSurah)?.name || `سورة ${numericSurah}`;

    const MAX_TARGET_CHARS = 18000;
    let promptQuranText = targetText;
    if (targetText.length > MAX_TARGET_CHARS) {
      if (mode === 'mindmap' && normalizedScope === 'surah' && localQuran) {
        const list = localQuran.ayahsBySurah.get(numericSurah) || [];
        const chunks: string[] = [];
        const stride = Math.max(1, Math.ceil((targetText.length / MAX_TARGET_CHARS) * 1.15));
        for (let i = 0; i < list.length; i++) {
          if (i < 12 || i >= list.length - 8 || i % stride === 0) {
            chunks.push(`(${list[i].ayah}) ${list[i].text}`);
          }
        }
        promptQuranText = chunks.join(' ').slice(0, MAX_TARGET_CHARS);
      } else {
        promptQuranText = `${targetText.slice(0, 6000)}\n...\n${targetText.slice(
          Math.floor(targetText.length / 2) - 3000,
          Math.floor(targetText.length / 2) + 3000
        )}\n...\n${targetText.slice(-5000)}`;
      }
    }

    const audienceDesc =
      audience === 'kids'
        ? 'طفل بين 6 و12 سنة (لغة مشرقة، سهلة، أمثلة من حياته اليومية ومدرسته وأسرته، بدون تعقيد لغوي)'
        : 'بالغ / دارس (توضيح دقيق للمعاني من أمهات التفاسير الموثوقة كالميسر والسعدي، مع تطبيق عملي معاصر وربط دلالي)';

    const modeFocus: Record<string, string> = {
      modern: 'وضّح معنى الآية بأحدث أساليب التعليم الحديثة: التشبيه العملي، الترابط الذهني، والتطبيق في حياة اليوم.',
      story: 'اشرح الآية بأسلوب قصصي مؤثر أو سياق نزول مختصر يرسّخ معناها في القلب والذاكرة.',
      words: 'ركز على تفكيك مفردات الآية كلمة بكلمة مع صورة ذهنية مساعدة لتثبيت كل كلمة.',
      tajweed: 'ركز على أحكام التجويد الأساسية الظاهرة في هذه الآية وكيفية نطقها السليم خطوة بخطوة.',
      mindmap: 'قدّم خريطة ذهنية نصية متسلسلة تربط هذه الآية بما قبلها وتلخص محاورها لتيسير الحفظ بالربط.',
    };

    let scopeHeader = `السورة: ${safeSurahName} (رقم ${numericSurah}) — الآية رقم ${numericAyah}`;
    let focusInstruction = modeFocus[mode] || modeFocus.modern;

    if (mode === 'mindmap' && normalizedScope === 'surah') {
      scopeHeader = `السورة كاملة: ${safeSurahName} (رقم ${numericSurah})`;
      focusInstruction =
        'أنشئ خريطة ربط ذهنية شاملة للسورة كاملة من أولها إلى آخرها: قسّم السورة إلى محاور/مقاطع موضوعية متسلسلة في حقل linkMapSteps (من 4 إلى 8 محاور)، بحيث يذكر كل محور عنوانه (label)، ونطاق آياته (range)، وفكرته الجامعة (theme)، والرابط الموضوعي أو اللفظي الذي ينقل منه إلى المحور التالي (connection)، وأبرز الكلمات المفتاحية أو مطلع المقطع (anchorWords). واذكر في memoryAnchor الخيط الناظم للسورة كاملة.';
    } else if (mode === 'mindmap' && normalizedScope === 'page') {
      scopeHeader = `صفحة كاملة من مصحف المدينة: صفحة ${numericPage} (السورة الرئيسية: ${safeSurahName})`;
      focusInstruction =
        'أنشئ خريطة ربط ذهنية لآيات هذه الصفحة كاملة بالترتيب: قسّم الصفحة إلى حلقات/فقرات مترابطة في حقل linkMapSteps (من 3 إلى 6 خطوات)، واذكر بداية الصفحة وختامها وكيف تنتقل كل فقرة إلى التي تليها مع الكلمات المفتاحية للتثبيت (anchorWords). واذكر في memoryAnchor ملخص ربط الصفحة كاملة بما قبلها وما بعدها.';
    } else if (mode === 'mindmap' && normalizedScope === 'passage') {
      scopeHeader = `مقطع محدد من سورة ${safeSurahName} (رقم ${numericSurah}) — من الآية ${numericStart} إلى الآية ${numericEnd}`;
      focusInstruction =
        'أنشئ خريطة ربط ذهنية مركّزة لهذا المقطع المحدد بالترتيب: قسّم المقطع إلى خطوات ربط متسلسلة في حقل linkMapSteps (من 2 إلى 6 خطوات)، مع إبراز الرابط اللفظي والمعنوي بين كل آية أو مجموعة آيات والتي تليها (connection)، ومطلع كل خطوة (anchorWords). واذكر في memoryAnchor جملة ذهنية واحدة تربط بداية المقطع بوسطه وخاتمته.';
    }

    const prompt = `
${scopeHeader}
النص القرآني:
${promptQuranText}

الفئة المستهدفة: ${audienceDesc}
التركيز المطلوب: ${focusInstruction}

ملاحظة لـ linkMapSteps: إذا كان المطلوب خريطة ربط (mindmap) فاملأ linkMapSteps بخطوات ربط واضحة ومرتبة، وإلا فاتركها مصفوفة فارغة [].
أعدّ شرحاً تعليمياً منظماً وموثوقاً ودقيقاً باللغة العربية يتجنب الإطالة المملة ويجمع بين أصالة التفسير الموثوق وحداثة توصيل المعلومة.
`.trim();

    const { value: interaction } = await runWithGeminiQueueAndRetry(
      () =>
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction:
            'أنت معلم قرآن وتفسير وتجويد خبير تجمع بين المنهج العلمي الموثوق وأحدث طرق التعليم البصري والقصصي والذهني.',
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                simpleMeaning: { type: 'string' },
                storyOrContext: { type: 'string' },
                wordMeanings: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      word: { type: 'string' },
                      meaning: { type: 'string' },
                      visualCue: { type: 'string' },
                    },
                    required: ['word', 'meaning', 'visualCue'],
                  },
                },
                tajweedHighlights: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      rule: { type: 'string' },
                      example: { type: 'string' },
                      howToRead: { type: 'string' },
                    },
                    required: ['rule', 'example', 'howToRead'],
                  },
                },
                modernApplication: { type: 'string' },
                memoryAnchor: { type: 'string' },
                reflectionQuestion: { type: 'string' },
                linkMapSteps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' },
                      range: { type: 'string' },
                      theme: { type: 'string' },
                      connection: { type: 'string' },
                      anchorWords: { type: 'string' },
                    },
                    required: ['label', 'range', 'theme', 'connection', 'anchorWords'],
                  },
                },
              },
              required: [
                'title',
                'simpleMeaning',
                'storyOrContext',
                'wordMeanings',
                'tajweedHighlights',
                'modernApplication',
                'memoryAnchor',
                'reflectionQuestion',
                'linkMapSteps',
              ],
            },
          },
        }),
      { label: `explain:${numericSurah}:${numericStart}-${numericEnd}:${mode}` }
    );

    const rawParsed = JSON.parse(interaction.output_text?.trim() || '{}') as Record<string, unknown>;
    const verifiedParsed = sanitizeExplanationQuotes(rawParsed, targetText);
    const qv = verifiedParsed.quoteVerification as QuoteVerificationSummary | undefined;
    if (qv && (qv.removedWords > 0 || qv.removedTajweed > 0 || qv.clearedAnchors > 0)) {
      console.log(
        `[quote-check] route=/api/explain surah=${numericSurah} removedWords=${qv.removedWords} removedTajweed=${qv.removedTajweed} clearedAnchors=${qv.clearedAnchors}`
      );
    }

    aiExplainCache.set(cacheKey, {
      value: verifiedParsed,
      promptVersion: EXPLAIN_PROMPT_VERSION,
      createdAt: Date.now(),
    });
    console.log(
      `[ai-cache] WRITE route=/api/explain mode=${mode} scope=${normalizedScope} surah=${numericSurah} key=${cacheKey.slice(0, 12)}`
    );
    return res.json({
      explanation: verifiedParsed,
      source: 'generated',
      promptVersion: EXPLAIN_PROMPT_VERSION,
    });
  } catch (err) {
    if (cached) {
      return res.json({
        explanation: cached.value,
        source: 'cache',
        promptVersion: cached.promptVersion,
      });
    }
    const formatted = formatApiError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      retryable: formatted.retryable,
      code: formatted.code,
      fallbackAvailable: formatted.fallbackAvailable,
    });
  }
});

// ---------------------------------------------------------------------------
// 4. Teacher Helper Voice TTS (Talqin Audio via Gemini 3.8 Flash Lite TTS)
// ---------------------------------------------------------------------------
app.post('/api/quran/tts', geminiRouteLimiter, async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'بيانات الطلب غير صالحة.' });
  }

  const { text, audience = 'adults' } = req.body as Record<string, unknown>;
  if (typeof text !== 'string' || !text.trim() || text.length > 600) {
    return res.status(400).json({ error: 'النص المطلوب قراءته غير صالح أو يتجاوز 600 حرف.' });
  }
  const safeAudience: 'kids' | 'adults' = audience === 'kids' ? 'kids' : 'adults';
  const safeText = text.trim();

  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({ mode: 'tts', text: safeText, audience: safeAudience, promptVersion: TTS_PROMPT_VERSION }))
    .digest('hex');

  const cached = cachedTtsAudio.get(cacheKey);
  if (cached && cached.promptVersion === TTS_PROMPT_VERSION) {
    console.log(`[ai-cache] HIT route=/api/quran/tts key=${cacheKey.slice(0, 12)}`);
    return res.json({
      ...cached.value,
      source: 'cache',
      promptVersion: TTS_PROMPT_VERSION,
    });
  }

  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: FRIENDLY_UNAVAILABLE_ERROR,
        retryable: false,
        code: 'CONFIG_ERROR',
        fallbackAvailable: true,
      });
    }

    const style =
      safeAudience === 'kids'
        ? 'Warm, gentle, slow and clear Arabic Quran teacher reading carefully for a child to repeat'
        : 'Calm, dignified, slow and articulate Arabic teacher reading clearly with measured pauses for memorization';

    const { value: interaction } = await runWithGeminiQueueAndRetry(
      () =>
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: safeText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                language: 'ar-SA',
                voice: 'Charon',
              },
            ],
          },
          store: false,
        }),
      { label: 'tts' }
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return res.status(503).json({
        error: FRIENDLY_UNAVAILABLE_ERROR,
        retryable: true,
        code: 'UNAVAILABLE',
        fallbackAvailable: true,
      });
    }

    const payload = {
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    };
    cachedTtsAudio.set(cacheKey, {
      value: payload,
      promptVersion: TTS_PROMPT_VERSION,
      createdAt: Date.now(),
    });
    console.log(`[ai-cache] WRITE route=/api/quran/tts key=${cacheKey.slice(0, 12)}`);

    return res.json({
      ...payload,
      source: 'generated',
      promptVersion: TTS_PROMPT_VERSION,
    });
  } catch (err) {
    if (cached) {
      return res.json({
        ...cached.value,
        source: 'cache',
        promptVersion: cached.promptVersion,
      });
    }
    const formatted = formatApiError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      retryable: formatted.retryable,
      code: formatted.code,
      fallbackAvailable: formatted.fallbackAvailable,
    });
  }
});

// ---------------------------------------------------------------------------
// 5. Authentic Tafsirs Proxy (Quran.com API v4 — Dynamic Slug Resolution)
// ---------------------------------------------------------------------------
export const ALLOWED_TAFSIR_SLUGS = [
  'ar-tafsir-al-tabari',
  'ar-tafseer-al-qurtubi',
  'ar-tafsir-muyassar',
  'ar-tafseer-al-saddi',
] as const;

export type AuthenticTafsirSlug = (typeof ALLOWED_TAFSIR_SLUGS)[number];
const ALLOWED_TAFSIR_SLUG_SET = new Set<string>(ALLOWED_TAFSIR_SLUGS);

interface TafsirDisplayDefaults {
  shortLabel: string;
  bookTitle: string;
  authorFallback: string;
  estimatedFullSizeMb: number;
  avgBytesPerAyah: number;
  isLarge: boolean;
}

const TAFSIR_DISPLAY_DEFAULTS: Record<AuthenticTafsirSlug, TafsirDisplayDefaults> = {
  'ar-tafsir-al-tabari': {
    shortLabel: 'الطبري',
    bookTitle: 'جامع البيان عن تأويل آي القرآن (تفسير الطبري)',
    authorFallback: 'الإمام أبو جعفر محمد بن جرير الطبري',
    estimatedFullSizeMb: 22,
    avgBytesPerAyah: 3600,
    isLarge: true,
  },
  'ar-tafseer-al-qurtubi': {
    shortLabel: 'القرطبي',
    bookTitle: 'الجامع لأحكام القرآن (تفسير القرطبي)',
    authorFallback: 'الإمام أبو عبد الله محمد بن أحمد القرطبي',
    estimatedFullSizeMb: 18,
    avgBytesPerAyah: 2900,
    isLarge: true,
  },
  'ar-tafsir-muyassar': {
    shortLabel: 'الميسّر',
    bookTitle: 'التفسير الميسّر',
    authorFallback: 'نخبة من العلماء — مجمع الملك فهد لطباعة المصحف الشريف',
    estimatedFullSizeMb: 2,
    avgBytesPerAyah: 340,
    isLarge: false,
  },
  'ar-tafseer-al-saddi': {
    shortLabel: 'السعدي',
    bookTitle: 'تيسير الكريم الرحمن في تفسير كلام المنان (تفسير السعدي)',
    authorFallback: 'الشيخ عبد الرحمن بن ناصر السعدي',
    estimatedFullSizeMb: 5,
    avgBytesPerAyah: 850,
    isLarge: false,
  },
};

export interface ResolvedTafsirCatalogItem {
  slug: AuthenticTafsirSlug;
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

const QURAN_COM_API_BASE = 'https://api.quran.com/api/v4';
const TAFSIR_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;

let cachedTafsirCatalog: {
  items: ResolvedTafsirCatalogItem[];
  bySlug: Map<AuthenticTafsirSlug, ResolvedTafsirCatalogItem>;
  fetchedAt: number;
} | null = null;

const cachedTafsirAyah = new BoundedMap<string, Record<string, unknown>>(1500);
const cachedTafsirSurah = new BoundedMap<string, Record<string, unknown>>(120);

/**
 * Optional server-side auth headers for Quran Foundation authenticated gateway.
 * The public api.quran.com/api/v4 endpoints currently work without credentials.
 */
function getQuranComHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const authToken = process.env.QURAN_COM_AUTH_TOKEN?.trim();
  const clientId = process.env.QURAN_COM_CLIENT_ID?.trim();
  if (authToken) headers['x-auth-token'] = authToken;
  if (clientId) headers['x-client-id'] = clientId;
  return headers;
}

// Polite upstream throttle queue (max 2 concurrent requests, >=120ms spacing)
const MAX_CONCURRENT_TAFSIR = 2;
const MIN_TAFSIR_GAP_MS = 120;
let activeTafsirCalls = 0;
let lastTafsirStartMs = 0;
const tafsirWaitQueue: Array<() => void> = [];

async function acquireTafsirSlot(): Promise<void> {
  if (activeTafsirCalls < MAX_CONCURRENT_TAFSIR) {
    activeTafsirCalls += 1;
  } else {
    await new Promise<void>((resolve) => {
      tafsirWaitQueue.push(() => {
        activeTafsirCalls += 1;
        resolve();
      });
    });
  }
  const now = Date.now();
  const wait = Math.max(0, MIN_TAFSIR_GAP_MS - (now - lastTafsirStartMs));
  if (wait > 0) await defaultSleep(wait);
  lastTafsirStartMs = Date.now();
}

function releaseTafsirSlot(): void {
  activeTafsirCalls = Math.max(0, activeTafsirCalls - 1);
  const next = tafsirWaitQueue.shift();
  if (next) next();
}

async function fetchQuranComJson<T>(url: string, maxRetries = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    await acquireTafsirSlot();
    let released = false;
    const releaseOnce = () => {
      if (!released) {
        released = true;
        releaseTafsirSlot();
      }
    };
    try {
      const resp = await fetch(url, {
        headers: getQuranComHeaders(),
        signal: AbortSignal.timeout(15000),
      });
      if ((resp.status === 429 || resp.status >= 500) && attempt < maxRetries - 1) {
        const retryHeader = resp.headers.get('retry-after');
        const retrySec = retryHeader ? Number(retryHeader) : NaN;
        const waitMs = Number.isFinite(retrySec) && retrySec >= 0
          ? Math.min(10000, Math.round(retrySec * 1000))
          : 500 * Math.pow(2, attempt) + Math.round(Math.random() * 250);
        releaseOnce();
        await defaultSleep(waitMs);
        continue;
      }
      if (!resp.ok) {
        throw new Error(`Quran.com API v4 responded with status ${resp.status}`);
      }
      return (await resp.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries - 1) {
        releaseOnce();
        await defaultSleep(500 * Math.pow(2, attempt));
        continue;
      }
      throw err;
    } finally {
      releaseOnce();
    }
  }
  throw lastErr;
}

export async function resolveTafsirCatalog(forceRefresh = false): Promise<{
  items: ResolvedTafsirCatalogItem[];
  bySlug: Map<AuthenticTafsirSlug, ResolvedTafsirCatalogItem>;
  missingSlugs: AuthenticTafsirSlug[];
}> {
  if (
    !forceRefresh &&
    cachedTafsirCatalog &&
    Date.now() - cachedTafsirCatalog.fetchedAt < TAFSIR_CATALOG_TTL_MS
  ) {
    const missingSlugs = ALLOWED_TAFSIR_SLUGS.filter((s) => !cachedTafsirCatalog!.bySlug.has(s));
    return {
      items: cachedTafsirCatalog.items,
      bySlug: cachedTafsirCatalog.bySlug,
      missingSlugs,
    };
  }

  const json = await fetchQuranComJson<{
    tafsirs?: Array<{
      id?: number;
      name?: string;
      author_name?: string;
      slug?: string;
      language_name?: string;
      translated_name?: { name?: string };
    }>;
  }>(`${QURAN_COM_API_BASE}/resources/tafsirs?language=ar`);

  const rawList = Array.isArray(json.tafsirs) ? json.tafsirs : [];
  const bySlug = new Map<AuthenticTafsirSlug, ResolvedTafsirCatalogItem>();
  const items: ResolvedTafsirCatalogItem[] = [];
  const missingSlugs: AuthenticTafsirSlug[] = [];

  for (const slug of ALLOWED_TAFSIR_SLUGS) {
    const matched = rawList.find((t) => t.slug === slug);
    if (!matched || typeof matched.id !== 'number') {
      missingSlugs.push(slug);
      continue;
    }
    const defaults = TAFSIR_DISPLAY_DEFAULTS[slug];
    const upstreamAuthor = typeof matched.author_name === 'string' ? matched.author_name.trim() : '';
    const hasFullArabicAuthor = /[\u0600-\u06FF]/.test(upstreamAuthor) && upstreamAuthor.length >= 10;
    const resolved: ResolvedTafsirCatalogItem = {
      slug,
      resourceId: matched.id,
      name: String(matched.name || defaults.bookTitle),
      translatedName: String(matched.translated_name?.name || defaults.shortLabel),
      shortLabel: defaults.shortLabel,
      bookTitle: defaults.bookTitle,
      author: hasFullArabicAuthor ? upstreamAuthor : defaults.authorFallback,
      sourceName: 'Quran.com API v4',
      sourceUrl: QURAN_COM_API_BASE,
      estimatedFullSizeMb: defaults.estimatedFullSizeMb,
      avgBytesPerAyah: defaults.avgBytesPerAyah,
      isLarge: defaults.isLarge,
    };
    bySlug.set(slug, resolved);
    items.push(resolved);
  }

  cachedTafsirCatalog = {
    items,
    bySlug,
    fetchedAt: Date.now(),
  };

  return { items, bySlug, missingSlugs };
}

export async function fetchTafsirAyahData(
  slug: AuthenticTafsirSlug,
  surah: number,
  ayah: number
): Promise<Record<string, unknown>> {
  const cacheKey = `${slug}:${surah}:${ayah}`;
  const hit = cachedTafsirAyah.get(cacheKey);
  if (hit) {
    return { ...hit, cache: 'hit' };
  }

  const catalog = await resolveTafsirCatalog();
  const meta = catalog.bySlug.get(slug);
  if (!meta) {
    throw new Error(`المصدر ${slug} غير متوفر حالياً في قائمة تفاسير Quran.com API v4.`);
  }

  const json = await fetchQuranComJson<{
    tafsir?: {
      resource_id?: number;
      text?: string;
      verse_key?: string;
      slug?: string;
    };
  }>(`${QURAN_COM_API_BASE}/tafsirs/${encodeURIComponent(slug)}/by_ayah/${surah}:${ayah}`);

  const rawText = typeof json.tafsir?.text === 'string' ? json.tafsir.text.trim() : '';
  const payload = {
    slug,
    resourceId: meta.resourceId,
    bookName: meta.bookTitle,
    author: meta.author,
    source: meta.sourceName,
    sourceUrl: meta.sourceUrl,
    surah,
    ayah,
    text: rawText,
    available: rawText.length > 0,
  };
  cachedTafsirAyah.set(cacheKey, payload);
  return { ...payload, cache: 'miss' };
}

export async function fetchTafsirSurahData(
  slug: AuthenticTafsirSlug,
  surah: number
): Promise<Record<string, unknown>> {
  const cacheKey = `${slug}:${surah}`;
  const hit = cachedTafsirSurah.get(cacheKey);
  if (hit) {
    return { ...hit, cache: 'hit' };
  }

  const catalog = await resolveTafsirCatalog();
  const meta = catalog.bySlug.get(slug);
  if (!meta) {
    throw new Error(`المصدر ${slug} غير متوفر حالياً في قائمة تفاسير Quran.com API v4.`);
  }

  const expectedAyahs =
    localQuran?.surahMap.get(surah)?.numberOfAyahs ??
    (await (async () => {
      try {
        const s = loadAndVerifyLocalQuran();
        return s.surahMap.get(surah)?.numberOfAyahs ?? 0;
      } catch {
        return 0;
      }
    })());

  const ayahTextMap = new Map<number, string>();
  let page = 1;
  let totalPages = 1;
  const MAX_PAGES_SAFETY = 10;

  while (page <= totalPages && page <= MAX_PAGES_SAFETY) {
    const json = await fetchQuranComJson<{
      tafsirs?: Array<{
        verse_key?: string;
        text?: string;
      }>;
      pagination?: {
        total_pages?: number;
        next_page?: number | null;
      };
    }>(`${QURAN_COM_API_BASE}/tafsirs/${encodeURIComponent(slug)}/by_chapter/${surah}?per_page=50&page=${page}`);

    const list = Array.isArray(json.tafsirs) ? json.tafsirs : [];
    for (const item of list) {
      const vk = typeof item.verse_key === 'string' ? item.verse_key : '';
      const [sStr, aStr] = vk.split(':');
      const sNum = Number(sStr);
      const aNum = Number(aStr);
      if (sNum !== surah || !Number.isInteger(aNum) || aNum < 1) continue;
      const text = typeof item.text === 'string' ? item.text.trim() : '';
      if (text.length > 0 && !ayahTextMap.has(aNum)) {
        ayahTextMap.set(aNum, text);
      }
    }

    const upstreamTotalPages = Number(json.pagination?.total_pages || 1);
    totalPages = Number.isInteger(upstreamTotalPages) && upstreamTotalPages >= 1
      ? Math.min(MAX_PAGES_SAFETY, upstreamTotalPages)
      : 1;
    if (!json.pagination?.next_page && page >= totalPages) break;
    page += 1;
  }

  const finalExpected =
    expectedAyahs > 0
      ? expectedAyahs
      : Math.max(0, ...Array.from(ayahTextMap.keys()));

  const ayahs: Array<{ ayah: number; text: string }> = [];
  const missingAyahs: number[] = [];

  for (let aNum = 1; aNum <= finalExpected; aNum++) {
    const text = ayahTextMap.get(aNum);
    if (text && text.length > 0) {
      ayahs.push({ ayah: aNum, text });
    } else {
      missingAyahs.push(aNum);
    }
  }

  const byteSize = Buffer.byteLength(JSON.stringify(ayahs), 'utf8');
  const payload = {
    slug,
    resourceId: meta.resourceId,
    bookName: meta.bookTitle,
    author: meta.author,
    source: meta.sourceName,
    sourceUrl: meta.sourceUrl,
    surah,
    expectedAyahs: finalExpected,
    availableCount: ayahs.length,
    missingAyahs,
    byteSize,
    ayahs,
  };
  cachedTafsirSurah.set(cacheKey, payload);
  return { ...payload, cache: 'miss' };
}

const tafsirRouteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'تم تجاوز معدل طلبات التفاسير مؤقتاً. يرجى الانتظار لحظة ثم المحاولة مجدداً.',
    retryable: true,
    code: 'RATE_LIMITED',
  },
});

app.get('/api/tafsirs/catalog', tafsirRouteLimiter, async (_req, res) => {
  try {
    const { items, missingSlugs } = await resolveTafsirCatalog();
    return res.json({
      tafsirs: items,
      missingSlugs,
      source: 'Quran.com API v4',
      sourceUrl: QURAN_COM_API_BASE,
      requiresApiKey: false,
    });
  } catch {
    return res.status(502).json({
      error: 'تعذر جلب قائمة التفاسير المعتمدة من Quran.com API v4 حالياً.',
    });
  }
});

app.get('/api/tafsirs/:slug/ayah/:surah/:ayah', tafsirRouteLimiter, async (req, res) => {
  const slug = req.params.slug;
  const surah = Number(req.params.surah);
  const ayah = Number(req.params.ayah);

  if (!ALLOWED_TAFSIR_SLUG_SET.has(slug)) {
    return res.status(400).json({ error: 'مصدر التفسير المطلوب غير مدعوم.' });
  }
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
  }
  if (!Number.isInteger(ayah) || ayah < 1 || ayah > 286) {
    return res.status(400).json({ error: 'رقم الآية غير صحيح.' });
  }

  try {
    const data = await fetchTafsirAyahData(slug as AuthenticTafsirSlug, surah, ayah);
    return res.json(data);
  } catch {
    return res.status(502).json({
      error: 'تعذر جلب نص التفسير لهذه الآية حالياً. يمكنك المحاولة لاحقاً.',
    });
  }
});

app.get('/api/tafsirs/:slug/surah/:surah', tafsirRouteLimiter, async (req, res) => {
  const slug = req.params.slug;
  const surah = Number(req.params.surah);

  if (!ALLOWED_TAFSIR_SLUG_SET.has(slug)) {
    return res.status(400).json({ error: 'مصدر التفسير المطلوب غير مدعوم.' });
  }
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) {
    return res.status(400).json({ error: 'رقم السورة غير صحيح (1 - 114).' });
  }

  try {
    const data = await fetchTafsirSurahData(slug as AuthenticTafsirSlug, surah);
    return res.json(data);
  } catch {
    return res.status(502).json({
      error: 'تعذر تحميل تفسير السورة حالياً. يمكنك إعادة المحاولة لاحقاً.',
    });
  }
});

async function startServer() {
  // Mandatory integrity verification: refuse to boot if local Quran file or SHA-256 checksum fails
  localQuran = loadAndVerifyLocalQuran();
  console.log(
    `Verified local Quran data: ${localQuran.surahs.length} surahs, ${localQuran.allAyahs.length} ayahs (SHA-256 ${localQuran.sha256.slice(0, 12)}...)`
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rattil server listening on http://localhost:${PORT}`);
  });
}

const isMainModule =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

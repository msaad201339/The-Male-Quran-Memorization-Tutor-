import type { QcfPageData } from '../types/qcf';
import { getQcfWordKey } from './liveMatcher';

export interface MutashabihatOccurrence {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  page: number;
  juz: number;
  snippet: string;
}

export interface MutashabihatMatch {
  id: string;
  verseKey: string;
  phraseText: string;
  normTokens: string[];
  colorIndex: number;
  totalOccurrences: number;
  occurrences: MutashabihatOccurrence[];
}

export interface MutashabihatPageData {
  pageNumber: number;
  totalGroups: number;
  matches: MutashabihatMatch[];
}

export interface QcfMutashabihatWordInfo {
  match: MutashabihatMatch;
  isStart: boolean;
  isEnd: boolean;
}

export interface MutashabihatColorStyle {
  name: string;
  lightText: string;
  darkText: string;
  lightBg: string;
  darkBg: string;
  lightHoverBg: string;
  darkHoverBg: string;
  borderLight: string;
  borderDark: string;
}

/**
 * Harmonious manuscript-grade palette used strictly for Mutashabihat phrases
 * in the dedicated Mutashabihat Mushaf edition.
 */
export const MUTASHABIHAT_COLORS: MutashabihatColorStyle[] = [
  {
    name: 'فيروزي',
    lightText: '#0B646F',
    darkText: '#6FE0EC',
    lightBg: 'rgba(11, 100, 111, 0.11)',
    darkBg: 'rgba(111, 224, 236, 0.16)',
    lightHoverBg: 'rgba(11, 100, 111, 0.22)',
    darkHoverBg: 'rgba(111, 224, 236, 0.28)',
    borderLight: 'rgba(11, 100, 111, 0.55)',
    borderDark: 'rgba(111, 224, 236, 0.65)',
  },
  {
    name: 'كهرماني',
    lightText: '#9C4D0E',
    darkText: '#F8BE74',
    lightBg: 'rgba(180, 100, 22, 0.12)',
    darkBg: 'rgba(248, 190, 116, 0.16)',
    lightHoverBg: 'rgba(180, 100, 22, 0.24)',
    darkHoverBg: 'rgba(248, 190, 116, 0.28)',
    borderLight: 'rgba(156, 77, 14, 0.55)',
    borderDark: 'rgba(248, 190, 116, 0.65)',
  },
  {
    name: 'نيلي',
    lightText: '#2A4E94',
    darkText: '#91B4FF',
    lightBg: 'rgba(42, 78, 148, 0.10)',
    darkBg: 'rgba(145, 180, 255, 0.16)',
    lightHoverBg: 'rgba(42, 78, 148, 0.21)',
    darkHoverBg: 'rgba(145, 180, 255, 0.28)',
    borderLight: 'rgba(42, 78, 148, 0.50)',
    borderDark: 'rgba(145, 180, 255, 0.65)',
  },
  {
    name: 'أرجواني',
    lightText: '#7D2C68',
    darkText: '#F09BD8',
    lightBg: 'rgba(125, 44, 104, 0.10)',
    darkBg: 'rgba(240, 155, 216, 0.16)',
    lightHoverBg: 'rgba(125, 44, 104, 0.21)',
    darkHoverBg: 'rgba(240, 155, 216, 0.28)',
    borderLight: 'rgba(125, 44, 104, 0.50)',
    borderDark: 'rgba(240, 155, 216, 0.65)',
  },
  {
    name: 'عقيقي',
    lightText: '#9A2B36',
    darkText: '#FF9DA6',
    lightBg: 'rgba(154, 43, 54, 0.10)',
    darkBg: 'rgba(255, 157, 166, 0.16)',
    lightHoverBg: 'rgba(154, 43, 54, 0.21)',
    darkHoverBg: 'rgba(255, 157, 166, 0.28)',
    borderLight: 'rgba(154, 43, 54, 0.50)',
    borderDark: 'rgba(255, 157, 166, 0.65)',
  },
];

export function getMutashabihatColor(index: number): MutashabihatColorStyle {
  return MUTASHABIHAT_COLORS[Math.abs(index) % MUTASHABIHAT_COLORS.length];
}

/**
 * Normalizes a Quranic Arabic word (Uthmani or simple) to its comparable consonantal skeleton
 * so QCF V2 words match server-indexed Quran phrases reliably even across waqf signs & tatweel.
 */
export function normalizeQuranWord(raw: string): string {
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

const mutashabihatCache = new Map<number, MutashabihatPageData>();
const mutashabihatPromises = new Map<number, Promise<MutashabihatPageData>>();

export async function loadMutashabihatPage(pageNumber: number): Promise<MutashabihatPageData> {
  const cached = mutashabihatCache.get(pageNumber);
  if (cached) return cached;

  const existing = mutashabihatPromises.get(pageNumber);
  if (existing) return existing;

  const promise = (async () => {
    const resp = await fetch(`/api/quran/mutashabihat/page/${pageNumber}`);
    const json = (await resp.json()) as { data?: MutashabihatPageData; error?: string };
    if (!resp.ok || !json?.data) {
      throw new Error(json?.error || `تعذر تحميل متشابهات الصفحة ${pageNumber}`);
    }
    mutashabihatCache.set(pageNumber, json.data);
    return json.data;
  })();

  mutashabihatPromises.set(pageNumber, promise);
  try {
    return await promise;
  } finally {
    mutashabihatPromises.delete(pageNumber);
  }
}

export function getCachedMutashabihatPage(pageNumber: number): MutashabihatPageData | null {
  return mutashabihatCache.get(pageNumber) ?? null;
}

export function prefetchMutashabihatNeighbors(pageNumber: number): void {
  const neighbors = [pageNumber + 1, pageNumber - 1].filter((p) => p >= 1 && p <= 604);
  for (const p of neighbors) {
    if (!mutashabihatCache.has(p) && !mutashabihatPromises.has(p)) {
      void loadMutashabihatPage(p).catch(() => undefined);
    }
  }
}

/**
 * Aligns server-computed Mutashabihat matches against exact QCF V2 word keys
 * (`${verse_key}:${position}`) on the rendered page.
 */
export function buildQcfMutashabihatWordMap(
  pageData: QcfPageData | null,
  mutData: MutashabihatPageData | null
): Record<string, QcfMutashabihatWordInfo> {
  const map: Record<string, QcfMutashabihatWordInfo> = {};
  if (!pageData || !mutData || mutData.matches.length === 0) return map;

  // Group normalized QCF words by verse_key in exact reading order
  const wordsByVerse = new Map<string, { wordKey: string; norm: string }[]>();
  for (const line of pageData.lines) {
    if (line.type !== 'words') continue;
    for (const w of line.words) {
      if (w.char_type_name !== 'word') continue;
      const norm = normalizeQuranWord(w.text_uthmani);
      if (!norm) continue;
      const list = wordsByVerse.get(w.verse_key) || [];
      list.push({ wordKey: getQcfWordKey(w), norm });
      wordsByVerse.set(w.verse_key, list);
    }
  }

  // Group matches by verse_key
  const matchesByVerse = new Map<string, MutashabihatMatch[]>();
  for (const m of mutData.matches) {
    const list = matchesByVerse.get(m.verseKey) || [];
    list.push(m);
    matchesByVerse.set(m.verseKey, list);
  }

  // Match each phrase to its exact word-key span (longest first so nested overlaps never overwrite)
  for (const [verseKey, matches] of matchesByVerse.entries()) {
    const verseWords = wordsByVerse.get(verseKey);
    if (!verseWords || verseWords.length === 0) continue;

    const sorted = [...matches].sort((a, b) => b.normTokens.length - a.normTokens.length);
    for (const match of sorted) {
      const targetLen = match.normTokens.length;
      if (targetLen === 0) continue;

      for (let i = 0; i <= verseWords.length - targetLen; i++) {
        let matched = true;
        for (let k = 0; k < targetLen; k++) {
          if (verseWords[i + k].norm !== match.normTokens[k]) {
            matched = false;
            break;
          }
        }
        if (!matched) continue;

        // Avoid overwriting a longer match already placed on these exact words
        let free = true;
        for (let k = 0; k < targetLen; k++) {
          if (map[verseWords[i + k].wordKey]) {
            free = false;
            break;
          }
        }
        if (!free) continue;

        for (let k = 0; k < targetLen; k++) {
          map[verseWords[i + k].wordKey] = {
            match,
            isStart: k === 0,
            isEnd: k === targetLen - 1,
          };
        }
        break;
      }
    }
  }

  return map;
}

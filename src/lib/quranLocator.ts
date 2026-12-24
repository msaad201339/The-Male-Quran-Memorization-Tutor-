import { RUB_START_BY_NUMBER } from '../data/rubStarts';
import { compareArabicWords, normalizeArabic, tokenizeArabicWords } from './arabic';
import { loadVerifiedLocalQuran, type VerifiedLocalAyah } from './localQuran';

export interface LocatedAyahResult {
  surah: number;
  ayah: number;
  page: number;
  juz: number;
  surahName: string;
  text: string;
  confidence: number;
  matchedWords: number;
  matchedStartIndex: number;
}

interface IndexedAyahTokens {
  entry: VerifiedLocalAyah;
  normTokens: string[];
  rawTokens: string[];
}

let indexedAyahsPromise: Promise<IndexedAyahTokens[]> | null = null;
let indexedAyahsSync: IndexedAyahTokens[] | null = null;

async function ensureIndexedAyahs(): Promise<IndexedAyahTokens[]> {
  if (indexedAyahsSync) return indexedAyahsSync;
  if (indexedAyahsPromise) return indexedAyahsPromise;

  indexedAyahsPromise = (async () => {
    const store = await loadVerifiedLocalQuran();
    const list: IndexedAyahTokens[] = [];
    for (const entry of store.ayahByKey.values()) {
      const rawTokens = tokenizeArabicWords(entry.text);
      const normTokens = rawTokens.map((t) => normalizeArabic(t));
      if (normTokens.length > 0) {
        list.push({ entry, normTokens, rawTokens });
      }
    }
    indexedAyahsSync = list;
    return list;
  })();

  try {
    return await indexedAyahsPromise;
  } catch (err) {
    indexedAyahsPromise = null;
    throw err;
  }
}

export async function preloadQuranLocatorIndex(): Promise<void> {
  await ensureIndexedAyahs();
}

const ISTIADHAH_SKIP = new Set(['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم']);
const BISMILLAH_SKIP = new Set(['بسم', 'الله', 'الرحمن', 'الرحيم']);

export function trimOpeningRecitationTokens(rawSpoken: string[]): string[] {
  if (rawSpoken.length === 0) return [];
  let start = 0;
  while (start < rawSpoken.length - 2 && ISTIADHAH_SKIP.has(normalizeArabic(rawSpoken[start]))) {
    start += 1;
  }
  const rest = rawSpoken.slice(start);
  if (
    rest.length >= 6 &&
    normalizeArabic(rest[0]) === 'بسم' &&
    normalizeArabic(rest[1]) === 'الله' &&
    BISMILLAH_SKIP.has(normalizeArabic(rest[2]))
  ) {
    return rest.slice(4);
  }
  return rest;
}

/**
 * Locate the exact Quran ayah & Mushaf page being recited from 2–8 spoken Arabic words.
 */
export async function locateRecitedAyah(spokenText: string): Promise<LocatedAyahResult | null> {
  const rawSpoken = tokenizeArabicWords(spokenText);
  if (rawSpoken.length < 2) return null;

  const trimmedRaw = trimOpeningRecitationTokens(rawSpoken);
  const normSpoken = trimmedRaw.map((t) => normalizeArabic(t)).filter(Boolean);
  const query = normSpoken.slice(0, 8);
  if (query.length < 2) return null;

  const list = await ensureIndexedAyahs();
  let best: LocatedAyahResult | null = null;
  let bestScore = 0;

  for (const item of list) {
    const tokens = item.normTokens;
    if (tokens.length < 2) continue;

    // Sliding window across the ayah (also slightly favors exact ayah start)
    const maxStart = Math.max(0, tokens.length - 2);
    for (let start = 0; start <= maxStart; start++) {
      let matched = 0;
      const windowLen = Math.min(query.length, tokens.length - start);
      if (windowLen < 2) continue;

      for (let i = 0; i < windowLen; i++) {
        const expected = tokens[start + i];
        const spoken = query[i];
        if (expected === spoken) {
          matched += 1;
        } else if (compareArabicWords(expected, spoken, 'beginner').matched) {
          matched += 0.85;
        }
      }

      if (matched < 1.8) continue;
      const coverage = matched / query.length;
      const startBonus = start === 0 ? 0.12 : 0;
      const score = matched * 0.65 + coverage * 2.2 + startBonus;

      if (score > bestScore) {
        bestScore = score;
        best = {
          surah: item.entry.surah,
          ayah: item.entry.ayah,
          page: item.entry.page,
          juz: item.entry.juz,
          surahName: item.entry.surahName,
          text: item.entry.text,
          confidence: Math.min(1, Number((coverage * (matched / Math.min(3, query.length))).toFixed(2))),
          matchedWords: Math.floor(matched),
          matchedStartIndex: start,
        };
      }
    }
  }

  if (!best || (best.matchedWords < 2 && best.confidence < 0.72)) {
    return null;
  }
  return best;
}

export type ExamScope = 'rub' | 'juz' | 'surah' | 'all';

export interface ExamQuestion {
  scope: ExamScope;
  scopeLabel: string;
  surah: number;
  ayah: number;
  page: number;
  juz: number;
  surahName: string;
  /** First 3–5 words of the ayah shown as «أكمل من قول الله تعالى...» */
  promptWords: string;
  /** Remaining full ayahs text (2–3 ayahs starting from this verse) to recite and reveal */
  fullAyahText: string;
  /** List of ayah objects included in this question */
  ayahs: VerifiedLocalAyah[];
}

function getSurahAyahKeyIndex(a: VerifiedLocalAyah): string {
  return `${a.surah}:${a.ayah}`;
}

/**
 * Generates a random Tasmi exam prompt («أكمل من قول الله تعالى...»)
 * scoped to a specific quarter (rub), juz, surah, or the entire Quran.
 */
export async function pickExamQuestion(
  scope: ExamScope,
  scopeId?: number
): Promise<ExamQuestion | null> {
  const store = await loadVerifiedLocalQuran();
  const allAyahs = Array.from(store.ayahByKey.values());
  if (allAyahs.length === 0) return null;

  let candidates: VerifiedLocalAyah[] = [];
  let scopeLabel = 'القرآن الكريم كاملاً';

  if (scope === 'surah') {
    const targetSurah = scopeId && scopeId >= 1 && scopeId <= 114 ? scopeId : 2;
    candidates = allAyahs.filter((a) => a.surah === targetSurah);
    scopeLabel = store.surahNames.get(targetSurah) || `سورة ${targetSurah}`;
  } else if (scope === 'juz') {
    const targetJuz = scopeId && scopeId >= 1 && scopeId <= 30 ? scopeId : 1;
    candidates = allAyahs.filter((a) => a.juz === targetJuz);
    scopeLabel = `الجزء ${targetJuz}`;
  } else if (scope === 'rub') {
    const targetRub = scopeId && scopeId >= 1 && scopeId <= 240 ? scopeId : 1;
    const rubStart = RUB_START_BY_NUMBER.find((r) => r.rub === targetRub);
    const nextRub = RUB_START_BY_NUMBER.find((r) => r.rub === targetRub + 1);
    if (rubStart) {
      const startKey = rubStart.verseKey;
      const endKey = nextRub?.verseKey;
      const startIdx = allAyahs.findIndex((a) => getSurahAyahKeyIndex(a) === startKey);
      const endIdx = endKey
        ? allAyahs.findIndex((a) => getSurahAyahKeyIndex(a) === endKey)
        : allAyahs.length;
      if (startIdx >= 0) {
        candidates = allAyahs.slice(startIdx, endIdx > startIdx ? endIdx : allAyahs.length);
      }
      scopeLabel = `ربع ${targetRub} (الحزب ${rubStart.hizb})`;
    }
  } else {
    candidates = allAyahs;
  }

  if (candidates.length === 0) candidates = allAyahs;

  // Prefer ayahs with at least 4 words so the opening prompt leaves meaningful continuation
  const rich = candidates.filter((a) => tokenizeArabicWords(a.text).length >= 5);
  const pool = rich.length > 0 ? rich : candidates;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  const globalIdx = allAyahs.findIndex(
    (a) => a.surah === picked.surah && a.ayah === picked.ayah
  );

  // Include 2–3 consecutive ayahs in the same surah so the exam feels natural
  const seq: VerifiedLocalAyah[] = [picked];
  for (let offset = 1; offset <= 2; offset++) {
    const next = allAyahs[globalIdx + offset];
    if (next && next.surah === picked.surah) {
      seq.push(next);
    }
  }

  const words = picked.text.trim().split(/\s+/).filter(Boolean);
  const promptLen = Math.min(Math.max(3, Math.ceil(words.length * 0.4)), Math.min(5, Math.max(2, words.length - 1)));
  const promptWords = words.slice(0, promptLen).join(' ');

  return {
    scope,
    scopeLabel,
    surah: picked.surah,
    ayah: picked.ayah,
    page: picked.page,
    juz: picked.juz,
    surahName: picked.surahName,
    promptWords,
    fullAyahText: seq.map((a) => a.text).join(' '),
    ayahs: seq,
  };
}

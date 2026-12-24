import type { QcfPageData, QcfWord } from '../types/qcf';
import type { TasmiLevel, TasmiPace } from '../types/quran';
import { compareArabicWords, normalizeArabic, tokenizeArabicWords } from './arabic';

export type LiveWordStatus = 'correct' | 'wrong' | 'skipped' | 'hinted' | 'revealed';

export interface LiveFeedback {
  status: 'correct' | 'wrong' | 'skipped' | 'hinted';
  expectedText: string;
  spokenText?: string;
  verseKey: string;
  issueKind?: 'word' | 'tashkeel';
  timestamp: number;
}

export interface LiveMatchState {
  cursor: number;
  wordStates: Record<string, LiveWordStatus>;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  lastFeedback: LiveFeedback | null;
  lastProcessedTokenCount: number;
  spokenTokensHistory: string[];
  finished: boolean;
  /** Timestamp (ms) of the last matched word for adaptive user pace detection */
  lastMatchTimestamp?: number;
  /** Rolling average interval between matched words in milliseconds */
  avgWordIntervalMs?: number;
  /** Dynamically detected reading pace based on the user's own speed */
  detectedPace?: 'slow' | 'normal' | 'fast';
}

const ISTIADHAH_TOKENS = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const BISMILLAH_TOKENS = ['بسم', 'الله', 'الرحمن', 'الرحيم'];

export function getQcfWordKey(word: QcfWord): string {
  return `${word.verse_key}:${word.position}`;
}

export function extractRecitableWords(page: QcfPageData | null): QcfWord[] {
  if (!page) return [];
  const words: QcfWord[] = [];
  for (const line of page.lines) {
    if (line.type !== 'words') continue;
    for (const w of line.words) {
      if (w.char_type_name === 'word') {
        words.push(w);
      }
    }
  }
  return words;
}

export function createInitialMatchState(): LiveMatchState {
  return {
    cursor: 0,
    wordStates: {},
    correctCount: 0,
    wrongCount: 0,
    skippedCount: 0,
    lastFeedback: null,
    lastProcessedTokenCount: 0,
    spokenTokensHistory: [],
    finished: false,
  };
}

/**
 * Marks all page words strictly before `targetVerseKey` as neutrally `'revealed'`
 * (visible in regular ink, ungraded) and places the Tasmi cursor at the first word of that verse.
 */
export function seedMatchStateAtVerse(
  words: QcfWord[],
  targetVerseKey: string,
  startWordOffset = 0
): LiveMatchState {
  const verseIdx = words.findIndex((w) => w.verse_key === targetVerseKey);
  if (verseIdx < 0) return createInitialMatchState();
  const safeOffset = Math.max(0, startWordOffset);
  const startIdx = Math.min(words.length - 1, verseIdx + safeOffset);
  if (startIdx <= 0) return createInitialMatchState();
  const wordStates: Record<string, LiveWordStatus> = {};
  for (let i = 0; i < startIdx; i++) {
    wordStates[getQcfWordKey(words[i])] = 'revealed';
  }
  return {
    cursor: startIdx,
    wordStates,
    correctCount: 0,
    wrongCount: 0,
    skippedCount: 0,
    lastFeedback: null,
    lastProcessedTokenCount: 0,
    spokenTokensHistory: [],
    finished: false,
  };
}

function isIgnorableOpeningPhrase(
  normToken: string,
  rawToken: string,
  cursor: number,
  expectedWords: QcfWord[],
  allowBismillahSkip: boolean,
  level: TasmiLevel
): boolean {
  if (cursor > 0) return false;
  // Never skip if the actual first word of the Surah matches (e.g., Al-Fatihah 1:1)
  if (expectedWords[0] && compareArabicWords(expectedWords[0].text_uthmani, rawToken, level).matched) {
    return false;
  }
  if (ISTIADHAH_TOKENS.includes(normToken)) return true;
  if (allowBismillahSkip && BISMILLAH_TOKENS.includes(normToken)) return true;
  return false;
}

function resolveEffectivePace(
  requestedPace: TasmiPace,
  detectedPace?: 'slow' | 'normal' | 'fast'
): 'slow' | 'normal' | 'fast' {
  if (requestedPace !== 'auto') return requestedPace;
  return detectedPace || 'normal';
}

function computeLookaheadWindow(level: TasmiLevel, effectivePace: 'slow' | 'normal' | 'fast'): number {
  const base = level === 'beginner' ? 4 : level === 'pro' ? 2 : 3;
  const paceAdj = effectivePace === 'fast' ? 2 : effectivePace === 'slow' ? -1 : 0;
  return Math.max(1, Math.min(6, base + paceAdj));
}

/**
 * Incrementally match newly spoken/typed tokens against the ordered QCF V2 page words.
 * Supports:
 * - Three strictness levels: 'beginner' (forgiving word recognition), 'intermediate' (strict word + tashkeel when present), 'pro' (strict word + exact tashkeel/hamza)
 * - Adaptive pacing ('auto' | 'slow' | 'normal' | 'fast'): tracks the user's rolling word speed and adjusts lookahead and patience automatically
 * - Graceful skipping of Isti'adhah and opening Bismillah on non-Fatihah pages
 */
export function processTranscriptTokens(
  prev: LiveMatchState,
  words: QcfWord[],
  allTokensRaw: string[],
  options?: {
    allowBismillahSkip?: boolean;
    isFinalChunk?: boolean;
    level?: TasmiLevel;
    pace?: TasmiPace;
  }
): LiveMatchState {
  if (words.length === 0) return prev;
  if (allTokensRaw.length <= prev.lastProcessedTokenCount) return prev;

  const level: TasmiLevel = options?.level ?? 'intermediate';
  const requestedPace: TasmiPace = options?.pace ?? 'auto';
  const allowBismillahSkip = options?.allowBismillahSkip ?? true;
  const isFinalChunk = options?.isFinalChunk ?? false;

  let cursor = prev.cursor;
  let correctCount = prev.correctCount;
  let wrongCount = prev.wrongCount;
  let skippedCount = prev.skippedCount;
  let lastFeedback = prev.lastFeedback;
  let lastMatchTimestamp = prev.lastMatchTimestamp;
  let avgWordIntervalMs = prev.avgWordIntervalMs;
  let detectedPace = prev.detectedPace;

  const wordStates: Record<string, LiveWordStatus> = { ...prev.wordStates };
  const spokenTokensHistory = [...prev.spokenTokensHistory];

  const newTokens = allTokensRaw.slice(prev.lastProcessedTokenCount);

  const recordMatchTiming = () => {
    const now = Date.now();
    if (lastMatchTimestamp) {
      const delta = now - lastMatchTimestamp;
      // Only fold reasonable reading intervals (200ms – 8s) so pauses for breath/thinking don't skew
      if (delta >= 200 && delta <= 8000) {
        avgWordIntervalMs = avgWordIntervalMs
          ? Math.round(avgWordIntervalMs * 0.7 + delta * 0.3)
          : delta;
        detectedPace =
          avgWordIntervalMs > 1800 ? 'slow' : avgWordIntervalMs < 780 ? 'fast' : 'normal';
      }
    }
    lastMatchTimestamp = now;
  };

  for (const rawTok of newTokens) {
    if (cursor >= words.length) break;
    const normTok = normalizeArabic(rawTok);
    if (!normTok) continue;

    // Ignore Isti'adhah / opening Bismillah before word 1
    if (isIgnorableOpeningPhrase(normTok, rawTok, cursor, words, allowBismillahSkip, level)) {
      continue;
    }

    spokenTokensHistory.push(rawTok);

    const targetWord = words[cursor];
    const targetKey = getQcfWordKey(targetWord);

    const effectivePace = resolveEffectivePace(requestedPace, detectedPace);
    const lookaheadWindow = computeLookaheadWindow(level, effectivePace);

    // 1) Direct match with current expected word according to the chosen level
    const directCmp = compareArabicWords(targetWord.text_uthmani, rawTok, level);
    if (directCmp.matched) {
      if (wordStates[targetKey] !== 'correct') {
        correctCount += 1;
      }
      wordStates[targetKey] = 'correct';
      recordMatchTiming();
      lastFeedback = {
        status: 'correct',
        expectedText: targetWord.text_uthmani,
        spokenText: rawTok,
        verseKey: targetWord.verse_key,
        timestamp: Date.now(),
      };
      cursor += 1;
      continue;
    }

    // 2) Adaptive lookahead (wider when reading fast or beginner; tighter in slow/pro mode)
    let lookaheadHit = -1;
    const maxLookahead = Math.min(words.length - 1, cursor + lookaheadWindow);
    for (let k = cursor + 1; k <= maxLookahead; k++) {
      if (compareArabicWords(words[k].text_uthmani, rawTok, level).matched) {
        lookaheadHit = k;
        break;
      }
    }

    if (lookaheadHit !== -1) {
      for (let s = cursor; s < lookaheadHit; s++) {
        const skippedWord = words[s];
        const sKey = getQcfWordKey(skippedWord);
        if (!wordStates[sKey] || wordStates[sKey] === 'wrong') {
          if (level !== 'beginner') {
            skippedCount += 1;
            wordStates[sKey] = 'skipped';
          } else {
            // In beginner mode, gently accept soft STT skips as hinted rather than harsh errors
            wordStates[sKey] = 'hinted';
          }
        }
      }
      const matchedWord = words[lookaheadHit];
      const mKey = getQcfWordKey(matchedWord);
      wordStates[mKey] = 'correct';
      correctCount += 1;
      recordMatchTiming();
      lastFeedback = {
        status: 'correct',
        expectedText: matchedWord.text_uthmani,
        spokenText: rawTok,
        verseKey: matchedWord.verse_key,
        timestamp: Date.now(),
      };
      cursor = lookaheadHit + 1;
      continue;
    }

    // 3) Mismatch — flag gently in beginner/slow mode, strictly in intermediate/pro/fast mode
    if (isFinalChunk) {
      // In beginner mode, ignore ultra-short filler/noise tokens (1 char) instead of flagging errors
      if (level === 'beginner' && normTok.length <= 1) {
        continue;
      }
      if (!wordStates[targetKey]) {
        wrongCount += 1;
      }
      wordStates[targetKey] = 'wrong';
      lastFeedback = {
        status: 'wrong',
        expectedText: targetWord.text_uthmani,
        spokenText: rawTok,
        verseKey: targetWord.verse_key,
        issueKind: directCmp.issueKind || 'word',
        timestamp: Date.now(),
      };
    }
  }

  return {
    cursor,
    wordStates,
    correctCount,
    wrongCount,
    skippedCount,
    lastFeedback,
    lastProcessedTokenCount: allTokensRaw.length,
    spokenTokensHistory,
    finished: cursor >= words.length,
    lastMatchTimestamp,
    avgWordIntervalMs,
    detectedPace,
  };
}

/**
 * Full re-evaluation helper for typed live mode (handles backspace/editing cleanly).
 */
export function evaluateTypedTextLive(
  words: QcfWord[],
  typedText: string,
  allowBismillahSkip = true,
  level: TasmiLevel = 'intermediate',
  pace: TasmiPace = 'auto'
): LiveMatchState {
  const tokens = tokenizeArabicWords(typedText);
  if (tokens.length === 0) return createInitialMatchState();
  return processTranscriptTokens(createInitialMatchState(), words, tokens, {
    allowBismillahSkip,
    isFinalChunk: true,
    level,
    pace,
  });
}

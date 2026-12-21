import type { QcfPageData, QcfWord } from '../types/qcf';
import { isWordMatch, normalizeArabic, tokenizeArabicWords } from './arabic';

export type LiveWordStatus = 'correct' | 'wrong' | 'skipped' | 'hinted';

export interface LiveFeedback {
  status: 'correct' | 'wrong' | 'skipped' | 'hinted';
  expectedText: string;
  spokenText?: string;
  verseKey: string;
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

function isIgnorableOpeningPhrase(
  normToken: string,
  cursor: number,
  expectedNorm: string[],
  allowBismillahSkip: boolean
): boolean {
  if (cursor > 0) return false;
  // Never skip if the actual first word of the Surah matches (e.g., Al-Fatihah 1:1)
  if (expectedNorm[0] && isWordMatch(expectedNorm[0], normToken)) {
    return false;
  }
  if (ISTIADHAH_TOKENS.includes(normToken)) return true;
  if (allowBismillahSkip && BISMILLAH_TOKENS.includes(normToken)) return true;
  return false;
}

/**
 * Incrementally match newly spoken/typed tokens against the ordered QCF V2 page words.
 * Supports:
 * - Instant exact/forgiving Arabic matching (strips tashkeel, dagger alif, hamza variants)
 * - Short lookahead (1..3 words) so one missed STT token never stalls the page
 * - Graceful skipping of Isti'adhah and opening Bismillah on non-Fatihah pages
 * - Automatic wrong-word marking so mistakes appear instantly on the exact Mushaf slot
 */
export function processTranscriptTokens(
  prev: LiveMatchState,
  words: QcfWord[],
  allTokensRaw: string[],
  options?: { allowBismillahSkip?: boolean; isFinalChunk?: boolean }
): LiveMatchState {
  if (words.length === 0) return prev;
  if (allTokensRaw.length <= prev.lastProcessedTokenCount) return prev;

  const expectedNorm = words.map((w) => normalizeArabic(w.text_uthmani));
  const allowBismillahSkip = options?.allowBismillahSkip ?? true;
  const isFinalChunk = options?.isFinalChunk ?? false;

  let cursor = prev.cursor;
  let correctCount = prev.correctCount;
  let wrongCount = prev.wrongCount;
  let skippedCount = prev.skippedCount;
  let lastFeedback = prev.lastFeedback;
  const wordStates: Record<string, LiveWordStatus> = { ...prev.wordStates };
  const spokenTokensHistory = [...prev.spokenTokensHistory];

  const newTokens = allTokensRaw.slice(prev.lastProcessedTokenCount);

  for (const rawTok of newTokens) {
    if (cursor >= words.length) break;
    const normTok = normalizeArabic(rawTok);
    if (!normTok) continue;

    // Ignore Isti'adhah / opening Bismillah before word 1
    if (isIgnorableOpeningPhrase(normTok, cursor, expectedNorm, allowBismillahSkip)) {
      continue;
    }

    spokenTokensHistory.push(rawTok);

    const targetWord = words[cursor];
    const targetKey = getQcfWordKey(targetWord);

    // 1) Direct match with current expected word
    if (isWordMatch(expectedNorm[cursor], normTok)) {
      if (wordStates[targetKey] !== 'correct') {
        correctCount += 1;
      }
      wordStates[targetKey] = 'correct';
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

    // 2) Short lookahead (if speaker skipped a short word or STT dropped one token)
    let lookaheadHit = -1;
    const maxLookahead = Math.min(words.length - 1, cursor + 3);
    for (let k = cursor + 1; k <= maxLookahead; k++) {
      if (isWordMatch(expectedNorm[k], normTok)) {
        lookaheadHit = k;
        break;
      }
    }

    if (lookaheadHit !== -1) {
      for (let s = cursor; s < lookaheadHit; s++) {
        const skippedWord = words[s];
        const sKey = getQcfWordKey(skippedWord);
        if (!wordStates[sKey] || wordStates[sKey] === 'wrong') {
          skippedCount += 1;
          wordStates[sKey] = 'skipped';
        }
      }
      const matchedWord = words[lookaheadHit];
      const mKey = getQcfWordKey(matchedWord);
      wordStates[mKey] = 'correct';
      correctCount += 1;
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

    // 3) Mismatch — flag the current word automatically so learner can repeat/fix it immediately
    // Only commit wrong state on final tokens or when strictly mismatched (avoids noisy interim flashes)
    if (isFinalChunk) {
      if (!wordStates[targetKey]) {
        wrongCount += 1;
      }
      wordStates[targetKey] = 'wrong';
      lastFeedback = {
        status: 'wrong',
        expectedText: targetWord.text_uthmani,
        spokenText: rawTok,
        verseKey: targetWord.verse_key,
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
  };
}

/**
 * Full re-evaluation helper for typed live mode (handles backspace/editing cleanly).
 */
export function evaluateTypedTextLive(
  words: QcfWord[],
  typedText: string,
  allowBismillahSkip = true
): LiveMatchState {
  const tokens = tokenizeArabicWords(typedText);
  if (tokens.length === 0) return createInitialMatchState();
  return processTranscriptTokens(createInitialMatchState(), words, tokens, {
    allowBismillahSkip,
    isFinalChunk: true,
  });
}

import type { AlignedWord, TasmiLevel } from '../types/quran';

/**
 * Normalize Arabic Quranic text for fair recitation comparison.
 * Strips tashkeel, tatweel, Quranic pause marks, and unifies alif/hamza/yaa/taa marbuta variants.
 */
export function normalizeArabic(text: string): string {
  return text
    // Map Uthmani waw + superscript alif (e.g. الصَّلَوٰةَ, الزَّكَوٰةَ, الْحَيَوٰةَ) to standard alif
    .replace(/\u0648\u0670/g, '\u0627')
    // Remove Uthmani small high marks, pause signs, and Arabic diacritics
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    // Remove tatweel
    .replace(/\u0640/g, '')
    // Normalize alif variants (including alif wasla ٱ)
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    // Normalize alif maqsura to yaa
    .replace(/\u0649/g, '\u064A')
    // Normalize taa marbuta to haa for forgiving phonetic comparison
    .replace(/\u0629/g, '\u0647')
    // Normalize hamza carriers for phonetic forgiveness
    .replace(/[\u0624\u0626]/g, '\u0621')
    // Remove punctuation & ayah numbers/ornaments
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if the word includes any core Arabic diacritic (harakah / shaddah / sukun / tanween).
 */
export function hasArabicDiacritics(word: string): boolean {
  return /[\u064B-\u0652]/.test(word);
}

/**
 * Extract canonical sequence of core Arabic diacritics (fatha, damma, kasra, tanween, shaddah, sukun)
 * ignoring Uthmani pause signs, tatweel, and superscript ornaments so tashkeel comparison stays accurate.
 */
export function extractCoreTashkeel(word: string): string {
  const cleaned = word
    .replace(/\u0640/g, '')
    .replace(/[\u0610-\u061A\u0653-\u065F\u06D6-\u06ED\u0670]/g, '');
  // Keep only core harakat + shaddah + sukun + tanween, canonicalizing order when shaddah + vowel appear
  const chars: string[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch >= '\u064B' && ch <= '\u0652') {
      // If shaddah precedes/follows vowel, canonicalize as vowel + shaddah or shaddah + vowel consistently
      if (ch === '\u0651' && chars.length > 0 && chars[chars.length - 1] !== '\u0651') {
        const last = chars.pop()!;
        chars.push('\u0651', last);
      } else {
        chars.push(ch);
      }
    }
  }
  return chars.join('');
}

export function tokenizeArabicWords(text: string): string[] {
  return text
    // Strip Uthmani small pause/sequential-tanween markers WITHOUT inserting spaces
    // (fixes splitting words like مَرَضًۭا into "مَرَضً" + "ا")
    .replace(/[\u06D6-\u06ED\u06DD\u06DE\u06E9\u200C\u200D]/g, '')
    .replace(/[﴾﴿()[\]{}.,،؛:؟!؟\d٠-٩]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && /[\u0621-\u064A]/.test(w));
}

/**
 * Splits Quranic Uthmani text strictly on whitespace for faithful visual display,
 * keeping every single Quranic letter, vowel, shaddah, and pause sign intact.
 */
export function tokenizeMushafDisplayWords(text: string): string[] {
  return text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/**
 * Extract the first visible Arabic letter (ignoring tashkeel/diacritics) for first-letter cueing.
 */
export function getFirstLetterCue(word: string): string {
  const letters = word.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
  if (!letters) return 'ـ';
  if (letters.length === 1) return letters;
  return `${letters[0]}ـ${'ـ'.repeat(Math.min(3, Math.max(1, letters.length - 1)))}`;
}

/**
 * Simple Levenshtein similarity between normalized Arabic words to catch near-matches.
 */
function charDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function isWordMatch(normExpected: string, normSpoken: string): boolean {
  if (!normExpected || !normSpoken) return false;
  if (normExpected === normSpoken) return true;
  // Handle dagger alif omissions common in modern keyboards/STT (e.g. الرحمن vs الرحمان, ذلك vs ذالك, هذا vs هاذا, لكن vs لاكن)
  const strippedE = normExpected.replace(/ا/g, '');
  const strippedS = normSpoken.replace(/ا/g, '');
  if (strippedE.length >= 2 && strippedE === strippedS) {
    const dist = charDistance(normExpected, normSpoken);
    if (dist <= 1) return true;
  }
  // Remove standalone hamza carrier differences like أُولَٰئِكَ -> اولئك vs أولئك
  const noHamzaE = normExpected.replace(/ء/g, '');
  const noHamzaS = normSpoken.replace(/ء/g, '');
  if (noHamzaE.length >= 3 && noHamzaE === noHamzaS) return true;
  return false;
}

/**
 * Compare an expected Quranic word against a spoken/typed word according to the chosen Tasmi level:
 * - 'beginner': forgiving word match (ignores tashkeel & accepts minor phonetic/STT slips as achievement)
 * - 'intermediate': strict consonant match + verifies core tashkeel whenever the input has diacritics
 * - 'pro': strict consonant + hamza match + strict tashkeel (shaddah, tanween, vowels) whenever present
 */
export function compareArabicWords(
  expectedRaw: string,
  spokenRaw: string,
  level: TasmiLevel = 'intermediate'
): { matched: boolean; issueKind?: 'word' | 'tashkeel' } {
  const normExpected = normalizeArabic(expectedRaw);
  const normSpoken = normalizeArabic(spokenRaw);
  if (!normExpected || !normSpoken) return { matched: false, issueKind: 'word' };

  // Level 1: Beginner — simply pronouncing/attempting the word closely counts as correct
  if (level === 'beginner') {
    if (isWordMatch(normExpected, normSpoken)) return { matched: true };
    const dist = charDistance(normExpected, normSpoken);
    const maxAllowed = normExpected.length >= 7 ? 2 : normExpected.length >= 3 ? 1 : 0;
    if (dist <= maxAllowed) return { matched: true };
    return { matched: false, issueKind: 'word' };
  }

  // Consonant match check
  let consonantMatch = false;
  if (level === 'pro') {
    if (normExpected === normSpoken) {
      consonantMatch = true;
    } else {
      // Allow only dagger-alif spelling differences (الرحمن vs الرحمان), NOT hamza drops in pro mode
      const strippedE = normExpected.replace(/ا/g, '');
      const strippedS = normSpoken.replace(/ا/g, '');
      if (strippedE.length >= 2 && strippedE === strippedS && charDistance(normExpected, normSpoken) <= 1) {
        consonantMatch = true;
      }
    }
  } else {
    consonantMatch = isWordMatch(normExpected, normSpoken);
  }

  if (!consonantMatch) {
    return { matched: false, issueKind: 'word' };
  }

  // Diacritics / Tashkeel check (applies when the spoken/typed token provides tashkeel marks)
  if (hasArabicDiacritics(spokenRaw)) {
    const expMarks = extractCoreTashkeel(expectedRaw);
    const spkMarks = extractCoreTashkeel(spokenRaw);
    if (expMarks && spkMarks) {
      if (level === 'pro') {
        // Strict: exact core tashkeel sequence (including shaddah, sukun, tanween)
        if (expMarks !== spkMarks) {
          return { matched: false, issueKind: 'tashkeel' };
        }
      } else {
        // Intermediate: compare ignoring final waqf sukun omission at end of word
        const trimFinalSukun = (s: string) => s.replace(/\u0652$/, '');
        if (trimFinalSukun(expMarks) !== trimFinalSukun(spkMarks)) {
          return { matched: false, issueKind: 'tashkeel' };
        }
      }
    }
  }

  return { matched: true };
}

/**
 * Deterministic sequence alignment (edit-distance backtracking) comparing expected Quran words
 * against spoken/typed recitation words, respecting the selected Tasmi strictness level.
 */
export function alignRecitationWords(
  expectedText: string,
  spokenText: string,
  level: TasmiLevel = 'intermediate'
): {
  alignedWords: AlignedWord[];
  correctCount: number;
  totalExpectedWords: number;
  diacriticIssuesCount: number;
  accuracy: number;
} {
  const expTokens = tokenizeArabicWords(expectedText);
  const spkTokens = tokenizeArabicWords(spokenText);

  const m = expTokens.length;
  const n = spkTokens.length;

  if (m === 0) {
    return {
      alignedWords: [],
      correctCount: 0,
      totalExpectedWords: 0,
      diacriticIssuesCount: 0,
      accuracy: 0,
    };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cmp = compareArabicWords(expTokens[i - 1], spkTokens[j - 1], level);
      if (cmp.matched) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        const subCost = dp[i - 1][j - 1] + (cmp.issueKind === 'tashkeel' ? 0.65 : 1);
        const delCost = dp[i - 1][j] + 1;
        const insCost = dp[i][j - 1] + 1;
        dp[i][j] = Math.min(subCost, delCost, insCost);
      }
    }
  }

  const aligned: AlignedWord[] = [];
  let i = m;
  let j = n;
  let correctCount = 0;
  let diacriticIssuesCount = 0;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const cmp = compareArabicWords(expTokens[i - 1], spkTokens[j - 1], level);
      const subStepCost = cmp.matched ? 0 : cmp.issueKind === 'tashkeel' ? 0.65 : 1;
      if (Math.abs(dp[i][j] - (dp[i - 1][j - 1] + subStepCost)) < 1e-6) {
        if (cmp.matched) {
          aligned.push({
            expected: expTokens[i - 1],
            spoken: spkTokens[j - 1],
            status: 'correct',
          });
          correctCount++;
        } else {
          if (cmp.issueKind === 'tashkeel') diacriticIssuesCount++;
          aligned.push({
            expected: expTokens[i - 1],
            spoken: spkTokens[j - 1],
            status: 'substituted',
            issueKind: cmp.issueKind || 'word',
          });
        }
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && Math.abs(dp[i][j] - (dp[i - 1][j] + 1)) < 1e-6) {
      aligned.push({
        expected: expTokens[i - 1],
        status: 'missing',
      });
      i--;
    } else {
      aligned.push({
        spoken: spkTokens[j - 1],
        status: 'extra',
      });
      j--;
    }
  }

  aligned.reverse();

  const extraCount = aligned.filter((w) => w.status === 'extra').length;
  const rawScore =
    level === 'beginner'
      ? (correctCount / m) * 100 - Math.min(8, extraCount * 1)
      : (correctCount / m) * 100 - Math.min(15, extraCount * 2);
  const accuracy = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    alignedWords: aligned,
    correctCount,
    totalExpectedWords: m,
    diacriticIssuesCount,
    accuracy,
  };
}

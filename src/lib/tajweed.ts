import type { AyahData } from '../types/quran';

const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(num: number): string {
  return String(Math.max(0, Math.floor(num)))
    .split('')
    .map((ch) => ARABIC_INDIC[Number(ch)] ?? ch)
    .join('');
}

export type TajweedCategory = 'madd' | 'ghunnah' | 'qalqalah' | 'ikhfa' | 'idgham' | 'iqlab' | 'silent' | 'none';

export interface TajweedWordAnalysis {
  word: string;
  category: TajweedCategory;
  label?: string;
}

export interface TajweedSegment {
  text: string;
  rule: string; // e.g. 'plain', 'ghunnah', 'idgham_ghunnah', 'qalqalah', 'madda_obligatory', ...
}

const QALQALAH_LETTERS = new Set(['ق', 'ط', 'ب', 'ج', 'د']);
const IKHFA_NEXT_LETTERS = new Set([
  'ت', 'ث', 'ج', 'د', 'ذ', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ف', 'ق', 'ك',
]);
const IDGHAM_GHUNNAH_NEXT = new Set(['ي', 'ن', 'م', 'و']);
const SUKUN_MARKS = new Set(['\u0652', '\u06E1']); // standard sukun & Uthmani small khah sukun
const VOWEL_MARKS = /[\u064E\u064F\u0650\u064B\u064C\u064D\u0651]/;
const SHADDAH = '\u0651';

/**
 * Parses official Quran Foundation `uthmani_tajweed` HTML string safely into typed React segments
 * (zero dangerouslySetInnerHTML / raw HTML injection).
 */
export function parseOfficialTajweedMarkup(raw: string): TajweedSegment[] {
  if (!raw) return [];
  const segments: TajweedSegment[] = [];
  // Strip trailing <span class=end>...</span> ayah number badge because we render our ornate rosette
  const cleaned = raw.replace(/<span\s+class=["']?end["']?[^>]*>[\s\S]*?<\/span>/gi, '').trim();
  const tagRegex = /<tajweed\s+class=["']?([a-z0-9_]+)["']?[^>]*>([\s\S]*?)<\/tajweed>/gi;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const plain = cleaned.slice(lastIndex, match.index).replace(/<[^>]+>/g, '');
      if (plain) segments.push({ text: plain, rule: 'plain' });
    }
    const rule = match[1].toLowerCase();
    const content = match[2].replace(/<[^>]+>/g, '');
    if (content) segments.push({ text: content, rule });
    lastIndex = tagRegex.lastIndex;
  }

  if (lastIndex < cleaned.length) {
    const rest = cleaned.slice(lastIndex).replace(/<[^>]+>/g, '');
    if (rest) segments.push({ text: rest, rule: 'plain' });
  }

  return segments;
}

export function getOfficialTajweedRuleClass(rule: string): string {
  switch (rule) {
    case 'madda_necessary':
    case 'madda_obligatory':
      return 'text-[#B31B34] dark:text-[#FF7B8E]';
    case 'madda_permissible':
      return 'text-[#C85A17] dark:text-[#FFA66B]';
    case 'madda_normal':
      return 'text-[#B84A62] dark:text-[#F49AB0]';
    case 'ghunnah':
    case 'idgham_shafawi':
    case 'idgham_ghunnah':
    case 'ikhafa':
    case 'ikhafa_shafawi':
      return 'text-[#0E7A4D] dark:text-[#5BE0A5]';
    case 'iqlab':
      return 'text-[#1565A6] dark:text-[#6CC0FF]';
    case 'qalqalah':
      return 'text-[#0D73A5] dark:text-[#6AD1FF]';
    case 'idgham_wo_ghunnah':
    case 'ham_wasl':
    case 'laam_shamsiyah':
    case 'slnt':
      return 'text-[#8C8F8D] dark:text-[#6E7A76]';
    default:
      return '';
  }
}

export function getOfficialTajweedRuleLabel(rule: string): string | undefined {
  switch (rule) {
    case 'madda_necessary':
      return 'مد لازم';
    case 'madda_obligatory':
      return 'مد واجب متصل';
    case 'madda_permissible':
      return 'مد جائز منفصل / عارض';
    case 'madda_normal':
      return 'مد طبيعي';
    case 'ghunnah':
      return 'غنة حركتين';
    case 'idgham_shafawi':
      return 'إدغام شفوي بغنة';
    case 'idgham_ghunnah':
      return 'إدغام بغنة';
    case 'idgham_wo_ghunnah':
      return 'إدغام بلا غنة';
    case 'ikhafa':
      return 'إخفاء حقيقي';
    case 'ikhafa_shafawi':
      return 'إخفاء شفوي';
    case 'iqlab':
      return 'إقلاب';
    case 'qalqalah':
      return 'قلقلة';
    case 'ham_wasl':
      return 'همزة وصل (تسقط وصلاً)';
    case 'laam_shamsiyah':
      return 'لام شمسية';
    case 'slnt':
      return 'حرف يُكتب ولا يُنطق';
    default:
      return undefined;
  }
}

export interface WordTajweedInfo {
  rule: string;
  label: string;
  lightColor: string;
  darkColor: string;
}

const RULE_PRIORITY: Record<string, number> = {
  madda_necessary: 100,
  madda_obligatory: 95,
  iqlab: 90,
  idgham_shafawi: 85,
  idgham_ghunnah: 82,
  ghunnah: 80,
  ikhafa: 78,
  ikhafa_shafawi: 76,
  qalqalah: 70,
  madda_permissible: 60,
  idgham_wo_ghunnah: 40,
};

const RULE_COLORS: Record<string, { light: string; dark: string }> = {
  madda_necessary: { light: '#B31B34', dark: '#FF7B8E' },
  madda_obligatory: { light: '#B31B34', dark: '#FF7B8E' },
  madda_permissible: { light: '#C85A17', dark: '#FFA66B' },
  ghunnah: { light: '#0E7A4D', dark: '#5BE0A5' },
  idgham_shafawi: { light: '#0E7A4D', dark: '#5BE0A5' },
  idgham_ghunnah: { light: '#0E7A4D', dark: '#5BE0A5' },
  ikhafa: { light: '#0E7A4D', dark: '#5BE0A5' },
  ikhafa_shafawi: { light: '#0E7A4D', dark: '#5BE0A5' },
  iqlab: { light: '#1565A6', dark: '#6CC0FF' },
  qalqalah: { light: '#0D73A5', dark: '#6AD1FF' },
  idgham_wo_ghunnah: { light: '#7A7F7D', dark: '#8C9B96' },
};

/**
 * Aligns official Quran Foundation `uthmani_tajweed` rules cleanly onto 1-based word positions
 * (`${verse_key}:${wordPosition}`) so QCF V2 15-line Madinah pages can be colored directly
 * with scholarly Tajweed colors without altering layout geometry or line counts.
 */
export function buildPageWordTajweedMap(
  versesMap: Record<string, string>
): Record<string, WordTajweedInfo> {
  const result: Record<string, WordTajweedInfo> = {};

  for (const [verseKey, rawHtml] of Object.entries(versesMap)) {
    const segments = parseOfficialTajweedMarkup(rawHtml);
    const wordRules: string[][] = [];
    let currentRules: string[] = [];
    let currentText = '';

    const flushWord = () => {
      const hasArabicLetter = /[\u0621-\u064A\u0671]/.test(currentText);
      if (hasArabicLetter) {
        wordRules.push(currentRules);
      }
      currentRules = [];
      currentText = '';
    };

    for (const seg of segments) {
      const parts = seg.text.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          flushWord();
        } else {
          currentText += part;
          if (seg.rule && seg.rule !== 'plain' && RULE_PRIORITY[seg.rule]) {
            currentRules.push(seg.rule);
          }
        }
      }
    }
    flushWord();

    wordRules.forEach((rules, idx) => {
      if (rules.length === 0) return;
      // Pick highest-priority audible rule for this word
      let bestRule = rules[0];
      let bestPriority = RULE_PRIORITY[bestRule] || 0;
      for (let r = 1; r < rules.length; r++) {
        const p = RULE_PRIORITY[rules[r]] || 0;
        if (p > bestPriority) {
          bestRule = rules[r];
          bestPriority = p;
        }
      }
      const colors = RULE_COLORS[bestRule];
      const label = getOfficialTajweedRuleLabel(bestRule);
      if (colors && label) {
        result[`${verseKey}:${idx + 1}`] = {
          rule: bestRule,
          label,
          lightColor: colors.light,
          darkColor: colors.dark,
        };
      }
    });
  }

  return result;
}

/**
 * Corrected fallback inline Tajweed rule tagger (used only when official character-level markup
 * hasn't loaded yet). Never strips vowels when detecting Noon Sakinah and never marks vowelized
 * final letters (e.g. عَذَابٌ, نَحْنُ) as Qalqalah or Idgham.
 */
export function classifyWordTajweed(word: string, nextWord?: string): TajweedWordAnalysis {
  const firstLetterOfNext = nextWord
    ? nextWord.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0671]/g, '')[0]
    : '';

  // 1. Maddah sign (ٓ \u0653) or آ
  if (word.includes('\u0653') || word.includes('آ')) {
    return { word, category: 'madd', label: 'مد' };
  }

  // 2. Ghunnah Mushaddadah (نّ or مّ)
  if (
    word.includes(`ن${SHADDAH}`) ||
    word.includes(`م${SHADDAH}`) ||
    /ن[\u064B-\u0650\u0652]?\u0651/.test(word) ||
    /م[\u064B-\u0650\u0652]?\u0651/.test(word)
  ) {
    return { word, category: 'ghunnah', label: 'غنة' };
  }

  // 3. Iqlab (small high meem \u06E2 or low meem \u06ED after noon/tanween before Baa)
  if (word.includes('\u06E2') || (word.includes('\u06ED') && firstLetterOfNext === 'ب')) {
    return { word, category: 'iqlab', label: 'إقلاب' };
  }

  // 4. Actual Tanween or Noon Sakinah at word end interacting with next word
  // IMPORTANT: Check exact trailing characters WITHOUT stripping Fatha/Damma/Kasra!
  const cleanedTail = word.replace(/[\u06D6-\u06EC\u06ED]/g, '');
  const endsWithTanween = /[\u064B\u064C\u064D][اٱى]?$/.test(cleanedTail);
  const lastNoonMatch = cleanedTail.match(/ن([\u064B-\u065F\u06E1]*)$/);
  const endsWithNoonSakin = Boolean(
    lastNoonMatch &&
      cleanedTail.length >= 2 &&
      (SUKUN_MARKS.has(lastNoonMatch[1]) || !VOWEL_MARKS.test(lastNoonMatch[1]))
  );

  if ((endsWithTanween || endsWithNoonSakin) && firstLetterOfNext) {
    if (IDGHAM_GHUNNAH_NEXT.has(firstLetterOfNext)) {
      return { word, category: 'idgham', label: 'إدغام' };
    }
    if (IKHFA_NEXT_LETTERS.has(firstLetterOfNext)) {
      return { word, category: 'ikhfa', label: 'إخفاء' };
    }
  }

  // 5. Mid-word Noon Sakinah before Ikhfa letter
  for (let i = 0; i < word.length - 1; i++) {
    if (word[i] === 'ن' && SUKUN_MARKS.has(word[i + 1])) {
      for (let j = i + 2; j < word.length; j++) {
        if (/[\u0621-\u064A]/.test(word[j])) {
          if (IKHFA_NEXT_LETTERS.has(word[j])) {
            return { word, category: 'ikhfa', label: 'إخفاء' };
          }
          break;
        }
      }
    }
  }

  // 6. Qalqalah ONLY on explicit sukun (قْ طْ بْ جْ دْ) — NEVER on vowelized letters like عَذَابٌ!
  for (let i = 0; i < word.length - 1; i++) {
    if (QALQALAH_LETTERS.has(word[i]) && SUKUN_MARKS.has(word[i + 1])) {
      return { word, category: 'qalqalah', label: 'قلقلة' };
    }
  }

  return { word, category: 'none' };
}

export function getTajweedClassName(cat: TajweedCategory): string {
  switch (cat) {
    case 'madd':
      return 'tj-madd';
    case 'ghunnah':
      return 'tj-ghunnah';
    case 'qalqalah':
      return 'tj-qalqalah';
    case 'ikhfa':
      return 'tj-ikhfa';
    case 'idgham':
      return 'tj-idgham';
    case 'iqlab':
      return 'text-[#1565A6] dark:text-[#6CC0FF]';
    case 'silent':
      return 'text-[#8C8F8D] dark:text-[#6E7A76]';
    default:
      return '';
  }
}

export const TAJWEED_LEGEND_ITEMS: { cat: TajweedCategory; label: string; desc: string }[] = [
  { cat: 'madd', label: 'مد لازم / واجب', desc: 'إطالة الصوت ٤–٦ حركات' },
  { cat: 'ghunnah', label: 'غنة وإخفاء وإدغام بغنة', desc: 'صوت الخيشوم حركتين' },
  { cat: 'qalqalah', label: 'قلقلة', desc: 'اهتزاز الحرف الساكن' },
  { cat: 'iqlab', label: 'إقلاب', desc: 'قلب النون ميماً مخفاة' },
  { cat: 'silent', label: 'رمادي (لا يُنطق)', desc: 'همزة وصل أو لام شمسية أو صامت' },
];

export interface MushafPage {
  pageNumber: number; // 1-based within surah
  ayahs: AyahData[];
  startsSurah: boolean;
}

/**
 * Splits a Surah's ayahs into visually balanced Mushaf pages (~520 chars max per page),
 * keeping complete ayahs together on the same page for clarity during memorization.
 */
export function paginateSurahIntoPages(ayahs: AyahData[], maxCharsPerPage = 520): MushafPage[] {
  if (!ayahs || ayahs.length === 0) return [];
  const pages: MushafPage[] = [];
  let currentBatch: AyahData[] = [];
  let currentChars = 0;

  for (let i = 0; i < ayahs.length; i++) {
    const a = ayahs[i];
    const len = a.text.length + 12; // approximate rosette space

    if (currentBatch.length > 0 && currentChars + len > maxCharsPerPage) {
      pages.push({
        pageNumber: pages.length + 1,
        ayahs: currentBatch,
        startsSurah: pages.length === 0,
      });
      currentBatch = [];
      currentChars = 0;
    }

    currentBatch.push(a);
    currentChars += len;
  }

  if (currentBatch.length > 0) {
    pages.push({
      pageNumber: pages.length + 1,
      ayahs: currentBatch,
      startsSurah: pages.length === 0,
    });
  }

  return pages;
}

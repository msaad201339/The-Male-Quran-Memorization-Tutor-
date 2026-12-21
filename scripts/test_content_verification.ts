/**
 * Acceptance test suite for:
 * 1. Quranic quote verification in /api/explain (removes fabricated words/examples, clears fabricated anchors).
 * 2. Quranic quote verification in /api/tasmi/evaluate (removes fabricated expectedWord quotes).
 * 3. Deterministic SM-2 quality derived strictly from accuracy (ignores model value).
 * 4. Prompt version synchronization between server and client cache.
 *
 * Run with: npx tsx scripts/test_content_verification.ts
 */
import assert from 'node:assert/strict';
import {
  deriveSm2QualityFromAccuracy,
  EXPLAIN_PROMPT_VERSION as SERVER_EXPLAIN_VERSION,
  isQuoteInSource,
  sanitizeExplanationQuotes,
  sanitizeTasmiMistakes,
} from '../server.ts';
import {
  AI_GENERATED_LABEL,
  EXPLAIN_PROMPT_VERSION as CLIENT_EXPLAIN_VERSION,
  TASMI_DISCLAIMER_LABEL,
} from '../src/lib/aiCache.ts';

function run() {
  // 1. Prompt version sync & fixed disclaimer texts
  assert.equal(
    SERVER_EXPLAIN_VERSION,
    CLIENT_EXPLAIN_VERSION,
    'Server and client EXPLAIN_PROMPT_VERSION must stay synchronized'
  );
  assert.equal(
    AI_GENERATED_LABEL,
    'شرح مولَّد آليًا، ليس تفسيرًا معتمدًا، فراجع التفسير المعتمد'
  );
  assert.equal(
    TASMI_DISCLAIMER_LABEL,
    'التقييم يقارن الحروف فقط، ولا يكشف أخطاء التشكيل والتجويد، وليس بديلًا عن المعلّم'
  );
  console.log('PASS [1/4]: Prompt versions synchronized & exact disclaimer labels verified');

  // 2. Quote verification on /api/explain output
  const sourceFatiha =
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ مَٰلِكِ يَوْمِ ٱلدِّينِ';

  assert.equal(isQuoteInSource('الْكَوَاكِبُ', sourceFatiha.replace(/[\u064B-\u065F\u0670]/g, '')), false);
  const explanation = sanitizeExplanationQuotes(
    {
      title: 'شرح الفاتحة',
      wordMeanings: [
        { word: 'الْعَالَمِينَ', meaning: 'كل ما سوى الله', visualCue: '' },
        { word: 'الْكَوَاكِبُ', meaning: 'كلمة مختلقة غير موجودة', visualCue: '' }, // fabricated
      ],
      tajweedHighlights: [
        { rule: 'إدغام', example: 'مَالِكِ يَوْمِ', howToRead: 'صحيح' },
        { rule: 'قلقلة', example: 'قُلْ هُوَ اللَّهُ', howToRead: 'اقتباس من سورة أخرى' }, // not in source
      ],
      linkMapSteps: [
        {
          label: 'مطلع السورة',
          range: '1-4',
          theme: 'الحمد والملك',
          anchorWords: 'الْحَمْدُ لِلَّهِ',
          connection: '...',
        },
        {
          label: 'خطوة بمفتاح غير مطابق',
          range: '4',
          theme: 'اختبار',
          anchorWords: 'آية غير موجودة أصلاً',
          connection: '...',
        },
      ],
    },
    sourceFatiha
  );

  const words = explanation.wordMeanings as { word: string }[];
  const tajweed = explanation.tajweedHighlights as { example: string }[];
  const steps = explanation.linkMapSteps as { anchorWords: string; anchorVerified?: boolean }[];
  assert.equal(words.length, 1, 'Fabricated wordMeaning must be removed');
  assert.equal(words[0].word, 'الْعَالَمِينَ');
  assert.equal(tajweed.length, 1, 'Non-matching tajweed example must be removed');
  assert.equal(tajweed[0].example, 'مَالِكِ يَوْمِ');
  assert.equal(steps[0].anchorVerified, true);
  assert.equal(steps[1].anchorWords, '', 'Non-matching anchorWords must be cleared');
  assert.equal(steps[1].anchorVerified, false);
  console.log('PASS [2/4]: /api/explain quote verification kept valid quotes and removed/cleared non-matching ones');

  // 3. Quote verification on /api/tasmi/evaluate mistakesExplanation
  const { items, removedCount } = sanitizeTasmiMistakes(
    [
      { expectedWord: 'الرَّحِيمِ', spokenWord: 'الرحمن', errorType: 'إبدال', tip: 'انتبه' },
      { expectedWord: 'الْقُدُّوسُ', spokenWord: 'القدوس', errorType: 'مختلق', tip: 'غير موجود بالنص' },
      { expectedWord: '', spokenWord: 'زيادة', errorType: 'كلمة زائدة', tip: 'لا توجد في الأصل' },
    ],
    sourceFatiha
  );
  assert.equal(removedCount, 1, 'Exactly one fabricated expectedWord must be removed');
  assert.equal(items.length, 2, 'Valid expectedWord and empty expectedWord (extra spoken word) remain');
  console.log('PASS [3/4]: /api/tasmi/evaluate removed fabricated expectedWord quotes');

  // 4. Deterministic SM-2 derivation strictly from accuracy
  const cases: Array<[number, number]> = [
    [100, 5],
    [95, 5],
    [94, 4],
    [85, 4],
    [84, 3],
    [70, 3],
    [69, 2],
    [50, 2],
    [49, 1],
    [25, 1],
    [24, 0],
    [0, 0],
  ];
  for (const [acc, expectedQ] of cases) {
    assert.equal(
      deriveSm2QualityFromAccuracy(acc),
      expectedQ,
      `accuracy=${acc} should deterministically map to sm2Quality=${expectedQ}`
    );
  }
  console.log('PASS [4/4]: sm2Quality derived deterministically from accuracy across all 6 buckets (0..5)');
  console.log('ALL CONTENT VERIFICATION TESTS PASSED.');
}

run();

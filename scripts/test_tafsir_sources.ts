import assert from 'node:assert/strict';
import {
  ALLOWED_TAFSIR_SLUGS,
  fetchTafsirAyahData,
  fetchTafsirSurahData,
  resolveTafsirCatalog,
} from '../server.ts';
import { sanitizeTafsirHtml } from '../src/lib/sanitizeTafsir.ts';

async function main() {
  console.log('=== Testing Authentic Tafsir Sources & Downloads ===');

  // 1. Dynamic catalog resolution by slug (no hardcoded resource IDs)
  const catalog = await resolveTafsirCatalog(true);
  assert.equal(catalog.missingSlugs.length, 0, `Missing tafsir slugs: ${catalog.missingSlugs.join(', ')}`);
  for (const slug of ALLOWED_TAFSIR_SLUGS) {
    const item = catalog.bySlug.get(slug);
    assert.ok(item, `Expected slug ${slug} in catalog`);
    assert.ok(Number.isInteger(item.resourceId) && item.resourceId > 0, `Invalid resourceId for ${slug}`);
    assert.ok(item.bookTitle.length > 0 && item.author.length > 0, `Missing attribution for ${slug}`);
    console.log(`[PASS] resolved ${slug} -> resourceId=${item.resourceId}, author="${item.author}"`);
  }

  // 2. Acceptance checks: Al-Fatiha (1:1), Al-Baqarah (2:255), An-Nas (114:1 & 114:6) for Tabari & Qurtubi
  const testCases: Array<{ slug: 'ar-tafsir-al-tabari' | 'ar-tafseer-al-qurtubi'; surah: number; ayah: number }> = [
    { slug: 'ar-tafsir-al-tabari', surah: 1, ayah: 1 },
    { slug: 'ar-tafseer-al-qurtubi', surah: 1, ayah: 1 },
    { slug: 'ar-tafsir-al-tabari', surah: 2, ayah: 255 },
    { slug: 'ar-tafseer-al-qurtubi', surah: 2, ayah: 255 },
    { slug: 'ar-tafsir-al-tabari', surah: 114, ayah: 1 },
    { slug: 'ar-tafseer-al-qurtubi', surah: 114, ayah: 6 },
  ];

  for (const tc of testCases) {
    const data = (await fetchTafsirAyahData(tc.slug, tc.surah, tc.ayah)) as {
      available: boolean;
      text: string;
      bookName: string;
      author: string;
      source: string;
    };
    assert.equal(data.available, true, `Expected available tafsir for ${tc.slug} ${tc.surah}:${tc.ayah}`);
    assert.ok(data.text.length > 40, `Unexpected short text for ${tc.slug} ${tc.surah}:${tc.ayah}`);
    assert.ok(data.bookName && data.author && data.source, `Missing source footer metadata`);
    console.log(`[PASS] ${tc.slug} ${tc.surah}:${tc.ayah} len=${data.text.length} source="${data.source}"`);
  }

  // 3. Server cache hit check on repeated ayah fetch
  const cached = (await fetchTafsirAyahData('ar-tafsir-al-tabari', 1, 1)) as { cache?: string };
  assert.equal(cached.cache, 'hit', 'Expected cache hit on second fetch for Tabari 1:1');
  console.log('[PASS] server cache HIT verified for ar-tafsir-al-tabari 1:1');

  // 4. Surah download completeness report (An-Nas 114 — 6 ayahs)
  const surahReport = (await fetchTafsirSurahData('ar-tafseer-al-qurtubi', 114)) as {
    expectedAyahs: number;
    availableCount: number;
    missingAyahs: number[];
    byteSize: number;
    ayahs: { ayah: number; text: string }[];
  };
  assert.equal(surahReport.expectedAyahs, 6, 'Expected 6 ayahs for An-Nas');
  assert.equal(surahReport.availableCount + surahReport.missingAyahs.length, surahReport.expectedAyahs);
  assert.ok(surahReport.byteSize > 0, 'Expected positive byteSize');
  console.log(
    `[PASS] surah download report Qurtubi 114: available=${surahReport.availableCount}/${surahReport.expectedAyahs}, missing=${surahReport.missingAyahs.length}, bytes=${surahReport.byteSize}`
  );

  // 5. HTML sanitization check (fail-safe escaping in Node / DOMPurify in browser)
  const xssSample = '<p>تفسير</p><script>alert(1)</script><img src=x onerror=alert(2)>';
  const sanitized = sanitizeTafsirHtml(xssSample);
  assert.ok(!sanitized.includes('<script'), 'Script tag must never remain unescaped');
  assert.ok(!sanitized.includes('<img'), 'Unsafe img tag must never remain unescaped');
  console.log('[PASS] sanitizeTafsirHtml neutralizes unsafe markup');

  console.log('ALL 5 TAFSIR TESTS PASSED');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

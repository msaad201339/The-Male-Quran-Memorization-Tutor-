/**
 * Downloads the complete Uthmani Quran (114 surahs, 6236 ayahs) from Tanzil Project
 * (canonical source) and an independent verification copy from Quran.com API v4.
 * Compares both copies ayah-by-ayah after script normalization without auto-merging,
 * writes scripts/diff_report.json, public/data/quran-uthmani.json, and public/data/manifest.json.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const TANZIL_TEXT_URL =
  'https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true';
const TANZIL_META_URL = 'https://tanzil.net/res/text/metadata/quran-data.xml';
const QURAN_COM_UTHMANI_URL = 'https://api.quran.com/api/v4/quran/verses/uthmani';

const BISMILLAH_TANZIL = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ';

interface MetaPoint {
  index: number;
  sura: number;
  aya: number;
}

interface SuraMeta {
  index: number;
  ayas: number;
  start: number;
  name: string;
  tname: string;
  ename: string;
  type: 'Meccan' | 'Medinan';
  order: number;
  rukus: number;
}

interface AyahRecord {
  surah: number;
  ayah: number;
  text: string;
  page: number;
  juz: number;
  hizb: number;
  ruku: number;
}

interface DiffEntry {
  key: string;
  surah: number;
  ayah: number;
  kind: 'normalized_mismatch' | 'missing_in_quran_com' | 'missing_in_tanzil' | 'bismillah_prefix_only';
  tanzilText: string;
  quranComText: string;
  tanzilNormalized: string;
  quranComNormalized: string;
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /(\w+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = m[2];
  }
  return attrs;
}

function parseMetadataXml(xml: string): {
  suras: SuraMeta[];
  pages: MetaPoint[];
  juzs: MetaPoint[];
  hizbs: MetaPoint[];
  rukus: MetaPoint[];
} {
  const suras: SuraMeta[] = [];
  const suraRe = /<sura\s+([^>]+)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = suraRe.exec(xml)) !== null) {
    const a = parseAttributes(m[1]);
    suras.push({
      index: Number(a.index),
      ayas: Number(a.ayas),
      start: Number(a.start),
      name: a.name,
      tname: a.tname,
      ename: a.ename,
      type: a.type === 'Meccan' ? 'Meccan' : 'Medinan',
      order: Number(a.order),
      rukus: Number(a.rukus),
    });
  }

  function parsePoints(tag: string, innerTag: string): MetaPoint[] {
    const sectionMatch = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
    if (!sectionMatch) {
      throw new Error(`Missing <${tag}> section in Tanzil metadata XML.`);
    }
    const points: MetaPoint[] = [];
    const re = new RegExp(`<${innerTag}\\s+([^>]+)\\/>`, 'g');
    let pm: RegExpExecArray | null;
    while ((pm = re.exec(sectionMatch[1])) !== null) {
      const a = parseAttributes(pm[1]);
      points.push({
        index: Number(a.index),
        sura: Number(a.sura),
        aya: Number(a.aya),
      });
    }
    return points;
  }

  const pages = parsePoints('pages', 'page');
  const juzs = parsePoints('juzs', 'juz');
  const hizbs = parsePoints('hizbs', 'quarter');
  const rukus = parsePoints('rukus', 'ruku');

  return { suras, pages, juzs, hizbs, rukus };
}

function comparePos(s1: number, a1: number, s2: number, a2: number): number {
  if (s1 !== s2) return s1 - s2;
  return a1 - a2;
}

function findCurrentDivision(points: MetaPoint[], surah: number, ayah: number): number {
  let lo = 0;
  let hi = points.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (comparePos(points[mid].sura, points[mid].aya, surah, ayah) <= 0) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return points[ans]?.index ?? 1;
}

/**
 * Normalizes Uthmani Arabic orthography strictly for cross-source comparison
 * (does NOT modify the canonical stored Tanzil text).
 */
function normalizeForComparison(input: string): string {
  return input
    .replace(/^\uFEFF/, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/[\u0671\u0622\u0623\u0625]/g, 'ا')
    .replace(/\u0649/g, 'ي')
    .replace(/\u0629/g, 'ه')
    .replace(/\u0624/g, 'و')
    .replace(/\u0626/g, 'ي')
    .replace(/\u0621/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url: string, label: string): Promise<string> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!resp.ok) {
    throw new Error(`Failed to download ${label}: HTTP ${resp.status} ${resp.statusText}`);
  }
  return resp.text();
}

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!resp.ok) {
    throw new Error(`Failed to download ${label}: HTTP ${resp.status} ${resp.statusText}`);
  }
  return (await resp.json()) as T;
}

async function main() {
  console.log('1) Downloading canonical Uthmani Quran text from Tanzil Project...');
  const tanzilRaw = await fetchText(TANZIL_TEXT_URL, 'Tanzil quran-uthmani');

  const versionMatch = tanzilRaw.match(/Tanzil Quran Text\s*\(([^)]+)\)/i);
  const tanzilVersion = versionMatch ? versionMatch[1].trim() : 'Uthmani, Version 1.1';

  const tanzilLines = tanzilRaw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const tanzilCopyrightLines = tanzilRaw
    .split(/\r?\n/)
    .filter((l) => l.startsWith('#'))
    .join('\n');

  const tanzilMap = new Map<string, { surah: number; ayah: number; text: string }>();
  const orderedTanzil: { surah: number; ayah: number; text: string }[] = [];

  for (const line of tanzilLines) {
    const firstSep = line.indexOf('|');
    const secondSep = line.indexOf('|', firstSep + 1);
    if (firstSep < 0 || secondSep < 0) {
      throw new Error(`Malformed Tanzil line: ${line.slice(0, 60)}`);
    }
    const surah = Number(line.slice(0, firstSep));
    const ayah = Number(line.slice(firstSep + 1, secondSep));
    const text = line.slice(secondSep + 1);
    if (!Number.isInteger(surah) || !Number.isInteger(ayah) || !text) {
      throw new Error(`Invalid Tanzil record: ${line.slice(0, 60)}`);
    }
    const key = `${surah}:${ayah}`;
    if (tanzilMap.has(key)) {
      throw new Error(`Duplicate Tanzil ayah key detected: ${key}`);
    }
    const rec = { surah, ayah, text };
    tanzilMap.set(key, rec);
    orderedTanzil.push(rec);
  }

  console.log(`   Tanzil ayahs downloaded: ${orderedTanzil.length} (${tanzilVersion})`);

  console.log('2) Downloading official Tanzil metadata (quran-data.xml)...');
  const metaXml = await fetchText(TANZIL_META_URL, 'Tanzil quran-data.xml');
  const meta = parseMetadataXml(metaXml);
  console.log(
    `   Metadata loaded: ${meta.suras.length} suras, ${meta.pages.length} pages, ${meta.juzs.length} juzs, ${meta.hizbs.length} hizb-quarters, ${meta.rukus.length} rukus`
  );

  if (meta.suras.length !== 114) {
    throw new Error(`Expected 114 suras in metadata, got ${meta.suras.length}`);
  }
  if (orderedTanzil.length !== 6236) {
    throw new Error(`Expected 6236 ayahs from Tanzil, got ${orderedTanzil.length}`);
  }

  console.log('3) Downloading independent verification copy from Quran.com API v4...');
  const qcomJson = await fetchJson<{
    verses?: { id: number; verse_key: string; text_uthmani: string }[];
  }>(QURAN_COM_UTHMANI_URL, 'Quran.com API v4 uthmani');

  if (!Array.isArray(qcomJson.verses) || qcomJson.verses.length === 0) {
    throw new Error('Quran.com API v4 returned empty verses array.');
  }

  const qcomMap = new Map<string, string>();
  for (const v of qcomJson.verses) {
    qcomMap.set(v.verse_key, v.text_uthmani);
  }
  console.log(`   Quran.com v4 ayahs downloaded: ${qcomMap.size}`);

  console.log('4) Comparing Tanzil vs Quran.com v4 ayah-by-ayah (no auto-merge)...');
  const diffs: DiffEntry[] = [];
  const bismillahPrefixDiffs: DiffEntry[] = [];
  let exactRawMatches = 0;
  let exactNormalizedMatches = 0;

  for (const rec of orderedTanzil) {
    const key = `${rec.surah}:${rec.ayah}`;
    const qText = qcomMap.get(key);
    if (qText === undefined) {
      diffs.push({
        key,
        surah: rec.surah,
        ayah: rec.ayah,
        kind: 'missing_in_quran_com',
        tanzilText: rec.text,
        quranComText: '',
        tanzilNormalized: normalizeForComparison(rec.text),
        quranComNormalized: '',
      });
      continue;
    }

    if (rec.text === qText) {
      exactRawMatches += 1;
      exactNormalizedMatches += 1;
      continue;
    }

    const tNorm = normalizeForComparison(rec.text);
    const qNorm = normalizeForComparison(qText);

    if (tNorm === qNorm) {
      exactNormalizedMatches += 1;
      continue;
    }

    // Check if the sole difference is Tanzil's opening Bismillah prefix on ayah 1 (surahs 2..114 except 9)
    if (rec.surah !== 1 && rec.surah !== 9 && rec.ayah === 1) {
      const tWithoutBismillah = rec.text.startsWith(BISMILLAH_TANZIL)
        ? rec.text.slice(BISMILLAH_TANZIL.length)
        : rec.text;
      if (normalizeForComparison(tWithoutBismillah) === qNorm) {
        bismillahPrefixDiffs.push({
          key,
          surah: rec.surah,
          ayah: rec.ayah,
          kind: 'bismillah_prefix_only',
          tanzilText: rec.text,
          quranComText: qText,
          tanzilNormalized: tNorm,
          quranComNormalized: qNorm,
        });
        continue;
      }
    }

    diffs.push({
      key,
      surah: rec.surah,
      ayah: rec.ayah,
      kind: 'normalized_mismatch',
      tanzilText: rec.text,
      quranComText: qText,
      tanzilNormalized: tNorm,
      quranComNormalized: qNorm,
    });
  }

  for (const [key, qText] of qcomMap.entries()) {
    if (!tanzilMap.has(key)) {
      const [s, a] = key.split(':').map(Number);
      diffs.push({
        key,
        surah: s,
        ayah: a,
        kind: 'missing_in_tanzil',
        tanzilText: '',
        quranComText: qText,
        tanzilNormalized: '',
        quranComNormalized: normalizeForComparison(qText),
      });
    }
  }

  // Write diff report transparently
  const diffReport = {
    generatedAt: new Date().toISOString(),
    canonicalSource: 'Tanzil Project (quran-uthmani)',
    canonicalVersion: tanzilVersion,
    verificationSource: 'Quran.com API v4 (text_uthmani)',
    autoMerged: false,
    summary: {
      tanzilAyahCount: orderedTanzil.length,
      quranComAyahCount: qcomMap.size,
      exactRawMatches,
      exactNormalizedMatches,
      bismillahPrefixOnlyDifferences: bismillahPrefixDiffs.length,
      normalizedMismatchesAndMissing: diffs.length,
    },
    differences: diffs,
    bismillahPrefixDifferences: bismillahPrefixDiffs,
  };

  const diffReportPath = path.join(ROOT_DIR, 'scripts', 'diff_report.json');
  fs.writeFileSync(diffReportPath, JSON.stringify(diffReport, null, 2), 'utf8');

  console.log('   --- Comparison Report ---');
  console.log(`   Exact raw matches: ${exactRawMatches}`);
  console.log(`   Exact normalized matches (incl. raw): ${exactNormalizedMatches}`);
  console.log(`   Bismillah prefix-only (ayah 1, surahs 2..114 excl. 9): ${bismillahPrefixDiffs.length}`);
  console.log(`   Normalized mismatches / missing: ${diffs.length}`);
  if (diffs.length > 0) {
    console.log('   Sample differences (full list saved in scripts/diff_report.json):');
    for (const d of diffs.slice(0, 15)) {
      console.log(`     [${d.key}] (${d.kind})`);
      console.log(`       Tanzil norm:    ${d.tanzilNormalized}`);
      console.log(`       Quran.com norm: ${d.quranComNormalized}`);
    }
  }

  console.log('5) Building public/data/quran-uthmani.json (canonical Tanzil verbatim)...');
  const ayahs: AyahRecord[] = orderedTanzil.map((rec) => {
    const quarterIndex = findCurrentDivision(meta.hizbs, rec.surah, rec.ayah);
    const hizbNumber = Math.floor((quarterIndex - 1) / 4) + 1;
    return {
      surah: rec.surah,
      ayah: rec.ayah,
      text: rec.text,
      page: findCurrentDivision(meta.pages, rec.surah, rec.ayah),
      juz: findCurrentDivision(meta.juzs, rec.surah, rec.ayah),
      hizb: hizbNumber,
      ruku: findCurrentDivision(meta.rukus, rec.surah, rec.ayah),
    };
  });

  // Also include surah metadata derived directly from Tanzil quran-data.xml (zero hardcoded guesses)
  const firstAyahBySurah = new Map<number, AyahRecord>();
  for (const a of ayahs) {
    if (!firstAyahBySurah.has(a.surah)) firstAyahBySurah.set(a.surah, a);
  }

  const surahs = meta.suras.map((s) => {
    const first = firstAyahBySurah.get(s.index);
    return {
      number: s.index,
      name: s.name,
      englishName: s.tname,
      englishNameTranslation: s.ename,
      revelationType: s.type === 'Meccan' ? 'مكية' : 'مدنية',
      numberOfAyahs: s.ayas,
      startPage: first?.page ?? 1,
      juz: first?.juz ?? 1,
      hizb: first?.hizb ?? 1,
      rukus: s.rukus,
    };
  });

  const dataDir = path.join(ROOT_DIR, 'public', 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const outputPayload = {
    source: 'Tanzil Project (quran-uthmani)',
    sourceUrl: 'https://tanzil.net',
    version: tanzilVersion,
    copyrightNotice: tanzilCopyrightLines,
    surahCount: surahs.length,
    ayahCount: ayahs.length,
    surahs,
    ayahs,
  };

  const quranJsonContent = JSON.stringify(outputPayload);
  const quranJsonPath = path.join(dataDir, 'quran-uthmani.json');
  fs.writeFileSync(quranJsonPath, quranJsonContent, 'utf8');

  const sha256 = crypto
    .createHash('sha256')
    .update(Buffer.from(quranJsonContent, 'utf8'))
    .digest('hex');

  const manifest = {
    file: 'quran-uthmani.json',
    source: 'Tanzil Project (quran-uthmani)',
    sourceUrl: 'https://tanzil.net',
    metadataSource: 'Tanzil Project (quran-data.xml v1.0)',
    verificationSource: 'Quran.com API v4 (text_uthmani)',
    version: tanzilVersion,
    downloadedAt: new Date().toISOString(),
    sha256,
    byteSize: Buffer.byteLength(quranJsonContent, 'utf8'),
    surahCount: surahs.length,
    ayahCount: ayahs.length,
  };

  const manifestPath = path.join(dataDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`6) Saved ${quranJsonPath} (${manifest.byteSize} bytes)`);
  console.log(`   Saved ${manifestPath}`);
  console.log(`   SHA-256: ${sha256}`);
  console.log(`   Saved ${diffReportPath}`);
}

main().catch((err) => {
  console.error('BUILD FAILED (no fallback text written):', err instanceof Error ? err.message : err);
  process.exit(1);
});

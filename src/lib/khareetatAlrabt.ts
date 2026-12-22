import type { AIExplanationResult, ExplainMode, MindMapStep } from '../types/quran';
import type { SurahInfoDetail } from '../types/mushafReader';
import { STATIC_SURAH_REASONS, STATIC_SURAH_VIRTUES } from '../data/mushafMetadata';
import { toArabicDigits } from './tajweed';

export type LocalMapScope = 'ayah' | 'passage' | 'page' | 'surah';

export type OriginKind = 'tafsir' | 'ijtihad' | 'mixed';

interface CompactAxis {
  i: number;
  n: string;
  f: number;
  e: number;
  x: string;
  l: string;
  o: number;
  r?: string[];
}

interface CompactSegment {
  f: number;
  e: number;
  d?: number;
  n: string;
  x: string;
  p?: string;
  l?: string;
  o: number;
  r?: string[];
}

interface CompactMeaning {
  f: number;
  e: number;
  n: string;
  ap: string;
  o: number;
  r?: string[];
}

interface CompactStory {
  rv: string;
  tx: string;
  ev?: string[];
  o: number;
  r?: string[];
}

interface CompactVocab {
  w: string;
  d: string;
  a?: number;
  r?: string[];
}

interface CompactTajweed {
  rl: string;
  ex: string;
  tip: string;
}

interface CompactAyahStudy {
  n: string;
  rf?: string;
  ap?: string;
  r?: string[];
  v?: CompactVocab[];
}

interface CompactSurah {
  t: string;
  a: CompactAxis[];
  g: CompactSegment[];
  m: CompactMeaning[];
  c: CompactStory;
  v: CompactVocab[];
  j: CompactTajweed[];
  ay?: Record<string, CompactAyahStudy>;
}

interface CompactPage {
  s: number;
  f: number;
  e: number;
  t: string;
  h: CompactAxis[];
}

interface CompactKhareetatDataset {
  meta: {
    v: string;
    mushaf: string;
    note: string;
    books: Record<string, string>;
    origin: Record<string, string>;
    coverage?: {
      surahs?: number;
      pages?: number;
      detailed_pages?: number[];
      detailed_ayah_surahs?: number[];
      derived_pages_note?: string;
    };
  };
  surahs: Record<string, CompactSurah>;
  pages: Record<string, CompactPage>;
}

export interface LocalExplanationBundle {
  explanation: AIExplanationResult;
  origin: OriginKind;
  refs: string[];
  note: string;
  isDetailedPage?: boolean;
}

export interface LocalSurahInfoBundle {
  info: SurahInfoDetail;
  origin: OriginKind;
  refs: string[];
  note: string;
}

const DEFAULT_BOOKS: Record<string, string> = {
  tb: 'الطبري',
  qt: 'القرطبي',
  ik: 'ابن كثير',
  sd: 'السعدي',
  tm: 'التفسير الموضوعي',
  bg: 'البغوي',
  sh: 'الشوكاني',
  bh: 'البخاري',
  sm: 'مسلم',
};

let datasetCache: CompactKhareetatDataset | null = null;
let loadPromise: Promise<CompactKhareetatDataset | null> | null = null;

export function getKhareetatSync(): CompactKhareetatDataset | null {
  return datasetCache;
}

export function loadKhareetatAlrabt(): Promise<CompactKhareetatDataset | null> {
  if (datasetCache) return Promise.resolve(datasetCache);
  if (loadPromise) return loadPromise;

  loadPromise = fetch('/data/khareetat-alrabt.json')
    .then(async (resp) => {
      if (!resp.ok) return null;
      const json = (await resp.json()) as CompactKhareetatDataset;
      if (!json?.surahs || !json?.pages) return null;
      datasetCache = json;
      return json;
    })
    .catch(() => null)
    .finally(() => {
      loadPromise = null;
    });

  return loadPromise;
}

export function formatLocalRef(ref: string, books: Record<string, string> = DEFAULT_BOOKS): string {
  const idx = ref.indexOf(':');
  if (idx === -1) return ref;
  const code = ref.slice(0, idx);
  const rest = ref.slice(idx + 1).trim();
  const bookName = books[code] || code;
  return rest ? `${bookName} (${rest})` : bookName;
}

function expandRefs(refs: string[] | undefined, books: Record<string, string>): string[] {
  if (!Array.isArray(refs) || refs.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of refs) {
    const label = formatLocalRef(r, books);
    if (label && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

function resolveOrigin(origins: number[]): OriginKind {
  if (origins.length === 0) return 'tafsir';
  const hasTafsir = origins.includes(0);
  const hasIjtihad = origins.includes(1);
  if (hasTafsir && hasIjtihad) return 'mixed';
  return hasTafsir ? 'tafsir' : 'ijtihad';
}

function formatRangeLabel(fromAyah: number, toAyah: number): string {
  if (fromAyah === toAyah) return `الآية ${toArabicDigits(fromAyah)}`;
  return `الآيات ${toArabicDigits(fromAyah)}–${toArabicDigits(toAyah)}`;
}

export function getOriginBadgeText(origin: OriginKind): string {
  if (origin === 'tafsir') return 'مستخلص من كتب التفسير';
  if (origin === 'ijtihad') return 'اجتهاد تدبّري';
  return 'تفسير واجتهاد تدبّري';
}

export function getLocalExplanationSync(params: {
  mode: ExplainMode;
  scope?: LocalMapScope;
  surahNumber: number;
  surahName?: string;
  ayahNumber: number;
  pageNumber?: number;
  startAyah?: number;
  endAyah?: number;
}): LocalExplanationBundle | null {
  const ds = datasetCache;
  if (!ds) return null;

  const surah = ds.surahs[String(params.surahNumber)];
  if (!surah) return null;

  const books = ds.meta?.books || DEFAULT_BOOKS;
  const note = ds.meta?.note || '';
  const surahLabel = params.surahName || `سورة ${toArabicDigits(params.surahNumber)}`;
  const ayah = Math.max(1, params.ayahNumber || 1);

  const matchingSeg =
    surah.g.find((seg) => ayah >= seg.f && ayah <= seg.e) || surah.g[0];
  const matchingMeaning =
    surah.m.find((m) => ayah >= m.f && ayah <= m.e) || surah.m[0];
  const ayahStudy = surah.ay?.[String(ayah)];

  if (params.mode === 'modern') {
    const simpleMeaning = ayahStudy?.n || matchingMeaning?.n || surah.t;
    const modernApplication = ayahStudy?.ap || matchingMeaning?.ap || '';
    const reflectionQuestion = ayahStudy?.rf || matchingSeg?.l || '';
    const rawRefs = [...(ayahStudy?.r || []), ...(matchingMeaning?.r || [])];
    return {
      explanation: {
        title: `${surahLabel} · الآية ${toArabicDigits(ayah)}`,
        simpleMeaning,
        storyOrContext: surah.c?.tx || '',
        wordMeanings: [],
        tajweedHighlights: [],
        modernApplication,
        memoryAnchor: matchingSeg ? `${matchingSeg.n}: ${matchingSeg.x}` : surah.t,
        reflectionQuestion,
      },
      origin: ayahStudy ? 'tafsir' : resolveOrigin([matchingMeaning?.o ?? 0]),
      refs: expandRefs(rawRefs, books),
      note,
    };
  }

  if (params.mode === 'story') {
    const eventsText =
      Array.isArray(surah.c?.ev) && surah.c.ev.length > 0
        ? `\n\nأبرز المحطات:\n• ${surah.c.ev.join('\n• ')}`
        : '';
    return {
      explanation: {
        title: `سياق ${surahLabel}`,
        simpleMeaning: surah.c?.rv || '',
        storyOrContext: `${surah.c?.rv ? `${surah.c.rv}\n\n` : ''}${surah.c?.tx || surah.t}${eventsText}`,
        wordMeanings: [],
        tajweedHighlights: [],
        modernApplication: matchingMeaning?.ap || '',
        memoryAnchor: matchingSeg
          ? `موقع الآية ${toArabicDigits(ayah)} (${matchingSeg.n}): ${matchingSeg.x}`
          : surah.t,
        reflectionQuestion: '',
      },
      origin: resolveOrigin([surah.c?.o ?? 0]),
      refs: expandRefs(surah.c?.r, books),
      note,
    };
  }

  if (params.mode === 'words') {
    const combined: CompactVocab[] = [];
    const seen = new Set<string>();
    const addVocab = (item: CompactVocab) => {
      if (!item?.w || seen.has(item.w)) return;
      seen.add(item.w);
      combined.push(item);
    };
    if (Array.isArray(ayahStudy?.v)) {
      ayahStudy.v.forEach(addVocab);
    }
    const sortedSurahVocab = [...(surah.v || [])].sort((a, b) => {
      const da = a.a ? Math.abs(a.a - ayah) : 999;
      const db = b.a ? Math.abs(b.a - ayah) : 999;
      return da - db;
    });
    sortedSurahVocab.forEach(addVocab);

    const rawRefs = combined.flatMap((v) => v.r || []);
    return {
      explanation: {
        title: `مفردات ${surahLabel}`,
        simpleMeaning: '',
        storyOrContext: '',
        wordMeanings: combined.map((v) => ({
          word: v.w,
          meaning: v.d,
          visualCue: v.a ? `آية ${toArabicDigits(v.a)}` : undefined,
        })),
        tajweedHighlights: [],
        modernApplication: '',
        memoryAnchor: matchingSeg?.n || '',
        reflectionQuestion: '',
      },
      origin: 'tafsir',
      refs: expandRefs(rawRefs.slice(0, 6), books),
      note,
    };
  }

  if (params.mode === 'tajweed') {
    return {
      explanation: {
        title: `تجويد ${surahLabel}`,
        simpleMeaning: '',
        storyOrContext: '',
        wordMeanings: [],
        tajweedHighlights: (surah.j || []).map((tj) => ({
          rule: tj.rl,
          example: tj.ex,
          howToRead: tj.tip,
        })),
        modernApplication: '',
        memoryAnchor: '',
        reflectionQuestion: '',
      },
      origin: 'tafsir',
      refs: [],
      note,
    };
  }

  // mode === 'mindmap'
  const scope: LocalMapScope = params.scope || 'surah';

  if (scope === 'page' && params.pageNumber) {
    const pageData = ds.pages[String(params.pageNumber)];
    if (pageData) {
      const steps: MindMapStep[] = pageData.h.map((h, idx) => ({
        label: h.n || `الحلقة ${toArabicDigits(idx + 1)}`,
        range: formatRangeLabel(h.f, h.e),
        theme: h.x,
        anchorWords: '',
        connection: h.l || '',
      }));
      const rawRefs = pageData.h.flatMap((h) => h.r || []);
      const origins = pageData.h.map((h) => h.o ?? 0);
      return {
        explanation: {
          title: `خريطة صفحة ${toArabicDigits(params.pageNumber)}`,
          simpleMeaning: pageData.t,
          storyOrContext: '',
          wordMeanings: [],
          tajweedHighlights: [],
          modernApplication: '',
          memoryAnchor: pageData.t,
          reflectionQuestion: '',
          linkMapSteps: steps,
        },
        origin: resolveOrigin(origins),
        refs: expandRefs(rawRefs, books),
        note,
        isDetailedPage: [1, 2, 3, 604].includes(params.pageNumber),
      };
    }
  }

  if (scope === 'ayah') {
    const segIdx = surah.g.findIndex((seg) => ayah >= seg.f && ayah <= seg.e);
    const activeIdx = segIdx >= 0 ? segIdx : 0;
    const prevSeg = activeIdx > 0 ? surah.g[activeIdx - 1] : null;
    const curSeg = surah.g[activeIdx];
    const nextSeg = activeIdx < surah.g.length - 1 ? surah.g[activeIdx + 1] : null;

    const steps: MindMapStep[] = [];
    if (prevSeg) {
      steps.push({
        label: `السابق: ${prevSeg.n}`,
        range: formatRangeLabel(prevSeg.f, prevSeg.e),
        theme: prevSeg.x,
        anchorWords: '',
        connection: prevSeg.l || '',
      });
    }
    if (curSeg) {
      steps.push({
        label: `موضع الآية ${toArabicDigits(ayah)}: ${curSeg.n}`,
        range: formatRangeLabel(curSeg.f, curSeg.e),
        theme: ayahStudy?.n ? `${ayahStudy.n} — (${curSeg.x})` : curSeg.x,
        anchorWords: '',
        connection: curSeg.l || curSeg.p || '',
      });
    }
    if (nextSeg) {
      steps.push({
        label: `التالي: ${nextSeg.n}`,
        range: formatRangeLabel(nextSeg.f, nextSeg.e),
        theme: nextSeg.x,
        anchorWords: '',
        connection: nextSeg.p || nextSeg.l || '',
      });
    }

    const rawRefs = [
      ...(ayahStudy?.r || []),
      ...(curSeg?.r || []),
      ...(prevSeg?.r || []),
      ...(nextSeg?.r || []),
    ];
    const origins = [curSeg?.o ?? 0];
    return {
      explanation: {
        title: `ربط الآية ${toArabicDigits(ayah)} في ${surahLabel}`,
        simpleMeaning: curSeg?.x || surah.t,
        storyOrContext: '',
        wordMeanings: [],
        tajweedHighlights: [],
        modernApplication: '',
        memoryAnchor: surah.t,
        reflectionQuestion: '',
        linkMapSteps: steps,
      },
      origin: resolveOrigin(origins),
      refs: expandRefs(rawRefs, books),
      note,
    };
  }

  if (scope === 'passage') {
    const start = Math.max(1, params.startAyah || ayah);
    const end = Math.max(start, params.endAyah || start);
    const overlapping = surah.g.filter((seg) => seg.e >= start && seg.f <= end);
    const selected = overlapping.length > 0 ? overlapping : matchingSeg ? [matchingSeg] : [];
    const steps: MindMapStep[] = selected.map((seg) => ({
      label: seg.n,
      range: formatRangeLabel(seg.f, seg.e),
      theme: seg.x,
      anchorWords: '',
      connection: seg.l || seg.p || '',
    }));
    const rawRefs = selected.flatMap((s) => s.r || []);
    const origins = selected.map((s) => s.o ?? 0);
    return {
      explanation: {
        title: `ربط المقطع (${formatRangeLabel(start, end)})`,
        simpleMeaning: surah.t,
        storyOrContext: '',
        wordMeanings: [],
        tajweedHighlights: [],
        modernApplication: '',
        memoryAnchor: surah.t,
        reflectionQuestion: '',
        linkMapSteps: steps,
      },
      origin: resolveOrigin(origins),
      refs: expandRefs(rawRefs, books),
      note,
    };
  }

  // scope === 'surah'
  const sourceItems = surah.g.length >= surah.a.length && surah.g.length > 0 ? surah.g : surah.a;
  const steps: MindMapStep[] = sourceItems.map((item) => ({
    label: item.n,
    range: formatRangeLabel(item.f, item.e),
    theme: item.x,
    anchorWords: '',
    connection: item.l || ('p' in item ? item.p || '' : ''),
  }));
  const rawRefs = sourceItems.flatMap((s) => s.r || []);
  const origins = sourceItems.map((s) => s.o ?? 0);
  return {
    explanation: {
      title: `خريطة ${surahLabel} كاملة`,
      simpleMeaning: surah.t,
      storyOrContext: '',
      wordMeanings: [],
      tajweedHighlights: [],
      modernApplication: '',
      memoryAnchor: surah.t,
      reflectionQuestion: '',
      linkMapSteps: steps,
    },
    origin: resolveOrigin(origins),
    refs: expandRefs(rawRefs, books),
    note,
  };
}

export function getLocalSurahInfoSync(surahNumber: number): LocalSurahInfoBundle | null {
  const ds = datasetCache;
  if (!ds) return null;

  const surah = ds.surahs[String(surahNumber)];
  if (!surah) return null;

  const books = ds.meta?.books || DEFAULT_BOOKS;
  const note = ds.meta?.note || '';

  const reasonForName = STATIC_SURAH_REASONS[surahNumber] || '';
  const eventsPart =
    Array.isArray(surah.c?.ev) && surah.c.ev.length > 0
      ? `\n\nأبرز المحطات:\n• ${surah.c.ev.join('\n• ')}`
      : '';
  const revelationContext = [surah.c?.rv, surah.c?.tx].filter(Boolean).join('\n\n') + eventsPart;

  const mainThemes = (surah.a || []).map((ax) => {
    const range = formatRangeLabel(ax.f, ax.e);
    return `${ax.n} (${range}): ${ax.x}`;
  });

  const virtueOrNote =
    STATIC_SURAH_VIRTUES[surahNumber] ||
    (surah.m?.[0]?.ap ? `${surah.t}\n\nفائدة عملية: ${surah.m[0].ap}` : surah.t);

  const rawRefs = [
    ...(surah.c?.r || []),
    ...(surah.a || []).flatMap((a) => a.r || []).slice(0, 4),
  ];

  return {
    info: {
      surahNumber,
      reasonForName,
      revelationContext: revelationContext.trim(),
      mainThemes,
      virtueOrNote,
    },
    origin: resolveOrigin([surah.c?.o ?? 0]),
    refs: expandRefs(rawRefs, books),
    note,
  };
}

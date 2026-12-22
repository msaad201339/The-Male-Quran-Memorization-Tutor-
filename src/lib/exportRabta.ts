import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  TextRun,
} from 'docx';
import { AI_GENERATED_LABEL } from './aiCache';
import { formatLocalRef, getOriginBadgeText, loadKhareetatAlrabt } from './khareetatAlrabt';
import {
  cleanSurahDisplayName,
  loadVerifiedLocalQuran,
  type VerifiedLocalAyah,
} from './localQuran';
import { downloadBlob } from './shareAyah';
import { toArabicDigits } from './tajweed';

export type RabtaExportScope = 'full' | 'surah' | 'page' | 'passage';

export interface RabtaExportOptions {
  scope: RabtaExportScope;
  surahNumber?: number;
  pageNumber?: number;
  startAyah?: number;
  endAyah?: number;
  includeSegments: boolean;
  includeDetailedAyahs: boolean;
  includePages: boolean;
  includeQuranText: boolean;
  onProgress?: (label: string) => void;
}

interface ExportSegment {
  f: number;
  e: number;
  n: string;
  x: string;
  p?: string;
  l?: string;
  o: number;
  r?: string[];
}

interface ExportAxis {
  i: number;
  n: string;
  f: number;
  e: number;
  x: string;
  l: string;
  o: number;
  r?: string[];
}

interface ExportAyahStudy {
  n: string;
  rf?: string;
  ap?: string;
  r?: string[];
  v?: Array<{ w: string; d: string; a?: number; r?: string[] }>;
}

interface ExportSurahSection {
  surahNumber: number;
  surahName: string;
  thread: string;
  revelation: string;
  contextText: string;
  axes: ExportAxis[];
  segments: ExportSegment[];
  ayahStudies: Array<{ ayahNumber: number; study: ExportAyahStudy }>;
  ayahs?: Array<{
    ayahNumber: number;
    text: string;
    segmentTitle: string;
    segmentSummary: string;
    nextLink: string;
    study?: ExportAyahStudy;
  }>;
}

interface ExportPageSection {
  pageNumber: number;
  surahNumber: number;
  surahName: string;
  fromAyah: number;
  toAyah: number;
  thread: string;
  halaqat: ExportAxis[];
  isDetailed: boolean;
}

interface PreparedRabtaDocument {
  title: string;
  subtitle: string;
  filenameBase: string;
  disclaimer: string;
  coverageNote: string;
  books: Record<string, string>;
  surahSections: ExportSurahSection[];
  pageSections: ExportPageSection[];
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rangeLabel(f: number, e: number): string {
  if (f === e) return `الآية ${toArabicDigits(f)}`;
  return `الآيات ${toArabicDigits(f)}–${toArabicDigits(e)}`;
}

function formatRefsList(refs: string[] | undefined, books: Record<string, string>): string {
  if (!Array.isArray(refs) || refs.length === 0) return '';
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const r of refs) {
    const label = formatLocalRef(r, books);
    if (label && !seen.has(label)) {
      seen.add(label);
      unique.push(label);
    }
  }
  return unique.join(' · ');
}

function originLabel(o: number | undefined): string {
  return getOriginBadgeText(o === 1 ? 'ijtihad' : 'tafsir');
}

async function prepareRabtaDocument(options: RabtaExportOptions): Promise<PreparedRabtaDocument> {
  options.onProgress?.('جارٍ تحميل بيانات خريطة الربط المحلية...');
  const [khareetat, quran] = await Promise.all([
    loadKhareetatAlrabt(),
    loadVerifiedLocalQuran(),
  ]);

  if (!khareetat) {
    throw new Error('تعذر تحميل ملف خريطة الربط المحلي (khareetat-alrabt.json).');
  }

  const books = khareetat.meta?.books || {};
  const coverage = khareetat.meta?.coverage as
    | { detailed_pages?: number[]; derived_pages_note?: string }
    | undefined;
  const detailedPageSet = new Set<number>(coverage?.detailed_pages || [1, 2, 3, 604]);

  const getSurahDisplayName = (sNum: number): string => {
    const raw = quran.surahNames.get(sNum);
    return raw ? `سورة ${cleanSurahDisplayName(raw)}` : `سورة ${toArabicDigits(sNum)}`;
  };

  const getAyahRecord = (sNum: number, aNum: number): VerifiedLocalAyah | undefined =>
    quran.ayahByKey.get(`${sNum}:${aNum}`);

  const buildSurahSection = (
    sNum: number,
    restrictStart?: number,
    restrictEnd?: number
  ): ExportSurahSection | null => {
    const s = khareetat.surahs[String(sNum)];
    if (!s) return null;

    const filterRange = (f: number, e: number) => {
      if (restrictStart === undefined && restrictEnd === undefined) return true;
      const start = restrictStart ?? 1;
      const end = restrictEnd ?? 999;
      return e >= start && f <= end;
    };

    const axes = (s.a || []).filter((ax) => filterRange(ax.f, ax.e));
    const segments = (s.g || []).filter((seg) => filterRange(seg.f, seg.e));

    const ayahStudies: Array<{ ayahNumber: number; study: ExportAyahStudy }> = [];
    if (options.includeDetailedAyahs && s.ay) {
      for (const [k, st] of Object.entries(s.ay)) {
        const aNum = Number(k);
        if (!Number.isFinite(aNum)) continue;
        if (filterRange(aNum, aNum)) {
          ayahStudies.push({ ayahNumber: aNum, study: st });
        }
      }
      ayahStudies.sort((a, b) => a.ayahNumber - b.ayahNumber);
    }

    let ayahs: ExportSurahSection['ayahs'];
    if (options.includeQuranText) {
      const collected: NonNullable<ExportSurahSection['ayahs']> = [];
      const maxStart = restrictStart ?? 1;
      const maxEnd = restrictEnd ?? 286;
      for (let aNum = maxStart; aNum <= maxEnd; aNum++) {
        const rec = getAyahRecord(sNum, aNum);
        if (!rec) break;
        const seg = (s.g || []).find((g) => aNum >= g.f && aNum <= g.e) || s.g?.[0];
        collected.push({
          ayahNumber: aNum,
          text: rec.text,
          segmentTitle: seg?.n || '',
          segmentSummary: seg?.x || s.t,
          nextLink: seg?.l || '',
          study: s.ay?.[String(aNum)],
        });
      }
      ayahs = collected;
    }

    return {
      surahNumber: sNum,
      surahName: getSurahDisplayName(sNum),
      thread: s.t || '',
      revelation: s.c?.rv || '',
      contextText: s.c?.tx || '',
      axes,
      segments,
      ayahStudies,
      ayahs,
    };
  };

  const buildPageSection = (pNum: number): ExportPageSection | null => {
    const p = khareetat.pages[String(pNum)];
    if (!p) return null;
    return {
      pageNumber: pNum,
      surahNumber: p.s,
      surahName: getSurahDisplayName(p.s),
      fromAyah: p.f,
      toAyah: p.e,
      thread: p.t || '',
      halaqat: p.h || [],
      isDetailed: detailedPageSet.has(pNum),
    };
  };

  const surahSections: ExportSurahSection[] = [];
  const pageSections: ExportPageSection[] = [];

  let title = 'خريطة ربط القرآن الكريم كاملة';
  let subtitle = 'جميع السور (١١٤ سورة) والمحاور والمقاطع وصفحات المصحف (٦٠٤ صفحات)';
  let filenameBase = 'al-muhaffiz-rabt-full-quran';

  if (options.scope === 'surah' && options.surahNumber) {
    const sNum = options.surahNumber;
    const sec = buildSurahSection(sNum);
    if (sec) surahSections.push(sec);
    if (options.includePages) {
      for (let pNum = 1; pNum <= 604; pNum++) {
        const p = khareetat.pages[String(pNum)];
        if (p && p.s === sNum) {
          const ps = buildPageSection(pNum);
          if (ps) pageSections.push(ps);
        }
      }
    }
    title = `خريطة ربط ${getSurahDisplayName(sNum)}`;
    subtitle = `المحاور والمقاطع وربط الآيات${options.includePages && pageSections.length > 0 ? ` وصفحات السورة (${toArabicDigits(pageSections.length)})` : ''}`;
    filenameBase = `al-muhaffiz-rabt-surah-${sNum}`;
  } else if (options.scope === 'page' && options.pageNumber) {
    const pNum = options.pageNumber;
    const ps = buildPageSection(pNum);
    if (ps) {
      pageSections.push(ps);
      const sec = buildSurahSection(ps.surahNumber, ps.fromAyah, ps.toAyah);
      if (sec) surahSections.push(sec);
    }
    title = `خريطة ربط صفحة ${toArabicDigits(pNum)}`;
    subtitle = ps
      ? `${ps.surahName} — ${rangeLabel(ps.fromAyah, ps.toAyah)}`
      : `مصحف المدينة المنورة (صفحة ${toArabicDigits(pNum)})`;
    filenameBase = `al-muhaffiz-rabt-page-${pNum}`;
  } else if (options.scope === 'passage' && options.surahNumber) {
    const sNum = options.surahNumber;
    const start = Math.max(1, options.startAyah || 1);
    const end = Math.max(start, options.endAyah || start);
    const sec = buildSurahSection(sNum, start, end);
    if (sec) surahSections.push(sec);
    title = `خريطة ربط مقطع من ${getSurahDisplayName(sNum)}`;
    subtitle = rangeLabel(start, end);
    filenameBase = `al-muhaffiz-rabt-s${sNum}-${start}-${end}`;
  } else {
    // Full Quran
    if (options.includeSegments || options.includeDetailedAyahs || options.includeQuranText) {
      options.onProgress?.('جارٍ تجميع خريطة السور الـ ١١٤...');
      for (let sNum = 1; sNum <= 114; sNum++) {
        const sec = buildSurahSection(sNum);
        if (sec) surahSections.push(sec);
      }
    }
    if (options.includePages) {
      options.onProgress?.('جارٍ تجميع خريطة الصفحات الـ ٦٠٤...');
      for (let pNum = 1; pNum <= 604; pNum++) {
        const ps = buildPageSection(pNum);
        if (ps) pageSections.push(ps);
      }
    }
  }

  return {
    title,
    subtitle,
    filenameBase,
    disclaimer: AI_GENERATED_LABEL,
    coverageNote:
      coverage?.derived_pages_note ||
      'جميع السور (1-114) مكتملة المحاور والمقاطع، والصفحات 1 و2 و3 و604 مفصلة حلقة بحلقة وبقية الصفحات مستخلصة من محاور السور ومقاطعها.',
    books,
    surahSections,
    pageSections,
  };
}

function rtlPara(
  text: string,
  opts?: {
    size?: number;
    bold?: boolean;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
    line?: number;
    font?: string;
    fill?: string;
    borderBottom?: boolean;
    borderRightColor?: string;
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel];
  }
): Paragraph {
  return new Paragraph({
    bidirectional: true,
    alignment: opts?.align ?? AlignmentType.RIGHT,
    heading: opts?.heading,
    spacing: {
      before: opts?.spaceBefore ?? 0,
      after: opts?.spaceAfter ?? 80,
      line: opts?.line ?? 320,
    },
    shading: opts?.fill
      ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill }
      : undefined,
    border: opts?.borderBottom
      ? { bottom: { style: BorderStyle.SINGLE, size: 8, color: 'D4AF37', space: 4 } }
      : opts?.borderRightColor
        ? {
            right: {
              style: BorderStyle.SINGLE,
              size: 16,
              color: opts.borderRightColor,
              space: 8,
            },
          }
        : undefined,
    children: [
      new TextRun({
        text,
        rightToLeft: true,
        bold: opts?.bold ?? false,
        size: opts?.size ?? 22,
        color: opts?.color ?? '1E2D2B',
        font: opts?.font ?? 'Arial',
      }),
    ],
  });
}

/**
 * Generates and downloads a real, formatted RTL Arabic Word (.docx) file
 * covering the requested scope (full 114 surahs / 604 pages, surah, page, or passage).
 */
export async function exportRabtaAsWord(options: RabtaExportOptions): Promise<string> {
  const prepared = await prepareRabtaDocument(options);
  options.onProgress?.('جارٍ تنسيق ملف الوورد (.docx)...');

  const children: Paragraph[] = [
    rtlPara('المحفظ الذكي', {
      size: 36,
      bold: true,
      color: '0B4F4A',
      align: AlignmentType.CENTER,
      spaceAfter: 80,
    }),
    rtlPara(prepared.title, {
      size: 34,
      bold: true,
      color: '0B4F4A',
      align: AlignmentType.CENTER,
      spaceAfter: 80,
      borderBottom: true,
    }),
    rtlPara(prepared.subtitle, {
      size: 22,
      color: '4A635F',
      align: AlignmentType.CENTER,
      spaceBefore: 80,
      spaceAfter: 160,
    }),
    rtlPara(`تنبيه: ${prepared.disclaimer}`, {
      size: 19,
      color: '8C5B12',
      fill: 'FBF4E1',
      spaceBefore: 60,
      spaceAfter: 100,
    }),
    rtlPara(prepared.coverageNote, {
      size: 18,
      color: '556B67',
      spaceAfter: 200,
    }),
  ];

  // Surahs, axes, segments, detailed ayah studies, and optional verified Quranic text
  if (prepared.surahSections.length > 0) {
    for (let i = 0; i < prepared.surahSections.length; i++) {
      const s = prepared.surahSections[i];
      if (i > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }

      children.push(
        rtlPara(`${toArabicDigits(s.surahNumber)}. ${s.surahName}`, {
          size: 30,
          bold: true,
          color: '0B4F4A',
          heading: HeadingLevel.HEADING_1,
          spaceBefore: 120,
          spaceAfter: 80,
          borderBottom: true,
        })
      );

      if (s.revelation) {
        children.push(
          rtlPara(`النزول: ${s.revelation}`, {
            size: 19,
            color: '556B67',
            spaceAfter: 60,
          })
        );
      }

      if (s.thread) {
        children.push(
          rtlPara(`الخيط الجامع للسورة: ${s.thread}`, {
            size: 22,
            bold: true,
            color: '0B4F4A',
            fill: 'F2F6F4',
            borderRightColor: '0B4F4A',
            spaceBefore: 40,
            spaceAfter: 120,
          })
        );
      }

      if (s.contextText && options.scope !== 'page') {
        children.push(
          rtlPara(`السياق: ${s.contextText}`, {
            size: 20,
            color: '2D413E',
            spaceAfter: 120,
          })
        );
      }

      if (options.includeSegments && s.axes.length > 0) {
        children.push(
          rtlPara('المحاور الرئيسية', {
            size: 24,
            bold: true,
            color: '0B4F4A',
            heading: HeadingLevel.HEADING_2,
            spaceBefore: 100,
            spaceAfter: 60,
          })
        );
        for (const ax of s.axes) {
          const refs = formatRefsList(ax.r, prepared.books);
          children.push(
            rtlPara(`${ax.n} (${rangeLabel(ax.f, ax.e)}) — ${originLabel(ax.o)}`, {
              size: 21,
              bold: true,
              color: '1C5A3C',
              spaceBefore: 40,
              spaceAfter: 30,
            })
          );
          children.push(
            rtlPara(ax.x, {
              size: 20,
              spaceAfter: ax.l || refs ? 20 : 70,
            })
          );
          if (ax.l) {
            children.push(
              rtlPara(`الربط بالمحور التالي: ${ax.l}`, {
                size: 19,
                color: '4A635F',
                spaceAfter: refs ? 20 : 70,
              })
            );
          }
          if (refs) {
            children.push(
              rtlPara(`المراجع: ${refs}`, {
                size: 17,
                color: '667774',
                spaceAfter: 70,
              })
            );
          }
        }
      }

      if (options.includeSegments && s.segments.length > 0) {
        children.push(
          rtlPara('مقاطع السورة والربط بينها', {
            size: 24,
            bold: true,
            color: '0B4F4A',
            heading: HeadingLevel.HEADING_2,
            spaceBefore: 120,
            spaceAfter: 60,
          })
        );
        for (const seg of s.segments) {
          const refs = formatRefsList(seg.r, prepared.books);
          children.push(
            rtlPara(`▸ ${seg.n} (${rangeLabel(seg.f, seg.e)})`, {
              size: 21,
              bold: true,
              color: '0B4F4A',
              fill: 'F7F8F7',
              borderRightColor: 'D4AF37',
              spaceBefore: 60,
              spaceAfter: 40,
            })
          );
          children.push(
            rtlPara(seg.x, {
              size: 20,
              spaceAfter: 30,
            })
          );
          if (seg.p) {
            children.push(
              rtlPara(`صلة بما قبله: ${seg.p}`, {
                size: 19,
                color: '4A635F',
                spaceAfter: 20,
              })
            );
          }
          if (seg.l) {
            children.push(
              rtlPara(`الانتقال لما بعده: ${seg.l}`, {
                size: 19,
                color: '1C5A3C',
                spaceAfter: 20,
              })
            );
          }
          children.push(
            rtlPara(
              `${originLabel(seg.o)}${refs ? ` · المراجع: ${refs}` : ''}`,
              {
                size: 17,
                color: '667774',
                spaceAfter: 80,
              }
            )
          );
        }
      }

      if (options.includeDetailedAyahs && s.ayahStudies.length > 0) {
        children.push(
          rtlPara('الربط والدراسة التفصيلية للآيات', {
            size: 24,
            bold: true,
            color: '0B4F4A',
            heading: HeadingLevel.HEADING_2,
            spaceBefore: 120,
            spaceAfter: 60,
          })
        );
        for (const item of s.ayahStudies) {
          const refs = formatRefsList(item.study.r, prepared.books);
          children.push(
            rtlPara(`آية ${toArabicDigits(item.ayahNumber)}: ${item.study.n}`, {
              size: 20,
              bold: true,
              color: '1E2D2B',
              spaceBefore: 40,
              spaceAfter: 20,
            })
          );
          if (item.study.rf) {
            children.push(
              rtlPara(`تدبّر: ${item.study.rf}`, { size: 19, color: '4A635F', spaceAfter: 20 })
            );
          }
          if (item.study.ap) {
            children.push(
              rtlPara(`تطبيق: ${item.study.ap}`, { size: 19, color: '1C5A3C', spaceAfter: 20 })
            );
          }
          if (refs) {
            children.push(
              rtlPara(`المراجع: ${refs}`, { size: 17, color: '667774', spaceAfter: 60 })
            );
          }
        }
      }

      if (options.includeQuranText && s.ayahs && s.ayahs.length > 0) {
        children.push(
          rtlPara('آيات السورة مع موقع كل آية في خريطة الربط', {
            size: 24,
            bold: true,
            color: '0B4F4A',
            heading: HeadingLevel.HEADING_2,
            spaceBefore: 120,
            spaceAfter: 60,
          })
        );
        for (const a of s.ayahs) {
          children.push(
            rtlPara(`﴿ ${a.text} ﴾ (${toArabicDigits(a.ayahNumber)})`, {
              size: 26,
              color: '0B4F4A',
              font: 'Traditional Arabic',
              line: 380,
              spaceBefore: 40,
              spaceAfter: 20,
            })
          );
          const linkNote = a.study?.n
            ? a.study.n
            : a.segmentTitle
              ? `مقطع: ${a.segmentTitle} — ${a.segmentSummary}`
              : a.segmentSummary;
          children.push(
            rtlPara(
              `${linkNote}${a.nextLink ? ` | الانتقال: ${a.nextLink}` : ''}`,
              {
                size: 18,
                color: '4A635F',
                borderRightColor: 'E5E7E6',
                spaceAfter: 60,
              }
            )
          );
        }
      }
    }
  }

  // Pages section (all 604 pages or selected surah/page)
  if (prepared.pageSections.length > 0) {
    if (prepared.surahSections.length > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    children.push(
      rtlPara(
        prepared.pageSections.length > 1
          ? `خريطة ربط صفحات المصحف (${toArabicDigits(prepared.pageSections.length)} صفحة)`
          : `خريطة ربط صفحة ${toArabicDigits(prepared.pageSections[0].pageNumber)}`,
        {
          size: 30,
          bold: true,
          color: '0B4F4A',
          heading: HeadingLevel.HEADING_1,
          spaceAfter: 120,
          borderBottom: true,
        }
      )
    );

    for (const p of prepared.pageSections) {
      children.push(
        rtlPara(
          `صفحة ${toArabicDigits(p.pageNumber)} · ${p.surahName} (${rangeLabel(p.fromAyah, p.toAyah)})${p.isDetailed ? ' · مفصلة حلقة بحلقة' : ''}`,
          {
            size: 22,
            bold: true,
            color: '0B4F4A',
            fill: 'F2F6F4',
            borderRightColor: '0B4F4A',
            spaceBefore: 100,
            spaceAfter: 40,
          }
        )
      );
      if (p.thread) {
        children.push(
          rtlPara(p.thread, {
            size: 19,
            color: '2D413E',
            spaceAfter: 40,
          })
        );
      }
      for (const h of p.halaqat) {
        const refs = formatRefsList(h.r, prepared.books);
        children.push(
          rtlPara(
            `• ${h.n} (${rangeLabel(h.f, h.e)}): ${h.x}${h.l ? ` ← ${h.l}` : ''}${refs ? ` [${refs}]` : ''}`,
            {
              size: 18,
              color: '3D524F',
              spaceAfter: 30,
            }
          )
        );
      }
    }
  }

  // Final attribution footer paragraph
  children.push(
    rtlPara(
      'المحفظ الذكي · نص الآيات مأخوذ من مصحف المدينة (Tanzil Uthmani) — المحتوى التفسيري والربط مولّد آليًا ومختصر، فراجع التفسير المعتمد.',
      {
        size: 17,
        color: '667774',
        align: AlignmentType.CENTER,
        spaceBefore: 240,
      }
    )
  );

  const doc = new Document({
    creator: 'المحفظ الذكي',
    title: prepared.title,
    description: prepared.subtitle,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 900,
              bottom: 900,
              left: 900,
              right: 900,
            },
          },
        },
        children,
      },
    ],
  });

  options.onProgress?.('جارٍ ضغط وتحميل الملف...');
  const blob = await Packer.toBlob(doc);
  const filename = `${prepared.filenameBase}.docx`;
  downloadBlob(blob, filename);
  return filename;
}

function buildPrintableRabtaHtml(prepared: PreparedRabtaDocument, options: RabtaExportOptions): string {
  const surahsHtml = prepared.surahSections
    .map((s) => {
      const axesHtml =
        options.includeSegments && s.axes.length > 0
          ? `<h3>المحاور الرئيسية</h3>` +
            s.axes
              .map((ax) => {
                const refs = formatRefsList(ax.r, prepared.books);
                return `<div class="card">
                  <div class="card-title">${escapeHtml(ax.n)} <span class="range">(${escapeHtml(rangeLabel(ax.f, ax.e))})</span></div>
                  <p>${escapeHtml(ax.x)}</p>
                  ${ax.l ? `<p class="link"><strong>الربط:</strong> ${escapeHtml(ax.l)}</p>` : ''}
                  <div class="meta">${escapeHtml(originLabel(ax.o))}${refs ? ` · المراجع: ${escapeHtml(refs)}` : ''}</div>
                </div>`;
              })
              .join('')
          : '';

      const segsHtml =
        options.includeSegments && s.segments.length > 0
          ? `<h3>مقاطع السورة والربط بينها</h3>` +
            s.segments
              .map((seg) => {
                const refs = formatRefsList(seg.r, prepared.books);
                return `<div class="card seg">
                  <div class="card-title">▸ ${escapeHtml(seg.n)} <span class="range">(${escapeHtml(rangeLabel(seg.f, seg.e))})</span></div>
                  <p>${escapeHtml(seg.x)}</p>
                  ${seg.p ? `<p class="link"><strong>صلة بما قبله:</strong> ${escapeHtml(seg.p)}</p>` : ''}
                  ${seg.l ? `<p class="link"><strong>الانتقال لما بعده:</strong> ${escapeHtml(seg.l)}</p>` : ''}
                  <div class="meta">${escapeHtml(originLabel(seg.o))}${refs ? ` · المراجع: ${escapeHtml(refs)}` : ''}</div>
                </div>`;
              })
              .join('')
          : '';

      const ayStudiesHtml =
        options.includeDetailedAyahs && s.ayahStudies.length > 0
          ? `<h3>الربط التفصيلي للآيات</h3>` +
            s.ayahStudies
              .map((item) => {
                const refs = formatRefsList(item.study.r, prepared.books);
                return `<div class="card">
                  <div class="card-title">آية ${escapeHtml(toArabicDigits(item.ayahNumber))}: ${escapeHtml(item.study.n)}</div>
                  ${item.study.rf ? `<p class="link"><strong>تدبّر:</strong> ${escapeHtml(item.study.rf)}</p>` : ''}
                  ${item.study.ap ? `<p class="link"><strong>تطبيق:</strong> ${escapeHtml(item.study.ap)}</p>` : ''}
                  ${refs ? `<div class="meta">المراجع: ${escapeHtml(refs)}</div>` : ''}
                </div>`;
              })
              .join('')
          : '';

      const quranAyahsHtml =
        options.includeQuranText && s.ayahs && s.ayahs.length > 0
          ? `<h3>آيات السورة مع الربط</h3>` +
            s.ayahs
              .map((a) => {
                const note = a.study?.n
                  ? a.study.n
                  : a.segmentTitle
                    ? `مقطع: ${a.segmentTitle} — ${a.segmentSummary}`
                    : a.segmentSummary;
                return `<div class="ayah-row">
                  <div class="quran-text">﴿ ${escapeHtml(a.text)} ﴾ <span class="num">(${escapeHtml(toArabicDigits(a.ayahNumber))})</span></div>
                  <div class="ayah-note">${escapeHtml(note)}${a.nextLink ? ` · <strong>الانتقال:</strong> ${escapeHtml(a.nextLink)}` : ''}</div>
                </div>`;
              })
              .join('')
          : '';

      return `<section class="surah-section">
        <h2>${escapeHtml(toArabicDigits(s.surahNumber))}. ${escapeHtml(s.surahName)}</h2>
        ${s.revelation ? `<div class="rev">النزول: ${escapeHtml(s.revelation)}</div>` : ''}
        ${s.thread ? `<div class="thread"><strong>الخيط الجامع:</strong> ${escapeHtml(s.thread)}</div>` : ''}
        ${s.contextText && options.scope !== 'page' ? `<p class="context">${escapeHtml(s.contextText)}</p>` : ''}
        ${axesHtml}
        ${segsHtml}
        ${ayStudiesHtml}
        ${quranAyahsHtml}
      </section>`;
    })
    .join('');

  const pagesHtml =
    prepared.pageSections.length > 0
      ? `<section class="surah-section">
          <h2>${
            prepared.pageSections.length > 1
              ? `خريطة ربط صفحات المصحف (${escapeHtml(toArabicDigits(prepared.pageSections.length))} صفحة)`
              : `خريطة ربط صفحة ${escapeHtml(toArabicDigits(prepared.pageSections[0].pageNumber))}`
          }</h2>
          ${prepared.pageSections
            .map(
              (p) => `<div class="card page-card">
                <div class="card-title">صفحة ${escapeHtml(toArabicDigits(p.pageNumber))} · ${escapeHtml(p.surahName)} <span class="range">(${escapeHtml(rangeLabel(p.fromAyah, p.toAyah))})</span>${p.isDetailed ? ' <span class="detail-tag">مفصلة</span>' : ''}</div>
                ${p.thread ? `<p>${escapeHtml(p.thread)}</p>` : ''}
                ${p.halaqat
                  .map((h) => {
                    const refs = formatRefsList(h.r, prepared.books);
                    return `<div class="halaqah">• <strong>${escapeHtml(h.n)}</strong> (${escapeHtml(rangeLabel(h.f, h.e))}): ${escapeHtml(h.x)}${h.l ? ` ← ${escapeHtml(h.l)}` : ''}${refs ? ` <span class="meta">[${escapeHtml(refs)}]</span>` : ''}</div>`;
                  })
                  .join('')}
              </div>`
            )
            .join('')}
        </section>`
      : '';

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(prepared.title)}</title>
  <style>
    @page { size: A4; margin: 14mm 14mm 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif;
      direction: rtl;
      color: #1B312E;
      background: #FFFFFF;
      margin: 0;
      padding: 18px;
      line-height: 1.75;
      font-size: 11.5pt;
    }
    .cover {
      text-align: center;
      border: 2px solid #0B4F4A;
      outline: 1px solid #D4AF37;
      outline-offset: -6px;
      padding: 20px 16px;
      border-radius: 10px;
      margin-bottom: 18px;
      background: #F6F8F7;
    }
    .brand { font-size: 12pt; color: #B88E3B; font-weight: 700; margin-bottom: 4px; }
    h1 { font-size: 20pt; color: #0B4F4A; margin: 4px 0 8px; }
    .subtitle { font-size: 11pt; color: #4A635F; margin: 0 0 12px; }
    .disclaimer {
      background: #FBF4E1;
      border: 1px solid #E5C878;
      color: #8C5B12;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 9.5pt;
      margin-top: 8px;
      text-align: right;
    }
    .coverage { font-size: 9pt; color: #556B67; margin-top: 6px; text-align: right; }
    .surah-section { page-break-before: always; margin-top: 12px; }
    .surah-section:first-of-type { page-break-before: auto; }
    h2 {
      font-size: 15.5pt;
      color: #0B4F4A;
      border-bottom: 2px solid #D4AF37;
      padding-bottom: 4px;
      margin: 14px 0 8px;
    }
    h3 { font-size: 12pt; color: #1C5A3C; margin: 12px 0 6px; }
    .rev { font-size: 9.5pt; color: #556B67; margin-bottom: 6px; }
    .thread {
      background: #F2F6F4;
      border-right: 4px solid #0B4F4A;
      padding: 8px 12px;
      border-radius: 4px;
      margin: 8px 0;
      font-size: 10.5pt;
    }
    .context { font-size: 10pt; color: #2D413E; margin: 6px 0 10px; }
    .card {
      border: 1px solid #D5DCD9;
      border-right: 3px solid #0B4F4A;
      border-radius: 6px;
      padding: 8px 11px;
      margin: 7px 0;
      break-inside: avoid;
    }
    .card.seg { border-right-color: #D4AF37; background: #FAFBFA; }
    .card.page-card { border-right-color: #1C5A3C; }
    .card-title { font-weight: 700; color: #0B4F4A; font-size: 10.5pt; margin-bottom: 3px; }
    .range { font-weight: 500; color: #667774; font-size: 9.5pt; }
    .detail-tag { color: #9E5210; font-size: 8.5pt; font-weight: 700; }
    .card p { margin: 3px 0; font-size: 10pt; }
    .link { color: #2E4A45; font-size: 9.5pt; }
    .meta { color: #667774; font-size: 8.5pt; margin-top: 3px; }
    .halaqah { font-size: 9.5pt; padding-right: 6px; margin: 3px 0; }
    .ayah-row { border-bottom: 1px dashed #D5DCD9; padding: 6px 0; break-inside: avoid; }
    .quran-text {
      font-family: "Amiri Quran", "Traditional Arabic", serif;
      font-size: 15pt;
      color: #0B4F4A;
      line-height: 2.0;
    }
    .num { font-family: "Readex Pro", Arial, sans-serif; font-size: 9.5pt; color: #8C6820; }
    .ayah-note { font-size: 9.5pt; color: #4A635F; }
    footer {
      text-align: center;
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1px solid #D5DCD9;
      font-size: 9pt;
      color: #667774;
    }
    @media print {
      body { padding: 0; }
      .surah-section { page-break-before: always; }
      .surah-section:first-of-type { page-break-before: auto; }
    }
  </style>
</head>
<body>
  <div class="cover">
    <div class="brand">المحفظ الذكي</div>
    <h1>${escapeHtml(prepared.title)}</h1>
    <p class="subtitle">${escapeHtml(prepared.subtitle)}</p>
    <div class="disclaimer"><strong>تنبيه:</strong> ${escapeHtml(prepared.disclaimer)}</div>
    <div class="coverage">${escapeHtml(prepared.coverageNote)}</div>
  </div>
  ${surahsHtml}
  ${pagesHtml}
  <footer>المحفظ الذكي · نص الآيات من مصحف المدينة (Tanzil Uthmani) — شرح وربط مولّد آليًا، ليس تفسيرًا معتمدًا.</footer>
</body>
</html>`;
}

/**
 * Generates a vector Arabic RTL PDF via hidden same-origin iframe print dialog
 * (no popups / no window.open, crisp Arabic shaping & ligatures).
 */
export async function exportRabtaAsPdf(options: RabtaExportOptions): Promise<string> {
  const prepared = await prepareRabtaDocument(options);
  options.onProgress?.('جارٍ تجهيز نسخة الطباعة / PDF العربية...');
  const html = buildPrintableRabtaHtml(prepared, options);

  await new Promise<void>((resolve, reject) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      iframe.setAttribute('aria-hidden', 'true');

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      };

      iframe.onload = () => {
        try {
          const win = iframe.contentWindow;
          if (!win) throw new Error('print_unavailable');
          win.focus();
          win.print();
          cleanup();
          resolve();
        } catch (err) {
          cleanup();
          reject(err);
        }
      };

      document.body.appendChild(iframe);
      iframe.srcdoc = html;
    } catch (err) {
      reject(err);
    }
  });

  return `${prepared.filenameBase}.pdf`;
}

/**
 * Downloads a standalone printable Arabic RTL HTML copy (save as PDF from any browser offline).
 */
export async function exportRabtaAsPrintableHtml(options: RabtaExportOptions): Promise<string> {
  const prepared = await prepareRabtaDocument(options);
  options.onProgress?.('جارٍ إنشاء النسخة القابلة للطباعة...');
  const html = buildPrintableRabtaHtml(prepared, options);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const filename = `${prepared.filenameBase}.html`;
  downloadBlob(blob, filename);
  return filename;
}

import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  TextRun,
} from 'docx';
import { AI_GENERATED_LABEL } from './aiCache';
import {
  cleanSurahDisplayName,
  formatVerifiedAyahCopyText,
  type VerifiedLocalAyah,
} from './localQuran';
import { toArabicDigits } from './tajweed';

export interface ShareExplanationPayload {
  /** Human-readable Arabic section label, e.g. "التفسير الميسّر", "تفسير الطبري", "المعنى والتدبر". */
  label: string;
  /** Plain Arabic multi-paragraph text. */
  body: string;
  /** Author / book / reference attribution. */
  source?: string;
  /** True when content comes from khareetat-alrabt.json or AI generation (shows mandatory disclaimer). */
  isGenerated?: boolean;
}

const IMAGE_MAX_EXPLANATION_CHARS = 1250;

export function getShareAyahTitle(ayah: VerifiedLocalAyah): string {
  const cleanName = cleanSurahDisplayName(ayah.surahName);
  if (ayah.endAyah && ayah.endAyah > ayah.ayah) {
    return `سورة ${cleanName} — الآيات ${toArabicDigits(ayah.ayah)}–${toArabicDigits(ayah.endAyah)}`;
  }
  return `سورة ${cleanName} — الآية ${toArabicDigits(ayah.ayah)}`;
}

export function formatAyahOnlyShareText(ayah: VerifiedLocalAyah): string {
  return formatVerifiedAyahCopyText(ayah);
}

export function formatExplanationOnlyShareText(
  ayah: VerifiedLocalAyah,
  explanation: ShareExplanationPayload
): string {
  const lines: string[] = [
    `${explanation.label} — ${getShareAyahTitle(ayah)}`,
    '',
    explanation.body.trim(),
  ];
  if (explanation.source?.trim()) {
    lines.push('', `المصدر: ${explanation.source.trim()}`);
  }
  if (explanation.isGenerated) {
    lines.push('', `تنبيه: ${AI_GENERATED_LABEL}`);
  }
  return lines.join('\n');
}

export function formatAyahAndExplanationShareText(
  ayah: VerifiedLocalAyah,
  explanation: ShareExplanationPayload
): string {
  return `${formatAyahOnlyShareText(ayah)}\n\n${formatExplanationOnlyShareText(ayah, explanation)}`;
}

export function buildSafeShareFilename(
  ayah: VerifiedLocalAyah,
  ext: 'png' | 'docx'
): string {
  const rangePart =
    ayah.endAyah && ayah.endAyah > ayah.ayah ? `${ayah.ayah}-${ayah.endAyah}` : `${ayah.ayah}`;
  return `al-muhaffiz-s${ayah.surah}-a${rangePart}.${ext}`;
}

export function isExplanationAbridgedForImage(explanation: ShareExplanationPayload): boolean {
  return explanation.body.trim().length > IMAGE_MAX_EXPLANATION_CHARS;
}

function truncateForImageCard(text: string, maxChars: number): { text: string; truncated: boolean } {
  const clean = text.trim();
  if (clean.length <= maxChars) return { text: clean, truncated: false };
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxChars * 0.7 ? slice.slice(0, lastSpace) : slice;
  return {
    text: `${cut.trim()} …`,
    truncated: true,
  };
}

function wrapParagraphsForCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const allLines: string[] = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const words = paragraphs[pIdx].split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) allLines.push(current);
        current = word;
      }
    }
    if (current) allLines.push(current);
    // Add compact gap sentinel between paragraphs
    if (pIdx < paragraphs.length - 1) {
      allLines.push('');
    }
  }
  return allLines;
}

/**
 * Generates a high-resolution Arabic RTL PNG card containing the verified ayah text
 * (single or multi-ayah range) with optional tafsir/explanation panel.
 */
export async function generateAyahWithExplanationCardBlob(
  ayah: VerifiedLocalAyah,
  explanation: ShareExplanationPayload | null
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Continue with available fonts
  }

  const hasExp = Boolean(explanation?.body?.trim());
  const isRange = Boolean(ayah.endAyah && ayah.endAyah > ayah.ayah);
  const formattedAyahText = isRange ? ayah.text : `﴿ ${ayah.text} ﴾`;

  const width = 1200;
  const outerPad = 56;
  const innerPadX = 88;
  const ayahMaxWidth = width - innerPadX * 2;
  const expMaxWidth = width - innerPadX * 2 - 20;

  const ayahLen = ayah.text.length;
  const ayahFontSize =
    ayahLen > 1100 ? 28 : ayahLen > 750 ? 31 : ayahLen > 450 ? 34 : ayahLen > 240 ? 40 : ayahLen > 120 ? 46 : 54;
  const ayahLineHeight = Math.round(ayahFontSize * 1.92);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;

  mCtx.direction = 'rtl';
  mCtx.font = `${ayahFontSize}px "Amiri Quran", "Traditional Arabic", serif`;
  const ayahLines = wrapParagraphsForCanvas(mCtx, formattedAyahText, ayahMaxWidth).filter(
    (l) => l !== ''
  );

  let expLines: string[] = [];
  let expFontSize = 27;
  let expLineHeight = Math.round(expFontSize * 1.85);
  let paraGap = Math.round(expLineHeight * 0.45);
  let truncated = false;
  let noteLinesCount = 0;
  let notesHeight = 0;
  let expPanelHeight = 0;
  const expTopPad = 76;

  if (hasExp && explanation) {
    const res = truncateForImageCard(explanation.body, IMAGE_MAX_EXPLANATION_CHARS);
    truncated = res.truncated;
    expFontSize = res.text.length > 750 ? 24 : res.text.length > 350 ? 27 : 30;
    expLineHeight = Math.round(expFontSize * 1.85);
    paraGap = Math.round(expLineHeight * 0.45);
    mCtx.font = `400 ${expFontSize}px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif`;
    expLines = wrapParagraphsForCanvas(mCtx, res.text, expMaxWidth);
    const expTextHeight = expLines.reduce((sum, l) => sum + (l === '' ? paraGap : expLineHeight), 0);
    noteLinesCount =
      (truncated ? 1 : 0) + (explanation.source?.trim() ? 1 : 0) + (explanation.isGenerated ? 1 : 0);
    notesHeight = noteLinesCount > 0 ? 26 + noteLinesCount * 32 : 0;
    expPanelHeight = expTopPad + expTextHeight + notesHeight + 48;
  }

  const headerTopArea = 104;
  const ayahBlockHeight = headerTopArea + ayahLines.length * ayahLineHeight + (hasExp ? 92 : 76);
  const footerHeight = 76;

  const totalHeight = Math.min(
    3600,
    Math.max(hasExp ? 760 : 620, outerPad + ayahBlockHeight + expPanelHeight + footerHeight + outerPad)
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Outer deep emerald background
  const bgGrad = ctx.createLinearGradient(0, 0, width, totalHeight);
  bgGrad.addColorStop(0, '#0B4F4A');
  bgGrad.addColorStop(1, '#062E2B');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, totalHeight);

  // Subtle gold double frame
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, width - 48, totalHeight - 48);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(36, 36, width - 72, totalHeight - 72);

  // Surah & Ayah header line
  const titleText = getShareAyahTitle(ayah);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#E8C57B';
  ctx.font = '600 28px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(titleText, width / 2, outerPad + 44);

  // Thin ornamental gold divider
  ctx.strokeStyle = 'rgba(232, 197, 123, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 140, outerPad + 76);
  ctx.lineTo(width / 2 + 140, outerPad + 76);
  ctx.stroke();

  // Verified Quranic Verse text
  ctx.fillStyle = '#FBF4E1';
  ctx.font = `${ayahFontSize}px "Amiri Quran", "Traditional Arabic", serif`;
  let ay = hasExp
    ? outerPad + headerTopArea + Math.round(ayahLineHeight * 0.56)
    : Math.round((totalHeight - ayahLines.length * ayahLineHeight) / 2 + ayahLineHeight * 0.38);
  for (const line of ayahLines) {
    ctx.fillText(line, width / 2, ay);
    ay += ayahLineHeight;
  }

  // Warm parchment panel for explanation (ONLY when includeTafsir / explanation is provided)
  if (hasExp && explanation) {
    const panelX = outerPad;
    const panelY = outerPad + ayahBlockHeight;
    const panelW = width - outerPad * 2;
    const panelH = totalHeight - panelY - footerHeight - 28;
    const radius = 22;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(panelX + radius, panelY);
    ctx.lineTo(panelX + panelW - radius, panelY);
    ctx.quadraticCurveTo(panelX + panelW, panelY, panelX + panelW, panelY + radius);
    ctx.lineTo(panelX + panelW, panelY + panelH - radius);
    ctx.quadraticCurveTo(panelX + panelW, panelY + panelH, panelX + panelW - radius, panelY + panelH);
    ctx.lineTo(panelX + radius, panelY + panelH);
    ctx.quadraticCurveTo(panelX, panelY + panelH, panelX, panelY + panelH - radius);
    ctx.lineTo(panelX, panelY + radius);
    ctx.quadraticCurveTo(panelX, panelY, panelX + radius, panelY);
    ctx.closePath();
    ctx.fillStyle = '#FBF8F1';
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Explanation label (right-aligned inside panel)
    const rightEdge = panelX + panelW - 42;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0B4F4A';
    ctx.font = '700 25px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(explanation.label, rightEdge, panelY + 42);

    // Accent line under label
    ctx.strokeStyle = 'rgba(11, 79, 74, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(panelX + 42, panelY + 64);
    ctx.lineTo(rightEdge, panelY + 64);
    ctx.stroke();

    // Explanation body lines
    ctx.fillStyle = '#1B312E';
    ctx.font = `400 ${expFontSize}px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif`;
    let ey = panelY + expTopPad + Math.round(expLineHeight * 0.62);
    const maxBodyY = panelY + panelH - notesHeight - 24;
    for (const line of expLines) {
      if (ey > maxBodyY) break;
      if (line === '') {
        ey += paraGap;
        continue;
      }
      ctx.fillText(line, rightEdge, ey);
      ey += expLineHeight;
    }

    // Attribution / disclaimer inside bottom of parchment panel
    let ny = panelY + panelH - 24 - (noteLinesCount - 1) * 30;
    ctx.font = '500 18px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif';
    if (truncated) {
      ctx.fillStyle = '#8C5B12';
      ctx.fillText('تكملة الشرح متاحة بالكامل عند المشاركة كملف وورد أو نص.', rightEdge, ny);
      ny += 30;
    }
    if (explanation.source?.trim()) {
      ctx.fillStyle = '#4A635F';
      const src = explanation.source.trim();
      const clipped = src.length > 90 ? `${src.slice(0, 90)}…` : src;
      ctx.fillText(`المصدر: ${clipped}`, rightEdge, ny);
      ny += 30;
    }
    if (explanation.isGenerated) {
      ctx.fillStyle = '#8C5B12';
      ctx.fillText(`تنبيه: ${AI_GENERATED_LABEL}`, rightEdge, ny);
    }
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(251, 244, 225, 0.72)';
  ctx.font = '400 20px "Readex Pro", "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(
    'المحفظ الذكي · نص مصحف المدينة (Tanzil Uthmani)',
    width / 2,
    totalHeight - outerPad + 4
  );

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

/**
 * Generates a real, RTL Arabic formatted Word (.docx) document containing
 * one or more verified Quranic verses and an optional explanation with attribution.
 */
export async function buildAyahWordDocumentBlob(
  ayah: VerifiedLocalAyah,
  explanation: ShareExplanationPayload | null
): Promise<Blob> {
  const isRange = Boolean(ayah.endAyah && ayah.endAyah > ayah.ayah);
  const titleText = getShareAyahTitle(ayah);
  const hasExp = Boolean(explanation?.body?.trim());
  const expParagraphs = hasExp && explanation
    ? explanation.body
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
    : [];

  const children: Paragraph[] = [
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'المحفظ الذكي',
          rightToLeft: true,
          bold: true,
          size: 32,
          color: '0B4F4A',
          font: 'Arial',
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: `${titleText} · صفحة ${toArabicDigits(ayah.page)} · الجزء ${toArabicDigits(ayah.juz)}`,
          rightToLeft: true,
          size: 22,
          color: '667774',
          font: 'Arial',
        }),
      ],
    }),
    // Verified Ayah Box
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 320, line: 480 },
      shading: {
        type: ShadingType.CLEAR,
        color: 'auto',
        fill: 'F2F6F4',
      },
      border: {
        top: { style: BorderStyle.SINGLE, size: 12, color: 'D4AF37', space: 10 },
        bottom: { style: BorderStyle.SINGLE, size: 12, color: 'D4AF37', space: 10 },
        left: { style: BorderStyle.SINGLE, size: 12, color: '0B4F4A', space: 12 },
        right: { style: BorderStyle.SINGLE, size: 12, color: '0B4F4A', space: 12 },
      },
      children: [
        new TextRun({
          text: isRange ? ayah.text : `﴿ ${ayah.text} ﴾`,
          rightToLeft: true,
          size: 40,
          color: '0B4F4A',
          font: 'Traditional Arabic',
        }),
      ],
    }),
  ];

  if (hasExp && explanation) {
    children.push(
      new Paragraph({
        bidirectional: true,
        alignment: AlignmentType.RIGHT,
        spacing: { before: 160, after: 140 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D4AF37', space: 6 },
        },
        children: [
          new TextRun({
            text: explanation.label,
            rightToLeft: true,
            bold: true,
            size: 28,
            color: '0B4F4A',
            font: 'Arial',
          }),
        ],
      })
    );

    for (const para of expParagraphs) {
      children.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { after: 140, line: 360 },
          children: [
            new TextRun({
              text: para,
              rightToLeft: true,
              size: 24,
              color: '1E2D2B',
              font: 'Arial',
            }),
          ],
        })
      );
    }

    if (explanation.source?.trim()) {
      children.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { before: 220, after: 80 },
          children: [
            new TextRun({
              text: `المصدر: ${explanation.source.trim()}`,
              rightToLeft: true,
              bold: true,
              size: 20,
              color: '4A635F',
              font: 'Arial',
            }),
          ],
        })
      );
    }

    if (explanation.isGenerated) {
      children.push(
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { before: 80, after: 120 },
          shading: {
            type: ShadingType.CLEAR,
            color: 'auto',
            fill: 'FBF4E1',
          },
          children: [
            new TextRun({
              text: `تنبيه: ${AI_GENERATED_LABEL}`,
              rightToLeft: true,
              size: 19,
              color: '8C5B12',
              font: 'Arial',
            }),
          ],
        })
      );
    }
  }

  children.push(
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { before: 360 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 4, color: 'D5DCD9', space: 8 },
      },
      children: [
        new TextRun({
          text: 'المحفظ الذكي · نص الآيات مأخوذ من مصحف المدينة (Tanzil Uthmani)',
          rightToLeft: true,
          size: 18,
          color: '7A8C89',
          font: 'Arial',
        }),
      ],
    })
  );

  const doc = new Document({
    creator: 'المحفظ الذكي',
    title: titleText,
    description: hasExp && explanation ? `${explanation.label} — ${titleText}` : titleText,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              bottom: 1080,
              left: 1080,
              right: 1080,
            },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyPlainText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback for restricted iframe clipboard permissions
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  title: string,
  text?: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title,
          text,
          files: [file],
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to direct download
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export async function shareOrCopyText(
  title: string,
  text: string
): Promise<'shared' | 'copied' | 'cancelled'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to clipboard copy
    }
  }
  await copyPlainText(text);
  return 'copied';
}

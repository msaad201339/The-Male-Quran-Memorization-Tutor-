import { toArabicDigits } from './tajweed';

export interface VerifiedLocalAyah {
  surah: number;
  ayah: number;
  surahName: string;
  text: string;
  page: number;
  juz: number;
  /** Present when representing a consecutive multi-ayah range in the same surah. */
  endAyah?: number;
  ayahCount?: number;
  surahTotalAyahs?: number;
  ayahs?: VerifiedLocalAyah[];
}

interface RawLocalQuranFile {
  surahs: Array<{ number: number; name: string; numberOfAyahs: number }>;
  ayahs: Array<{
    surah: number;
    ayah: number;
    text: string;
    page: number;
    juz: number;
    hizb: number;
    ruku: number;
  }>;
}

export interface RukuEntry {
  ruku: number;
  surah: number;
  surahName: string;
  startAyah: number;
  endAyah: number;
  ayahCount: number;
  page: number;
  juz: number;
  hizb: number;
}

interface IndexedLocalQuran {
  surahNames: Map<number, string>;
  surahAyahCounts: Map<number, number>;
  ayahByKey: Map<string, VerifiedLocalAyah>;
  rukus: RukuEntry[];
}

const TANZIL_BISMILLAH_RE = /^بّ?ِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s+/;

let localQuranPromise: Promise<IndexedLocalQuran> | null = null;
let localQuranSync: IndexedLocalQuran | null = null;

/**
 * Loads the verified Tanzil Uthmani JSON strictly from /data/quran-uthmani.json
 * (precached by the Service Worker so copy/share/card generation & rukus work offline).
 */
export async function loadVerifiedLocalQuran(): Promise<IndexedLocalQuran> {
  if (localQuranSync) return localQuranSync;
  if (localQuranPromise) return localQuranPromise;

  localQuranPromise = (async () => {
    const resp = await fetch('/data/quran-uthmani.json');
    if (!resp.ok) {
      throw new Error('تعذر تحميل ملف النص القرآني المحلي (quran-uthmani.json).');
    }
    const raw = (await resp.json()) as RawLocalQuranFile;
    const surahNames = new Map<number, string>();
    const surahAyahCounts = new Map<number, number>();
    for (const s of raw.surahs || []) {
      surahNames.set(s.number, s.name);
      surahAyahCounts.set(s.number, s.numberOfAyahs);
    }
    const ayahByKey = new Map<string, VerifiedLocalAyah>();
    const rukuMap = new Map<number, RukuEntry>();

    for (const a of raw.ayahs || []) {
      const sName = surahNames.get(a.surah) || `سورة ${a.surah}`;
      const text =
        a.surah !== 1 && a.surah !== 9 && a.ayah === 1
          ? String(a.text || '').replace(TANZIL_BISMILLAH_RE, '').trim()
          : String(a.text || '').trim();
      ayahByKey.set(`${a.surah}:${a.ayah}`, {
        surah: a.surah,
        ayah: a.ayah,
        surahName: sName,
        text,
        page: a.page,
        juz: a.juz,
      });

      const rukuNum = Number(a.ruku || 0);
      if (rukuNum > 0) {
        const existing = rukuMap.get(rukuNum);
        if (!existing) {
          rukuMap.set(rukuNum, {
            ruku: rukuNum,
            surah: a.surah,
            surahName: sName,
            startAyah: a.ayah,
            endAyah: a.ayah,
            ayahCount: 1,
            page: a.page,
            juz: a.juz,
            hizb: a.hizb,
          });
        } else {
          existing.endAyah = a.ayah;
          existing.ayahCount += 1;
        }
      }
    }
    const rukus = Array.from(rukuMap.values()).sort((a, b) => a.ruku - b.ruku);
    const built = { surahNames, surahAyahCounts, ayahByKey, rukus };
    localQuranSync = built;
    return built;
  })();

  try {
    return await localQuranPromise;
  } catch (err) {
    localQuranPromise = null;
    throw err;
  }
}

export async function getAllRukusFromJson(): Promise<RukuEntry[]> {
  const store = await loadVerifiedLocalQuran();
  return store.rukus;
}

export async function getRukusForSurah(surahNumber: number): Promise<RukuEntry[]> {
  const store = await loadVerifiedLocalQuran();
  return store.rukus.filter((r) => r.surah === surahNumber);
}

export async function getVerifiedAyahFromJson(
  surahNumber: number,
  ayahNumber: number
): Promise<VerifiedLocalAyah> {
  const store = await loadVerifiedLocalQuran();
  const found = store.ayahByKey.get(`${surahNumber}:${ayahNumber}`);
  if (!found) {
    throw new Error(`الآية (${surahNumber}:${ayahNumber}) غير موجودة في الملف المحلي المعتمد.`);
  }
  return {
    ...found,
    surahTotalAyahs: store.surahAyahCounts.get(surahNumber),
  };
}

export async function getVerifiedAyahRangeFromJson(
  surahNumber: number,
  startAyah: number,
  endAyah: number
): Promise<VerifiedLocalAyah> {
  const store = await loadVerifiedLocalQuran();
  const totalInSurah = store.surahAyahCounts.get(surahNumber) || startAyah;
  const s = Math.max(1, Math.min(totalInSurah, startAyah));
  const e = Math.max(s, Math.min(totalInSurah, endAyah));
  if (e === s) {
    return getVerifiedAyahFromJson(surahNumber, s);
  }
  const items: VerifiedLocalAyah[] = [];
  for (let a = s; a <= e; a++) {
    const found = store.ayahByKey.get(`${surahNumber}:${a}`);
    if (found) items.push(found);
  }
  if (items.length === 0) {
    throw new Error(`الآيات (${surahNumber}:${s}-${e}) غير موجودة في الملف المحلي المعتمد.`);
  }
  const first = items[0];
  const combinedText = items.map((item) => `${item.text} ﴿${toArabicDigits(item.ayah)}﴾`).join(' ');
  return {
    ...first,
    text: combinedText,
    endAyah: items[items.length - 1].ayah,
    ayahCount: items.length,
    surahTotalAyahs: totalInSurah,
    ayahs: items,
  };
}

export function cleanSurahDisplayName(rawName: string): string {
  return rawName.replace(/^سُورَةُ\s+|^سورة\s+/u, '').trim();
}

export function formatVerifiedAyahCopyText(ayah: VerifiedLocalAyah): string {
  const cleanName = cleanSurahDisplayName(ayah.surahName);
  const isRange = Boolean(ayah.endAyah && ayah.endAyah > ayah.ayah);
  const refLabel = isRange
    ? `سورة ${cleanName} — الآيات ${toArabicDigits(ayah.ayah)}–${toArabicDigits(ayah.endAyah!)}`
    : `سورة ${cleanName} — الآية ${toArabicDigits(ayah.ayah)}`;
  return isRange ? `${ayah.text}\n[${refLabel}]` : `﴿${ayah.text}﴾\n[${refLabel}]`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a PNG share card whose verse text comes strictly from quran-uthmani.json.
 */
export async function generateVerifiedAyahCardBlob(ayah: VerifiedLocalAyah): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Continue with loaded/fallback fonts
  }

  const width = 1200;
  const paddingX = 110;
  const maxTextWidth = width - paddingX * 2;
  const textLen = ayah.text.length;
  const fontSize = textLen > 450 ? 34 : textLen > 240 ? 42 : textLen > 120 ? 50 : 58;
  const lineHeight = Math.round(fontSize * 1.95);

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = `${fontSize}px "Amiri Quran", "Traditional Arabic", serif`;
  mCtx.direction = 'rtl';
  const wrapped = wrapCanvasText(mCtx, `﴿ ${ayah.text} ﴾`, maxTextWidth);

  const height = Math.max(630, 290 + wrapped.length * lineHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep emerald background matching brand theme
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#0B4F4A');
  grad.addColorStop(1, '#073834');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle gold inner border frame
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  // Verse text (strictly from quran-uthmani.json)
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FBF4E1';
  ctx.font = `${fontSize}px "Amiri Quran", "Traditional Arabic", serif`;

  const totalTextHeight = wrapped.length * lineHeight;
  let y = Math.round((height - totalTextHeight) / 2 - 18 + lineHeight / 2);
  for (const line of wrapped) {
    ctx.fillText(line, width / 2, y);
    y += lineHeight;
  }

  // Surah & Ayah attribution
  const cleanName = cleanSurahDisplayName(ayah.surahName);
  ctx.fillStyle = '#E8C57B';
  ctx.font = '600 30px "Readex Pro", "Segoe UI", sans-serif';
  ctx.fillText(`سورة ${cleanName} — الآية ${toArabicDigits(ayah.ayah)}`, width / 2, height - 118);

  // Subtle brand & verified source footer
  ctx.fillStyle = 'rgba(251, 244, 225, 0.65)';
  ctx.font = '400 20px "Readex Pro", "Segoe UI", sans-serif';
  ctx.fillText('المحفظ الذكي · نص مصحف المدينة (Tanzil Uthmani)', width / 2, height - 76);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function copyVerifiedAyah(
  surahNumber: number,
  ayahNumber: number
): Promise<string> {
  const verified = await getVerifiedAyahFromJson(surahNumber, ayahNumber);
  const formatted = formatVerifiedAyahCopyText(verified);
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(formatted);
  } else {
    const textarea = document.createElement('textarea');
    textarea.value = formatted;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
  return formatted;
}

export async function shareVerifiedAyah(
  surahNumber: number,
  ayahNumber: number
): Promise<'shared-card' | 'shared-text' | 'copied' | 'cancelled'> {
  const verified = await getVerifiedAyahFromJson(surahNumber, ayahNumber);
  const formatted = formatVerifiedAyahCopyText(verified);
  const cleanName = cleanSurahDisplayName(verified.surahName);
  const title = `سورة ${cleanName} — الآية ${toArabicDigits(verified.ayah)}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const cardBlob = await generateVerifiedAyahCardBlob(verified);
      if (cardBlob && typeof File === 'function') {
        const file = new File([cardBlob], `ayah-${surahNumber}-${ayahNumber}.png`, {
          type: 'image/png',
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            title,
            text: formatted,
            files: [file],
          });
          return 'shared-card';
        }
      }
      await navigator.share({ title, text: formatted });
      return 'shared-text';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to copy fallback if share fails in iframe/desktop
    }
  }

  await copyVerifiedAyah(surahNumber, ayahNumber);
  return 'copied';
}

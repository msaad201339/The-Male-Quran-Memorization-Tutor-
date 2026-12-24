import { useEffect, useMemo, useState } from 'react';
import {
  AlignRight,
  BookOpen,
  Check,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import { AI_GENERATED_LABEL } from '../lib/aiCache';
import {
  getLocalExplanationSync,
  getOriginBadgeText,
  loadKhareetatAlrabt,
} from '../lib/khareetatAlrabt';
import {
  getVerifiedAyahFromJson,
  getVerifiedAyahRangeFromJson,
  type VerifiedLocalAyah,
} from '../lib/localQuran';
import { tafsirHtmlToPlainText } from '../lib/sanitizeTafsir';
import {
  buildAyahWordDocumentBlob,
  buildSafeShareFilename,
  downloadBlob,
  formatAyahAndExplanationShareText,
  formatAyahOnlyShareText,
  formatExplanationOnlyShareText,
  generateAyahWithExplanationCardBlob,
  getShareAyahTitle,
  isExplanationAbridgedForImage,
  shareOrCopyText,
  shareOrDownloadFile,
  type ShareExplanationPayload,
} from '../lib/shareAyah';
import { loadTafsirAyah, type TafsirSlug } from '../lib/tafsirStore';
import { toArabicDigits } from '../lib/tajweed';

export interface ShareAyahModalProps {
  open: boolean;
  onClose: () => void;
  surahNumber: number;
  surahName?: string;
  ayahNumber: number;
  /** Optional active explanation already open on the caller screen. */
  initialExplanation?: ShareExplanationPayload | null;
}

type ShareSourceId =
  | 'current'
  | 'ar-tafsir-muyassar'
  | 'ar-tafseer-al-saddi'
  | 'ar-tafsir-al-tabari'
  | 'ar-tafseer-al-qurtubi'
  | 'local-modern'
  | 'local-story'
  | 'local-words'
  | 'local-tajweed';

const SELECTED_TAFSIR_STORAGE_KEY = 'rattil_selected_tafsir_slug_v1';

const TAFSIR_META: Record<TafsirSlug, { label: string; defaultSource: string }> = {
  'ar-tafsir-muyassar': {
    label: 'التفسير الميسّر',
    defaultSource: 'مجمع الملك فهد لطباعة المصحف الشريف',
  },
  'ar-tafseer-al-saddi': {
    label: 'تفسير السعدي',
    defaultSource: 'الشيخ عبد الرحمن بن ناصر السعدي',
  },
  'ar-tafsir-al-tabari': {
    label: 'تفسير الطبري',
    defaultSource: 'الإمام أبو جعفر محمد بن جرير الطبري',
  },
  'ar-tafseer-al-qurtubi': {
    label: 'تفسير القرطبي',
    defaultSource: 'الإمام أبو عبد الله محمد بن أحمد القرطبي',
  },
};

function isTafsirSlug(id: ShareSourceId): id is TafsirSlug {
  return (
    id === 'ar-tafsir-muyassar' ||
    id === 'ar-tafseer-al-saddi' ||
    id === 'ar-tafsir-al-tabari' ||
    id === 'ar-tafseer-al-qurtubi'
  );
}

function getSavedTafsirSlug(): TafsirSlug {
  try {
    const saved = localStorage.getItem(SELECTED_TAFSIR_STORAGE_KEY) as TafsirSlug | null;
    if (saved && saved in TAFSIR_META) return saved;
  } catch {
    // ignore storage errors
  }
  return 'ar-tafsir-muyassar';
}

export function ShareAyahModal({
  open,
  onClose,
  surahNumber,
  surahName,
  ayahNumber,
  initialExplanation,
}: ShareAyahModalProps) {
  const hasCurrent = Boolean(initialExplanation?.body?.trim());

  const [rangeStart, setRangeStart] = useState<number>(ayahNumber);
  const [rangeEnd, setRangeEnd] = useState<number>(ayahNumber);
  const [surahTotalAyahs, setSurahTotalAyahs] = useState<number>(286);
  const [includeTafsir, setIncludeTafsir] = useState<boolean>(true);

  const [verifiedAyah, setVerifiedAyah] = useState<VerifiedLocalAyah | null>(null);
  const [ayahLoading, setAyahLoading] = useState(false);
  const [localReady, setLocalReady] = useState(false);

  const [selectedSource, setSelectedSource] = useState<ShareSourceId>(() =>
    hasCurrent ? 'current' : getSavedTafsirSlug()
  );
  const [tafsirCache, setTafsirCache] = useState<Partial<Record<TafsirSlug, ShareExplanationPayload>>>({});
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirError, setTafsirError] = useState('');

  const [busyAction, setBusyAction] = useState<'image' | 'word' | 'ayah' | 'explanation' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Reset source selection & range when opened for a new ayah or explanation
  useEffect(() => {
    if (!open) return;
    setRangeStart(ayahNumber);
    setRangeEnd(ayahNumber);
    setIncludeTafsir(true);
    setSelectedSource(hasCurrent ? 'current' : getSavedTafsirSlug());
    setFeedback(null);
    setPreviewOpen(false);
    setTafsirCache({});
    setTafsirError('');
  }, [open, surahNumber, ayahNumber, hasCurrent, initialExplanation?.label]);

  // Cleanup preview blob URL
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Load verified ayah(s) text strictly from quran-uthmani.json
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setAyahLoading(true);
    void getVerifiedAyahRangeFromJson(surahNumber, rangeStart, rangeEnd)
      .then((res) => {
        if (cancelled) return;
        setVerifiedAyah(res);
        if (res.surahTotalAyahs) setSurahTotalAyahs(res.surahTotalAyahs);
      })
      .catch(() => {
        if (!cancelled) setVerifiedAyah(null);
      })
      .finally(() => {
        if (!cancelled) setAyahLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, surahNumber, rangeStart, rangeEnd]);

  // Lazy load local Khareetat Alrabt dataset so offline explanations always work
  useEffect(() => {
    if (!open || localReady) return;
    let cancelled = false;
    void loadKhareetatAlrabt().then((ds) => {
      if (!cancelled && ds) setLocalReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, localReady]);

  // Fetch authentic tafsir when selected (with automatic fallback notice if offline)
  useEffect(() => {
    if (!open || !isTafsirSlug(selectedSource)) return;
    if (tafsirCache[selectedSource]) {
      setTafsirError('');
      return;
    }
    let cancelled = false;
    setTafsirLoading(true);
    setTafsirError('');
    void loadTafsirAyah(selectedSource, surahNumber, rangeStart)
      .then((payload) => {
        if (cancelled) return;
        const plain = tafsirHtmlToPlainText(payload.text || '');
        if (!payload.available || !plain) {
          setTafsirError('هذا التفسير غير متاح حالياً دون اتصال. يمكنك اختيار المعنى والتدبر المحلي.');
          return;
        }
        setTafsirCache((prev) => ({
          ...prev,
          [selectedSource]: {
            label: TAFSIR_META[selectedSource].label,
            body: plain,
            source: [payload.bookName, payload.author].filter(Boolean).join(' — ') || TAFSIR_META[selectedSource].defaultSource,
            isGenerated: false,
          },
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setTafsirError('تعذر جلب هذا التفسير حالياً. يمكنك اختيار «المعنى والتدبر (محلي)» الفوري.');
      })
      .finally(() => {
        if (!cancelled) setTafsirLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedSource, surahNumber, rangeStart, tafsirCache]);

  const localExplanation: ShareExplanationPayload | null = useMemo(() => {
    if (!localReady) return null;
    const mode =
      selectedSource === 'local-story'
        ? 'story'
        : selectedSource === 'local-words'
          ? 'words'
          : selectedSource === 'local-tajweed'
            ? 'tajweed'
            : 'modern';
    const bundle = getLocalExplanationSync({
      mode,
      scope: 'ayah',
      surahNumber,
      surahName: verifiedAyah?.surahName || surahName,
      ayahNumber,
    });
    if (!bundle) return null;

    const ex = bundle.explanation;
    let body = '';
    let label = 'المعنى والتدبر';
    if (mode === 'modern') {
      label = 'المعنى والتدبر';
      body = [
        ex.simpleMeaning,
        ex.modernApplication ? `التطبيق العملي: ${ex.modernApplication}` : '',
        ex.reflectionQuestion ? `تأمل: ${ex.reflectionQuestion}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    } else if (mode === 'story') {
      label = 'القصة وسياق السورة';
      body = ex.storyOrContext || ex.simpleMeaning || '';
    } else if (mode === 'words') {
      label = 'معاني المفردات';
      body = ex.wordMeanings
        .slice(0, 12)
        .map((w) => `• ${w.word}: ${w.meaning}`)
        .join('\n');
    } else {
      label = 'ملاحظات التجويد';
      body = ex.tajweedHighlights
        .map((t) => `• ${t.rule} (${t.example}): ${t.howToRead}`)
        .join('\n');
    }

    if (!body.trim()) return null;
    const sourceParts = [getOriginBadgeText(bundle.origin)];
    if (bundle.refs.length > 0) sourceParts.push(`المراجع: ${bundle.refs.join(' · ')}`);
    return {
      label,
      body,
      source: sourceParts.join(' — '),
      isGenerated: true,
    };
  }, [localReady, selectedSource, surahNumber, surahName, verifiedAyah?.surahName, ayahNumber]);

  const activeExplanation: ShareExplanationPayload | null = useMemo(() => {
    if (selectedSource === 'current' && initialExplanation?.body?.trim()) {
      return initialExplanation;
    }
    if (isTafsirSlug(selectedSource)) {
      return tafsirCache[selectedSource] || localExplanation;
    }
    return localExplanation;
  }, [selectedSource, initialExplanation, tafsirCache, localExplanation]);

  // Clear preview whenever active explanation, range, or tafsir toggle changes
  useEffect(() => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setPreviewBlob(null);
    }
    setPreviewOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSource, activeExplanation?.label, activeExplanation?.body, surahNumber, rangeStart, rangeEnd, includeTafsir]);

  if (!open) return null;

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  };

  const isExplanationReady = Boolean(activeExplanation?.body?.trim());
  const effectiveExplanation = includeTafsir ? activeExplanation : null;
  const canExportRich = !includeTafsir || isExplanationReady;
  const isImageAbridged =
    includeTafsir && activeExplanation ? isExplanationAbridgedForImage(activeExplanation) : false;

  const isMultiRange = rangeEnd > rangeStart;
  const rangeEndMax = Math.min(surahTotalAyahs, rangeStart + 14);

  const ensureVerifiedAyah = async (): Promise<VerifiedLocalAyah> => {
    if (
      verifiedAyah &&
      verifiedAyah.surah === surahNumber &&
      verifiedAyah.ayah === rangeStart &&
      (verifiedAyah.endAyah || verifiedAyah.ayah) === rangeEnd
    ) {
      return verifiedAyah;
    }
    const loaded =
      rangeEnd > rangeStart
        ? await getVerifiedAyahRangeFromJson(surahNumber, rangeStart, rangeEnd)
        : await getVerifiedAyahFromJson(surahNumber, rangeStart);
    setVerifiedAyah(loaded);
    return loaded;
  };

  const handleTogglePreview = async () => {
    if (includeTafsir && !activeExplanation) {
      showToast('err', 'اختر شرحاً متاحاً أو أوقف خيار إرفاق التفسير لمعاينة البطاقة');
      return;
    }
    if (previewOpen) {
      setPreviewOpen(false);
      return;
    }
    if (previewUrl) {
      setPreviewOpen(true);
      return;
    }
    setPreviewLoading(true);
    try {
      const ayah = await ensureVerifiedAyah();
      const blob = await generateAyahWithExplanationCardBlob(ayah, effectiveExplanation);
      if (!blob) throw new Error('card_failed');
      const url = URL.createObjectURL(blob);
      setPreviewBlob(blob);
      setPreviewUrl(url);
      setPreviewOpen(true);
    } catch {
      showToast('err', 'تعذر إنشاء معاينة الصورة حالياً');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleShareImage = async (forceDownload = false) => {
    if (includeTafsir && !activeExplanation) {
      showToast('err', 'اختر شرحاً متاحاً أو أوقف خيار إرفاق التفسير');
      return;
    }
    setBusyAction('image');
    try {
      const ayah = await ensureVerifiedAyah();
      const blob =
        previewBlob || (await generateAyahWithExplanationCardBlob(ayah, effectiveExplanation));
      if (!blob) throw new Error('card_failed');
      if (!previewBlob) {
        const url = URL.createObjectURL(blob);
        setPreviewBlob(blob);
        setPreviewUrl(url);
      }
      const filename = buildSafeShareFilename(ayah, 'png');
      const shareText = effectiveExplanation
        ? formatAyahAndExplanationShareText(ayah, effectiveExplanation)
        : formatAyahOnlyShareText(ayah);
      if (forceDownload) {
        downloadBlob(blob, filename);
        showToast(
          'ok',
          effectiveExplanation ? 'تم تنزيل الصورة مع التفسير (PNG)' : 'تم تنزيل صورة الآيات (PNG)'
        );
      } else {
        const outcome = await shareOrDownloadFile(blob, filename, getShareAyahTitle(ayah), shareText);
        if (outcome === 'shared') showToast('ok', 'تمت مشاركة الصورة بنجاح');
        else if (outcome === 'downloaded') showToast('ok', 'تم تنزيل الصورة (PNG)');
      }
    } catch {
      showToast('err', 'تعذر إنشاء الصورة حالياً');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWord = async (forceDownload = false) => {
    if (includeTafsir && !activeExplanation) {
      showToast('err', 'اختر شرحاً متاحاً أو أوقف خيار إرفاق التفسير');
      return;
    }
    setBusyAction('word');
    try {
      const ayah = await ensureVerifiedAyah();
      const blob = await buildAyahWordDocumentBlob(ayah, effectiveExplanation);
      const filename = buildSafeShareFilename(ayah, 'docx');
      const caption = effectiveExplanation
        ? `${getShareAyahTitle(ayah)} — ${effectiveExplanation.label}`
        : getShareAyahTitle(ayah);
      if (forceDownload) {
        downloadBlob(blob, filename);
        showToast('ok', 'تم تنزيل ملف الوورد (.docx) بنجاح');
      } else {
        const outcome = await shareOrDownloadFile(blob, filename, getShareAyahTitle(ayah), caption);
        if (outcome === 'shared') showToast('ok', 'تمت مشاركة ملف الوورد بنجاح');
        else if (outcome === 'downloaded') showToast('ok', 'تم تنزيل ملف الوورد (.docx) بنجاح');
      }
    } catch {
      showToast('err', 'تعذر إنشاء ملف الوورد حالياً');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareAyahOnly = async () => {
    setBusyAction('ayah');
    try {
      const ayah = await ensureVerifiedAyah();
      const text = formatAyahOnlyShareText(ayah);
      const outcome = await shareOrCopyText(getShareAyahTitle(ayah), text);
      if (outcome === 'shared') showToast('ok', isMultiRange ? 'تمت مشاركة الآيات بنجاح' : 'تمت مشاركة الآية بنجاح');
      else if (outcome === 'copied') showToast('ok', isMultiRange ? 'تم نسخ الآيات للمشاركة' : 'تم نسخ الآية للمشاركة');
    } catch {
      showToast('err', 'تعذرت مشاركة النص حالياً');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareExplanationOnly = async () => {
    if (!activeExplanation) {
      showToast('err', 'اختر شرحاً متاحاً أولاً');
      return;
    }
    setBusyAction('explanation');
    try {
      const ayah = await ensureVerifiedAyah();
      const text = formatExplanationOnlyShareText(ayah, activeExplanation);
      const outcome = await shareOrCopyText(
        `${activeExplanation.label} — ${getShareAyahTitle(ayah)}`,
        text
      );
      if (outcome === 'shared') showToast('ok', 'تمت مشاركة الشرح بنجاح');
      else if (outcome === 'copied') showToast('ok', 'تم نسخ الشرح فقط للمشاركة');
    } catch {
      showToast('err', 'تعذرت مشاركة الشرح حالياً');
    } finally {
      setBusyAction(null);
    }
  };

  const displayTitle = verifiedAyah
    ? getShareAyahTitle(verifiedAyah)
    : `${surahName || `سورة ${toArabicDigits(surahNumber)}`} — الآية ${toArabicDigits(rangeStart)}`;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`مشاركة ${displayTitle}`}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--ink-primary)] truncate">
                مشاركة الآية والشرح
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">{displayTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة المشاركة"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Verified Ayah Range + Optional Explanation Controls */}
          <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            {ayahLoading && !verifiedAyah ? (
              <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>جارٍ تحميل نص الآيات الموثّق...</span>
              </div>
            ) : verifiedAyah ? (
              <p className="font-quran text-lg sm:text-xl leading-loose text-center text-[var(--ink-primary)] max-h-32 overflow-y-auto">
                {isMultiRange ? verifiedAyah.text : `﴿ ${verifiedAyah.text} ﴾`}
              </p>
            ) : (
              <p className="text-xs text-[var(--ink-muted)] text-center">
                تعذر قراءة نص الآية المحلي.
              </p>
            )}

            {/* Range Selector: 1 or more consecutive ayahs */}
            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--ink-secondary)]">نطاق الآيات:</span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                  <span>من</span>
                  <input
                    type="number"
                    min={1}
                    max={surahTotalAyahs}
                    value={rangeStart}
                    onChange={(e) => {
                      const nextStart = Math.max(1, Math.min(surahTotalAyahs, Number(e.target.value) || 1));
                      setRangeStart(nextStart);
                      setRangeEnd((prevEnd) =>
                        prevEnd < nextStart ? nextStart : Math.min(prevEnd, Math.min(surahTotalAyahs, nextStart + 14))
                      );
                    }}
                    aria-label="من آية"
                    className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-center font-mono-num text-[var(--ink-primary)]"
                  />
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                  <span>إلى</span>
                  <input
                    type="number"
                    min={rangeStart}
                    max={rangeEndMax}
                    value={rangeEnd}
                    onChange={(e) => {
                      const nextEnd = Math.max(rangeStart, Math.min(rangeEndMax, Number(e.target.value) || rangeStart));
                      setRangeEnd(nextEnd);
                    }}
                    aria-label="إلى آية"
                    className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-center font-mono-num text-[var(--ink-primary)]"
                  />
                </label>
                <span className="text-[11px] font-semibold text-[#1C5A3C] dark:text-[#7FD1A6]">
                  ({toArabicDigits(rangeEnd - rangeStart + 1)} {rangeEnd > rangeStart ? 'آيات' : 'آية'})
                </span>
              </div>
            </div>

            {/* Toggle: With or Without Tafsir */}
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                <span className="text-xs font-semibold text-[var(--ink-primary)]">
                  إرفاق التفسير / الشرح في المشاركة
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeTafsir}
                  onClick={() => setIncludeTafsir((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors ${
                    includeTafsir ? 'bg-[#1C5A3C]' : 'bg-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                      includeTafsir ? 'right-0.5' : 'right-[22px]'
                    }`}
                  />
                </button>
              </label>

              {includeTafsir && (
                <>
                  <select
                    id="share-explanation-source"
                    value={selectedSource}
                    onChange={(e) => setSelectedSource(e.target.value as ShareSourceId)}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-medium text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                  >
                    {hasCurrent && initialExplanation && (
                      <option value="current">
                        الشرح المعروض حالياً: {initialExplanation.label}
                      </option>
                    )}
                    <option value="ar-tafsir-muyassar">التفسير الميسّر</option>
                    <option value="ar-tafseer-al-saddi">تفسير السعدي</option>
                    <option value="ar-tafsir-al-tabari">تفسير الطبري</option>
                    <option value="ar-tafseer-al-qurtubi">تفسير القرطبي</option>
                    <option value="local-modern">المعنى والتدبر (جاهز محلياً)</option>
                    <option value="local-story">القصة وسياق السورة (جاهز محلياً)</option>
                    <option value="local-words">معاني المفردات (جاهز محلياً)</option>
                    <option value="local-tajweed">ملاحظات التجويد (جاهز محلياً)</option>
                  </select>

                  {tafsirLoading && isTafsirSlug(selectedSource) && !tafsirCache[selectedSource] && (
                    <p className="text-[11px] text-[var(--ink-muted)] flex items-center gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>جارٍ تحميل {TAFSIR_META[selectedSource].label}...</span>
                    </p>
                  )}
                  {tafsirError && isTafsirSlug(selectedSource) && !tafsirCache[selectedSource] && (
                    <p className="text-[11px] text-[#9E5210] dark:text-[#F4C276]">{tafsirError}</p>
                  )}
                  {activeExplanation && (
                    <p className="text-[11px] text-[var(--ink-muted)] line-clamp-2 leading-relaxed">
                      <span className="font-semibold text-[var(--ink-secondary)]">
                        {activeExplanation.label}:
                      </span>{' '}
                      {activeExplanation.body}
                    </p>
                  )}
                  {activeExplanation?.isGenerated && (
                    <p className="text-[10px] text-[#9E5210] dark:text-[#F4C276] leading-relaxed">
                      تنبيه: {AI_GENERATED_LABEL}
                    </p>
                  )}
                  {isImageAbridged && (
                    <p className="text-[10px] text-[var(--ink-muted)]">
                      الشرح طويل: سيُختصر في الصورة لوضوح القراءة، ويُصدَّر كاملاً في ملف الوورد والنص.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* 4 Main Share Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Option 1: Image */}
            <button
              type="button"
              disabled={busyAction !== null || !canExportRich}
              onClick={() => void handleShareImage(false)}
              className="group text-right p-3.5 rounded-2xl border border-[#1C5A3C]/30 bg-[var(--bg-accent-soft)]/70 hover:bg-[var(--bg-accent-soft)] transition-colors disabled:opacity-50 flex items-start gap-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[#0B4F4A] text-[#FBF4E1] flex items-center justify-center shrink-0">
                {busyAction === 'image' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ImageIcon className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--ink-primary)]">
                  {includeTafsir
                    ? isMultiRange ? 'صورة (الآيات مع الشرح)' : 'صورة (الآية مع الشرح)'
                    : isMultiRange ? 'صورة (الآيات فقط)' : 'صورة (الآية فقط)'}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                  بطاقة PNG مصممة وموثقة للمشاركة أو الحفظ
                </p>
              </div>
            </button>

            {/* Option 2: Word (.docx) */}
            <button
              type="button"
              disabled={busyAction !== null || !canExportRich}
              onClick={() => void handleShareWord(false)}
              className="group text-right p-3.5 rounded-2xl border border-[#2B579A]/30 bg-[#2B579A]/8 hover:bg-[#2B579A]/14 transition-colors disabled:opacity-50 flex items-start gap-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[#2B579A] text-white flex items-center justify-center shrink-0">
                {busyAction === 'word' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <FileText className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--ink-primary)]">
                  {includeTafsir
                    ? isMultiRange ? 'وورد (الآيات مع الشرح)' : 'وورد (الآية مع الشرح)'
                    : isMultiRange ? 'وورد (الآيات فقط)' : 'وورد (الآية فقط)'}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                  ملف DOCX منسّق بالاتجاه العربي وكامل النص
                </p>
              </div>
            </button>

            {/* Option 3: Ayah(s) Text Only */}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleShareAyahOnly()}
              className="group text-right p-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-canvas)] transition-colors disabled:opacity-50 flex items-start gap-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[#B88E3B]/20 text-[#8C6820] dark:text-[#E8C57B] flex items-center justify-center shrink-0">
                {busyAction === 'ayah' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <BookOpen className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--ink-primary)]">
                  {isMultiRange ? 'نص الآيات فقط' : 'الآية فقط'}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                  مشاركة أو نسخ النص القرآني مع السورة والأرقام
                </p>
              </div>
            </button>

            {/* Option 4: Explanation Only */}
            <button
              type="button"
              disabled={busyAction !== null || !isExplanationReady}
              onClick={() => void handleShareExplanationOnly()}
              className="group text-right p-3.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-canvas)] transition-colors disabled:opacity-50 flex items-start gap-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-primary)] flex items-center justify-center shrink-0">
                {busyAction === 'explanation' ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <AlignRight className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--ink-primary)]">الشرح فقط</p>
                <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                  مشاركة أو نسخ نص الشرح مع ذكر المصدر
                </p>
              </div>
            </button>
          </div>

          {/* Direct Preview / Download utility row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)] text-[11px]">
            <button
              type="button"
              onClick={() => void handleTogglePreview()}
              disabled={previewLoading || !canExportRich}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-semibold disabled:opacity-50"
            >
              {previewLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>{previewOpen ? 'إخفاء معاينة الصورة' : 'معاينة الصورة'}</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleShareImage(true)}
                disabled={busyAction !== null || !canExportRich}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                <span>تنزيل PNG</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareWord(true)}
                disabled={busyAction !== null || !canExportRich}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-medium disabled:opacity-50"
              >
                <Download className="w-3 h-3" />
                <span>تنزيل DOCX</span>
              </button>
            </div>
          </div>

          {/* Optional live rendered PNG preview */}
          {previewOpen && previewUrl && (
            <div className="rounded-2xl overflow-hidden border border-[var(--border-strong)] bg-[#062E2B]">
              <img
                src={previewUrl}
                alt={`بطاقة ${displayTitle} مع الشرح`}
                className="w-full h-auto block"
              />
            </div>
          )}

          {/* Status Feedback */}
          {feedback && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                feedback.kind === 'ok'
                  ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                  : 'bg-[var(--status-err-bg)] text-[var(--status-err)]'
              }`}
            >
              {feedback.kind === 'ok' && <Check className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

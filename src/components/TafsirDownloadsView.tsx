import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  HardDrive,
  Loader2,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteDownloadedTafsir,
  downloadTafsirSurahs,
  fetchTafsirCatalog,
  formatBytesArabic,
  getCachedTafsirCatalogSync,
  getTafsirDownloadSummary,
  type TafsirCatalogItem,
  type TafsirDownloadProgress,
  type TafsirDownloadSummary,
  type TafsirSlug,
} from '../lib/tafsirStore';
import { toArabicDigits } from '../lib/tajweed';

interface SurahOption {
  number: number;
  name: string;
  numberOfAyahs: number;
}

interface TafsirDownloadsViewProps {
  open: boolean;
  onClose: () => void;
}

interface CompletionReport {
  slug: TafsirSlug;
  scopeLabel: string;
  availableAyahs: number;
  expectedAyahs: number;
  missingAyahsCount: number;
  totalBytes: number;
}

export function TafsirDownloadsView({ open, onClose }: TafsirDownloadsViewProps) {
  const [catalog, setCatalog] = useState<TafsirCatalogItem[]>(
    () => getCachedTafsirCatalogSync() || []
  );
  const [surahs, setSurahs] = useState<SurahOption[]>([]);
  const [selectedSurahBySlug, setSelectedSurahBySlug] = useState<Record<string, number>>({});
  const [summaries, setSummaries] = useState<Partial<Record<TafsirSlug, TafsirDownloadSummary>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [activeProgress, setActiveProgress] = useState<TafsirDownloadProgress | null>(null);
  const [reports, setReports] = useState<Partial<Record<TafsirSlug, CompletionReport>>>({});
  const [pendingConfirm, setPendingConfirm] = useState<{
    item: TafsirCatalogItem;
    mode: 'surah' | 'full';
    surahNumber?: number;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);

  async function refreshSummaries(list: TafsirCatalogItem[]) {
    const entries = await Promise.all(
      list.map(async (item) => [item.slug, await getTafsirDownloadSummary(item.slug)] as const)
    );
    const map: Partial<Record<TafsirSlug, TafsirDownloadSummary>> = {};
    for (const [slug, sum] of entries) {
      map[slug] = sum;
    }
    setSummaries(map);
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    const catalogPromise = fetchTafsirCatalog()
      .then(async (list) => {
        if (cancelled) return;
        setCatalog(list);
        await refreshSummaries(list);
      })
      .catch(() => {
        if (!cancelled) setError('تعذر جلب قائمة التفاسير من الخادم. يرجى التحقق من الاتصال.');
      });

    const surahsPromise = fetch('/api/quran/surahs')
      .then((r) => r.json())
      .then((json: { surahs?: SurahOption[] }) => {
        if (!cancelled && Array.isArray(json.surahs)) {
          setSurahs(json.surahs);
        }
      })
      .catch(() => {
        // Fallback minimal list so offline UI still renders numbers 1..114
        if (!cancelled) {
          setSurahs(
            Array.from({ length: 114 }, (_, i) => ({
              number: i + 1,
              name: `سورة ${i + 1}`,
              numberOfAyahs: 0,
            }))
          );
        }
      });

    void Promise.allSettled([catalogPromise, surahsPromise]).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open]);

  function getSelectedSurah(slug: TafsirSlug): number {
    return selectedSurahBySlug[slug] || 1;
  }

  function estimateBytes(item: TafsirCatalogItem, mode: 'surah' | 'full', surahNum?: number): number {
    if (mode === 'full') return Math.round(item.estimatedFullSizeMb * 1024 * 1024);
    const found = surahs.find((s) => s.number === (surahNum || 1));
    const ayahCount = found?.numberOfAyahs || 20;
    return ayahCount * item.avgBytesPerAyah;
  }

  async function startDownload(
    item: TafsirCatalogItem,
    mode: 'surah' | 'full',
    surahNumber?: number
  ) {
    setPendingConfirm(null);
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    pausedRef.current = false;

    const targetSurahs =
      mode === 'full'
        ? Array.from({ length: 114 }, (_, idx) => idx + 1)
        : [surahNumber || getSelectedSurah(item.slug)];

    const scopeLabel =
      mode === 'full'
        ? 'القرآن الكريم كاملًا (١١٤ سورة)'
        : surahs.find((s) => s.number === targetSurahs[0])?.name ||
          `سورة رقم ${targetSurahs[0]}`;

    const finalState = await downloadTafsirSurahs({
      slug: item.slug,
      mode,
      targetSurahs,
      signal: controller.signal,
      isPaused: () => pausedRef.current,
      onProgress: (p) => {
        setActiveProgress(p);
      },
    });

    await refreshSummaries(catalog);

    if (finalState.status === 'completed') {
      setReports((prev) => ({
        ...prev,
        [item.slug]: {
          slug: item.slug,
          scopeLabel,
          availableAyahs: finalState.availableAyahs,
          expectedAyahs: finalState.expectedAyahs,
          missingAyahsCount: finalState.missingAyahsCount,
          totalBytes: finalState.totalBytes,
        },
      }));
      setActiveProgress(null);
    }
  }

  function togglePauseResume() {
    pausedRef.current = !pausedRef.current;
    setActiveProgress((prev) =>
      prev
        ? { ...prev, status: pausedRef.current ? 'paused' : 'downloading' }
        : prev
    );
  }

  function cancelActiveDownload() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    pausedRef.current = false;
    setActiveProgress(null);
  }

  async function handleDeleteAll(slug: TafsirSlug) {
    if (activeProgress?.slug === slug) cancelActiveDownload();
    await deleteDownloadedTafsir(slug);
    setReports((prev) => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
    await refreshSummaries(catalog);
  }

  if (!open) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-5 animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="التحميلات"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-[var(--accent-emerald)]" />
            <div>
              <h2 className="text-base font-bold">التحميلات (القراءة بدون اتصال)</h2>
              <p className="text-[11px] text-[var(--ink-muted)]">
                تُخزَّن التفاسير محليًا على جهازك (IndexedDB) عبر خادم التطبيق مع تحديد معدل الطلبات
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--bg-subtle)] hover:opacity-85"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs sm:text-sm">
          {loading && catalog.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-4 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جارٍ تحميل قائمة التفاسير المتاحة...</span>
            </div>
          )}

          {error && (
            <p className="text-xs text-[var(--status-err)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-xl p-3">
              {error}
            </p>
          )}

          {/* Confirmation modal bar with estimated size before starting */}
          {pendingConfirm && (
            <div className="rounded-xl border border-amber-400/70 bg-amber-50/90 dark:bg-amber-950/35 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    تأكيد تحميل: {pendingConfirm.item.bookTitle}
                  </p>
                  <p>
                    النطاق:{' '}
                    {pendingConfirm.mode === 'full'
                      ? 'القرآن الكريم كاملًا (١١٤ سورة)'
                      : surahs.find((s) => s.number === pendingConfirm.surahNumber)?.name ||
                        `سورة ${pendingConfirm.surahNumber}`}
                    {' · '}الحجم التقديري:{' '}
                    <span className="font-bold">
                      ~{formatBytesArabic(
                        estimateBytes(
                          pendingConfirm.item,
                          pendingConfirm.mode,
                          pendingConfirm.surahNumber
                        )
                      )}
                    </span>
                  </p>
                  {pendingConfirm.mode === 'full' && pendingConfirm.item.isLarge && (
                    <p className="font-semibold">
                      تنبيه: هذا التفسير كبير الحجم وقد يستغرق عدة دقائق ومساحة تخزين ملحوظة على المتصفح. يمكنك الإيقاف والاستئناف في أي وقت.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void startDownload(
                      pendingConfirm.item,
                      pendingConfirm.mode,
                      pendingConfirm.surahNumber
                    )
                  }
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-lg bg-[#1C5A3C] text-white font-semibold hover:bg-[#15452E]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>بدء التحميل</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="min-h-[34px] px-3.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Active download progress bar */}
          {activeProgress && (
            <div className="rounded-xl bg-[var(--bg-accent-soft)] border border-[#1C5A3C]/30 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                  {activeProgress.status === 'paused'
                    ? 'التحميل متوقف مؤقتًا'
                    : activeProgress.status === 'error'
                      ? 'توقف التحميل بسبب خطأ'
                      : 'جارٍ التحميل...'}
                  {' · '}
                  {catalog.find((c) => c.slug === activeProgress.slug)?.shortLabel || activeProgress.slug}
                </p>
                <span className="font-mono-num text-[11px] text-[var(--ink-secondary)]">
                  {toArabicDigits(activeProgress.completedSurahs)} /{' '}
                  {toArabicDigits(activeProgress.totalSurahs)} سورة
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-[var(--bg-surface)] overflow-hidden border border-[var(--border-hairline)]">
                <div
                  className="h-full bg-[#1C5A3C] transition-all duration-300"
                  style={{
                    width: `${
                      activeProgress.totalSurahs > 0
                        ? Math.round(
                            (activeProgress.completedSurahs / activeProgress.totalSurahs) * 100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-secondary)]">
                <span>
                  السورة الحالية: رقم {toArabicDigits(activeProgress.currentSurah)} · المحمّل:{' '}
                  {formatBytesArabic(activeProgress.totalBytes)}
                </span>
                <div className="flex items-center gap-2">
                  {activeProgress.status !== 'error' && (
                    <button
                      type="button"
                      onClick={togglePauseResume}
                      className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-semibold"
                    >
                      {activeProgress.status === 'paused' ? (
                        <>
                          <Play className="w-3 h-3" />
                          <span>استئناف</span>
                        </>
                      ) : (
                        <>
                          <Pause className="w-3 h-3" />
                          <span>إيقاف مؤقت</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={cancelActiveDownload}
                    className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--status-err)] font-semibold"
                  >
                    <X className="w-3 h-3" />
                    <span>إلغاء</span>
                  </button>
                </div>
              </div>

              {activeProgress.errorMessage && (
                <p className="text-[11px] text-[var(--status-err)]">{activeProgress.errorMessage}</p>
              )}
            </div>
          )}

          {/* Tafsir Cards */}
          <div className="space-y-3">
            {catalog.map((item) => {
              const summary = summaries[item.slug];
              const report = reports[item.slug];
              const selectedSurah = getSelectedSurah(item.slug);
              const surahEstimate = estimateBytes(item, 'surah', selectedSurah);
              const fullEstimate = estimateBytes(item, 'full');
              const isBusy = activeProgress?.slug === item.slug && activeProgress.status === 'downloading';

              return (
                <div
                  key={item.slug}
                  className="rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <h3 className="font-bold text-sm text-[var(--ink-primary)]">
                        {item.bookTitle}
                      </h3>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {item.author} · المصدر: <span dir="ltr">{item.sourceName}</span>
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] shrink-0">
                      القرآن كاملًا ≈ {formatBytesArabic(fullEstimate)}
                    </span>
                  </div>

                  {item.isLarge && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>تنبيه: حجم هذا التفسير كبير عند تحميل القرآن كاملًا.</span>
                    </p>
                  )}

                  {/* Currently downloaded status */}
                  {summary && summary.downloadedSurahsCount > 0 && (
                    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-[var(--ink-secondary)] space-y-0.5">
                        <p className="font-semibold text-[#1C5A3C] dark:text-[#7FD1A6]">
                          محمّل محليًا: {toArabicDigits(summary.downloadedSurahsCount)} /{' '}
                          {toArabicDigits(114)} سورة ({formatBytesArabic(summary.totalBytes)})
                        </p>
                        <p>
                          الآيات المتوفرة: {toArabicDigits(summary.availableAyahsCount)} من{' '}
                          {toArabicDigits(summary.expectedAyahsInDownloaded)}
                          {summary.missingAyahsCount > 0
                            ? ` · غير متوفرة: ${toArabicDigits(summary.missingAyahsCount)} آية`
                            : ' · مكتمل'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAll(item.slug)}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg border border-[var(--border-hairline)] text-[var(--status-err)] hover:bg-[var(--bg-subtle)] font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف ما حُمّل</span>
                      </button>
                    </div>
                  )}

                  {/* Post-download verification report */}
                  {report && (
                    <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300/60 dark:border-emerald-800/60 p-2.5 flex items-start gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          تقرير التحقق ({report.scopeLabel}):{' '}
                          {report.missingAyahsCount === 0
                            ? 'تحميل مكتمل'
                            : `تم التحميل مع ${toArabicDigits(report.missingAyahsCount)} آية غير متوفرة في المصدر`}
                        </p>
                        <p>
                          المتوفر: {toArabicDigits(report.availableAyahs)} من{' '}
                          {toArabicDigits(report.expectedAyahs)} آية · الحجم الفعلي:{' '}
                          {formatBytesArabic(report.totalBytes)}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Single-surah selector + download buttons */}
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <div className="flex items-center gap-2 flex-1">
                      <select
                        aria-label={`اختر سورة لتحميل ${item.shortLabel}`}
                        value={selectedSurah}
                        onChange={(e) =>
                          setSelectedSurahBySlug((prev) => ({
                            ...prev,
                            [item.slug]: Number(e.target.value) || 1,
                          }))
                        }
                        className="flex-1 min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs"
                      >
                        {surahs.map((s) => (
                          <option key={s.number} value={s.number}>
                            {toArabicDigits(s.number)}. {s.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setPendingConfirm({
                            item,
                            mode: 'surah',
                            surahNumber: selectedSurah,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[#1C5A3C] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold hover:bg-[var(--bg-accent-soft)] disabled:opacity-50 shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>سورة (~{formatBytesArabic(surahEstimate)})</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setPendingConfirm({
                          item,
                          mode: 'full',
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-lg bg-[#1C5A3C] text-white font-semibold hover:bg-[#15452E] disabled:opacity-50 shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>القرآن كاملًا</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

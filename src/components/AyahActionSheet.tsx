import { useEffect, useMemo, useState } from 'react';
import {
  BookOpenText,
  Check,
  Copy,
  GitBranch,
  Layers,
  Loader2,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AIExplanationResult,
  LearnerAudience,
  MadinahPageData,
} from '../types/quran';
import {
  getCachedMutashabihatPage,
  getMutashabihatColor,
  loadMutashabihatPage,
  type MutashabihatPageData,
} from '../lib/mutashabihat';
import { toArabicDigits } from '../lib/tajweed';
import {
  AI_GENERATED_LABEL,
  buildExplainClientKey,
  EXPLAIN_PROMPT_VERSION,
  getCachedEntry,
  getCachedEntrySync,
  sanitizeFriendlyError,
  setCachedEntry,
} from '../lib/aiCache';

import {
  loadTafsirAyah,
  TAFSIR_MISSING_TEXT,
  type TafsirAyahPayload,
  type TafsirSlug,
} from '../lib/tafsirStore';
import { sanitizeTafsirHtml } from '../lib/sanitizeTafsir';
import { copyVerifiedAyah, shareVerifiedAyah } from '../lib/localQuran';

export type AyahSheetTab = 'tafsir' | 'tabari' | 'qurtubi' | 'link' | 'mutashabihat';
type LinkScope = 'ayah' | 'passage' | 'page' | 'surah';
type BasicTafsirSlug = 'ar-tafsir-muyassar' | 'ar-tafseer-al-saddi';

interface AyahActionSheetProps {
  open: boolean;
  tab: AyahSheetTab;
  onChangeTab: (tab: AyahSheetTab) => void;
  onClose: () => void;
  surahNumber: number;
  surahName: string;
  surahTotalAyahs: number;
  ayahNumber: number;
  ayahText: string;
  pageNumber: number;
  audience: LearnerAudience;
  darkMode: boolean;
  onJumpToPage: (pageNumber: number, highlightAyah?: { surahNumber: number; numberInSurah: number }) => void;
  onOpenMutashabihatEdition: () => void;
}

const pageTafsirCache = new Map<number, MadinahPageData>();

const LINK_SCOPES: { id: LinkScope; label: string }[] = [
  { id: 'ayah', label: 'الآية' },
  { id: 'passage', label: 'مقطع' },
  { id: 'page', label: 'الصفحة' },
  { id: 'surah', label: 'السورة كاملة' },
];

export function AyahActionSheet({
  open,
  tab,
  onChangeTab,
  onClose,
  surahNumber,
  surahName,
  surahTotalAyahs,
  ayahNumber,
  ayahText,
  pageNumber,
  audience,
  darkMode,
  onJumpToPage,
  onOpenMutashabihatEdition,
}: AyahActionSheetProps) {
  const [pageInfo, setPageInfo] = useState<MadinahPageData | null>(
    () => pageTafsirCache.get(pageNumber) ?? null
  );
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirError, setTafsirError] = useState('');

  const [aiResult, setAiResult] = useState<AIExplanationResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const [linkScope, setLinkScope] = useState<LinkScope>('ayah');
  const [passageStart, setPassageStart] = useState<number>(ayahNumber);
  const [passageEnd, setPassageEnd] = useState<number>(
    Math.min(Math.max(1, surahTotalAyahs), ayahNumber + 4)
  );
  const [linkResult, setLinkResult] = useState<AIExplanationResult | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState('');

  const [mutData, setMutData] = useState<MutashabihatPageData | null>(() =>
    getCachedMutashabihatPage(pageNumber)
  );
  const [mutLoading, setMutLoading] = useState(false);
  const [mutError, setMutError] = useState('');

  const [basicTafsirSlug, setBasicTafsirSlug] = useState<BasicTafsirSlug>('ar-tafsir-muyassar');
  const [tafsirDataBySlug, setTafsirDataBySlug] = useState<Partial<Record<TafsirSlug, TafsirAyahPayload>>>({});
  const [authenticLoading, setAuthenticLoading] = useState(false);
  const [authenticError, setAuthenticError] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const [copiedNow, setCopiedNow] = useState(false);

  const maxAyahs = Math.max(1, surahTotalAyahs);

  // Sync passage bounds when active ayah changes
  useEffect(() => {
    const start = Math.max(1, Math.min(maxAyahs, ayahNumber));
    setPassageStart(start);
    setPassageEnd(Math.min(maxAyahs, start + 4));
  }, [surahNumber, ayahNumber, maxAyahs]);

  // Load authoritative Tafsir Muyassar for this page (IndexedDB-backed)
  useEffect(() => {
    if (!open || tab !== 'tafsir') return;
    const pageCacheKey = `page_tafsir:v1:${pageNumber}`;
    const memCached = pageTafsirCache.get(pageNumber);
    if (memCached) {
      setPageInfo(memCached);
      setTafsirError('');
      return;
    }
    let cancelled = false;
    setTafsirLoading(true);
    setTafsirError('');

    void getCachedEntry<MadinahPageData>(pageCacheKey, 'v1').then((idbCached) => {
      if (cancelled) return;
      if (idbCached) {
        pageTafsirCache.set(pageNumber, idbCached);
        setPageInfo(idbCached);
        setTafsirLoading(false);
        return;
      }
      fetch(`/api/quran/page/${pageNumber}`)
        .then((r) => r.json())
        .then((json: { page?: MadinahPageData; error?: string }) => {
          if (cancelled) return;
          if (!json?.page) throw new Error(json?.error || 'تعذر تحميل التفسير.');
          pageTafsirCache.set(pageNumber, json.page);
          void setCachedEntry(pageCacheKey, json.page, { source: 'generated', promptVersion: 'v1' });
          setPageInfo(json.page);
        })
        .catch((err) => {
          if (cancelled) return;
          setTafsirError(err instanceof Error ? err.message : 'تعذر تحميل التفسير.');
        })
        .finally(() => {
          if (!cancelled) setTafsirLoading(false);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [open, tab, pageNumber]);

  // Determine active authentic tafsir slug for the open tab
  const activeAuthenticSlug: TafsirSlug | null =
    tab === 'tabari'
      ? 'ar-tafsir-al-tabari'
      : tab === 'qurtubi'
        ? 'ar-tafseer-al-qurtubi'
        : tab === 'tafsir'
          ? basicTafsirSlug
          : null;

  // Load authentic tafsir (IndexedDB offline store FIRST, then cached server proxy)
  useEffect(() => {
    if (!open || !activeAuthenticSlug) return;
    let cancelled = false;
    setAuthenticLoading(true);
    setAuthenticError('');

    void loadTafsirAyah(activeAuthenticSlug, surahNumber, ayahNumber)
      .then((payload) => {
        if (cancelled) return;
        setTafsirDataBySlug((prev) => ({
          ...prev,
          [activeAuthenticSlug]: payload,
        }));
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthenticError(
          err instanceof Error ? err.message : 'تعذر جلب التفسير من هذا المصدر حالياً.'
        );
      })
      .finally(() => {
        if (!cancelled) setAuthenticLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeAuthenticSlug, surahNumber, ayahNumber]);

  // Load cached AI explanation from IndexedDB if present for this ayah
  const tafsirAiKey = buildExplainClientKey({
    mode: 'modern',
    scope: 'ayah',
    surahNumber,
    startAyah: ayahNumber,
    endAyah: ayahNumber,
    audience,
  });
  useEffect(() => {
    let cancelled = false;
    setAiError('');
    const sync = getCachedEntrySync<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
    if (sync) {
      setAiResult(sync);
      return;
    }
    setAiResult(null);
    void getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) setAiResult(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [tafsirAiKey]);

  const effectiveStart = Math.max(1, Math.min(maxAyahs, passageStart));
  const effectiveEnd = Math.max(effectiveStart, Math.min(maxAyahs, passageEnd));

  const linkCacheKey = buildExplainClientKey({
    mode: 'mindmap',
    scope: linkScope,
    surahNumber,
    startAyah: linkScope === 'surah' ? 1 : linkScope === 'passage' ? effectiveStart : ayahNumber,
    endAyah:
      linkScope === 'surah'
        ? maxAyahs
        : linkScope === 'passage'
          ? effectiveEnd
          : ayahNumber,
    pageNumber: linkScope === 'page' ? pageNumber : undefined,
    audience,
  });

  useEffect(() => {
    let cancelled = false;
    setLinkError('');
    const sync = getCachedEntrySync<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
    if (sync) {
      setLinkResult(sync);
      return;
    }
    setLinkResult(null);
    void getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) setLinkResult(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [linkCacheKey]);

  // Load authoritative Mutashabihat for this page
  useEffect(() => {
    if (!open || tab !== 'mutashabihat') return;
    const cached = getCachedMutashabihatPage(pageNumber);
    if (cached) {
      setMutData(cached);
      setMutError('');
      setMutLoading(false);
      return;
    }
    let cancelled = false;
    setMutLoading(true);
    setMutError('');
    void loadMutashabihatPage(pageNumber)
      .then((res) => {
        if (cancelled) return;
        setMutData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setMutError(err instanceof Error ? err.message : 'تعذر تحميل المتشابهات.');
      })
      .finally(() => {
        if (!cancelled) setMutLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, pageNumber]);

  const matchedAyahTafsir = useMemo(() => {
    const found = pageInfo?.ayahs.find(
      (a) => a.surahNumber === surahNumber && a.numberInSurah === ayahNumber
    );
    return found?.tafsir || '';
  }, [pageInfo, surahNumber, ayahNumber]);

  const resolvedAyahText = useMemo(() => {
    if (ayahText?.trim()) return ayahText.trim();
    const found = pageInfo?.ayahs.find(
      (a) => a.surahNumber === surahNumber && a.numberInSurah === ayahNumber
    );
    return found?.text || '';
  }, [ayahText, pageInfo, surahNumber, ayahNumber]);

  const ayahMutMatches = useMemo(() => {
    if (!mutData) return [];
    const key = `${surahNumber}:${ayahNumber}`;
    return mutData.matches.filter((m) => m.verseKey === key);
  }, [mutData, surahNumber, ayahNumber]);

  async function requestDeepTafsir() {
    if (!resolvedAyahText && !surahNumber) return;
    setAiLoading(true);
    setAiError('');
    try {
      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName,
          surahNumber,
          ayahNumber,
          ayahText: resolvedAyahText || `${surahName} آية ${ayahNumber}`,
          audience,
          mode: 'modern',
        }),
      });
      const data = (await resp.json()) as {
        explanation?: AIExplanationResult;
        source?: 'cache' | 'generated';
        error?: string;
      };
      if (!resp.ok || !data?.explanation) {
        const fallbackCached = await getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
        if (fallbackCached) {
          setAiResult(fallbackCached);
          return;
        }
        setAiError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(tafsirAiKey, data.explanation, {
        source: data.source || 'generated',
        promptVersion: EXPLAIN_PROMPT_VERSION,
      });
      setAiResult(data.explanation);
    } catch {
      const fallbackCached = await getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
      if (fallbackCached) {
        setAiResult(fallbackCached);
      } else {
        setAiError(sanitizeFriendlyError(0));
      }
    } finally {
      setAiLoading(false);
    }
  }

  async function requestLinkMap() {
    setLinkLoading(true);
    setLinkError('');
    try {
      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName,
          surahNumber,
          ayahNumber,
          audience,
          mode: 'mindmap',
          scope: linkScope,
          pageNumber: linkScope === 'page' ? pageNumber : undefined,
          startAyah: linkScope === 'passage' ? effectiveStart : undefined,
          endAyah: linkScope === 'passage' ? effectiveEnd : undefined,
        }),
      });
      const data = (await resp.json()) as {
        explanation?: AIExplanationResult;
        source?: 'cache' | 'generated';
        error?: string;
      };
      if (!resp.ok || !data?.explanation) {
        const fallbackCached = await getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
        if (fallbackCached) {
          setLinkResult(fallbackCached);
          return;
        }
        setLinkError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(linkCacheKey, data.explanation, {
        source: data.source || 'generated',
        promptVersion: EXPLAIN_PROMPT_VERSION,
      });
      setLinkResult(data.explanation);
    } catch {
      const fallbackCached = await getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
      if (fallbackCached) {
        setLinkResult(fallbackCached);
      } else {
        setLinkError(sanitizeFriendlyError(0));
      }
    } finally {
      setLinkLoading(false);
    }
  }

  if (!open) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[75] flex items-end justify-center bg-black/40 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-t-3xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border-t border-x border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 pt-3.5 pb-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--ink-primary)] truncate">
              {surahName} · الآية {toArabicDigits(ayahNumber)}
            </h2>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {copyFeedback || `صفحة ${toArabicDigits(pageNumber)}`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                void copyVerifiedAyah(surahNumber, ayahNumber)
                  .then(() => {
                    setCopiedNow(true);
                    setCopyFeedback('تم نسخ الآية');
                    setTimeout(() => {
                      setCopiedNow(false);
                      setCopyFeedback('');
                    }, 2200);
                  })
                  .catch(() => {
                    setCopyFeedback('تعذر النسخ حالياً');
                    setTimeout(() => setCopyFeedback(''), 2200);
                  });
              }}
              aria-label="نسخ الآية"
              title="نسخ الآية"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              {copiedNow ? (
                <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                void shareVerifiedAyah(surahNumber, ayahNumber)
                  .then((outcome) => {
                    if (outcome === 'copied') {
                      setCopyFeedback('تم نسخ الآية للمشاركة');
                      setTimeout(() => setCopyFeedback(''), 2200);
                    } else if (outcome === 'shared-card' || outcome === 'shared-text') {
                      setCopyFeedback('تمت المشاركة بنجاح');
                      setTimeout(() => setCopyFeedback(''), 2200);
                    }
                  })
                  .catch(() => {
                    setCopyFeedback('تعذرت المشاركة حالياً');
                    setTimeout(() => setCopyFeedback(''), 2200);
                  });
              }}
              aria-label="مشاركة الآية"
              title="مشاركة الآية"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs: التفسير المعتمد (افتراضي) / الطبري / القرطبي / ربط / متشابه */}
        <div className="px-4 sm:px-5 py-2 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] overflow-x-auto">
            {(
              [
                { id: 'tafsir', label: 'التفسير المعتمد', icon: BookOpenText },
                { id: 'tabari', label: 'الطبري', icon: BookOpenText },
                { id: 'qurtubi', label: 'القرطبي', icon: BookOpenText },
                { id: 'link', label: 'ربط', icon: GitBranch },
                { id: 'mutashabihat', label: 'متشابه', icon: Layers },
              ] as { id: AyahSheetTab; label: string; icon: typeof BookOpenText }[]
            ).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTab(t.id)}
                  className={`flex-1 shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1 min-h-[36px] px-2.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 text-sm">
          {resolvedAyahText && (
            <p className="font-quran text-xl leading-[2] text-center p-3 rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] text-[var(--ink-primary)]">
              {resolvedAyahText}
            </p>
          )}

          {/* TAB 1: AUTHENTIC DEFAULT TAFSIR (الميسّر / السعدي) */}
          {tab === 'tafsir' && (() => {
            const activePayload = tafsirDataBySlug[basicTafsirSlug];
            const isMatchingAyah =
              activePayload &&
              activePayload.surah === surahNumber &&
              activePayload.ayah === ayahNumber;
            const rawText = isMatchingAyah
              ? activePayload.text
              : basicTafsirSlug === 'ar-tafsir-muyassar'
                ? matchedAyahTafsir
                : '';
            const isLoading = authenticLoading && !isMatchingAyah && !rawText;
            const hasText = Boolean(rawText && rawText.trim());

            return (
            <div className="space-y-3.5">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { slug: 'ar-tafsir-muyassar', label: 'التفسير الميسّر' },
                    { slug: 'ar-tafseer-al-saddi', label: 'تفسير السعدي' },
                  ] as { slug: BasicTafsirSlug; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.slug}
                    type="button"
                    onClick={() => setBasicTafsirSlug(opt.slug)}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                      basicTafsirSlug === opt.slug
                        ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="rounded-xl bg-[var(--bg-subtle)]/60 p-3.5 border border-[var(--border-hairline)] space-y-2">
                <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                  {isMatchingAyah && activePayload.bookName
                    ? activePayload.bookName
                    : basicTafsirSlug === 'ar-tafsir-muyassar'
                      ? 'التفسير الميسّر'
                      : 'تفسير السعدي'}
                </p>
                {isLoading || (basicTafsirSlug === 'ar-tafsir-muyassar' && tafsirLoading && !hasText) ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ جلب التفسير...</span>
                  </div>
                ) : !hasText && (authenticError || (basicTafsirSlug === 'ar-tafsir-muyassar' && tafsirError)) ? (
                  <p className="text-xs text-[var(--status-err)]">
                    {authenticError || tafsirError}
                  </p>
                ) : !hasText ? (
                  <p className="text-xs text-[var(--ink-muted)]">{TAFSIR_MISSING_TEXT}</p>
                ) : (
                  <div
                    className="text-xs sm:text-sm leading-relaxed text-[var(--ink-secondary)] space-y-2 [&_p]:mb-2 [&_p:last-child]:mb-0"
                    dangerouslySetInnerHTML={{ __html: sanitizeTafsirHtml(rawText) }}
                  />
                )}
                <div className="pt-2 border-t border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)] flex flex-wrap items-center justify-between gap-1.5">
                  <span>
                    {isMatchingAyah && activePayload.bookName
                      ? `${activePayload.bookName} — ${activePayload.author}`
                      : basicTafsirSlug === 'ar-tafsir-muyassar'
                        ? 'التفسير الميسّر — مجمع الملك فهد لطباعة المصحف الشريف'
                        : 'تيسير الكريم الرحمن — الشيخ عبد الرحمن بن ناصر السعدي'}
                  </span>
                  <span>
                    المصدر:{' '}
                    <span dir="ltr">
                      {isMatchingAyah && activePayload.source
                        ? activePayload.source
                        : 'AlQuran Cloud / Quran.com API v4'}
                    </span>
                    {isMatchingAyah && activePayload.fromOfflineStore ? ' · متاح بدون اتصال' : ''}
                  </span>
                </div>
              </div>

              {aiResult && (
                <div className="space-y-3 rounded-xl bg-[var(--bg-accent-soft)]/50 p-3.5 border border-[#1C5A3C]/20 text-xs sm:text-sm">
                  <p className="text-[11px] font-medium text-[var(--ink-muted)] border-b border-[var(--border-hairline)] pb-1.5">
                    {AI_GENERATED_LABEL}
                  </p>
                  <div>
                    <p className="text-xs font-bold text-[var(--ink-primary)] mb-1">
                      المعنى والتدبر العملي
                    </p>
                    <p className="text-[var(--ink-secondary)] leading-relaxed">
                      {aiResult.simpleMeaning}
                    </p>
                  </div>
                  {aiResult.modernApplication && (
                    <div className="pt-2 border-t border-[var(--border-hairline)]">
                      <p className="text-xs font-bold text-[var(--ink-primary)] mb-1">
                        التطبيق في حياتك اليوم
                      </p>
                      <p className="text-[var(--ink-secondary)] leading-relaxed">
                        {aiResult.modernApplication}
                      </p>
                    </div>
                  )}
                  {aiResult.memoryAnchor && (
                    <p className="text-xs text-[#9C762F] dark:text-[#E8C57B] font-medium">
                      مرساة الذاكرة: {aiResult.memoryAnchor}
                    </p>
                  )}
                </div>
              )}

              {aiError && !aiResult && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{aiError}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={requestDeepTafsir}
                      disabled={aiLoading}
                      className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                    >
                      إعادة المحاولة
                    </button>
                    {matchedAyahTafsir && (
                      <span className="text-xs text-[var(--ink-muted)]">· التفسير المعتمد معروض أعلاه</span>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={requestDeepTafsir}
                disabled={aiLoading}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl border border-[var(--accent-emerald)] text-[var(--accent-emerald)] text-xs font-semibold hover:bg-[var(--bg-accent-soft)] disabled:opacity-60"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ إعداد التوضيح...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{aiResult ? 'تحديث الشرح التدبري' : 'توضيح عميق وتطبيق معاصر'}</span>
                  </>
                )}
              </button>
            </div>
            );
          })()}

          {/* INDEPENDENT TABS: TABARI & QURTUBI */}
          {(tab === 'tabari' || tab === 'qurtubi') && (() => {
            const slug: TafsirSlug =
              tab === 'tabari' ? 'ar-tafsir-al-tabari' : 'ar-tafseer-al-qurtubi';
            const fallbackTitle =
              tab === 'tabari'
                ? 'جامع البيان عن تأويل آي القرآن (تفسير الطبري)'
                : 'الجامع لأحكام القرآن (تفسير القرطبي)';
            const fallbackAuthor =
              tab === 'tabari'
                ? 'الإمام أبو جعفر محمد بن جرير الطبري'
                : 'الإمام أبو عبد الله محمد بن أحمد القرطبي';
            const payload = tafsirDataBySlug[slug];
            const isMatchingAyah =
              payload && payload.surah === surahNumber && payload.ayah === ayahNumber;
            const hasText = Boolean(isMatchingAyah && payload.available && payload.text.trim());

            return (
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 p-4 border border-[var(--border-hairline)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                    {isMatchingAyah && payload.bookName ? payload.bookName : fallbackTitle}
                  </p>
                  {isMatchingAyah && payload.fromOfflineStore && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]">
                      متاح بدون اتصال
                    </span>
                  )}
                </div>

                {authenticLoading && !isMatchingAyah ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-4">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ جلب نص التفسير المعتمد...</span>
                  </div>
                ) : authenticError && !isMatchingAyah ? (
                  <p className="text-xs text-[var(--status-err)] py-2">{authenticError}</p>
                ) : !hasText ? (
                  <p className="text-xs text-[var(--ink-muted)] py-2">{TAFSIR_MISSING_TEXT}</p>
                ) : (
                  <div
                    className="text-xs sm:text-sm leading-[1.95] text-[var(--ink-secondary)] space-y-2.5 [&_p]:mb-2.5 [&_p:last-child]:mb-0 [&_.arabic]:font-quran [&_.arabic]:text-base [&_.arabic]:text-[var(--ink-primary)]"
                    dangerouslySetInnerHTML={{ __html: sanitizeTafsirHtml(payload!.text) }}
                  />
                )}

                <footer className="pt-2.5 border-t border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)] space-y-0.5">
                  <p>
                    <span className="font-semibold text-[var(--ink-secondary)]">الكتاب:</span>{' '}
                    {isMatchingAyah && payload.bookName ? payload.bookName : fallbackTitle}
                  </p>
                  <p>
                    <span className="font-semibold text-[var(--ink-secondary)]">المؤلف:</span>{' '}
                    {isMatchingAyah && payload.author ? payload.author : fallbackAuthor}
                  </p>
                  <p>
                    <span className="font-semibold text-[var(--ink-secondary)]">المصدر:</span>{' '}
                    <span dir="ltr">
                      {isMatchingAyah && payload.source ? payload.source : 'Quran.com API v4'}
                    </span>
                  </p>
                </footer>
              </div>
            );
          })()}

          {/* TAB 2: LINKING MAP (ربط) */}
          {tab === 'link' && (
            <div className="space-y-3.5 text-xs">
              <div className="space-y-2.5 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <p className="font-semibold text-[var(--ink-primary)]">اختر نطاق الربط:</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {LINK_SCOPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setLinkScope(s.id)}
                      className={`min-h-[34px] rounded-lg border text-[11px] font-semibold transition-colors ${
                        linkScope === s.id
                          ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {linkScope === 'passage' && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      <span>من آية</span>
                      <input
                        type="number"
                        min={1}
                        max={maxAyahs}
                        value={effectiveStart}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(maxAyahs, Number(e.target.value) || 1));
                          setPassageStart(v);
                          if (v > passageEnd) setPassageEnd(v);
                        }}
                        className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      <span>إلى آية</span>
                      <input
                        type="number"
                        min={effectiveStart}
                        max={maxAyahs}
                        value={effectiveEnd}
                        onChange={(e) => {
                          const v = Math.max(
                            effectiveStart,
                            Math.min(maxAyahs, Number(e.target.value) || effectiveStart)
                          );
                          setPassageEnd(v);
                        }}
                        className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center"
                      />
                    </label>
                  </div>
                )}
              </div>

              {linkResult && (
                <p className="text-[11px] font-medium text-[var(--ink-muted)] px-1">
                  {AI_GENERATED_LABEL}
                </p>
              )}

              {linkResult?.memoryAnchor && (
                <div className="rounded-xl bg-[var(--bg-accent-soft)] p-3.5 text-[var(--ink-primary)] leading-relaxed">
                  <span className="font-bold block mb-1">الخيط الرابط:</span>
                  {linkResult.memoryAnchor}
                </div>
              )}

              {linkResult?.linkMapSteps && linkResult.linkMapSteps.length > 0 && (
                <ol className="relative space-y-2.5 pr-4 border-r-2 border-[var(--accent-emerald)]/35">
                  {linkResult.linkMapSteps.map((step, idx) => (
                    <li
                      key={`${step.label}-${idx}`}
                      className="relative rounded-xl bg-[var(--bg-subtle)] p-3 space-y-1.5 border border-[var(--border-hairline)]"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -right-[23px] top-3.5 w-3 h-3 rounded-full bg-[var(--accent-emerald)] ring-4 ring-[var(--bg-surface)]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink-primary)]">{step.label}</span>
                        {step.range && (
                          <span className="text-[11px] font-medium text-[var(--accent-emerald)] bg-[var(--bg-accent-soft)] px-2 py-0.5 rounded-md">
                            {step.range}
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--ink-secondary)] leading-relaxed">{step.theme}</p>
                      {step.anchorWords && (
                        <p className="text-[11px] text-[var(--ink-primary)]">
                          <span className="text-[var(--accent-brass)] font-semibold">المفتاح: </span>
                          <span className="font-quran text-base">{step.anchorWords}</span>
                        </p>
                      )}
                      {step.connection && (
                        <p className="text-[11px] text-[var(--ink-muted)] pt-1 border-t border-[var(--border-hairline)]">
                          <span className="font-semibold text-[var(--ink-secondary)]">الرابط بما يليه: </span>
                          {step.connection}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {linkError && !linkResult && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{linkError}</p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={requestLinkMap}
                      disabled={linkLoading}
                      className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                    >
                      إعادة المحاولة
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTab('tafsir')}
                      className="text-xs font-semibold text-[var(--ink-secondary)] underline underline-offset-2"
                    >
                      عرض التفسير المعتمد
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={requestLinkMap}
                disabled={linkLoading}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs font-semibold hover:bg-[#15452E] disabled:opacity-60"
              >
                {linkLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ بناء خريطة الربط...</span>
                  </>
                ) : (
                  <>
                    <GitBranch className="w-4 h-4" />
                    <span>
                      {linkResult
                        ? 'تحديث خريطة الربط'
                        : linkScope === 'surah'
                          ? 'بناء خريطة ربط السورة كاملة'
                          : linkScope === 'page'
                            ? 'بناء خريطة ربط الصفحة'
                            : linkScope === 'passage'
                              ? 'بناء خريطة ربط المقطع'
                              : 'بناء خريطة ربط هذه الآية'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 3: MUTASHABIHAT (متشابه) */}
          {tab === 'mutashabihat' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[var(--ink-primary)]">
                  المتشابهات اللفظية في هذه الآية ({toArabicDigits(ayahMutMatches.length)})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onOpenMutashabihatEdition();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-[11px] font-semibold hover:opacity-90"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>تفعيل مصحف المتشابهات</span>
                </button>
              </div>

              {mutLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-[var(--ink-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ البحث في متشابهات القرآن الكريم...</span>
                </div>
              ) : mutError ? (
                <p className="text-[var(--status-err)]">{mutError}</p>
              ) : ayahMutMatches.length === 0 ? (
                <div className="rounded-xl bg-[var(--bg-subtle)] p-4 text-center text-[var(--ink-muted)]">
                  لا توجد عبارات متكررة (٣ كلمات فأكثر) في هذه الآية في موضع آخر من القرآن الكريم.
                </div>
              ) : (
                <div className="space-y-3">
                  {ayahMutMatches.map((m) => {
                    const c = getMutashabihatColor(m.colorIndex);
                    return (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[var(--border-hairline)] overflow-hidden"
                      >
                        <div
                          className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)]"
                          style={{ backgroundColor: darkMode ? c.darkBg : c.lightBg }}
                        >
                          <span
                            className="font-quran text-lg"
                            style={{ color: darkMode ? c.darkText : c.lightText }}
                          >
                            «{m.phraseText}»
                          </span>
                          <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                            {toArabicDigits(m.totalOccurrences)} مواضع
                          </span>
                        </div>
                        <ul className="divide-y divide-[var(--border-hairline)] px-2.5 py-1">
                          {m.occurrences.map((occ, idx) => (
                            <li key={`${occ.surahNumber}:${occ.ayahNumber}-${idx}`} className="py-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onJumpToPage(occ.page, {
                                    surahNumber: occ.surahNumber,
                                    numberInSurah: occ.ayahNumber,
                                  });
                                }}
                                className="w-full text-right rounded-lg px-2 py-1.5 hover:bg-[var(--bg-subtle)] transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-[var(--ink-primary)]">
                                    {occ.surahName} · آية {toArabicDigits(occ.ayahNumber)}
                                  </span>
                                  <span className="text-[11px] text-[var(--accent-emerald)] bg-[var(--bg-accent-soft)] px-2 py-0.5 rounded-md">
                                    صفحة {toArabicDigits(occ.page)}
                                  </span>
                                </div>
                                <p className="font-quran text-base text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                                  {occ.snippet}
                                </p>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

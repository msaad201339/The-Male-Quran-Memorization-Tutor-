import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Download,
  History,
  Info,
  ListOrdered,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { BookmarkRecord, SurahSummary } from '../types/quran';
import type { CachedSearchResult, PageBookmark, SearchMatch, SurahInfoDetail } from '../types/mushafReader';
import {
  JUZ_INDEX,
  MUSHAF_GUIDE_SECTIONS,
  SAJDA_POSITIONS,
  STATIC_SURAH_REASONS,
  SURAH_REVELATION_ORDER,
  SURAH_START_PAGES,
} from '../data/mushafMetadata';
import { normalizeArabic } from '../lib/arabic';
import { toArabicDigits } from '../lib/tajweed';
import {
  AI_GENERATED_LABEL,
  buildSurahInfoClientKey,
  getCachedEntry,
  sanitizeFriendlyError,
  setCachedEntry,
  SURAH_INFO_PROMPT_VERSION,
} from '../lib/aiCache';
import { getAllRukusFromJson, type RukuEntry } from '../lib/localQuran';
import {
  getLocalSurahInfoSync,
  getOriginBadgeText,
  loadKhareetatAlrabt,
  type LocalSurahInfoBundle,
} from '../lib/khareetatAlrabt';
import { RabtaExportModal } from './RabtaExportModal';

export type IndexDrawerTab = 'surahs' | 'juz' | 'ruku' | 'pages' | 'search' | 'info';

interface MushafIndexDrawerProps {
  open: boolean;
  initialTab?: IndexDrawerTab;
  onClose: () => void;
  allSurahs: SurahSummary[];
  currentPage: number;
  currentSurahNumber: number;
  currentSurahName: string;
  pageBookmarks: PageBookmark[];
  ayahBookmarks: BookmarkRecord[];
  onJumpToPage: (pageNumber: number, highlightAyah?: { surahNumber: number; numberInSurah: number }) => void;
  onDeletePageBookmark: (pageNumber: number) => void;
  onDeleteAyahBookmark: (id: string) => void;
}

const SEARCH_STORAGE_KEY = 'rattil_quran_search_cache_v1';

export function MushafIndexDrawer({
  open,
  initialTab = 'surahs',
  onClose,
  allSurahs,
  currentPage,
  currentSurahNumber,
  currentSurahName,
  pageBookmarks,
  ayahBookmarks,
  onJumpToPage,
  onDeletePageBookmark,
  onDeleteAyahBookmark,
}: MushafIndexDrawerProps) {
  const [tab, setTab] = useState<IndexDrawerTab>(initialTab);
  const [surahFilter, setSurahFilter] = useState('');
  const [pageJumpVal, setPageJumpVal] = useState(String(currentPage));

  // Search State (persisted in localStorage)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [lastResult, setLastResult] = useState<CachedSearchResult | null>(() => {
    try {
      const saved = localStorage.getItem(SEARCH_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as CachedSearchResult;
    } catch {
      // ignore
    }
    return null;
  });

  // Surah Info & Scholarly Guide State
  const [infoCache, setInfoCache] = useState<Record<number, SurahInfoDetail>>({});
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoError, setInfoError] = useState('');
  const [guideOpenId, setGuideOpenId] = useState<'isnad' | 'dabt' | 'tanbihat'>('isnad');
  const [rukus, setRukus] = useState<RukuEntry[]>([]);
  const [rukuFilter, setRukuFilter] = useState('');
  const [rukuLoading, setRukuLoading] = useState(false);
  const [localInfoReady, setLocalInfoReady] = useState(false);
  const [rabtaExportOpen, setRabtaExportOpen] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || localInfoReady) return;
    let cancelled = false;
    void loadKhareetatAlrabt().then((ds) => {
      if (!cancelled && ds) setLocalInfoReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, localInfoReady]);

  useEffect(() => {
    if (!open || rukus.length > 0) return;
    let cancelled = false;
    setRukuLoading(true);
    void getAllRukusFromJson()
      .then((list) => {
        if (!cancelled) setRukus(list);
      })
      .catch(() => {
        // non-fatal
      })
      .finally(() => {
        if (!cancelled) setRukuLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, rukus.length]);

  useEffect(() => {
    setPageJumpVal(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!open || infoCache[currentSurahNumber]) return;
    let cancelled = false;
    const key = buildSurahInfoClientKey(currentSurahNumber);
    void getCachedEntry<SurahInfoDetail>(key, SURAH_INFO_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) {
        setInfoCache((prev) => ({ ...prev, [currentSurahNumber]: cached }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, currentSurahNumber, infoCache]);

  const currentSurahMeta = useMemo(
    () => allSurahs.find((s) => s.number === currentSurahNumber),
    [allSurahs, currentSurahNumber]
  );

  const filteredSurahs = useMemo(() => {
    const q = normalizeArabic(surahFilter);
    if (!q) return allSurahs;
    return allSurahs.filter(
      (s) =>
        normalizeArabic(s.name).includes(q) ||
        String(s.number).includes(q) ||
        s.englishName.toLowerCase().includes(q.toLowerCase())
    );
  }, [allSurahs, surahFilter]);

  async function runQuranSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (normalizeArabic(q).length < 2) {
      setSearchError('يرجى إدخال حرفين على الأقل للبحث.');
      return;
    }
    setSearchLoading(true);
    setSearchError('');
    try {
      const resp = await fetch(`/api/quran/search?q=${encodeURIComponent(q)}`);
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'تعذر تنفيذ البحث.');
      const payload: CachedSearchResult = {
        query: q,
        totalCount: Number(data?.totalCount || 0),
        matches: (data?.matches || []) as SearchMatch[],
        searchedAt: new Date().toISOString(),
      };
      setLastResult(payload);
      try {
        localStorage.setItem(SEARCH_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'حدث خطأ أثناء البحث.');
    } finally {
      setSearchLoading(false);
    }
  }

  async function fetchSurahDetailInfo() {
    if (infoCache[currentSurahNumber]) return;
    const cacheKey = buildSurahInfoClientKey(currentSurahNumber);
    const idbCached = await getCachedEntry<SurahInfoDetail>(cacheKey, SURAH_INFO_PROMPT_VERSION);
    if (idbCached) {
      setInfoCache((prev) => ({ ...prev, [currentSurahNumber]: idbCached }));
      setInfoError('');
      return;
    }

    setInfoLoading(true);
    setInfoError('');
    try {
      const resp = await fetch(
        `/api/surah/info/${currentSurahNumber}?name=${encodeURIComponent(currentSurahName)}`
      );
      const data = await resp.json();
      if (!resp.ok || !data?.info) {
        setInfoError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(cacheKey, data.info as SurahInfoDetail, {
        source: data.source === 'cache' ? 'cache' : 'generated',
        promptVersion: SURAH_INFO_PROMPT_VERSION,
      });
      setInfoCache((prev) => ({ ...prev, [currentSurahNumber]: data.info as SurahInfoDetail }));
    } catch {
      setInfoError(sanitizeFriendlyError(0));
    } finally {
      setInfoLoading(false);
    }
  }

  const filteredRukus = useMemo(() => {
    const q = normalizeArabic(rukuFilter);
    if (!q) return rukus;
    return rukus.filter(
      (r) =>
        normalizeArabic(r.surahName).includes(q) ||
        String(r.ruku) === q ||
        `ركوع ${r.ruku}`.includes(q) ||
        `ج ${r.juz}` === q ||
        `الجزء ${r.juz}` === q
    );
  }, [rukus, rukuFilter]);

  const currentSurahRukuCount = useMemo(
    () => rukus.filter((r) => r.surah === currentSurahNumber).length,
    [rukus, currentSurahNumber]
  );

  const localSurahBundle: LocalSurahInfoBundle | null = useMemo(() => {
    if (!localInfoReady) return null;
    return getLocalSurahInfoSync(currentSurahNumber);
  }, [localInfoReady, currentSurahNumber]);

  if (!open) return null;

  const tabs: { id: IndexDrawerTab; label: string; icon: typeof BookOpen }[] = [
    { id: 'surahs', label: 'السور', icon: BookOpen },
    { id: 'juz', label: 'الأجزاء', icon: History },
    { id: 'ruku', label: 'الركوعات', icon: ListOrdered },
    { id: 'pages', label: 'الصفحات', icon: Bookmark },
    { id: 'search', label: 'البحث', icon: Search },
    { id: 'info', label: 'السورة والدليل', icon: Info },
  ];

  const loadedInfo = infoCache[currentSurahNumber];
  const displayedInfo = loadedInfo || localSurahBundle?.info || null;
  const showingLocalInfo = !loadedInfo && Boolean(localSurahBundle);
  const staticReason = STATIC_SURAH_REASONS[currentSurahNumber];
  const revOrder = SURAH_REVELATION_ORDER[currentSurahNumber];

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end bg-black/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
      dir="rtl"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        aria-label="فهارس المصحف والبحث والمعلومات"
        className="w-full max-w-lg h-full bg-[var(--bg-surface)] text-[var(--ink-primary)] border-r border-[var(--border-hairline)] flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)] shrink-0">
          <h2 className="text-base font-bold">الفهارس والبحث ودليل المصحف</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--bg-subtle)] hover:opacity-85"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-[var(--border-hairline)] overflow-x-auto shrink-0">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#1C5A3C] text-white'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 1. Surahs Index (114) */}
          {tab === 'surahs' && (
            <div className="space-y-3">
              <input
                type="text"
                value={surahFilter}
                onChange={(e) => setSurahFilter(e.target.value)}
                placeholder="ابحث باسم السورة أو رقمها..."
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[#1C5A3C]"
              />
              <ul className="divide-y divide-[var(--border-hairline)]">
                {filteredSurahs.map((s) => {
                  const startP = s.startPage || SURAH_START_PAGES[s.number] || 1;
                  const order = SURAH_REVELATION_ORDER[s.number];
                  return (
                    <li key={s.number}>
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToPage(startP, { surahNumber: s.number, numberInSurah: 1 });
                          onClose();
                        }}
                        className={`w-full flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg text-right transition-colors ${
                          s.number === currentSurahNumber
                            ? 'bg-[var(--bg-accent-soft)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] font-mono-num text-xs font-bold flex items-center justify-center shrink-0 text-[var(--accent-emerald)]">
                            {s.number}
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold text-sm truncate">{s.name}</p>
                            <p className="text-[11px] text-[var(--ink-muted)]">
                              {s.revelationType} · {toArabicDigits(s.numberOfAyahs)} آية
                              {order ? ` · ترتيب النزول ${toArabicDigits(order)}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-mono-num text-[var(--ink-secondary)] shrink-0">
                          ص {startP}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* 2. Juz Index (30) */}
          {tab === 'juz' && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {JUZ_INDEX.map((j) => (
                  <button
                    key={j.juz}
                    type="button"
                    onClick={() => {
                      onJumpToPage(j.startPage, { surahNumber: j.surahNumber, numberInSurah: j.ayahNumber });
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-accent-soft)] hover:border-[#1C5A3C]/40 transition-colors text-right"
                  >
                    <div>
                      <p className="text-xs font-bold">{j.name}</p>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {j.surahName} · آية {toArabicDigits(j.ayahNumber)}
                      </p>
                    </div>
                    <span className="text-xs font-mono-num font-semibold text-[var(--accent-emerald)]">
                      ص {j.startPage}
                    </span>
                  </button>
                ))}
              </div>

              <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">مواضع السجدات في المصحف (١٥)</p>
                <div className="flex flex-wrap gap-1.5">
                  {SAJDA_POSITIONS.map((sj) => (
                    <button
                      key={`${sj.surah}:${sj.ayah}`}
                      type="button"
                      onClick={() => {
                        onJumpToPage(sj.page, { surahNumber: sj.surah, numberInSurah: sj.ayah });
                        onClose();
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-brass-soft)] text-xs text-[var(--ink-primary)] hover:opacity-85"
                    >
                      ۩ س{toArabicDigits(sj.surah)}:{toArabicDigits(sj.ayah)} · ص {toArabicDigits(sj.page)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 2b. Ruku's Index (556 authentic Tanzil divisions) */}
          {tab === 'ruku' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <p className="font-bold text-[var(--ink-secondary)]">
                  فهرس الركوعات ({toArabicDigits(filteredRukus.length)} / {toArabicDigits(rukus.length || 556)})
                </p>
                <span className="text-[11px] text-[var(--ink-muted)]">حسب تقسيم Tanzil المعتمد</span>
              </div>
              <input
                type="text"
                value={rukuFilter}
                onChange={(e) => setRukuFilter(e.target.value)}
                placeholder="ابحث باسم السورة أو رقم الركوع (١ - ٥٥٦)..."
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[#1C5A3C]"
              />
              {rukuLoading && rukus.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--ink-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ تحميل قائمة الركوعات...</span>
                </div>
              ) : filteredRukus.length === 0 ? (
                <p className="text-xs text-center text-[var(--ink-muted)] py-6">
                  لا توجد نتائج مطابقة للبحث في الركوعات.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {filteredRukus.map((r) => {
                    const isCurrent = r.page === currentPage;
                    return (
                      <li key={r.ruku}>
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToPage(r.page, {
                              surahNumber: r.surah,
                              numberInSurah: r.startAyah,
                            });
                            onClose();
                          }}
                          className={`w-full flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg text-right transition-colors ${
                            isCurrent
                              ? 'bg-[var(--bg-accent-soft)]'
                              : 'hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="min-w-[38px] h-8 px-1.5 rounded-lg bg-[var(--bg-subtle)] font-mono-num text-xs font-bold flex items-center justify-center shrink-0 text-[var(--accent-emerald)]">
                              {r.ruku}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-xs sm:text-sm truncate">
                                الركوع {toArabicDigits(r.ruku)} · {r.surahName}
                              </p>
                              <p className="text-[11px] text-[var(--ink-muted)]">
                                آية {toArabicDigits(r.startAyah)}–{toArabicDigits(r.endAyah)} ({toArabicDigits(r.ayahCount)} آيات) · الجزء {toArabicDigits(r.juz)}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-mono-num font-semibold text-[var(--accent-emerald)] shrink-0">
                            ص {r.page}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* 3. Pages & Bookmarks */}
          {tab === 'pages' && (
            <div className="space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = Number(pageJumpVal);
                  if (Number.isInteger(p) && p >= 1 && p <= 604) {
                    onJumpToPage(p);
                    onClose();
                  }
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="number"
                  min={1}
                  max={604}
                  value={pageJumpVal}
                  onChange={(e) => setPageJumpVal(e.target.value)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-sm focus:outline-none focus:border-[#1C5A3C]"
                  placeholder="رقم الصفحة (1 - 604)"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs font-medium"
                >
                  انتقال
                </button>
              </form>

              <div className="space-y-2">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">
                  علامات الصفحات ({pageBookmarks.length})
                </p>
                {pageBookmarks.length === 0 ? (
                  <p className="text-xs text-[var(--ink-muted)]">لا توجد صفحات معلّمة بعد.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {pageBookmarks.map((pb) => (
                      <li
                        key={pb.pageNumber}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-subtle)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToPage(pb.pageNumber);
                            onClose();
                          }}
                          className="text-right flex-1"
                        >
                          <p className="text-xs font-bold">
                            صفحة {toArabicDigits(pb.pageNumber)} · {pb.surahName}
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)]">
                            الجزء {toArabicDigits(pb.juz)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePageBookmark(pb.pageNumber)}
                          aria-label="حذف علامة الصفحة"
                          className="p-2 text-[var(--status-err)] hover:bg-[var(--status-err-bg)] rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">
                  علامات الآيات ({ayahBookmarks.length})
                </p>
                {ayahBookmarks.length === 0 ? (
                  <p className="text-xs text-[var(--ink-muted)]">لا توجد آيات معلّمة بعد.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {ayahBookmarks.slice(0, 20).map((bm) => {
                      const p = SURAH_START_PAGES[bm.surahNumber] || 1;
                      return (
                        <li
                          key={bm.id}
                          className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-subtle)]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(p, { surahNumber: bm.surahNumber, numberInSurah: bm.ayahNumber });
                              onClose();
                            }}
                            className="text-right flex-1 min-w-0"
                          >
                            <p className="text-xs font-bold">
                              {bm.surahName} · آية {toArabicDigits(bm.ayahNumber)}
                            </p>
                            <p className="font-quran text-base text-[var(--ink-primary)] line-clamp-1">
                              {bm.ayahText}
                            </p>
                            {bm.personalNote && (
                              <p className="text-[11px] text-[var(--ink-muted)] line-clamp-1 mt-0.5">
                                {bm.personalNote}
                              </p>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAyahBookmark(bm.id)}
                            aria-label="حذف علامة الآية"
                            className="p-2 text-[var(--status-err)] hover:bg-[var(--status-err-bg)] rounded-lg shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">قفز سريع لمحطات المصحف</p>
                <div className="grid grid-cols-6 gap-1.5">
                  {[1, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 582, 596, 600, 602, 603, 604].map(
                    (p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          onJumpToPage(p);
                          onClose();
                        }}
                        className={`min-h-[36px] rounded-lg font-mono-num text-xs font-medium ${
                          p === currentPage
                            ? 'bg-[#1C5A3C] text-white'
                            : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-accent-soft)]'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. Full-Quran Uthmani Search (Persisted) */}
          {tab === 'search' && (
            <div className="space-y-4">
              <form onSubmit={runQuranSearch} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بكلمة أو آية أو جزء منها (مثل: الصمد، الرحمن، اليسر)..."
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[#1C5A3C]"
                />
                <button
                  type="submit"
                  disabled={searchLoading}
                  className="min-h-[42px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                >
                  {searchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>بحث</span>
                </button>
              </form>

              {searchError && <p className="text-xs text-[var(--status-err)]">{searchError}</p>}

              {lastResult && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                    <span>
                      نتائج «<strong className="text-[var(--ink-primary)]">{lastResult.query}</strong>»:{' '}
                      <span className="font-mono-num">{lastResult.totalCount}</span> موضع
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLastResult(null);
                        localStorage.removeItem(SEARCH_STORAGE_KEY);
                      }}
                      className="text-[var(--status-err)] hover:underline"
                    >
                      مسح
                    </button>
                  </div>

                  {lastResult.matches.length === 0 ? (
                    <p className="text-xs text-[var(--ink-muted)] py-6 text-center">
                      لم يُعثر على نتائج مطابقة. جرّب كتابة كلمة أبسط أو بدون تشكيل.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {lastResult.matches.map((m) => (
                        <li key={m.globalNumber}>
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(m.page, {
                                surahNumber: m.surahNumber,
                                numberInSurah: m.numberInSurah,
                              });
                              onClose();
                            }}
                            className="w-full text-right p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-accent-soft)] transition-colors space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                              <span className="font-bold text-[var(--accent-emerald)]">
                                {m.surahName} · آية {toArabicDigits(m.numberInSurah)}
                              </span>
                              <span className="font-mono-num">
                                ص {m.page} · ج {m.juz}
                              </span>
                            </div>
                            <p className="font-quran text-xl leading-relaxed text-[var(--ink-primary)]">
                              {m.uthmaniText}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 5. Current Surah Info + Scholarly Mushaf Guide */}
          {tab === 'info' && (
            <div className="space-y-5">
              {/* Current Surah Profile */}
              <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-quran text-2xl text-[var(--accent-emerald)] leading-snug">
                      {currentSurahName}
                    </h3>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {currentSurahMeta?.revelationType || 'سورة قرآنية'} ·{' '}
                      {currentSurahMeta ? `${toArabicDigits(currentSurahMeta.numberOfAyahs)} آية` : ''}
                      {currentSurahRukuCount > 0
                        ? ` · ${toArabicDigits(currentSurahRukuCount)} ${currentSurahRukuCount === 1 ? 'ركوع' : currentSurahRukuCount === 2 ? 'ركوعان' : 'ركوعات'}`
                        : ''}
                      {revOrder ? ` · ترتيب النزول: ${toArabicDigits(revOrder)}` : ''}
                      {' · '}ص {toArabicDigits(SURAH_START_PAGES[currentSurahNumber] || currentPage)}
                    </p>
                  </div>
                </div>

                {(displayedInfo?.reasonForName || staticReason) && (
                  <div className="text-xs leading-relaxed space-y-1">
                    <p className="font-bold text-[var(--ink-primary)]">سبب التسمية:</p>
                    <p className="text-[var(--ink-secondary)]">
                      {displayedInfo?.reasonForName || staticReason}
                    </p>
                  </div>
                )}

                {displayedInfo && (
                  <>
                    <div className="space-y-1.5 text-[11px] font-medium text-[var(--ink-muted)] px-2.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                      <p>{AI_GENERATED_LABEL}</p>
                      {showingLocalInfo && localSurahBundle && (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                          جاهز محليًا · {getOriginBadgeText(localSurahBundle.origin)}
                        </span>
                      )}
                    </div>
                    {displayedInfo.revelationContext && (
                      <div className="text-xs leading-relaxed space-y-1">
                        <p className="font-bold text-[var(--ink-primary)]">سياق النزول:</p>
                        <p className="text-[var(--ink-secondary)] whitespace-pre-line">
                          {displayedInfo.revelationContext}
                        </p>
                      </div>
                    )}
                    {displayedInfo.mainThemes.length > 0 && (
                      <div className="text-xs space-y-1.5">
                        <p className="font-bold text-[var(--ink-primary)]">المحاور الرئيسية:</p>
                        <ul className="list-disc pr-4 space-y-1 text-[var(--ink-secondary)] leading-relaxed">
                          {displayedInfo.mainThemes.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {displayedInfo.virtueOrNote && (
                      <div className="text-xs leading-relaxed space-y-1 rounded-xl bg-[var(--bg-accent-soft)]/55 p-3 border border-[#1C5A3C]/15">
                        <p className="font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">فائدة وفضيلة:</p>
                        <p className="text-[var(--ink-primary)] whitespace-pre-line">
                          {displayedInfo.virtueOrNote}
                        </p>
                      </div>
                    )}
                    {showingLocalInfo && localSurahBundle && localSurahBundle.refs.length > 0 && (
                      <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed">
                        <span className="font-semibold text-[var(--ink-secondary)]">المراجع: </span>
                        {localSurahBundle.refs.join(' · ')}
                      </p>
                    )}
                  </>
                )}

                {infoError && !displayedInfo && (
                  <div className="space-y-1.5 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{infoError}</p>
                    <button
                      type="button"
                      onClick={fetchSurahDetailInfo}
                      disabled={infoLoading}
                      className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                    >
                      إعادة المحاولة
                    </button>
                  </div>
                )}

                {!loadedInfo && (
                  <button
                    type="button"
                    disabled={infoLoading}
                    onClick={fetchSurahDetailInfo}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl bg-[var(--bg-surface)] border border-[#1C5A3C]/40 text-xs font-medium text-[var(--accent-emerald)] hover:bg-[var(--bg-accent-soft)] disabled:opacity-60"
                  >
                    {infoLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جارٍ جلب بطاقة السورة الموثقة...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>
                          {displayedInfo
                            ? 'توليد بطاقة إضافية عبر الذكاء الاصطناعي'
                            : 'عرض البطاقة التفصيلية للسورة (سبب التسمية والنزول والمحاور)'}
                        </span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setRabtaExportOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] transition-colors"
                >
                  <Download className="w-4 h-4 text-[#2B579A] dark:text-[#7FB2F0]" />
                  <span>تحميل خريطة الربط (Word / PDF)</span>
                </button>
              </section>

              {/* Mushaf Isnad, Dabt Terminology & Tanbihat */}
              <section className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {MUSHAF_GUIDE_SECTIONS.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setGuideOpenId(sec.id)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${
                        guideOpenId === sec.id
                          ? 'bg-[#1C5A3C] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {sec.title}
                    </button>
                  ))}
                </div>

                {MUSHAF_GUIDE_SECTIONS.filter((s) => s.id === guideOpenId).map((sec) => (
                  <div key={sec.id} className="space-y-2.5">
                    {sec.items.map((item) => (
                      <div key={item.label} className="p-3 rounded-xl bg-[var(--bg-subtle)]/70 space-y-1">
                        <p className="text-xs font-bold text-[var(--ink-primary)]">{item.label}</p>
                        <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">{item.detail}</p>
                      </div>
                    ))}
                  </div>
                ))}
              </section>
            </div>
          )}
        </div>
      </aside>

      <RabtaExportModal
        open={rabtaExportOpen}
        onClose={() => setRabtaExportOpen(false)}
        defaultScope="surah"
        surahNumber={currentSurahNumber}
        surahName={currentSurahName}
        pageNumber={currentPage}
      />
    </div>
  );
}

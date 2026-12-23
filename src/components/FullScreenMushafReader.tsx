import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Info,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Palette,
  Pause,
  Play,
  Plus,
  RectangleVertical,
  Search,
  Sun,
  Timer,
  X,
  ZoomIn,
} from 'lucide-react';
import type { MadinahAyahData, MadinahPageData, SurahSummary } from '../types/quran';
import { QcfMadinahPage } from './QcfMadinahPage';
import { OpenBookFrame } from './OpenBookFrame';
import type {
  MushafCustomization,
  MushafEngine,
  PageBookmark,
  ReaderOrientation,
} from '../types/mushafReader';
import { getMarginDivisionInfo, SAJDA_POSITIONS } from '../data/mushafMetadata';
import type { GharibEntry } from '../data/gharibWords';
import { toArabicDigits } from '../lib/tajweed';

interface FullScreenMushafReaderProps {
  open: boolean;
  onClose: () => void;
  pageNumber: number;
  onChangePage: (nextPage: number) => void;
  pageCache: Record<number, MadinahPageData>;
  allSurahs?: SurahSummary[];
  onEnsurePageLoaded: (pageNum: number) => void;
  engine: MushafEngine;
  orientation: ReaderOrientation;
  onChangeOrientation: (o: ReaderOrientation) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  custom: MushafCustomization;
  pageBookmarks: PageBookmark[];
  onTogglePageBookmark: (pageNumber: number, surahName: string, juz: number) => void;
  activeAyahKey: string;
  onSelectAyah: (ayah: MadinahAyahData) => void;
  autoFlipEnabled: boolean;
  autoFlipSeconds: number;
  onToggleAutoFlip: () => void;
  onOpenIndex: (tab: 'surahs' | 'juz' | 'pages' | 'search' | 'info') => void;
  onOpenCustomize: () => void;
}

export function FullScreenMushafReader({
  open,
  onClose,
  pageNumber,
  onChangePage,
  pageCache,
  allSurahs = [],
  onEnsurePageLoaded,
  engine,
  orientation,
  onChangeOrientation,
  darkMode,
  onToggleDarkMode,
  custom,
  pageBookmarks,
  onTogglePageBookmark,
  activeAyahKey,
  onSelectAyah,
  autoFlipEnabled,
  autoFlipSeconds,
  onToggleAutoFlip,
  onOpenIndex,
  onOpenCustomize,
}: FullScreenMushafReaderProps) {
  const [chromeVisible, setChromeVisible] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [imgLoadingMap, setImgLoadingMap] = useState<Record<string, boolean>>({});
  const [imgErrorMap, setImgErrorMap] = useState<Record<string, boolean>>({});
  const [selectedGharib, setSelectedGharib] = useState<{ word: string; entry: GharibEntry } | null>(null);
  const [flipProgress, setFlipProgress] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; dist?: number } | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  // Authentic Arabic Madinah Mushaf spread order:
  // Right page = ODD (e.g. 1, 3, 299, 603) | Left page = EVEN (e.g. 2, 4, 300, 604)
  const displayedPages = useMemo<number[]>(() => {
    if (orientation === 'portrait') return [pageNumber];
    if (pageNumber === 1) return [1, 2];
    const rightPage = pageNumber % 2 === 1 ? pageNumber : pageNumber - 1;
    const leftPage = Math.min(604, rightPage + 1);
    return rightPage === leftPage ? [rightPage] : [rightPage, leftPage];
  }, [orientation, pageNumber]);

  // Ensure text metadata (and interactive text) is loaded for displayed pages
  useEffect(() => {
    if (!open) return;
    displayedPages.forEach((p) => onEnsurePageLoaded(p));
    // Preload neighbor pages
    if (pageNumber < 604) onEnsurePageLoaded(pageNumber + 1);
    if (pageNumber > 1) onEnsurePageLoaded(pageNumber - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, displayedPages]);

  // Reset zoom / gharib popup when closing, and auto-hide taskbar shortly after opening
  useEffect(() => {
    if (!open) {
      setZoom(1);
      setSelectedGharib(null);
      setFlipProgress(0);
      setChromeVisible(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setChromeVisible(false);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [open, pageNumber]);

  const hideTimerRef = useRef<number | null>(null);
  const revealChromeTemporarily = () => {
    setChromeVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setChromeVisible(false);
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  // Keyboard navigation (RTL: ArrowLeft -> Next page, ArrowRight -> Prev page, Escape -> close)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (selectedGharib) setSelectedGharib(null);
        else onClose();
      } else if (e.key === 'ArrowLeft') {
        goNext();
      } else if (e.key === 'ArrowRight') {
        goPrev();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(1, Number((z - 0.2).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pageNumber, orientation, selectedGharib]);

  // Auto-flip timer with smooth progress bar
  useEffect(() => {
    if (!open || !autoFlipEnabled || pageNumber >= 604) {
      setFlipProgress(0);
      return;
    }
    const startMs = Date.now();
    const totalMs = Math.max(3, autoFlipSeconds) * 1000;
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - startMs;
      const pct = Math.min(100, (elapsed / totalMs) * 100);
      setFlipProgress(pct);
      if (elapsed >= totalMs) {
        goNext();
      }
    }, 150);
    return () => window.clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoFlipEnabled, autoFlipSeconds, pageNumber, orientation]);

  // Listen to native fullscreen state
  useEffect(() => {
    const handler = () => setIsNativeFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // Lock body scroll while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const stepSize = orientation === 'landscape' && pageNumber > 1 ? 2 : 1;

  function goNext() {
    onChangePage(Math.min(604, pageNumber + stepSize));
  }

  function goPrev() {
    onChangePage(Math.max(1, pageNumber - stepSize));
  }

  async function toggleNativeFullscreen() {
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe fallback inside restricted iframes
    }
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      touchStartRef.current = { x: 0, y: 0, dist: Math.hypot(dx, dy) };
      pinchStartZoomRef.current = zoom;
    } else if (e.touches.length === 1) {
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && touchStartRef.current?.dist) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / touchStartRef.current.dist;
      const nextZoom = Math.max(1, Math.min(3, pinchStartZoomRef.current * ratio));
      setZoom(Number(nextZoom.toFixed(2)));
    }
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (!touchStartRef.current || touchStartRef.current.dist || zoom > 1.08) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) > 65 && Math.abs(dy) < 70) {
      // In Arabic RTL reading: swipe right turns forward (next page), swipe left turns back
      if (dx > 0) goNext();
      else goPrev();
    }
  }

  function handleWheel(e: React.WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.max(1, Math.min(3, Number((z + delta).toFixed(2)))));
    }
  }

  const primaryPageData = pageCache[pageNumber] || null;
  const division = primaryPageData ? getMarginDivisionInfo(primaryPageData.hizbQuarter) : null;
  const pageHasSajda =
    SAJDA_POSITIONS.some((sj) => displayedPages.includes(sj.page)) ||
    Boolean(primaryPageData?.ayahs.some((a) => a.sajda));
  const isCurrentBookmarked = pageBookmarks.some((b) => b.pageNumber === pageNumber);
  const progressPct = Math.min(100, Math.max(0, (pageNumber / 604) * 100));

  const effectivePageBg = darkMode ? '#0D1513' : custom.pageBg;
  const effectiveMarginBg = darkMode ? '#080F0D' : custom.marginBg;
  const effectiveTextColor = darkMode ? '#EDF2EE' : custom.textColor;

  function renderMaknonImagePage(pNum: number) {
    const quality = engine === 'maknon-std' ? 'std' : 'high';
    const key = `${quality}:${pNum}`;
    const src = `/api/quran/image/${quality}/${pNum}`;
    const isLoading = imgLoadingMap[key] !== false && !imgErrorMap[key];
    const hasErr = Boolean(imgErrorMap[key]);

    return (
      <div
        key={pNum}
        className="relative flex-1 flex items-center justify-center min-h-[75dvh] sm:min-h-[82dvh] px-1 sm:px-2 py-2"
        style={{ backgroundColor: effectivePageBg }}
      >
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 z-10 pointer-events-none">
            <Loader2 className="w-6 h-6 animate-spin text-[#1C5A3C] dark:text-[#66C996]" />
            <span className="text-xs opacity-70" style={{ color: effectiveTextColor }}>
              صفحة {toArabicDigits(pNum)}
            </span>
          </div>
        )}

        {hasErr ? (
          <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-xs" style={{ color: effectiveTextColor }}>
              تعذر تحميل الصورة عالية الدقة للصفحة {toArabicDigits(pNum)}.
            </p>
            <button
              type="button"
              onClick={() => {
                setImgErrorMap((prev) => ({ ...prev, [key]: false }));
                setImgLoadingMap((prev) => ({ ...prev, [key]: true }));
              }}
              className="px-3 py-1.5 rounded-lg bg-[#1C5A3C] text-white text-xs"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : (
          <img
            src={src}
            alt={`صفحة ${pNum} من مصحف المدينة برواية حفص`}
            draggable={false}
            onLoad={() => setImgLoadingMap((prev) => ({ ...prev, [key]: false }))}
            onError={() => {
              setImgLoadingMap((prev) => ({ ...prev, [key]: false }));
              setImgErrorMap((prev) => ({ ...prev, [key]: true }));
            }}
            style={
              darkMode
                ? { filter: 'invert(0.92) hue-rotate(180deg) brightness(1.04) contrast(1.03)' }
                : undefined
            }
            className="w-full h-auto max-h-[90dvh] object-contain select-none"
          />
        )}

        <span
          className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[11px] font-mono-num opacity-65 pointer-events-none"
          style={{ color: effectiveTextColor }}
        >
          {toArabicDigits(pNum)}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      dir="rtl"
      className="fixed inset-0 z-50 flex flex-col select-none transition-colors h-[100dvh] w-screen overflow-hidden"
      style={{ backgroundColor: effectiveMarginBg }}
      onWheel={handleWheel}
      onMouseMove={(e) => {
        if (e.clientY <= 64) {
          revealChromeTemporarily();
        }
      }}
    >
      {/* Subtle Top Tap / Hover Zone to Reveal Hidden Taskbar */}
      {!chromeVisible && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            revealChromeTemporarily();
          }}
          aria-label="إظهار شريط الأدوات"
          className="fixed top-0 inset-x-0 h-8 z-30 flex items-start justify-center pt-1.5 bg-transparent focus:outline-none"
        >
          <span className="w-10 h-1 rounded-full bg-[#B88E3B]/45" />
        </button>
      )}

      {/* Animated Floating Top Bar */}
      <div
        className={`fixed top-0 inset-x-0 z-30 transition-all duration-300 ${
          chromeVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        <div className="bg-[var(--bg-surface)]/92 backdrop-blur-md border-b border-[var(--border-hairline)] px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق وضع ملء الشاشة"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 hover:opacity-85"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate text-[var(--ink-primary)]">
                {primaryPageData?.primarySurahName || `صفحة ${toArabicDigits(pageNumber)}`}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                ص {toArabicDigits(pageNumber)} / ٦٠٤
                {primaryPageData ? ` · جزء ${toArabicDigits(primaryPageData.juz)}` : ''}
                {division ? ` · حزب ${toArabicDigits(division.hizb)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenIndex('search')}
              aria-label="البحث في القرآن"
              title="بحث"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenIndex('surahs')}
              aria-label="الفهارس"
              title="الفهارس"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenIndex('info')}
              aria-label="معلومات السورة ودليل المصحف"
              title="معلومات السورة ودليل المصحف"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                onTogglePageBookmark(
                  pageNumber,
                  primaryPageData?.primarySurahName || '',
                  primaryPageData?.juz || 1
                )
              }
              aria-label="علامة مرجعية للصفحة"
              title="علامة الصفحة"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center hover:opacity-90"
            >
              <Bookmark
                className="w-4 h-4"
                style={{
                  color: isCurrentBookmarked ? custom.bookmarkColor : undefined,
                  fill: isCurrentBookmarked ? custom.bookmarkColor : 'none',
                }}
              />
            </button>
            <button
              type="button"
              onClick={onOpenCustomize}
              aria-label="تخصيص الألوان والإعدادات"
              title="تخصيص"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="نهاري / ليلي"
              title="نهاري / ليلي"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center"
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#E8C57B]" /> : <Moon className="w-4 h-4 text-[#1C5A3C]" />}
            </button>
            <button
              type="button"
              onClick={toggleNativeFullscreen}
              aria-label="ملء الشاشة الكامل"
              title="ملء الشاشة الكامل"
              className="flex w-9 h-9 rounded-xl bg-[var(--bg-subtle)] items-center justify-center"
            >
              {isNativeFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Symbolic Printed-Mushaf Position Indicator Ribbon */}
        <div className="h-1 w-full bg-black/10 dark:bg-white/10">
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${progressPct}%`, backgroundColor: custom.bookmarkColor }}
          />
        </div>
      </div>

      {/* Transparent Floating Side Margin (Juz, Hizb, Rub', Thumn, Sajdah) */}
      {primaryPageData && (
        <aside
          aria-label="هامش علامات الجزء والحزب والربع والسجدة"
          className="fixed left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 pointer-events-none flex flex-col gap-2 transition-all duration-300"
        >
          <div className="rounded-xl px-2.5 py-2 backdrop-blur-md bg-[var(--bg-surface)]/72 dark:bg-[#101C18]/72 border border-[#B88E3B]/35 shadow-sm text-center space-y-1 min-w-[66px]">
            <p className="text-[10px] font-bold text-[#1C5A3C] dark:text-[#84D1A8]">
              ج {toArabicDigits(primaryPageData.juz)}
            </p>
            {division && (
              <>
                <p className="text-[10px] text-[var(--ink-primary)] font-medium">
                  حزب {toArabicDigits(division.hizb)}
                </p>
                <p className="text-[9px] text-[var(--ink-muted)] leading-tight">
                  {division.quarterLabel}
                </p>
                <p className="text-[9px] font-mono-num text-[var(--ink-muted)]">
                  ثمن {toArabicDigits(division.thumnIndex)}/٨
                </p>
              </>
            )}
            {pageHasSajda && (
              <p className="text-xs font-bold text-[#B88E3B] pt-0.5 border-t border-[#B88E3B]/25">
                ۩ سجدة
              </p>
            )}
          </div>
        </aside>
      )}

      {/* Bookmarked Ribbon Tag on Top-Right Edge */}
      {isCurrentBookmarked && (
        <div
          aria-hidden="true"
          className="fixed top-0 right-6 sm:right-12 z-20 w-5 h-16 pointer-events-none shadow-md"
          style={{
            backgroundColor: custom.bookmarkColor,
            clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 80%, 0 100%)',
          }}
        />
      )}

      {/* Full-Viewport Scrollable & Vector-Zoomable Mushaf Canvas */}
      <div
        className="flex-1 overflow-auto flex items-start justify-start sm:justify-center pt-0.5 pb-1 px-0.5 sm:px-2"
        onClick={() => {
          if (chromeVisible) setChromeVisible(false);
          else revealChromeTemporarily();
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="mx-auto shrink-0 my-0"
          style={{
            width: `${Math.round(zoom * 100)}%`,
            maxWidth: 'none',
          }}
        >
          <OpenBookFrame
            pageNumber={pageNumber}
            isSpread={displayedPages.length === 2}
            displayedPages={displayedPages}
            pageBg={effectivePageBg}
            darkMode={darkMode}
            renderPage={(pNum, side) =>
              engine === 'qcf-v2' ||
              engine === 'interactive' ||
              engine === 'mutashabihat' ? (
                <QcfMadinahPage
                  key={pNum}
                  pageNumber={pNum}
                  allSurahs={allSurahs}
                  pageBg={effectivePageBg}
                  textColor={effectiveTextColor}
                  highlightColor={custom.highlightColor}
                  bookmarkColor={custom.bookmarkColor}
                  darkMode={darkMode}
                  activeAyahKey={activeAyahKey}
                  onChangePage={onChangePage}
                  mutashabihatMode={engine === 'mutashabihat'}
                  showTajweedColors={engine === 'interactive' && custom.highlightTajweed}
                  highlightGharib={engine === 'interactive' && custom.highlightGharib}
                  highlightAllahName={engine === 'interactive' && custom.highlightAllahName}
                  onSelectGharib={(word, entry) => setSelectedGharib({ word, entry })}
                  spreadSide={side}
                  onSelectWord={(word) => {
                    const pData = pageCache[pNum];
                    const match = pData?.ayahs.find(
                      (a) =>
                        a.surahNumber === word.surah_number &&
                        a.numberInSurah === word.ayah_number
                    );
                    if (match) onSelectAyah(match);
                  }}
                />
              ) : (
                renderMaknonImagePage(pNum)
              )
            }
          >
            <div
              className={`grid gap-0 ${
                displayedPages.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
              }`}
              style={{ backgroundColor: effectivePageBg }}
            >
            {displayedPages.map((pNum, idx) =>
              engine === 'qcf-v2' ||
              engine === 'interactive' ||
              engine === 'mutashabihat' ? (
                <QcfMadinahPage
                  key={pNum}
                  pageNumber={pNum}
                  allSurahs={allSurahs}
                  pageBg={effectivePageBg}
                  textColor={effectiveTextColor}
                  highlightColor={custom.highlightColor}
                  bookmarkColor={custom.bookmarkColor}
                  darkMode={darkMode}
                  activeAyahKey={activeAyahKey}
                  onChangePage={onChangePage}
                  mutashabihatMode={engine === 'mutashabihat'}
                  showTajweedColors={engine === 'interactive' && custom.highlightTajweed}
                  highlightGharib={engine === 'interactive' && custom.highlightGharib}
                  highlightAllahName={engine === 'interactive' && custom.highlightAllahName}
                  onSelectGharib={(word, entry) => setSelectedGharib({ word, entry })}
                  spreadSide={
                    displayedPages.length === 2 ? (idx === 0 ? 'right' : 'left') : 'single'
                  }
                  onSelectWord={(word) => {
                    const pData = pageCache[pNum];
                    const match = pData?.ayahs.find(
                      (a) =>
                        a.surahNumber === word.surah_number &&
                        a.numberInSurah === word.ayah_number
                    );
                    if (match) onSelectAyah(match);
                  }}
                />
              ) : (
                renderMaknonImagePage(pNum)
              )
            )}
            </div>
          </OpenBookFrame>
        </div>
      </div>

      {/* Inline Gharib Word Meaning Popover (Interactive Text Engine) */}
      {selectedGharib && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[#B88E3B]/50 shadow-2xl p-4 flex items-start justify-between gap-3 animate-fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-1">
            <p className="text-[11px] font-bold text-[#9E5210] dark:text-[#F4C276]">
              معنى من غريب القرآن الكريم
            </p>
            <p className="font-quran text-2xl text-[var(--ink-primary)] leading-snug">
              {selectedGharib.entry.word}
            </p>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              {selectedGharib.entry.meaning}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedGharib(null)}
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center shrink-0"
            aria-label="إغلاق معنى الكلمة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Animated Floating Bottom Dock */}
      <div
        className={`fixed bottom-0 inset-x-0 z-30 transition-all duration-300 ${
          chromeVisible ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Auto-Flip countdown hairline */}
        {autoFlipEnabled && (
          <div className="h-1 w-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full bg-[#1C5A3C] dark:bg-[#62CC96] transition-all duration-150"
              style={{ width: `${flipProgress}%` }}
            />
          </div>
        )}

        <div className="bg-[var(--bg-surface)]/94 backdrop-blur-md border-t border-[var(--border-hairline)] px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
          {/* Page Turn Controls (RTL: Prev right, Next left) */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={goPrev}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35 hover:bg-[var(--bg-accent-soft)]"
            >
              <ChevronRight className="w-4 h-4" />
              <span className="hidden sm:inline">السابقة</span>
            </button>
            <span className="text-xs font-mono-num font-semibold px-2 text-[var(--ink-primary)]">
              {displayedPages.length === 2
                ? `${displayedPages[0]}–${displayedPages[1]}`
                : displayedPages[0]}{' '}
              / 604
            </span>
            <button
              type="button"
              disabled={pageNumber >= 604}
              onClick={goNext}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35 hover:bg-[var(--bg-accent-soft)]"
            >
              <span className="hidden sm:inline">التالية</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Portrait / Landscape Spread + Interactive Zoom + Auto-Flip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[var(--bg-subtle)]">
              <button
                type="button"
                onClick={() => onChangeOrientation('portrait')}
                title="عرض طولي (صفحة واحدة)"
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  orientation === 'portrait'
                    ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7AD0A4] shadow-sm'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                <RectangleVertical className="w-3.5 h-3.5" />
                <span className="hidden md:inline">طولي</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeOrientation('landscape')}
                title="عرض عرضي (صفحتان متجاورتان)"
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg text-xs font-medium ${
                  orientation === 'landscape'
                    ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7AD0A4] shadow-sm'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">صفحتان</span>
              </button>
            </div>

            {/* Interactive Zoom Controls */}
            <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-[var(--bg-subtle)]">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.2).toFixed(2))))}
                aria-label="تصغير"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--bg-surface)]"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-w-[46px] text-center text-[11px] font-mono-num font-semibold"
                title="إعادة الحجم 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
                aria-label="تكبير"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--bg-surface)]"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <ZoomIn className="w-3.5 h-3.5 text-[var(--ink-muted)] ml-1 hidden lg:block" />
            </div>

            {/* Auto-Flip Toggle */}
            <button
              type="button"
              onClick={onToggleAutoFlip}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl text-xs font-medium transition-colors ${
                autoFlipEnabled
                  ? 'bg-[#1C5A3C] text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
              title={`تقليب تلقائي كل ${autoFlipSeconds} ثانية`}
            >
              {autoFlipEnabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <Timer className="w-3.5 h-3.5 hidden sm:block" />
              <span className="font-mono-num">{autoFlipSeconds}ث</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

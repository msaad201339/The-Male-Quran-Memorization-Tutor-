import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Loader2, Moon, Sun } from 'lucide-react';
import type { MadinahAyahData, MadinahPageData, RecallMode } from '../types/quran';
import { BISMILLAH } from '../data/starterSurahs';
import { getFirstLetterCue, tokenizeMushafDisplayWords } from '../lib/arabic';
import {
  classifyWordTajweed,
  getOfficialTajweedRuleClass,
  getOfficialTajweedRuleLabel,
  getTajweedClassName,
  parseOfficialTajweedMarkup,
  TAJWEED_LEGEND_ITEMS,
  toArabicDigits,
} from '../lib/tajweed';

type PaperTone = 'ivory' | 'white' | 'sage';

// Module-level cache for official character-level Tajweed markup per Mushaf page
const tajweedPageCache = new Map<number, Record<string, string>>();

interface MadinahPageViewProps {
  page: MadinahPageData | null;
  pageNumber: number;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onChangePage: (nextPage: number) => void;
  activeAyahKey: string; // `${surahNumber}:${numberInSurah}`
  onSelectAyah: (ayah: MadinahAyahData, indexOnPage: number) => void;
  revealMode: 'all' | 'sequential' | 'custom';
  revealedUpToIndex: number; // 1-based count of ayahs revealed on this page
  onRevealNextAyah: () => void;
  recallMode: RecallMode;
  revealedWordKeys: Set<string>;
  onToggleRevealWord: (key: string) => void;
  showTajweedColors: boolean;
  showTajweedLabels: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

const JUZ_ORDINALS: Record<number, string> = {
  1: 'الأَوَّلُ',
  2: 'الثَّانِي',
  3: 'الثَّالِثُ',
  4: 'الرَّابِعُ',
  5: 'الخَامِسُ',
  6: 'السَّادِسُ',
  7: 'السَّابِعُ',
  8: 'الثَّامِنُ',
  9: 'التَّاسِعُ',
  10: 'العَاشِرُ',
  11: 'الحَادِي عَشَرَ',
  12: 'الثَّانِي عَشَرَ',
  13: 'الثَّالِثَ عَشَرَ',
  14: 'الرَّابِعَ عَشَرَ',
  15: 'الخَامِسَ عَشَرَ',
  16: 'السَّادِسَ عَشَرَ',
  17: 'السَّابِعَ عَشَرَ',
  18: 'الثَّامِنَ عَشَرَ',
  19: 'التَّاسِعَ عَشَرَ',
  20: 'العِشْرُونَ',
  21: 'الحَادِي وَالعِشْرُونَ',
  22: 'الثَّانِي وَالعِشْرُونَ',
  23: 'الثَّالِثُ وَالعِشْرُونَ',
  24: 'الرَّابِعُ وَالعِشْرُونَ',
  25: 'الخَامِسُ وَالعِشْرُونَ',
  26: 'السَّادِسُ وَالعِشْرُونَ',
  27: 'السَّابِعُ وَالعِشْرُونَ',
  28: 'الثَّامِنُ وَالعِشْرُونَ',
  29: 'التَّاسِعُ وَالعِشْرُونَ',
  30: 'الثَّلَاثُونَ',
};

/**
 * Classic King Fahd Complex Madinah Mushaf emerald-and-gold Ayah End Rosette.
 */
function MadinahAyahRosette({ number, active }: { number: number; active?: boolean }) {
  const digits = toArabicDigits(number);
  return (
    <span
      className={`inline-flex items-center justify-center relative mx-[0.22em] align-middle select-none transition-transform ${
        active ? 'scale-110' : ''
      }`}
      style={{ width: '1.52em', height: '1.52em', verticalAlign: 'middle' }}
      aria-label={`آية ${number}`}
    >
      <svg viewBox="0 0 40 40" className="w-full h-full absolute inset-0" aria-hidden="true">
        <path
          d="M20 2.5 L24 7.5 L30.5 7 L31.5 13.5 L37.5 17 L35 22.5 L37.5 28 L31.5 31.5 L30 37 L23.5 35.5 L20 38.5 L16.5 35.5 L10 37 L8.5 31.5 L2.5 28 L5 22.5 L2.5 17 L8.5 13.5 L9.5 7 L16 7.5 Z"
          fill={active ? '#B88E3B' : '#1C5A3C'}
          opacity={active ? 0.96 : 0.92}
        />
        <circle
          cx="20"
          cy="20.5"
          r="12.2"
          className="fill-[#FFFDF6] dark:fill-[#101A17]"
          stroke="#B88E3B"
          strokeWidth="1.25"
        />
      </svg>
      <span
        className={`relative z-10 font-bold leading-none ${
          active ? 'text-[#7F5719] dark:text-[#E8C57B]' : 'text-[#184E34] dark:text-[#86CFA7]'
        }`}
        style={{
          fontSize: digits.length >= 3 ? '0.4em' : '0.49em',
          fontFamily: "'Readex Pro', system-ui, sans-serif",
        }}
      >
        {digits}
      </span>
    </span>
  );
}

/**
 * Subtle geometric corner flourish matching printed Madinah Mushaf borders.
 */
function MadinahCorner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`w-5 h-5 sm:w-6 sm:h-6 pointer-events-none select-none ${className || ''}`}
      aria-hidden="true"
    >
      <path d="M2 2 H22 C15 8 8 15 2 22 Z" fill="rgba(28, 90, 60, 0.14)" />
      <path d="M3 3 L17 3 C11 8 8 11 3 17 Z" fill="none" stroke="#B88E3B" strokeWidth="1.1" />
      <circle cx="8.5" cy="8.5" r="2.2" fill="#B88E3B" opacity="0.88" />
    </svg>
  );
}

/**
 * Ornamental Surah header cartouche (identical style for single & multi-surah pages like p.604).
 */
function MadinahSurahBanner({
  name,
  revelationType,
  numberOfAyahs,
}: {
  name: string;
  revelationType: 'مكية' | 'مدنية';
  numberOfAyahs: number;
}) {
  return (
    <div className="madinah-surah-band relative rounded-sm px-4 py-1.5 sm:py-2 my-3 first:mt-1 flex items-center justify-between gap-3">
      {/* Side decorative rosettes */}
      <span
        aria-hidden="true"
        className="w-2.5 h-2.5 rotate-45 border border-[#B88E3B] bg-[#1C5A3C]/15 dark:bg-[#3D8A65]/25 shrink-0"
      />
      <div className="text-center flex-1">
        <p className="font-quran text-[22px] sm:text-[26px] leading-tight text-[#143D29] dark:text-[#EAD39F]">
          {name}
        </p>
        <p className="text-[10px] sm:text-[11px] font-sans text-[#4F6158] dark:text-[#A4B7AE] -mt-0.5">
          {revelationType} · آياتها {toArabicDigits(numberOfAyahs)}
        </p>
      </div>
      <span
        aria-hidden="true"
        className="w-2.5 h-2.5 rotate-45 border border-[#B88E3B] bg-[#1C5A3C]/15 dark:bg-[#3D8A65]/25 shrink-0"
      />
    </div>
  );
}

interface SurahRun {
  surahNumber: number;
  surahName: string;
  revelationType: 'مكية' | 'مدنية';
  numberOfAyahs: number;
  startsHere: boolean;
  bismillahBefore: boolean;
  items: { ayah: MadinahAyahData; indexOnPage: number }[];
}

export function MadinahPageView({
  page,
  pageNumber,
  loading,
  error,
  onRetry,
  onChangePage,
  activeAyahKey,
  onSelectAyah,
  revealMode,
  revealedUpToIndex,
  onRevealNextAyah,
  recallMode,
  revealedWordKeys,
  onToggleRevealWord,
  showTajweedColors,
  showTajweedLabels,
  darkMode,
  onToggleDarkMode,
}: MadinahPageViewProps) {
  const [jumpInput, setJumpInput] = useState(String(pageNumber));
  const [tajweedMap, setTajweedMap] = useState<Record<string, string>>(
    () => tajweedPageCache.get(pageNumber) || {}
  );
  const [paperTone, setPaperTone] = useState<PaperTone>(() => {
    try {
      const saved = localStorage.getItem('rattil_paper_tone');
      if (saved === 'white' || saved === 'sage' || saved === 'ivory') return saved;
      return 'ivory';
    } catch {
      return 'ivory';
    }
  });

  useEffect(() => {
    setJumpInput(String(pageNumber));
  }, [pageNumber]);

  // Fetch official Quran Foundation character-level Tajweed rules for the current page
  useEffect(() => {
    if (!showTajweedColors) return;
    const cached = tajweedPageCache.get(pageNumber);
    if (cached) {
      setTajweedMap(cached);
      return;
    }
    let cancelled = false;
    fetch(`/api/quran/tajweed/page/${pageNumber}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { verses?: Record<string, string> } | null) => {
        if (cancelled || !data?.verses) return;
        tajweedPageCache.set(pageNumber, data.verses);
        setTajweedMap(data.verses);
      })
      .catch(() => {
        // Fallback classifier remains active silently
      });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, showTajweedColors]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_paper_tone', paperTone);
    } catch {
      // ignore
    }
  }, [paperTone]);

  const surahRuns = useMemo<SurahRun[]>(() => {
    if (!page || !page.ayahs.length) return [];
    const runs: SurahRun[] = [];
    page.ayahs.forEach((ayah, indexOnPage) => {
      const last = runs[runs.length - 1];
      if (!last || last.surahNumber !== ayah.surahNumber) {
        runs.push({
          surahNumber: ayah.surahNumber,
          surahName: ayah.surahName,
          revelationType: ayah.revelationType,
          numberOfAyahs: ayah.numberOfAyahs,
          startsHere: ayah.isSurahStart,
          bismillahBefore: ayah.bismillahBefore,
          items: [{ ayah, indexOnPage }],
        });
      } else {
        last.items.push({ ayah, indexOnPage });
      }
    });
    return runs;
  }, [page]);

  const headerSurahLabel = useMemo(() => {
    if (!page?.surahNames?.length) return '';
    if (page.surahNames.length === 1) return page.surahNames[0];
    return page.surahNames.join(' · ');
  }, [page]);

  const isOpeningPage = pageNumber === 1 || pageNumber === 2;

  function isAyahRevealed(indexOnPage: number): boolean {
    if (revealMode === 'all') return true;
    return indexOnPage + 1 <= revealedUpToIndex;
  }

  function isWordHidden(ayahKey: string, wordIdx: number, wordKey: string): boolean {
    if (revealedWordKeys.has(wordKey)) return false;
    if (recallMode === 'full') return false;
    if (recallMode === 'hidden') return true;
    const sum = wordIdx + ayahKey.length;
    if (recallMode === 'cloze') return sum % 3 === 0;
    return false;
  }

  function renderAyahInline(ayah: MadinahAyahData, indexOnPage: number) {
    const ayahKey = `${ayah.surahNumber}:${ayah.numberInSurah}`;
    const isActive = ayahKey === activeAyahKey;
    const revealed = isAyahRevealed(indexOnPage);

    if (!revealed) {
      return (
        <button
          key={ayahKey}
          type="button"
          onClick={() => {
            onSelectAyah(ayah, indexOnPage);
            if (indexOnPage + 1 === revealedUpToIndex + 1) {
              onRevealNextAyah();
            }
          }}
          className="inline-flex items-center gap-1.5 mx-1.5 my-1 px-3 py-1 rounded-xl border border-dashed border-[#1C5A3C]/45 bg-[#1C5A3C]/6 dark:bg-[#3D8A65]/12 text-xs font-sans text-[#184E34] dark:text-[#86CFA7] hover:bg-[#1C5A3C]/12 transition-colors align-middle"
          title="اضغط لإظهار الآية"
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>آية {toArabicDigits(ayah.numberInSurah)}</span>
        </button>
      );
    }

    const officialRaw = tajweedMap[ayahKey];
    const useOfficialTajweed = showTajweedColors && recallMode === 'full' && Boolean(officialRaw);

    // Lossless whitespace split: keeps every single Uthmani character, pause mark & tanween intact
    const tokens = tokenizeMushafDisplayWords(ayah.text);

    return (
      <span
        key={ayahKey}
        onClick={() => onSelectAyah(ayah, indexOnPage)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectAyah(ayah, indexOnPage);
          }
        }}
        className={`inline cursor-pointer rounded-md px-0.5 transition-colors ${
          isActive
            ? 'bg-[#EFE2BA]/75 dark:bg-[#352C17]/75 ring-1 ring-[#B88E3B]/45'
            : 'hover:bg-[#EFE2BA]/30 dark:hover:bg-[#272215]/40'
        }`}
      >
        {useOfficialTajweed ? (
          // Official letter-by-letter Tajweed coloring from Quran Foundation (safe typed React spans)
          <>
            {parseOfficialTajweedMarkup(officialRaw).map((seg, sIdx) => {
              const cls = getOfficialTajweedRuleClass(seg.rule);
              const label = showTajweedLabels ? getOfficialTajweedRuleLabel(seg.rule) : undefined;
              return (
                <span
                  key={`${ayahKey}-tj-${sIdx}`}
                  className={cls || undefined}
                  title={label}
                >
                  {seg.text}
                </span>
              );
            })}
          </>
        ) : (
          tokens.map((word, wIdx) => {
            const wordKey = `${ayahKey}:${wIdx}`;
            const hidden = isWordHidden(ayahKey, wIdx, wordKey);
            const firstLetter = recallMode === 'first-letter' && !revealedWordKeys.has(wordKey);

            if (hidden) {
              return (
                <button
                  key={wordKey}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onToggleRevealWord(wordKey);
                  }}
                  className="inline-flex items-center justify-center mx-1 px-2 h-7 rounded-md bg-[#1C5A3C]/12 dark:bg-[#3D8A65]/20 border border-dashed border-[#1C5A3C]/45 text-[11px] font-sans text-[#184E34] dark:text-[#86CFA7] align-middle"
                  title="اضغط لكشف الكلمة"
                >
                  ؟
                </button>
              );
            }

            if (firstLetter) {
              return (
                <button
                  key={wordKey}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onToggleRevealWord(wordKey);
                  }}
                  className="inline mx-1 px-1 rounded bg-[#1C5A3C]/10 dark:bg-[#3D8A65]/18 text-[#184E34] dark:text-[#86CFA7]"
                  title="اضغط لإظهار الكلمة كاملة"
                >
                  {getFirstLetterCue(word)}
                </button>
              );
            }

            if (showTajweedColors) {
              const analysis = classifyWordTajweed(word, tokens[wIdx + 1]);
              const tjClass = getTajweedClassName(analysis.category);
              return (
                <span
                  key={wordKey}
                  onClick={(ev) => {
                    if (recallMode !== 'full') {
                      ev.stopPropagation();
                      onToggleRevealWord(wordKey);
                    }
                  }}
                  className={`inline ${tjClass}`}
                  title={analysis.label || undefined}
                >
                  {word}{' '}
                </span>
              );
            }

            return (
              <span
                key={wordKey}
                onClick={(ev) => {
                  if (recallMode !== 'full') {
                    ev.stopPropagation();
                    onToggleRevealWord(wordKey);
                  }
                }}
                className="inline"
              >
                {word}{' '}
              </span>
            );
          })
        )}
        {ayah.sajda && (
          <span
            title="آية سجدة"
            aria-label="سجدة تلاوة"
            className="inline-block mx-1 text-[#1C5A3C] dark:text-[#E8C57B] font-quran text-[0.95em]"
          >
            ۩
          </span>
        )}
        <MadinahAyahRosette number={ayah.numberInSurah} active={isActive} />
      </span>
    );
  }

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number(jumpInput.trim());
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 604) {
      onChangePage(parsed);
    } else {
      setJumpInput(String(pageNumber));
    }
  }

  const juzTitle = page ? JUZ_ORDINALS[page.juz] || toArabicDigits(page.juz) : '';
  const hizbNumber = page ? Math.ceil(page.hizbQuarter / 4) : 0;
  const paperClass = darkMode
    ? 'madinah-paper-night'
    : paperTone === 'white'
    ? 'madinah-paper-white'
    : paperTone === 'sage'
    ? 'madinah-paper-sage'
    : 'madinah-paper-ivory';

  const paperOptions: { id: PaperTone; label: string; swatch: string }[] = [
    { id: 'ivory', label: 'عاجي دافئ', swatch: 'bg-[#FBF4E1] border-[#C9B37D]' },
    { id: 'white', label: 'أبيض', swatch: 'bg-white border-neutral-300' },
    { id: 'sage', label: 'أخضر هادئ', swatch: 'bg-[#EEF5EE] border-[#8FB496]' },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Day/Night & Classic Mushaf Paper Tone Bar */}
      <div className="max-w-[680px] mx-auto flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="لون ورق المصحف">
          <span className="text-xs text-[var(--ink-muted)] ml-1">لون الصفحة:</span>
          {paperOptions.map((opt) => {
            const active = !darkMode && paperTone === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPaperTone(opt.id);
                  if (darkMode) onToggleDarkMode();
                }}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#1C5A3C] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span aria-hidden="true" className={`w-3 h-3 rounded-full border ${opt.swatch}`} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
            darkMode
              ? 'border-[#C89E4A]/60 bg-[#1B2B26] text-[#F1D89B]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          {darkMode ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#E8C57B]" />
              <span>الوضع النهاري</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#1C5A3C]" />
              <span>الوضع الليلي</span>
            </>
          )}
        </button>
      </div>

      {/* Centered Vertical Portrait Madinah Mushaf Sheet */}
      <article
        aria-label={`مصحف المدينة المنورة — صفحة ${pageNumber}`}
        className={`madinah-sheet ${paperClass} mx-auto w-full max-w-[680px] min-h-[740px] sm:min-h-[920px] rounded-xl px-3.5 sm:px-6 md:px-8 pt-3.5 sm:pt-5 pb-4 sm:pb-6 flex flex-col justify-between transition-colors`}
      >
        {/* Running Header Above the Border Frame (authentic Madinah layout) */}
        <header className="flex items-center justify-between gap-3 text-[11px] sm:text-xs font-semibold text-[#184E34] dark:text-[#86CFA7] px-1 pb-2.5">
          <span className="truncate font-quran text-[17px] sm:text-[19px] leading-none">
            {headerSurahLabel || '...'}
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            {hizbNumber > 0 && (
              <span className="text-[11px] font-sans font-medium text-[var(--ink-muted)]">
                الحزب {toArabicDigits(hizbNumber)}
              </span>
            )}
            <span className="font-quran text-[16px] sm:text-[18px] leading-none text-[#6C5422] dark:text-[#E2C27A]">
              {page ? `الْجُزْءُ ${juzTitle}` : ''}
            </span>
          </div>
        </header>

        {/* Double Emerald & Gold Portrait Frame */}
        <div
          className={`${
            isOpeningPage ? 'madinah-opening-frame' : 'madinah-outer-frame'
          } relative flex-1 flex flex-col justify-between px-4 sm:px-7 md:px-9 py-5 sm:py-7`}
        >
          {!isOpeningPage && (
            <>
              <MadinahCorner className="absolute top-1.5 right-1.5" />
              <MadinahCorner className="absolute top-1.5 left-1.5 -scale-x-100" />
              <MadinahCorner className="absolute bottom-1.5 right-1.5 -scale-y-100" />
              <MadinahCorner className="absolute bottom-1.5 left-1.5 -scale-x-100 -scale-y-100" />
            </>
          )}

          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--ink-secondary)] py-20">
              <Loader2 className="w-7 h-7 animate-spin text-[#1C5A3C] dark:text-[#57B385]" />
              <p className="text-xs sm:text-sm">جارٍ فتح صفحة {toArabicDigits(pageNumber)} من مصحف المدينة...</p>
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center py-20 px-4">
              <p className="text-sm text-[var(--status-err)]">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[40px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs font-medium hover:bg-[#15482F] transition-colors"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : page ? (
            <div
              className={`flex-1 flex flex-col ${
                isOpeningPage ? 'justify-center py-4 sm:py-8' : 'justify-between'
              } gap-2`}
            >
              {surahRuns.map((run) => (
                <div
                  key={`${run.surahNumber}-${run.items[0].indexOnPage}`}
                  className={isOpeningPage ? 'space-y-4 text-center' : 'space-y-2.5'}
                >
                  {run.startsHere && (
                    <div className="space-y-2.5">
                      <MadinahSurahBanner
                        name={run.surahName}
                        revelationType={run.revelationType}
                        numberOfAyahs={run.numberOfAyahs}
                      />
                      {run.bismillahBefore && (
                        <p className="text-center font-quran text-[22px] sm:text-[26px] text-[#14231C] dark:text-[#EBF1EE] leading-relaxed">
                          {BISMILLAH}
                        </p>
                      )}
                    </div>
                  )}

                  <div
                    className={`${
                      isOpeningPage ? 'text-center' : 'madinah-page-text'
                    } font-quran text-[20px] sm:text-[23.5px] md:text-[25.5px] ${
                      isOpeningPage ? 'leading-[2.55]' : 'leading-[2.26]'
                    } text-[#141B17] dark:text-[#EDF2EE]`}
                  >
                    {run.items.map(({ ayah, indexOnPage }) => renderAyahInline(ayah, indexOnPage))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Centered Arabic-Indic Page Number Underneath Frame (classic Madinah footer) */}
        <footer className="pt-3 flex items-center justify-center">
          <span
            className="inline-flex items-center justify-center min-w-[46px] h-7 px-3 text-xs sm:text-sm font-bold text-[#184E34] dark:text-[#E8C57B] tracking-wide"
            aria-label={`صفحة ${pageNumber} من 604`}
          >
            {toArabicDigits(pageNumber)}
          </span>
        </footer>
      </article>

      {/* Page Navigation Bar & Jump-to-Page (1–604) */}
      <div className="max-w-[680px] mx-auto flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => onChangePage(pageNumber - 1)}
            className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] whitespace-nowrap"
          >
            <ChevronRight className="w-4 h-4" />
            <span>الصفحة السابقة</span>
          </button>

          <button
            type="button"
            disabled={pageNumber >= 604}
            onClick={() => onChangePage(pageNumber + 1)}
            className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40 hover:bg-[var(--bg-subtle)] whitespace-nowrap"
          >
            <span>الصفحة التالية</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleJumpSubmit} className="inline-flex items-center gap-2">
          <label htmlFor="madinah-page-jump" className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
            انتقال للصفحة:
          </label>
          <input
            id="madinah-page-jump"
            type="number"
            min={1}
            max={604}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            className="w-16 min-h-[38px] px-2 text-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-xs text-[var(--ink-primary)] focus:outline-none focus:border-[#1C5A3C]"
          />
          <button
            type="submit"
            className="min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] whitespace-nowrap"
          >
            انتقل
          </button>
          <span className="text-xs font-mono-num text-[var(--ink-muted)]">/ 604</span>
        </form>
      </div>

      {/* Tajweed Legend Key */}
      {showTajweedColors && (
        <div className="max-w-[680px] mx-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs pt-1 px-2">
          {TAJWEED_LEGEND_ITEMS.map((item) => (
            <span
              key={item.cat}
              className={`${getTajweedClassName(item.cat)} font-semibold`}
              title={item.desc}
            >
              {item.label} <span className="font-normal text-[var(--ink-muted)]">({item.desc})</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

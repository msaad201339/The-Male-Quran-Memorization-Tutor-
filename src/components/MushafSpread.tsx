import { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Eye, BookOpen } from 'lucide-react';
import type { AyahData, LearnerAudience, RecallMode, SurahDetail } from '../types/quran';
import { BISMILLAH } from '../data/starterSurahs';
import { getFirstLetterCue, tokenizeMushafDisplayWords } from '../lib/arabic';
import {
  classifyWordTajweed,
  getTajweedClassName,
  TAJWEED_LEGEND_ITEMS,
  toArabicDigits,
  type MushafPage,
} from '../lib/tajweed';

interface MushafSpreadProps {
  surah: SurahDetail;
  pages: MushafPage[];
  spreadIndex: number; // 0-based index of spread pair (2 pages per spread)
  onChangeSpread: (nextSpread: number) => void;
  activeAyahNumber: number;
  onSelectAyah: (ayahNumber: number) => void;
  revealMode: 'all' | 'sequential' | 'custom';
  revealedUpToAyah: number;
  onRevealNextAyah: () => void;
  recallMode: RecallMode;
  revealedWordKeys: Set<string>;
  onToggleRevealWord: (key: string) => void;
  showTajweedColors: boolean;
  showTajweedLabels: boolean;
  audience: LearnerAudience;
  onNextSurah?: () => void;
  hasNextSurah?: boolean;
}

/**
 * Ornate calligraphic octagon/rosette medallion for Ayah numbers (mirrors the attached Mushaf reference).
 */
function AyahRosette({ number, active }: { number: number; active?: boolean }) {
  const digits = toArabicDigits(number);
  return (
    <span
      className={`inline-flex items-center justify-center relative mx-1.5 align-middle select-none transition-transform ${
        active ? 'scale-110' : ''
      }`}
      style={{ width: '1.75em', height: '1.75em', verticalAlign: 'middle' }}
      aria-label={`آية ${number}`}
    >
      <svg
        viewBox="0 0 40 40"
        className="w-full h-full absolute inset-0"
        aria-hidden="true"
      >
        <path
          d="M20 2 L24.5 7 L31 6.5 L32 13 L38 16.5 L35.5 22.5 L38 28.5 L32 31 L29.5 37 L23 36 L20 39 L17 36 L10.5 37 L8 31 L2 28.5 L4.5 22.5 L2 16.5 L8 13 L9 6.5 L15.5 7 Z"
          fill={active ? '#C89352' : '#2A6F9E'}
          opacity={active ? 0.96 : 0.9}
        />
        <circle
          cx="20"
          cy="20.5"
          r="12.5"
          className="fill-[#FFFDF7] dark:fill-[#111C1B]"
          stroke="#C89352"
          strokeWidth="1.2"
        />
      </svg>
      <span
        className={`relative z-10 font-bold leading-none ${
          active ? 'text-[#8E5B1E] dark:text-[#E8C178]' : 'text-[#1E567E] dark:text-[#9FD0EE]'
        }`}
        style={{
          fontSize: digits.length >= 3 ? '0.42em' : '0.5em',
          fontFamily: "'Readex Pro', system-ui, sans-serif",
        }}
      >
        {digits}
      </span>
    </span>
  );
}

/**
 * Corner floral geometric medallion inside the illuminated Mushaf frame.
 */
function CornerMedallion({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 44 44"
      className={`w-8 h-8 md:w-10 md:h-10 pointer-events-none select-none ${className || ''}`}
      aria-hidden="true"
    >
      <path d="M2 2 H28 C20 10 10 20 2 28 Z" fill="rgba(42,111,158,0.16)" />
      <path d="M4 4 L22 4 C14 10 10 14 4 22 Z" fill="none" stroke="#2A6F9E" strokeWidth="1.4" />
      <circle cx="11" cy="11" r="4" fill="#C89352" opacity="0.85" />
      <circle cx="11" cy="11" r="1.8" fill="#FFFDF7" />
      <circle cx="23" cy="6" r="1.8" fill="#2A6F9E" opacity="0.7" />
      <circle cx="6" cy="23" r="1.8" fill="#2A6F9E" opacity="0.7" />
    </svg>
  );
}

export function MushafSpread({
  surah,
  pages,
  spreadIndex,
  onChangeSpread,
  activeAyahNumber,
  onSelectAyah,
  revealMode,
  revealedUpToAyah,
  onRevealNextAyah,
  recallMode,
  revealedWordKeys,
  onToggleRevealWord,
  showTajweedColors,
  showTajweedLabels,
  audience,
  onNextSurah,
  hasNextSurah,
}: MushafSpreadProps) {
  const totalSpreads = Math.max(1, Math.ceil(pages.length / 2));
  const safeSpread = Math.max(0, Math.min(totalSpreads - 1, spreadIndex));
  const rightPage = pages[safeSpread * 2];
  const leftPage = pages[safeSpread * 2 + 1];

  const isKids = audience === 'kids';

  function isAyahRevealed(ayahNumber: number): boolean {
    if (revealMode === 'all') return true;
    return ayahNumber <= revealedUpToAyah;
  }

  function isWordHidden(ayahNumber: number, wordIdx: number, key: string): boolean {
    if (revealedWordKeys.has(key)) return false;
    if (recallMode === 'full') return false;
    if (recallMode === 'hidden') return true;
    if (recallMode === 'cloze') return (wordIdx + ayahNumber) % 3 === 0;
    return false;
  }

  function renderAyahInline(ayah: AyahData) {
    const isActive = ayah.numberInSurah === activeAyahNumber;
    const revealed = isAyahRevealed(ayah.numberInSurah);

    if (!revealed) {
      return (
        <button
          key={ayah.numberInSurah}
          type="button"
          onClick={() => {
            onSelectAyah(ayah.numberInSurah);
            if (ayah.numberInSurah === revealedUpToAyah + 1) {
              onRevealNextAyah();
            }
          }}
          className="inline-flex items-center gap-1.5 mx-1.5 my-1 px-3 py-1 rounded-xl border border-dashed border-[#2A6F9E]/45 bg-[#2A6F9E]/6 dark:bg-[#4A8FB5]/10 text-xs font-sans text-[#1E567E] dark:text-[#89C2E3] hover:bg-[#2A6F9E]/12 transition-colors align-middle"
          title="اضغط لإظهار الآية"
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>آية {toArabicDigits(ayah.numberInSurah)}</span>
        </button>
      );
    }

    const tokens = tokenizeMushafDisplayWords(ayah.text);

    return (
      <span
        key={ayah.numberInSurah}
        onClick={() => onSelectAyah(ayah.numberInSurah)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectAyah(ayah.numberInSurah);
          }
        }}
        className={`inline cursor-pointer rounded-lg px-1 py-0.5 transition-colors ${
          isActive
            ? 'bg-[#F5E8C8]/75 dark:bg-[#3A3018]/75 ring-1 ring-[#C89352]/40'
            : 'hover:bg-[#F5E8C8]/35 dark:hover:bg-[#2A2416]/45'
        }`}
      >
        {tokens.map((word, wIdx) => {
          const key = `${ayah.numberInSurah}:${wIdx}`;
          const hidden = isWordHidden(ayah.numberInSurah, wIdx, key);
          const firstLetter = recallMode === 'first-letter' && !revealedWordKeys.has(key);

          if (hidden) {
            return (
              <button
                key={key}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onToggleRevealWord(key);
                }}
                className="inline-flex items-center justify-center mx-1 px-2.5 h-8 rounded-lg bg-[#2A6F9E]/12 dark:bg-[#4A8FB5]/20 border border-dashed border-[#2A6F9E]/45 text-[11px] font-sans text-[#1E567E] dark:text-[#9FD0EE] align-middle"
                title="اضغط لكشف الكلمة"
              >
                ؟
              </button>
            );
          }

          if (firstLetter) {
            return (
              <button
                key={key}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onToggleRevealWord(key);
                }}
                className="inline mx-1 px-1.5 rounded bg-[#2A6F9E]/10 dark:bg-[#4A8FB5]/15 text-[#1E567E] dark:text-[#9FD0EE]"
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
                key={key}
                onClick={(ev) => {
                  if (recallMode !== 'full') {
                    ev.stopPropagation();
                    onToggleRevealWord(key);
                  }
                }}
                className={`inline-block relative mx-[0.1em] ${tjClass}`}
                title={analysis.label || undefined}
              >
                {showTajweedLabels && analysis.label && (
                  <span
                    aria-hidden="true"
                    className="block text-center text-[9px] leading-none font-sans font-medium opacity-80 -mb-2.5 select-none"
                  >
                    {analysis.label}
                  </span>
                )}
                <span>{word}</span>
              </span>
            );
          }

          return (
            <span
              key={key}
              onClick={(ev) => {
                if (recallMode !== 'full') {
                  ev.stopPropagation();
                  onToggleRevealWord(key);
                }
              }}
              className="inline mx-[0.12em]"
            >
              {word}
            </span>
          );
        })}
        <AyahRosette number={ayah.numberInSurah} active={isActive} />
      </span>
    );
  }

  function renderIlluminatedPage(page: MushafPage | undefined, side: 'right' | 'left') {
    const pageNumDisplay = page ? toArabicDigits(page.pageNumber) : toArabicDigits(safeSpread * 2 + (side === 'right' ? 1 : 2));

    return (
      <div
        className={`mushaf-page ${
          side === 'right' ? 'mushaf-page-right' : 'mushaf-page-left'
        } relative p-3 sm:p-5 md:p-6 flex flex-col min-h-[460px] lg:min-h-[600px]`}
      >
        {/* Outer Decorative Lace Strip */}
        <div className="mushaf-lace-border rounded-sm p-[3px] flex-1 flex flex-col">
          {/* Double Illuminated Frame */}
          <div className="mushaf-ornate-frame relative bg-[#FFFDF7] dark:bg-[#111C1B] flex-1 flex flex-col px-4 sm:px-6 md:px-7 py-4 md:py-5">
            {/* Corner Geometric Rosettes */}
            <CornerMedallion className="absolute top-1 right-1" />
            <CornerMedallion className="absolute top-1 left-1 -scale-x-100" />
            <CornerMedallion className="absolute bottom-1 right-1 -scale-y-100" />
            <CornerMedallion className="absolute bottom-1 left-1 -scale-x-100 -scale-y-100" />

            {/* Running Header (الجزء & اسم السورة) */}
            <div className="relative z-10 flex items-center justify-between text-xs md:text-sm font-semibold text-[#1E567E] dark:text-[#89C2E3] border-b border-[#C89352]/40 pb-2 mb-4 px-5">
              <span>الجزء {toArabicDigits(surah.juz)}</span>
              <span>{surah.name}</span>
            </div>

            {page ? (
              <div className="flex-1 flex flex-col justify-start">
                {/* Illuminated Surah Title Cartouche on First Page */}
                {page.startsSurah && (
                  <div className="mb-4 space-y-3">
                    <div className="relative rounded-xl border border-[#C89352]/70 bg-gradient-to-l from-[#E9F2F7] via-[#FFF9EC] to-[#E9F2F7] dark:from-[#152831] dark:via-[#1F241D] dark:to-[#152831] px-4 py-2 text-center">
                      <p className="font-quran text-2xl md:text-[26px] leading-snug text-[#163B54] dark:text-[#E8D2A2]">
                        {surah.name}
                      </p>
                      <p className="text-[11px] font-sans text-[#5A6D77] dark:text-[#A8B9B6] mt-0.5">
                        {surah.revelationType} · آياتها {toArabicDigits(surah.numberOfAyahs)}
                      </p>
                    </div>

                    {surah.bismillahBefore && (
                      <p className="text-center font-quran text-xl md:text-2xl text-[#1D3542] dark:text-[#E7ECEA] leading-relaxed">
                        {BISMILLAH}
                      </p>
                    )}
                  </div>
                )}

                {/* Justified Mushaf Verses Body */}
                <div
                  className={`mushaf-text-justify font-quran text-[24px] sm:text-[27px] md:text-[29px] ${
                    showTajweedColors && showTajweedLabels ? 'leading-[2.95]' : 'leading-[2.45]'
                  } text-[#161B1D] dark:text-[#EDF1EF] my-auto`}
                >
                  {page.ayahs.map((ayah) => renderAyahInline(ayah))}
                </div>
              </div>
            ) : (
              /* Companion Facing Page when a short Surah fits on 1 page */
              <div className="flex-1 flex flex-col justify-between py-4 px-2 text-center space-y-6">
                <div className="space-y-2 mt-4">
                  <div className="w-12 h-12 rounded-full mx-auto bg-[#E9F2F7] dark:bg-[#173038] flex items-center justify-center text-[#2A6F9E] dark:text-[#89C2E3]">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <h3 className="font-quran text-2xl text-[#163B54] dark:text-[#E8D2A2]">
                    {isKids ? 'خلاصة السورة للصغار' : 'مقصد السورة وخطتها'}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#42555E] dark:text-[#B9C9C5] max-w-sm mx-auto">
                    {(isKids ? surah.overviewKids : surah.overviewAdults) ||
                      surah.theme ||
                      'اضغط على أي آية في الصفحة المقابلة للاستماع إليها وقراءة معناها وتفسيرها الميسّر.'}
                  </p>
                </div>

                {surah.structureSteps && surah.structureSteps.length > 0 && (
                  <div className="text-right space-y-2 max-w-sm mx-auto w-full border-t border-[#C89352]/30 pt-4">
                    <p className="text-xs font-semibold text-[#1E567E] dark:text-[#89C2E3] text-center mb-2">
                      محاور الحفظ المتسلسل
                    </p>
                    {surah.structureSteps.map((step, i) => (
                      <div
                        key={step}
                        className="flex items-center gap-2.5 text-xs text-[#2B3D44] dark:text-[#D1DDD9] bg-[#F5F1E6]/80 dark:bg-[#172524] rounded-lg px-3 py-2"
                      >
                        <span className="font-mono-num font-bold text-[#9C762F] dark:text-[#D4AE60] shrink-0">
                          {toArabicDigits(i + 1)}
                        </span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}

                {hasNextSurah && onNextSurah && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={onNextSurah}
                      className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl bg-[#2A6F9E] text-white text-xs font-medium hover:bg-[#1E567E] transition-colors"
                    >
                      <span>الانتقال إلى السورة التالية</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Centered Page Number Emblem Breaking Bottom Frame */}
            <div className="relative z-10 mt-4 pt-2 flex justify-center">
              <span className="inline-flex items-center justify-center min-w-[44px] h-7 px-3 rounded-full border border-[#C89352]/70 bg-[#FFFDF7] dark:bg-[#111C1B] text-xs font-bold text-[#1E567E] dark:text-[#E8D2A2]">
                {pageNumDisplay}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pageLabel = useMemo(() => {
    if (leftPage) {
      return `صفحتا ${toArabicDigits(rightPage?.pageNumber || 1)} – ${toArabicDigits(leftPage.pageNumber)} من ${toArabicDigits(pages.length)}`;
    }
    return `صفحة ${toArabicDigits(rightPage?.pageNumber || 1)} من ${toArabicDigits(pages.length)}`;
  }, [leftPage, rightPage, pages.length]);

  return (
    <div className="space-y-4">
      {/* Open-Book Cover & Two-Page Spread */}
      <div className="mushaf-book-cover rounded-2xl p-2 sm:p-3 md:p-4">
        <div className="relative rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#C89352]/40">
          {/* Right Page (in RTL: first column displayed on the right) */}
          {renderIlluminatedPage(rightPage, 'right')}
          {/* Left Page (continuation page or companion reflection page) */}
          {renderIlluminatedPage(leftPage, 'left')}

          {/* Subtle Center Spine Divider Line on Desktop */}
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] bg-gradient-to-b from-[#0D3C4A]/15 via-[#0D3C4A]/30 to-[#0D3C4A]/15"
          />
        </div>
      </div>

      {/* Bottom Book Navigation & Tajweed Key */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        {totalSpreads > 1 ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeSpread === 0}
              onClick={() => onChangeSpread(safeSpread - 1)}
              className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40 hover:bg-[var(--bg-subtle)]"
            >
              <ChevronRight className="w-4 h-4" />
              <span>الصفحة السابقة</span>
            </button>
            <span className="text-xs text-[var(--ink-muted)] px-2">{pageLabel}</span>
            <button
              type="button"
              disabled={safeSpread >= totalSpreads - 1}
              onClick={() => onChangeSpread(safeSpread + 1)}
              className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] disabled:opacity-40 hover:bg-[var(--bg-subtle)]"
            >
              <span>الصفحة التالية</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <span className="text-xs text-[var(--ink-muted)]">
            {revealMode === 'all'
              ? 'اضغط على أي آية للتحديد والتلاوة وفهم معناها'
              : `المعروض الآن: ${toArabicDigits(Math.min(revealedUpToAyah, surah.ayahs.length))} من ${toArabicDigits(surah.ayahs.length)} آيات`}
          </span>
        )}

        {showTajweedColors && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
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
    </div>
  );
}

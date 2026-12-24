import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import type { QcfPageData, QcfPageLine, QcfWord } from '../types/qcf';
import type { RecallMode, SurahSummary } from '../types/quran';
import { BISMILLAH } from '../data/starterSurahs';
import { SAJDA_POSITIONS } from '../data/mushafMetadata';
import { RUB_START_BY_VERSE, type RubStartInfo } from '../data/rubStarts';
import { isAllahNameToken, lookupGharibWord, type GharibEntry } from '../data/gharibWords';
import {
  buildPageWordTajweedMap,
  toArabicDigits,
  type WordTajweedInfo,
} from '../lib/tajweed';
import { getQcfWordKey, type LiveWordStatus } from '../lib/liveMatcher';
import {
  buildQcfMutashabihatWordMap,
  getCachedMutashabihatPage,
  getMutashabihatColor,
  loadMutashabihatPage,
  normalizeQuranWord,
  prefetchMutashabihatNeighbors,
  type MutashabihatMatch,
  type MutashabihatPageData,
} from '../lib/mutashabihat';

const JUZ_ARABIC_NAMES: Record<number, string> = {
  1: 'الجزء الأول',
  2: 'الجزء الثاني',
  3: 'الجزء الثالث',
  4: 'الجزء الرابع',
  5: 'الجزء الخامس',
  6: 'الجزء السادس',
  7: 'الجزء السابع',
  8: 'الجزء الثامن',
  9: 'الجزء التاسع',
  10: 'الجزء العاشر',
  11: 'الجزء الحادي عشر',
  12: 'الجزء الثاني عشر',
  13: 'الجزء الثالث عشر',
  14: 'الجزء الرابع عشر',
  15: 'الجزء الخامس عشر',
  16: 'الجزء السادس عشر',
  17: 'الجزء السابع عشر',
  18: 'الجزء الثامن عشر',
  19: 'الجزء التاسع عشر',
  20: 'الجزء العشرون',
  21: 'الجزء الحادي والعشرون',
  22: 'الجزء الثاني والعشرون',
  23: 'الجزء الثالث والعشرون',
  24: 'الجزء الرابع والعشرون',
  25: 'الجزء الخامس والعشرون',
  26: 'الجزء السادس والعشرون',
  27: 'الجزء السابع والعشرون',
  28: 'الجزء الثامن والعشرون',
  29: 'الجزء التاسع والعشرون',
  30: 'الجزء الثلاثون',
};

// Module-level caches so fonts, page coordinates, and Tajweed maps load only once per session
const qcfPageCache = new Map<number, QcfPageData>();
const qcfPagePromises = new Map<number, Promise<QcfPageData>>();
const qcfTajweedCache = new Map<number, Record<string, WordTajweedInfo>>();
const loadedFontPages = new Set<number>();
const fontPromises = new Map<number, Promise<void>>();

// Persists an active Mutashabihat jump across page transitions so the list stays open
// and vividly highlights the matching phrase on the destination page.
interface PersistedMutJump {
  match: MutashabihatMatch;
  targetVerseKey: string;
  targetPage: number;
}
let persistedMutJump: PersistedMutJump | null = null;

async function loadQcfPageData(pageNumber: number): Promise<QcfPageData> {
  const cached = qcfPageCache.get(pageNumber);
  if (cached) return cached;

  const existing = qcfPagePromises.get(pageNumber);
  if (existing) return existing;

  const promise = (async () => {
    const resp = await fetch(`/api/quran/qcf/page/${pageNumber}`);
    const json = (await resp.json()) as { page?: QcfPageData; error?: string };
    if (!resp.ok || !json?.page) {
      throw new Error(json?.error || `تعذر تحميل بيانات الصفحة ${pageNumber}`);
    }
    qcfPageCache.set(pageNumber, json.page);
    return json.page;
  })();

  qcfPagePromises.set(pageNumber, promise);
  try {
    return await promise;
  } finally {
    qcfPagePromises.delete(pageNumber);
  }
}

async function ensureQcfFontLoaded(pageNumber: number): Promise<void> {
  if (loadedFontPages.has(pageNumber)) return;
  const existing = fontPromises.get(pageNumber);
  if (existing) return existing;

  const familyName = `QCF_P${pageNumber}`;
  const promise = (async () => {
    const fontFace = new FontFace(
      familyName,
      `url('/api/quran/qcf/font/${pageNumber}') format('woff2')`,
      { display: 'swap' }
    );
    const loaded = await fontFace.load();
    document.fonts.add(loaded);
    if (typeof document.fonts.ready?.then === 'function') {
      await document.fonts.ready;
    }
    loadedFontPages.add(pageNumber);
  })();

  fontPromises.set(pageNumber, promise);
  try {
    await promise;
  } finally {
    fontPromises.delete(pageNumber);
  }
}

const qcfTajweedPromises = new Map<number, Promise<Record<string, WordTajweedInfo>>>();

async function loadQcfTajweedMap(pageNumber: number): Promise<Record<string, WordTajweedInfo>> {
  const cached = qcfTajweedCache.get(pageNumber);
  if (cached) return cached;
  const existing = qcfTajweedPromises.get(pageNumber);
  if (existing) return existing;

  const promise = (async () => {
    const r = await fetch(`/api/quran/tajweed/page/${pageNumber}`);
    if (!r.ok) return {};
    const json = (await r.json()) as { verses?: Record<string, string> };
    if (!json?.verses) return {};
    const mapped = buildPageWordTajweedMap(json.verses);
    qcfTajweedCache.set(pageNumber, mapped);
    return mapped;
  })();

  qcfTajweedPromises.set(pageNumber, promise);
  try {
    return await promise;
  } finally {
    qcfTajweedPromises.delete(pageNumber);
  }
}

function prefetchNeighborPages(pageNumber: number) {
  const neighbors = [pageNumber + 1, pageNumber - 1].filter((p) => p >= 1 && p <= 604);
  for (const p of neighbors) {
    if (!qcfPageCache.has(p)) {
      void loadQcfPageData(p).catch(() => undefined);
    }
    if (!loadedFontPages.has(p)) {
      void ensureQcfFontLoaded(p).catch(() => undefined);
    }
    if (!qcfTajweedCache.has(p)) {
      void loadQcfTajweedMap(p).catch(() => undefined);
    }
  }
}

export interface QcfMadinahPageProps {
  pageNumber: number;
  allSurahs?: SurahSummary[];
  pageBg?: string;
  textColor?: string;
  highlightColor?: string;
  bookmarkColor?: string;
  darkMode?: boolean;
  activeAyahKey?: string;
  onSelectWord?: (word: QcfWord) => void;
  showNavBar?: boolean;
  onChangePage?: (nextPage: number) => void;
  compact?: boolean;
  className?: string;
  /** When true, page renders completely blank except ayah-end markers until each word is revealed by recitation */
  tasmiMode?: boolean;
  /** Optional map of word key (`${verse_key}:${position}`) -> live recitation status */
  wordStates?: Record<string, LiveWordStatus>;
  /** Hide Surah headers & Bismillah text while in strict blank-page Tasmi mode (keeps only ayah-end markers) */
  strictBlankMarkersOnly?: boolean;
  /** Fires whenever a QCF page finishes loading so callers can inspect the exact ordered word list */
  onPageLoaded?: (page: QcfPageData) => void;
  /** Position inside a two-page Arabic Mushaf spread (odd = right, even = left) for spine shading */
  spreadSide?: 'right' | 'left' | 'single';
  /** Enable official Quran Foundation Tajweed colors directly on the 15-line QCF V2 glyphs */
  showTajweedColors?: boolean;
  /** Highlight Gharib Quran words with dotted amber underline & click-to-explain */
  highlightGharib?: boolean;
  /** Highlight the Divine Name (الله / لله) */
  highlightAllahName?: boolean;
  /** Show Tajweed color legend underneath the Mushaf page */
  showLegend?: boolean;
  /** Callback when a user taps a highlighted Gharib word */
  onSelectGharib?: (word: string, entry: GharibEntry) => void;
  /** Sequential ayah reveal ('all' | 'sequential' | 'custom') */
  revealMode?: 'all' | 'sequential' | 'custom';
  /** Number of ayahs on this page to reveal (1-based) when revealMode !== 'all' */
  revealedUpToIndex?: number;
  /** Active recall mode ('full' | 'cloze' | 'first-letter' | 'hidden') */
  recallMode?: RecallMode;
  /** Keys of individually revealed words during active recall (`${verse_key}:${position}`) */
  revealedWordKeys?: Set<string>;
  /** Toggle individual word visibility during active recall */
  onToggleRevealWord?: (wordKey: string) => void;
  /** Mutashabihat Mushaf mode: colors ONLY parallel phrases repeating elsewhere in the Quran and shows matching locations on hover/tap */
  mutashabihatMode?: boolean;
  /** Optional minimum height (px) for balanced vertical proportion on tall mobile portrait screens */
  minHeightPx?: number;
  /** When true (mobile fullscreen), removes excess outer white margins so text scales evenly to screen edges */
  fullBleed?: boolean;
  /** When true (mobile portrait fullscreen), fills 100dvh vertically with balanced spacing between all 15 lines */
  fillViewportHeight?: boolean;
}

export function QcfMadinahPage({
  pageNumber,
  allSurahs = [],
  pageBg,
  textColor,
  highlightColor,
  bookmarkColor = '#B88E3B',
  darkMode = false,
  activeAyahKey,
  onSelectWord,
  showNavBar = false,
  onChangePage,
  compact = false,
  className = '',
  tasmiMode = false,
  wordStates,
  strictBlankMarkersOnly = false,
  onPageLoaded,
  spreadSide = 'single',
  showTajweedColors = false,
  highlightGharib = false,
  highlightAllahName = false,
  showLegend = false,
  onSelectGharib,
  revealMode = 'all',
  revealedUpToIndex = 999,
  recallMode = 'full',
  revealedWordKeys,
  onToggleRevealWord,
  mutashabihatMode = false,
  minHeightPx,
  fullBleed = false,
  fillViewportHeight = false,
}: QcfMadinahPageProps) {
  const [pageData, setPageData] = useState<QcfPageData | null>(() => qcfPageCache.get(pageNumber) ?? null);
  const [fontReady, setFontReady] = useState<boolean>(() => loadedFontPages.has(pageNumber));
  const [loading, setLoading] = useState<boolean>(
    () => !qcfPageCache.has(pageNumber) || !loadedFontPages.has(pageNumber)
  );
  const [error, setError] = useState<string>('');
  const [retryToken, setRetryToken] = useState(0);
  const [tajweedWordMap, setTajweedWordMap] = useState<Record<string, WordTajweedInfo>>(
    () => qcfTajweedCache.get(pageNumber) || {}
  );
  const [localGharibPopup, setLocalGharibPopup] = useState<{ word: string; entry: GharibEntry } | null>(null);
  const [mutData, setMutData] = useState<MutashabihatPageData | null>(() =>
    getCachedMutashabihatPage(pageNumber)
  );
  const [mutLoading, setMutLoading] = useState(false);
  const [mutError, setMutError] = useState('');
  const [hoveredMutMatch, setHoveredMutMatch] = useState<MutashabihatMatch | null>(null);
  const [pinnedMutMatch, setPinnedMutMatch] = useState<MutashabihatMatch | null>(() =>
    mutashabihatMode && persistedMutJump ? persistedMutJump.match : null
  );
  const [mutJumpTarget, setMutJumpTarget] = useState<PersistedMutJump | null>(() =>
    mutashabihatMode ? persistedMutJump : null
  );
  const [mutDockPos, setMutDockPos] = useState<'bottom' | 'top'>('bottom');
  const [activeRubInfo, setActiveRubInfo] = useState<(RubStartInfo & { verseKey: string }) | null>(null);
  const [pinnedRub, setPinnedRub] = useState(false);
  const [sajdaInfoOpen, setSajdaInfoOpen] = useState(false);
  const [pinnedSajda, setPinnedSajda] = useState(false);
  const mutHoverTimerRef = useRef<number | null>(null);
  const rubHoverTimerRef = useRef<number | null>(null);
  const sajdaHoverTimerRef = useRef<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const linesContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [containerWidth, setContainerWidth] = useState(0);

  // Load official Quran Foundation Tajweed rules in parallel via shared cache for instant coloring
  useEffect(() => {
    if (!showTajweedColors) return;
    const cached = qcfTajweedCache.get(pageNumber);
    if (cached) {
      setTajweedWordMap(cached);
      return;
    }
    let cancelled = false;
    void loadQcfTajweedMap(pageNumber)
      .then((mapped) => {
        if (!cancelled && Object.keys(mapped).length > 0) {
          setTajweedWordMap(mapped);
        }
      })
      .catch(() => {
        // Keep base ink rendering cleanly on transient errors
      });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, showTajweedColors]);

  // Load authoritative Mutashabihat matches for this page when mutashabihatMode is enabled
  useEffect(() => {
    if (!mutashabihatMode) {
      setHoveredMutMatch(null);
      setPinnedMutMatch(null);
      setMutJumpTarget(null);
      persistedMutJump = null;
      setMutError('');
      return;
    }
    const cached = getCachedMutashabihatPage(pageNumber);
    if (cached) {
      setMutData(cached);
      setMutLoading(false);
      setMutError('');
      prefetchMutashabihatNeighbors(pageNumber);
      return;
    }
    let cancelled = false;
    setMutLoading(true);
    setMutError('');
    void loadMutashabihatPage(pageNumber)
      .then((res) => {
        if (cancelled) return;
        setMutData(res);
        setMutLoading(false);
        prefetchMutashabihatNeighbors(pageNumber);
      })
      .catch((err) => {
        if (cancelled) return;
        setMutError(err instanceof Error ? err.message : 'تعذر تحميل المتشابهات.');
        setMutLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, mutashabihatMode]);

  useEffect(() => {
    setLocalGharibPopup(null);
    setActiveRubInfo(null);
    setPinnedRub(false);
    setSajdaInfoOpen(false);
    setPinnedSajda(false);
    setHoveredMutMatch(null);
    if (mutashabihatMode && persistedMutJump) {
      setPinnedMutMatch(persistedMutJump.match);
      setMutJumpTarget(persistedMutJump);
    } else {
      setPinnedMutMatch(null);
      setMutJumpTarget(null);
    }
  }, [pageNumber, mutashabihatMode]);

  const mutWordMap = useMemo(
    () => (mutashabihatMode ? buildQcfMutashabihatWordMap(pageData, mutData) : {}),
    [mutashabihatMode, pageData, mutData]
  );

  // Compute exact QCF word keys on this page belonging to a cross-page Mutashabihat jump target
  const targetMutWordKeys = useMemo<Set<string>>(() => {
    const keys = new Set<string>();
    if (!mutashabihatMode || !mutJumpTarget || mutJumpTarget.targetPage !== pageNumber || !pageData) {
      return keys;
    }
    const verseWords: { key: string; norm: string }[] = [];
    for (const line of pageData.lines) {
      if (line.type !== 'words') continue;
      for (const w of line.words) {
        if (w.char_type_name === 'word' && w.verse_key === mutJumpTarget.targetVerseKey) {
          verseWords.push({ key: getQcfWordKey(w), norm: normalizeQuranWord(w.text_uthmani) });
        }
      }
    }
    if (verseWords.length === 0) return keys;
    const targetTokens = mutJumpTarget.match.normTokens.filter(Boolean);
    let matchedSpan = false;
    if (targetTokens.length > 0 && targetTokens.length <= verseWords.length) {
      for (let i = 0; i <= verseWords.length - targetTokens.length; i++) {
        let ok = true;
        for (let k = 0; k < targetTokens.length; k++) {
          if (verseWords[i + k].norm !== targetTokens[k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let k = 0; k < targetTokens.length; k++) {
            keys.add(verseWords[i + k].key);
          }
          matchedSpan = true;
          break;
        }
      }
    }
    if (!matchedSpan) {
      // Partial token fallback so matching words still light up clearly
      const tokenSet = new Set(targetTokens);
      for (const vw of verseWords) {
        if (vw.norm && tokenSet.has(vw.norm)) keys.add(vw.key);
      }
      if (keys.size === 0) {
        for (const vw of verseWords) keys.add(vw.key);
      }
    }
    return keys;
  }, [mutashabihatMode, mutJumpTarget, pageNumber, pageData]);

  // Smoothly scroll jumped Mutashabihat target into view & dock panel away from it so it never covers the ayah
  useEffect(() => {
    if (!mutashabihatMode || !mutJumpTarget || mutJumpTarget.targetPage !== pageNumber || loading || !fontReady) {
      return;
    }
    const timer = window.setTimeout(() => {
      const targetEl = containerRef.current?.querySelector('[data-mut-target="true"]') as HTMLElement | null;
      if (!targetEl) return;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        const rect = targetEl.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        setMutDockPos(centerY > window.innerHeight * 0.48 ? 'top' : 'bottom');
      }, 260);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [mutashabihatMode, mutJumpTarget, pageNumber, loading, fontReady]);

  const activeMutMatch = pinnedMutMatch || hoveredMutMatch;

  function scheduleClearHoverMut() {
    if (mutHoverTimerRef.current) window.clearTimeout(mutHoverTimerRef.current);
    mutHoverTimerRef.current = window.setTimeout(() => {
      setHoveredMutMatch(null);
    }, 180);
  }

  function cancelClearHoverMut() {
    if (mutHoverTimerRef.current) {
      window.clearTimeout(mutHoverTimerRef.current);
      mutHoverTimerRef.current = null;
    }
  }

  function scheduleClearRub() {
    if (pinnedRub) return;
    if (rubHoverTimerRef.current) window.clearTimeout(rubHoverTimerRef.current);
    rubHoverTimerRef.current = window.setTimeout(() => setActiveRubInfo(null), 160);
  }

  function cancelClearRub() {
    if (rubHoverTimerRef.current) {
      window.clearTimeout(rubHoverTimerRef.current);
      rubHoverTimerRef.current = null;
    }
  }

  function scheduleClearSajda() {
    if (pinnedSajda) return;
    if (sajdaHoverTimerRef.current) window.clearTimeout(sajdaHoverTimerRef.current);
    sajdaHoverTimerRef.current = window.setTimeout(() => setSajdaInfoOpen(false), 160);
  }

  function cancelClearSajda() {
    if (sajdaHoverTimerRef.current) {
      window.clearTimeout(sajdaHoverTimerRef.current);
      sajdaHoverTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      if (mutHoverTimerRef.current) window.clearTimeout(mutHoverTimerRef.current);
      if (rubHoverTimerRef.current) window.clearTimeout(rubHoverTimerRef.current);
      if (sajdaHoverTimerRef.current) window.clearTimeout(sajdaHoverTimerRef.current);
    };
  }, []);

  // Build 1-based ayah order index per page for sequential reveal mode
  const verseOrderIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!pageData) return map;
    let idx = 0;
    for (const line of pageData.lines) {
      if (line.type !== 'words') continue;
      for (const w of line.words) {
        if (!map.has(w.verse_key)) {
          idx += 1;
          map.set(w.verse_key, idx);
        }
      }
    }
    return map;
  }, [pageData]);

  const surahNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of allSurahs) {
      map.set(s.number, s.name);
    }
    return map;
  }, [allSurahs]);

  useEffect(() => {
    let cancelled = false;
    setError('');

    const hasData = qcfPageCache.has(pageNumber);
    const hasFont = loadedFontPages.has(pageNumber);
    if (hasData) {
      const cachedPage = qcfPageCache.get(pageNumber)!;
      setPageData(cachedPage);
      onPageLoaded?.(cachedPage);
    } else {
      setPageData(null);
    }
    setFontReady(hasFont);
    setLoading(!hasData || !hasFont);

    async function load() {
      try {
        const [data] = await Promise.all([
          loadQcfPageData(pageNumber),
          ensureQcfFontLoaded(pageNumber),
        ]);
        if (cancelled) return;
        setPageData(data);
        onPageLoaded?.(data);
        setFontReady(true);
        setLoading(false);
        prefetchNeighborPages(pageNumber);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'تعذر تحميل صفحة مصحف المدينة.');
        setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, retryToken]);

  // Track rendered container width so auto-fit re-runs cleanly on resize / orientation switch
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width || 0;
      setContainerWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // In normal mode: exact measured scanned Madinah Mushaf box (83.0% width, 8.5% symmetric margins).
  // In mobile fullscreen (fullBleed): trims outer margins to 1.6% per side (96.8% text width) so text scales evenly to screen edges!
  const marginRatio = fullBleed ? 0.032 : 0.17;
  const estimatedFrameW = containerWidth > 0 ? containerWidth * (1 - marginRatio) : 0;
  const targetUniformPx = useMemo(() => {
    if (!pageData || estimatedFrameW <= 0) return null;
    if (pageData.is_opening_page) {
      return Math.max(18, Math.min(200, estimatedFrameW / 11.4));
    }
    return Math.max(14, Math.min(180, estimatedFrameW / 13.4));
  }, [pageData, estimatedFrameW]);

  // Exact binary-search uniform fit (10 steps = sub-0.2px accuracy at ANY screen size from 320px phone to 1440px spread)
  useLayoutEffect(() => {
    if (!pageData || !fontReady || loading) return;
    const wrapper = linesContainerRef.current;
    if (!wrapper) return;

    const frameW = wrapper.clientWidth || (containerWidth > 0 ? containerWidth * (1 - marginRatio) : 0);
    if (frameW <= 40) return;

    const isOpening = pageData.is_opening_page;
    const maxPx = isOpening
      ? Math.max(18, Math.min(200, frameW / 10.6))
      : Math.max(14, Math.min(180, frameW / 13.0));
    const minPx = isOpening ? Math.max(14, frameW / 17.5) : Math.max(10.5, frameW / 21.0);

    const lineEls = Array.from(lineRefs.current.values()).filter(
      (el) => el && el.isConnected && el.clientWidth > 20
    );
    if (lineEls.length === 0) return;

    const fitsAll = (px: number) => {
      for (const el of lineEls) {
        el.style.fontSize = `${px.toFixed(2)}px`;
      }
      // Measure pure sum of word button widths so flex justification & margin badges never skew overflow detection
      for (const el of lineEls) {
        let sumW = 0;
        for (let i = 0; i < el.children.length; i++) {
          sumW += (el.children[i] as HTMLElement).getBoundingClientRect().width;
        }
        if (sumW > el.getBoundingClientRect().width + 0.5) return false;
      }
      return true;
    };

    const solveUniformSize = () => {
      if (fitsAll(maxPx)) {
        return maxPx;
      }
      let lo = minPx;
      let hi = maxPx;
      for (let step = 0; step < 10; step++) {
        const mid = (lo + hi) / 2;
        if (fitsAll(mid)) lo = mid;
        else hi = mid;
      }
      for (const el of lineEls) {
        el.style.fontSize = `${lo.toFixed(2)}px`;
      }
      return lo;
    };

    const applyFit = () => {
      const uniformPx = solveUniformSize();
      // Safety micro-fit ONLY if a single extraordinarily dense line still exceeds column width
      for (const el of lineEls) {
        let lineSize = uniformPx;
        for (let g = 0; g < 10 && lineSize > minPx; g++) {
          let sumW = 0;
          for (let i = 0; i < el.children.length; i++) {
            sumW += (el.children[i] as HTMLElement).getBoundingClientRect().width;
          }
          if (sumW <= el.getBoundingClientRect().width + 0.5) break;
          lineSize = Math.max(minPx, lineSize - 0.5);
          el.style.fontSize = `${lineSize.toFixed(2)}px`;
        }
      }
    };

    applyFit();

    // Re-verify once on the next animation frame after Chromium finishes FontFace glyph rasterization
    let rafId = 0;
    rafId = window.requestAnimationFrame(() => {
      if (wrapper.clientWidth > 40) applyFit();
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pageData, fontReady, loading, containerWidth, compact, marginRatio, fullBleed, fillViewportHeight]);

  const effectiveBg = darkMode ? '#0F1816' : pageBg || '#FBF4E1';
  const effectiveInk = darkMode ? '#F4F8F5' : textColor || '#0D1410';
  const effectiveHighlight = darkMode
    ? 'rgba(200, 158, 74, 0.25)'
    : highlightColor || 'rgba(184, 142, 59, 0.22)';
  const fontFamily = fontReady ? `'QCF_P${pageNumber}', 'Amiri Quran', serif` : `'Amiri Quran', serif`;

  const pageSajdas = useMemo(
    () => SAJDA_POSITIONS.filter((sj) => sj.page === pageNumber),
    [pageNumber]
  );
  const hasSajdaOnPage = pageSajdas.length > 0;

  function formatFullSurahName(raw?: string, fallbackNum?: number): string {
    const clean = (raw || '').trim();
    if (!clean) return fallbackNum ? `سورة ${toArabicDigits(fallbackNum)}` : '';
    return clean.startsWith('سورة') ? clean : `سورة ${clean}`;
  }

  const headerSurahNames = useMemo(() => {
    if (!pageData) return '';
    return pageData.surah_numbers
      .map((num) => formatFullSurahName(surahNameMap.get(num), num))
      .join(' · ');
  }, [pageData, surahNameMap]);

  function getSurahTitle(surahNum?: number): string {
    if (!surahNum) return '';
    return formatFullSurahName(surahNameMap.get(surahNum), surahNum);
  }

  function formatRubLabel(info: RubStartInfo): string {
    const hizbAr = toArabicDigits(info.hizb);
    if (info.q === 1) return `بداية الحزب ${hizbAr}`;
    if (info.q === 2) return `ربع الحزب ${hizbAr}`;
    if (info.q === 3) return `نصف الحزب ${hizbAr}`;
    return `ثلاثة أرباع الحزب ${hizbAr}`;
  }

  function getRubShortLabel(info: RubStartInfo): string {
    if (info.q === 1) return 'حزب';
    if (info.q === 2) return 'ربع';
    if (info.q === 3) return 'نصف';
    return '٣/٤';
  }

  function getJuzForRub(rub: number): number {
    return Math.min(30, Math.max(1, Math.ceil(rub / 8)));
  }

  const pageWidthRef = containerWidth || 400;
  const rawOuterMargin = pageWidthRef * (fullBleed ? 0.016 : 0.085);
  const rubBadgeSize = fullBleed
    ? 26
    : Math.round(
        Math.min(48, Math.max(24, Math.min(rawOuterMargin - 2, pageWidthRef * 0.078)))
      );
  const rubOuterOffsetPx = fullBleed ? 0 : Math.round((rawOuterMargin + rubBadgeSize) / 2);

  // Proportional chrome typography matched directly to the scanned Madinah Mushaf (slightly larger when fullBleed)
  const chromeScale = fullBleed ? 1.12 : 1;
  const headerFontSizePx = Math.round(Math.max(11, Math.min(28, pageWidthRef * 0.036 * chromeScale)));
  const footerFontSizePx = Math.round(Math.max(11, Math.min(26, pageWidthRef * 0.034 * chromeScale)));
  const bannerFontSizePx = Math.round(Math.max(13, Math.min(32, pageWidthRef * 0.044 * chromeScale)));
  const bismillahFontSizePx = Math.round(Math.max(15, Math.min(44, pageWidthRef * 0.062 * chromeScale)));

  function renderSurahBanner(surahNum?: number, compactTop = false) {
    const title = getSurahTitle(surahNum);
    const palette = {
      mintLight: darkMode ? '#2f5247' : '#d9e8e2',
      mintDeep: darkMode ? '#4a7768' : '#a8c7bc',
      goldDeep: '#b09152',
      goldSoft: '#c7ae73',
      centerFill: darkMode ? '#0F1816' : '#ffffff',
    };

    return (
      <div
        className={`relative w-full flex items-center justify-center select-none ${
          compactTop ? 'h-[34px]' : 'h-[92%]'
        }`}
      >
        <svg
          viewBox="0 0 600 54"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="w-full h-full block"
        >
          {/* Outer harmonized band */}
          <rect x="0" y="3" width="600" height="48" rx="4" fill={palette.mintLight} />
          {/* Left & right ornamental wings */}
          <path d="M0,3 H146 L160,27 L146,51 H0 Z" fill={palette.mintDeep} />
          <path d="M600,3 H454 L440,27 L454,51 H600 Z" fill={palette.mintDeep} />
          {/* Subtle gold top & bottom double rules */}
          <line x1="0" y1="3" x2="600" y2="3" stroke={palette.goldDeep} strokeWidth="2" />
          <line x1="0" y1="7" x2="600" y2="7" stroke={palette.goldSoft} strokeWidth="1" />
          <line x1="0" y1="47" x2="600" y2="47" stroke={palette.goldSoft} strokeWidth="1" />
          <line x1="0" y1="51" x2="600" y2="51" stroke={palette.goldDeep} strokeWidth="2" />
          {/* Side gold diamond rosettes */}
          <polygon points="30,27 42,15 54,27 42,39" fill={palette.centerFill} stroke={palette.goldDeep} strokeWidth="1.5" />
          <circle cx="42" cy="27" r="4" fill={palette.goldSoft} />
          <polygon points="546,27 558,15 570,27 558,39" fill={palette.centerFill} stroke={palette.goldDeep} strokeWidth="1.5" />
          <circle cx="558" cy="27" r="4" fill={palette.goldSoft} />
          {/* Small inner diamonds */}
          <polygon points="88,27 98,17 108,27 98,37" fill="none" stroke={palette.goldDeep} strokeWidth="1.3" />
          <polygon points="492,27 502,17 512,27 502,37" fill="none" stroke={palette.goldDeep} strokeWidth="1.3" />
          {/* Empty white center cartouche designed for the approved Quran font overlay */}
          <path
            d="M150,7 H450 C464,7 472,18 472,27 C472,36 464,47 450,47 H150 C136,47 128,36 128,27 C128,18 136,7 150,7 Z"
            fill={palette.centerFill}
            stroke={palette.goldDeep}
            strokeWidth="1.5"
          />
          <path
            d="M152,11 H448 C459,11 466,20 466,27 C466,34 459,43 448,43 H152 C141,43 134,34 134,27 C134,20 141,11 152,11 Z"
            fill="none"
            stroke={palette.goldSoft}
            strokeWidth="0.9"
          />
        </svg>
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-quran leading-none whitespace-nowrap px-[20%]"
          style={{
            color: effectiveInk,
            fontSize: compactTop ? `${Math.round(bannerFontSizePx * 0.9)}px` : `${bannerFontSizePx}px`,
          }}
        >
          {title}
        </span>
      </div>
    );
  }

  function renderLine(line: QcfPageLine) {
    const isOpening = Boolean(pageData?.is_opening_page);

    if (line.type === 'surah_header') {
      if (tasmiMode && strictBlankMarkersOnly) {
        return (
          <div
            key={`ln-${line.line_number}`}
            aria-hidden="true"
            className="w-full shrink-0"
            style={{ height: isOpening ? '1.8rem' : '6.6667%' }}
          />
        );
      }
      return (
        <div
          key={`ln-${line.line_number}`}
          className="w-full flex items-center justify-center shrink-0"
          style={{ height: isOpening ? 'auto' : '6.6667%' }}
        >
          {renderSurahBanner(line.surah_number)}
        </div>
      );
    }

    if (line.type === 'bismillah') {
      if (tasmiMode && strictBlankMarkersOnly) {
        return (
          <div
            key={`ln-${line.line_number}`}
            aria-hidden="true"
            className="w-full shrink-0"
            style={{ height: isOpening ? '1.5rem' : '6.6667%' }}
          />
        );
      }
      return (
        <div
          key={`ln-${line.line_number}`}
          className="w-full flex items-center justify-center shrink-0"
          style={{ height: isOpening ? 'auto' : '6.6667%' }}
        >
          <span
            className="font-quran leading-none whitespace-nowrap"
            style={{
              color: effectiveInk,
              fontSize: `${bismillahFontSizePx}px`,
            }}
          >
            {BISMILLAH}
          </span>
        </div>
      );
    }

    if (line.type === 'empty' || line.words.length === 0) {
      return (
        <div
          key={`ln-${line.line_number}`}
          aria-hidden="true"
          className="w-full"
          style={{ height: isOpening ? '0' : '6.6667%' }}
        />
      );
    }

    // Opening pages 1–2 center inside the illuminated frame.
    // On regular 15-line pages (3–604): justify full lines cleanly, and center short surah-closing lines
    // (<= 6 words, e.g. الإخلاص، الفلق، الناس، النصر، المسد، الفجر، إلخ) so words NEVER stretch with ugly gaps!
    const nextLine = pageData?.lines.find((l) => l.line_number === line.line_number + 1);
    const wordCount = line.words.filter((w) => w.char_type_name === 'word').length;
    const isSurahEnd = !nextLine || nextLine.type === 'surah_header' || nextLine.type === 'empty';
    const isSurahClosingShortLine = isSurahEnd && wordCount <= 6;
    const shouldCenter = isOpening || isSurahClosingShortLine || (wordCount <= 3 && isSurahEnd);

    const lineRubStarts: Array<RubStartInfo & { verseKey: string }> = [];
    if (!isOpening && !(tasmiMode && strictBlankMarkersOnly)) {
      const seenLineRub = new Set<string>();
      for (const w of line.words) {
        if (w.char_type_name === 'word' && w.position === 1 && !seenLineRub.has(w.verse_key)) {
          const info = RUB_START_BY_VERSE[w.verse_key];
          if (info) {
            seenLineRub.add(w.verse_key);
            lineRubStarts.push({ ...info, verseKey: w.verse_key });
          }
        }
      }
    }
    const isOddPageLine = pageNumber % 2 === 1;

    return (
      <div
        key={`ln-${line.line_number}`}
        className="relative w-full shrink-0"
        style={{ height: isOpening ? 'auto' : '6.6667%' }}
      >
        {lineRubStarts.length > 0 && (
          <div
            className={`absolute z-20 flex flex-col items-center gap-0.5 select-none ${
              fullBleed ? '-top-3.5' : 'top-1/2 -translate-y-1/2'
            }`}
            style={
              fullBleed
                ? isOddPageLine
                  ? { right: '-2px' }
                  : { left: '-2px' }
                : isOddPageLine
                  ? { right: `-${rubOuterOffsetPx}px` }
                  : { left: `-${rubOuterOffsetPx}px` }
            }
          >
            {lineRubStarts.map((info) => {
              const isSelected = activeRubInfo?.rub === info.rub;
              return (
                <button
                  key={`line-rub-${info.rub}`}
                  type="button"
                  aria-label={`${formatRubLabel(info)} — الربع ${toArabicDigits(info.rub)} — الجزء ${toArabicDigits(getJuzForRub(info.rub))}`}
                  onMouseEnter={() => {
                    cancelClearRub();
                    setActiveRubInfo(info);
                  }}
                  onMouseLeave={scheduleClearRub}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSajdaInfoOpen(false);
                    setPinnedSajda(false);
                    if (pinnedRub && activeRubInfo?.rub === info.rub) {
                      setPinnedRub(false);
                      setActiveRubInfo(null);
                    } else {
                      setPinnedRub(true);
                      setActiveRubInfo(info);
                    }
                  }}
                  style={{ width: `${rubBadgeSize}px`, height: `${rubBadgeSize}px` }}
                  className={`relative flex items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 focus:outline-none cursor-pointer ${
                    isSelected ? 'scale-105' : ''
                  }`}
                >
                  {/* Ornate Double-Size 8-Pointed Rub-el-Hizb Margin Emblem */}
                  <svg
                    viewBox="0 0 64 64"
                    aria-hidden="true"
                    className="w-full h-full drop-shadow-sm"
                  >
                    <g fill={darkMode ? '#142620' : '#FFFBF0'} stroke="#B88E3B" strokeWidth="2.4">
                      <rect x="13" y="13" width="38" height="38" rx="3" />
                      <rect
                        x="13"
                        y="13"
                        width="38"
                        height="38"
                        rx="3"
                        transform="rotate(45 32 32)"
                      />
                    </g>
                    <circle
                      cx="32"
                      cy="32"
                      r="17"
                      fill={darkMode ? '#19352B' : '#F4EBD3'}
                      stroke="#1C5A3C"
                      strokeOpacity="0.6"
                      strokeWidth="1.3"
                    />
                    <text
                      x="32"
                      y="27"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="9.5"
                      fontWeight="700"
                      fill={darkMode ? '#8EE0B6' : '#1C5A3C'}
                      fontFamily="Readex Pro, sans-serif"
                    >
                      {getRubShortLabel(info)}
                    </text>
                    <text
                      x="32"
                      y="40"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="13.5"
                      fontWeight="800"
                      fill={darkMode ? '#F1CE83' : '#8A6319'}
                      fontFamily="Readex Pro, sans-serif"
                    >
                      {toArabicDigits(info.rub)}
                    </text>
                  </svg>
                </button>
              );
            })}
          </div>
        )}
        <div
          ref={(node) => {
            if (node) lineRefs.current.set(line.line_number, node);
            else lineRefs.current.delete(line.line_number);
          }}
          dir="rtl"
          className={`w-full h-full flex items-center flex-nowrap whitespace-nowrap overflow-visible leading-none ${
            tasmiMode ? 'select-none' : 'select-text'
          } ${shouldCenter ? 'justify-center gap-[0.2em]' : 'justify-between'}`}
          style={{
            fontFamily,
            fontSize: targetUniformPx ? `${targetUniformPx.toFixed(2)}px` : undefined,
            color: effectiveInk,
            fontSynthesis: 'none',
            textRendering: 'optimizeLegibility',
            WebkitFontSmoothing: 'antialiased',
          }}
        >
        {line.words.map((word) => {
          const isActive = Boolean(activeAyahKey && word.verse_key === activeAyahKey);
          const isEndMarker = word.char_type_name === 'end';
          const glyph = word.code_v2 || word.code_v1 || word.text_uthmani;
          const wordKey = getQcfWordKey(word);

          const status = tasmiMode ? wordStates?.[wordKey] : undefined;
          const isBlankHidden = tasmiMode && !isEndMarker && !status;

          // Sequential reveal check (in non-Tasmi reading/memorizing mode)
          const ayahOrder = verseOrderIndexMap.get(word.verse_key) ?? 1;
          const isSequentialHidden =
            !tasmiMode && revealMode !== 'all' && !isEndMarker && ayahOrder > revealedUpToIndex;

          // Active recall check (cloze / hidden) — keeps exact glyph box so all 15 lines stay locked!
          const isWordManuallyRevealed = Boolean(
            revealedWordKeys?.has(wordKey) ||
              revealedWordKeys?.has(`${word.ayah_number}:${word.position - 1}`) ||
              revealedWordKeys?.has(`${word.surah_number}:${word.ayah_number}:${word.position - 1}`)
          );
          const isRecallMasked =
            !tasmiMode &&
            !isEndMarker &&
            !isSequentialHidden &&
            !isWordManuallyRevealed &&
            (recallMode === 'hidden' ||
              (recallMode === 'cloze' && (word.position + word.ayah_number) % 3 === 0));

          const tjInfo =
            !tasmiMode && !mutashabihatMode && !isEndMarker && showTajweedColors
              ? tajweedWordMap[wordKey]
              : undefined;
          const gharibEntry =
            !tasmiMode && !mutashabihatMode && !isEndMarker && highlightGharib && word.text_uthmani
              ? lookupGharibWord(word.text_uthmani)
              : null;
          const isAllahWord =
            !tasmiMode && !mutashabihatMode && !isEndMarker && highlightAllahName && word.text_uthmani
              ? isAllahNameToken(word.text_uthmani)
              : false;
          const mutInfo =
            !tasmiMode && mutashabihatMode && !isEndMarker ? mutWordMap[wordKey] : undefined;
          const mutStyle = mutInfo ? getMutashabihatColor(mutInfo.match.colorIndex) : null;
          const isMutTarget = !tasmiMode && mutashabihatMode && !isEndMarker && targetMutWordKeys.has(wordKey);
          const isMutHighlighted = Boolean(
            isMutTarget || (mutInfo && activeMutMatch?.id === mutInfo.match.id)
          );

          let wordColor = effectiveInk;
          let wordBg = isActive && !tasmiMode && !mutashabihatMode ? effectiveHighlight : 'transparent';
          let wordBorderBottom: string | undefined;
          let extraClass = '';

          if (tasmiMode) {
            if (isEndMarker) {
              // Ayah-end markers (رؤوس الآيات) ALWAYS remain visible in crisp ornate color
              wordColor = darkMode ? '#E5C57B' : '#1C5A3C';
              wordBg = 'transparent';
            } else if (!status) {
              // Completely blank until pronounced — exact glyph box reserved so lines never jump
              wordColor = 'transparent';
              wordBg = 'transparent';
            } else if (status === 'revealed') {
              // Preceding ayahs visible in regular crisp ink during Free Tasmi or custom start
              wordColor = effectiveInk;
              wordBg = 'transparent';
            } else if (status === 'correct') {
              wordColor = effectiveInk;
              wordBg = isActive
                ? darkMode
                  ? 'rgba(56, 163, 151, 0.16)'
                  : 'rgba(14, 107, 78, 0.08)'
                : 'transparent';
              extraClass = 'animate-fade-in';
            } else if (status === 'wrong') {
              wordColor = darkMode ? '#F88A8A' : '#A62E2E';
              wordBg = darkMode ? 'rgba(166, 46, 46, 0.24)' : 'rgba(166, 46, 46, 0.12)';
              extraClass = 'animate-fade-in underline decoration-[#A62E2E] decoration-2 underline-offset-4';
            } else if (status === 'skipped') {
              wordColor = darkMode ? '#F0BA68' : '#9A5B13';
              wordBg = darkMode ? 'rgba(154, 91, 19, 0.22)' : 'rgba(154, 91, 19, 0.12)';
              extraClass = 'animate-fade-in underline decoration-dotted decoration-[#9A5B13] underline-offset-4';
            } else if (status === 'hinted') {
              wordColor = darkMode ? '#DFBD70' : '#9C762F';
              wordBg = darkMode ? 'rgba(156, 118, 47, 0.18)' : 'rgba(156, 118, 47, 0.10)';
              extraClass = 'animate-fade-in';
            }
          } else if (isSequentialHidden) {
            wordColor = 'transparent';
            wordBg = 'transparent';
          } else if (isRecallMasked) {
            wordColor = 'transparent';
            wordBg = darkMode ? 'rgba(200, 158, 74, 0.16)' : 'rgba(28, 90, 60, 0.10)';
          } else if (isEndMarker) {
            wordColor = mutashabihatMode
              ? darkMode
                ? '#C8D0CC'
                : '#4A554E'
              : isActive
                ? bookmarkColor
                : darkMode
                  ? '#E5C57B'
                  : '#1C5A3C';
          } else if (isMutTarget) {
            const targetStyle = mutStyle || (mutJumpTarget ? getMutashabihatColor(mutJumpTarget.match.colorIndex) : null);
            wordColor = darkMode ? '#FFF7E0' : '#13241D';
            wordBg = darkMode
              ? 'rgba(218, 174, 72, 0.42)'
              : 'rgba(218, 174, 72, 0.36)';
            wordBorderBottom = `3px solid ${targetStyle ? (darkMode ? targetStyle.borderDark : targetStyle.borderLight) : '#B88E3B'}`;
            extraClass = 'cursor-pointer mut-target-highlight';
          } else if (mutInfo && mutStyle) {
            // Mutashabihat Mushaf: ONLY parallel phrases are colored; non-matching words stay plain ink!
            wordColor = darkMode ? mutStyle.darkText : mutStyle.lightText;
            wordBg = isMutHighlighted
              ? darkMode
                ? mutStyle.darkHoverBg
                : mutStyle.lightHoverBg
              : darkMode
                ? mutStyle.darkBg
                : mutStyle.lightBg;
            wordBorderBottom = `2px solid ${darkMode ? mutStyle.borderDark : mutStyle.borderLight}`;
            extraClass = 'cursor-pointer';
          } else if (isAllahWord) {
            wordColor = darkMode ? '#FF8B99' : '#9F1E2E';
          } else if (tjInfo) {
            wordColor = darkMode ? tjInfo.darkColor : tjInfo.lightColor;
          }

          if (!tasmiMode && !mutashabihatMode && !isSequentialHidden && !isRecallMasked && gharibEntry) {
            extraClass += ' underline decoration-dotted decoration-[#B46A1A] decoration-[1.5px] underline-offset-4';
          }

          const titleParts: string[] = [];
          if (isBlankHidden) {
            titleParts.push('انطق الكلمة لإظهارها');
          } else if (isRecallMasked) {
            titleParts.push('اضغط لكشف الكلمة');
          } else if (isSequentialHidden) {
            titleParts.push('آية لم تُظهر بعد');
          } else if (mutInfo) {
            titleParts.push(
              `متشابهة في ${toArabicDigits(mutInfo.match.totalOccurrences)} مواضع: ${mutInfo.match.phraseText}`
            );
          } else {
            if (word.text_uthmani) titleParts.push(`${word.text_uthmani} (${word.verse_key})`);
            if (tjInfo) titleParts.push(`حكم التجويد: ${tjInfo.label}`);
            if (gharibEntry) titleParts.push(`غريب: ${gharibEntry.meaning}`);
          }

          const rubStartHere =
            !isEndMarker && word.position === 1 ? RUB_START_BY_VERSE[word.verse_key] : undefined;

          return (
            <button
              key={`${word.id}-${word.line_number}-${word.position}`}
              type="button"
              data-mut-target={isMutTarget ? 'true' : undefined}
              onMouseEnter={() => {
                if (mutInfo) {
                  cancelClearHoverMut();
                  setHoveredMutMatch(mutInfo.match);
                }
              }}
              onMouseLeave={() => {
                if (mutInfo) {
                  scheduleClearHoverMut();
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!tasmiMode && isRecallMasked && onToggleRevealWord) {
                  onToggleRevealWord(wordKey);
                  return;
                }
                if (!tasmiMode && mutInfo) {
                  const nextPinned = pinnedMutMatch?.id === mutInfo.match.id ? null : mutInfo.match;
                  setPinnedMutMatch(nextPinned);
                  if (nextPinned) {
                    persistedMutJump = {
                      match: nextPinned,
                      targetVerseKey: nextPinned.verseKey,
                      targetPage: pageNumber,
                    };
                    setMutJumpTarget(persistedMutJump);
                    // Dock away from clicked phrase so the panel never hides it
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setMutDockPos(r.top + r.height / 2 > window.innerHeight * 0.48 ? 'top' : 'bottom');
                  } else {
                    persistedMutJump = null;
                    setMutJumpTarget(null);
                  }
                  return;
                }
                if (!tasmiMode && !isSequentialHidden && gharibEntry) {
                  if (onSelectGharib) onSelectGharib(word.text_uthmani, gharibEntry);
                  else setLocalGharibPopup({ word: word.text_uthmani, entry: gharibEntry });
                  return;
                }
                onSelectWord?.(word);
              }}
              title={
                rubStartHere
                  ? `${formatRubLabel(rubStartHere)} · الربع ${toArabicDigits(rubStartHere.rub)} · ${titleParts.join(' · ') || word.verse_key}`
                  : titleParts.join(' · ') || word.verse_key
              }
              style={{
                backgroundColor: wordBg,
                color: wordColor,
                borderBottom: wordBorderBottom,
              }}
              className={`inline-flex shrink-0 items-center justify-center rounded-[3px] px-0 py-0 leading-none transition-[color,background-color,opacity] duration-150 hover:opacity-90 focus:outline-none ${extraClass}`}
            >
              {glyph}
            </button>
          );
        })}
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className={`w-full flex flex-col items-center gap-3 ${className}`}>
      {showNavBar && onChangePage && (
        <div className="w-full max-w-[680px] flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => onChangePage(Math.max(1, pageNumber - 1))}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35 hover:bg-[var(--bg-accent-soft)]"
            >
              <ChevronRight className="w-4 h-4" />
              <span>السابقة</span>
            </button>
            <button
              type="button"
              disabled={pageNumber >= 604}
              onClick={() => onChangePage(Math.min(604, pageNumber + 1))}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35 hover:bg-[var(--bg-accent-soft)]"
            >
              <span>التالية</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--ink-muted)] hidden sm:inline">صفحة</span>
            <input
              type="number"
              min={1}
              max={604}
              value={pageNumber}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 1 && n <= 604) onChangePage(n);
              }}
              aria-label="رقم صفحة المصحف"
              className="w-16 min-h-[36px] px-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-center font-mono-num font-semibold"
            />
            <span className="text-[var(--ink-muted)] font-mono-num">/ 604</span>
          </div>
        </div>
      )}

      {/* Exact Scanned Madinah Mushaf Geometry (1875 × 3104 px -> aspect 1 : 1.6555)
          - Symmetric horizontal text box margins: 8.8% left / 8.8% right (82.4% text width)
          - Running header band: top 0.8%..6.5%
          - Exact 15-line text area: top 9.8%..91.4% (81.6% height, each line = 1/15)
          - Centered Arabic-Indic page number footer: bottom 1.2%..6.8% */}
      <article
        ref={containerRef}
        aria-label={`صفحة ${pageNumber} من مصحف المدينة بخط عثمان طه (QCF V2)`}
        className={`relative w-full rounded-none overflow-hidden transition-colors ${
          fullBleed && fillViewportHeight
            ? 'h-[100dvh]'
            : pageData?.is_opening_page
              ? 'aspect-[1542/2074]'
              : 'aspect-[1875/3104]'
        }`}
        style={{
          backgroundColor: effectiveBg,
          color: effectiveInk,
        }}
      >
        {/* Running Top Header pinned to exact scanned header zone */}
        {(() => {
          const isOddPage = pageNumber % 2 === 1;
          const juzNode = (
            <span
              className="inline-flex items-center font-quran leading-tight whitespace-nowrap opacity-95"
              style={{ fontSize: `${headerFontSizePx}px` }}
            >
              {pageData
                ? JUZ_ARABIC_NAMES[pageData.juz_number] || `الجزء ${toArabicDigits(pageData.juz_number)}`
                : ''}
            </span>
          );
          const surahNode = (
            <span
              className="inline-flex items-center gap-1.5 font-quran leading-tight whitespace-nowrap opacity-95"
              style={{ fontSize: `${headerFontSizePx}px` }}
            >
              {hasSajdaOnPage && (
                <button
                  type="button"
                  aria-label="التعريف بسجدة التلاوة في هذه الصفحة"
                  onMouseEnter={() => {
                    cancelClearSajda();
                    setSajdaInfoOpen(true);
                  }}
                  onMouseLeave={scheduleClearSajda}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveRubInfo(null);
                    setPinnedRub(false);
                    if (pinnedSajda && sajdaInfoOpen) {
                      setPinnedSajda(false);
                      setSajdaInfoOpen(false);
                    } else {
                      setPinnedSajda(true);
                      setSajdaInfoOpen(true);
                    }
                  }}
                  className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] px-0.5 rounded-full text-[#B88E3B] text-[1.15em] hover:bg-[#B88E3B]/15 transition-colors cursor-pointer"
                >
                  ۩
                </button>
              )}
              <span>{headerSurahNames}</span>
            </span>
          );

          return (
            <header
              className={`absolute flex justify-between gap-2 z-10 ${
                fullBleed
                  ? fillViewportHeight
                    ? 'top-[max(6px,env(safe-area-inset-top,0px))] inset-x-[2.2%] h-[34px] items-center pb-0'
                    : 'top-[1.4%] inset-x-[2.2%] h-[5.6%] items-end pb-[0.4%]'
                  : 'top-[1.8%] inset-x-[8.5%] h-[6.2%] items-end pb-[0.5%]'
              }`}
              style={{ color: effectiveInk }}
            >
              {isOddPage ? (
                <>
                  {juzNode}
                  {surahNode}
                </>
              ) : (
                <>
                  {surahNode}
                  {juzNode}
                </>
              )}
            </header>
          );
        })()}

        {/* Exact 15-Line Text Area: exact scanned margins normally, edge-to-edge fullBleed in mobile fullscreen */}
        <div
          className={`absolute flex flex-col ${
            fullBleed
              ? pageData?.is_opening_page
                ? fillViewportHeight
                  ? 'inset-x-[3%] top-[calc(max(6px,env(safe-area-inset-top,0px))+40px)] bottom-[calc(max(6px,env(safe-area-inset-bottom,0px))+34px)] madinah-opening-frame rounded-[2px] overflow-hidden px-[6%] py-[8%] justify-center'
                  : 'inset-x-[3%] top-[8%] bottom-[8%] madinah-opening-frame rounded-[2px] overflow-hidden px-[7%] py-[9%] justify-center'
                : fillViewportHeight
                  ? 'inset-x-[1.6%] top-[calc(max(6px,env(safe-area-inset-top,0px))+38px)] bottom-[calc(max(6px,env(safe-area-inset-bottom,0px))+30px)] justify-between'
                  : 'inset-x-[1.6%] top-[8.2%] bottom-[7.4%] justify-between'
              : pageData?.is_opening_page
                ? 'inset-x-[8.5%] top-[9%] bottom-[9%] madinah-opening-frame rounded-[2px] overflow-hidden px-[9%] py-[11%] justify-center'
                : 'inset-x-[8.5%] top-[9.8%] bottom-[8.9%] justify-between'
          }`}
          style={{ backgroundColor: effectiveBg }}
        >
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-center p-4">
              <Loader2 className="w-6 h-6 animate-spin text-[#1C5A3C] dark:text-[#7AD0A4]" />
              <p className="text-xs font-medium opacity-75">
                جارٍ تحميل خط الصفحة {toArabicDigits(pageNumber)} (QCF V2)...
              </p>
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center p-6">
              <p className="text-xs opacity-80 max-w-xs">{error}</p>
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C5A3C] text-white text-xs font-medium hover:opacity-90"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          ) : (
            <div
              ref={linesContainerRef}
              className={`relative w-full flex flex-col ${
                pageData?.is_opening_page ? 'justify-center gap-[3.6%]' : 'h-full'
              }`}
            >
              {/* For split-page surahs (18 verified pages) show the Surah banner cleanly above line 1 in single-page mode */}
              {spreadSide === 'single' &&
                pageData?.split_surah_top &&
                !(tasmiMode && strictBlankMarkersOnly) && (
                  <div className="absolute -top-[5.2%] inset-x-0 z-10">
                    {renderSurahBanner(pageData.split_surah_top, true)}
                  </div>
                )}
              {pageData?.lines.map((line) => renderLine(line))}
            </div>
          )}
        </div>

        {/* Centered Arabic-Indic Page Number pinned to exact scanned footer zone */}
        <footer
          className={`absolute flex items-center justify-center z-10 ${
            fullBleed
              ? fillViewportHeight
                ? 'bottom-[max(4px,env(safe-area-inset-bottom,0px))] inset-x-[2.2%] h-[26px]'
                : 'bottom-[1.2%] inset-x-[2.2%] h-[4.8%]'
              : 'bottom-[1.6%] inset-x-[8.5%] h-[5.2%]'
          }`}
          style={{ color: effectiveInk }}
        >
          <span
            className="font-quran leading-none opacity-95"
            style={{ fontSize: `${footerFontSizePx}px` }}
          >
            {toArabicDigits(pageNumber)}
          </span>
        </footer>
      </article>

      {/* Inline Gharib Meaning Card (Interactive 15-Line Mode) */}
      {localGharibPopup && (
        <div
          className="w-full max-w-[680px] rounded-xl bg-[var(--bg-surface)] border border-[#B88E3B]/55 px-4 py-3 flex items-start justify-between gap-3 text-xs animate-fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-0.5">
            <p className="font-bold text-[#9E5210] dark:text-[#F4C276]">
              معنى من غريب القرآن: <span className="font-quran text-xl mr-1">{localGharibPopup.entry.word}</span>
            </p>
            <p className="text-[var(--ink-secondary)] leading-relaxed">{localGharibPopup.entry.meaning}</p>
          </div>
          <button
            type="button"
            onClick={() => setLocalGharibPopup(null)}
            className="px-2 py-1 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Interactive Rub' al-Hizb Info Popover (hover or tap margin emblem) */}
      {activeRubInfo && (
        <div
          dir="rtl"
          role="dialog"
          aria-label="معلومات ربع الحزب"
          onMouseEnter={cancelClearRub}
          onMouseLeave={scheduleClearRub}
          onClick={(e) => e.stopPropagation()}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[90] w-[90vw] max-w-xs rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[#B88E3B]/65 shadow-2xl p-4 space-y-2 animate-fade-in"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#9C762F] dark:text-[#F1CE83]">
                {formatRubLabel(activeRubInfo)}
              </p>
              <p className="text-sm font-bold text-[#1C5A3C] dark:text-[#8EE0B6] mt-0.5">
                الربع رقم {toArabicDigits(activeRubInfo.rub)} من ٢٤٠
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPinnedRub(false);
                setActiveRubInfo(null);
              }}
              className="px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              إغلاق
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
            <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-center">
              <p className="text-[10px] text-[var(--ink-muted)]">الجزء</p>
              <p className="font-bold text-[var(--ink-primary)]">
                {JUZ_ARABIC_NAMES[getJuzForRub(activeRubInfo.rub)] ||
                  `الجزء ${toArabicDigits(getJuzForRub(activeRubInfo.rub))}`}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-center">
              <p className="text-[10px] text-[var(--ink-muted)]">الحزب</p>
              <p className="font-bold text-[var(--ink-primary)]">
                الحزب {toArabicDigits(activeRubInfo.hizb)} من ٦٠
              </p>
            </div>
          </div>
          <p className="text-[11px] text-[var(--ink-muted)] text-center">
            بداية الموضع: آية {toArabicDigits(Number(activeRubInfo.verseKey.split(':')[1] || 1))} · صفحة{' '}
            {toArabicDigits(pageNumber)}
          </p>
        </div>
      )}

      {/* Interactive Sajda of Recitation Info Popover (hover or tap ۩ marker) */}
      {sajdaInfoOpen && hasSajdaOnPage && (
        <div
          dir="rtl"
          role="dialog"
          aria-label="التعريف بسجدة التلاوة"
          onMouseEnter={cancelClearSajda}
          onMouseLeave={scheduleClearSajda}
          onClick={(e) => e.stopPropagation()}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[90] w-[92vw] max-w-sm rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[#B88E3B]/65 shadow-2xl p-4 space-y-2 animate-fade-in"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xl text-[#B88E3B] leading-none">۩</span>
              <div>
                <p className="text-xs font-bold text-[#9C762F] dark:text-[#F1CE83]">
                  علامة سجدة التلاوة
                </p>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {pageSajdas
                    .map(
                      (sj) =>
                        `${getSurahTitle(sj.surah)} — آية ${toArabicDigits(sj.ayah)}`
                    )
                    .join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPinnedSajda(false);
                setSajdaInfoOpen(false);
              }}
              className="px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              إغلاق
            </button>
          </div>
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed border-t border-[var(--border-hairline)] pt-2">
            سجدة التلاوة سجدة واحدة عند قراءة آية السجدة أو سماعها، وهي سنة مؤكدة عند جمهور العلماء (واجبة عند الحنفية)، ولا يُشترط لها تسليم على القول الراجح عند الشافعية والحنابلة.
          </p>
          <p className="text-[11px] text-[#1C5A3C] dark:text-[#8EE0B6] bg-[var(--bg-accent-soft)] rounded-xl px-3 py-2 leading-relaxed">
            من الدعاء المأثور فيها: «سبحان ربي الأعلى»، و«سجد وجهي للذي خلقه وشق سمعه وبصره بحوله وقوته، فتبارك الله أحسن الخالقين».
          </p>
        </div>
      )}

      {/* Mutashabihat Floating Hover / Tap Locations Panel — stays open on cross-page jump & docks away from target ayah */}
      {mutashabihatMode && !tasmiMode && activeMutMatch && (
        <div
          dir="rtl"
          onMouseEnter={cancelClearHoverMut}
          onMouseLeave={() => {
            if (!pinnedMutMatch) scheduleClearHoverMut();
          }}
          onClick={(e) => e.stopPropagation()}
          className={`fixed left-1/2 -translate-x-1/2 z-[80] w-[94vw] max-w-lg max-h-[38vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[#B88E3B]/65 shadow-2xl overflow-hidden animate-fade-in transition-[top,bottom] duration-200 ${
            mutDockPos === 'top' ? 'top-16' : 'bottom-4'
          }`}
        >
          {(() => {
            const c = getMutashabihatColor(activeMutMatch.colorIndex);
            return (
              <>
                <div
                  className="px-4 py-2 border-b border-[var(--border-hairline)] flex items-start justify-between gap-2 shrink-0"
                  style={{ backgroundColor: darkMode ? c.darkBg : c.lightBg }}
                >
                  <div className="space-y-0.5 min-w-0">
                    <p
                      className="font-quran text-lg sm:text-xl leading-snug break-words"
                      style={{ color: darkMode ? c.darkText : c.lightText }}
                    >
                      «{activeMutMatch.phraseText}»
                    </p>
                    <p className="text-[11px] font-medium text-[var(--ink-secondary)]">
                      تشابهت في {toArabicDigits(activeMutMatch.totalOccurrences)} مواضع في القرآن الكريم
                      {activeMutMatch.totalOccurrences > activeMutMatch.occurrences.length + 1
                        ? ` (عرض أول ${toArabicDigits(activeMutMatch.occurrences.length)} مواضع أخرى)`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setMutDockPos((p) => (p === 'top' ? 'bottom' : 'top'))}
                      title={mutDockPos === 'top' ? 'نقل القائمة للأسفل' : 'نقل القائمة للأعلى'}
                      className="px-2 py-1 rounded-lg bg-[var(--bg-surface)]/85 text-[10px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-[var(--border-hairline)]"
                    >
                      {mutDockPos === 'top' ? 'أسفل' : 'أعلى'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        persistedMutJump = null;
                        setMutJumpTarget(null);
                        setPinnedMutMatch(null);
                        setHoveredMutMatch(null);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)]/85 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-[var(--border-hairline)]"
                    >
                      إغلاق
                    </button>
                  </div>
                </div>

                <ul className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)] px-3 py-1">
                  {activeMutMatch.occurrences.map((occ, idx) => {
                    const occVerseKey = `${occ.surahNumber}:${occ.ayahNumber}`;
                    const isCurrentJump =
                      mutJumpTarget?.targetVerseKey === occVerseKey &&
                      mutJumpTarget?.targetPage === pageNumber;
                    return (
                      <li key={`${occVerseKey}-${idx}`} className="py-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const nextJump: PersistedMutJump = {
                              match: activeMutMatch,
                              targetVerseKey: occVerseKey,
                              targetPage: occ.page,
                            };
                            persistedMutJump = nextJump;
                            setPinnedMutMatch(activeMutMatch);
                            setMutJumpTarget(nextJump);
                            if (occ.page !== pageNumber && onChangePage) {
                              onChangePage(occ.page);
                            } else {
                              // Already on this page: re-scroll and re-position panel away from target
                              window.setTimeout(() => {
                                const el = containerRef.current?.querySelector('[data-mut-target="true"]') as HTMLElement | null;
                                if (!el) return;
                                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                const r = el.getBoundingClientRect();
                                setMutDockPos(r.top + r.height / 2 > window.innerHeight * 0.48 ? 'top' : 'bottom');
                              }, 80);
                            }
                          }}
                          disabled={!onChangePage}
                          className={`w-full text-right rounded-xl px-2.5 py-1.5 transition-colors border ${
                            isCurrentJump
                              ? 'bg-[#B88E3B]/15 border-[#B88E3B]/60'
                              : onChangePage
                                ? 'border-transparent hover:bg-[var(--bg-subtle)] cursor-pointer'
                                : 'border-transparent cursor-default'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[var(--ink-primary)] inline-flex items-center gap-1.5">
                              <span>
                                {occ.surahName} · آية {toArabicDigits(occ.ayahNumber)}
                              </span>
                              {isCurrentJump && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#B88E3B] text-white">
                                  الموضع الحالي
                                </span>
                              )}
                            </span>
                            <span className="text-[11px] font-medium text-[var(--accent-emerald)] bg-[var(--bg-accent-soft)] px-2 py-0.5 rounded-md">
                              صفحة {toArabicDigits(occ.page)}
                            </span>
                          </div>
                          <p className="font-quran text-base text-[var(--ink-secondary)] leading-relaxed mt-0.5">
                            {occ.snippet}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            );
          })()}
        </div>
      )}

      {/* Mutashabihat Compact Status Hint Bar */}
      {mutashabihatMode && !tasmiMode && (
        <div className="w-full max-w-[680px] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-[var(--ink-secondary)] px-3 py-1.5 rounded-xl bg-[var(--bg-surface)]/85 border border-[var(--border-hairline)]">
          {mutLoading ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B646F] dark:text-[#6FE0EC]" />
              <span>جارٍ استخراج المتشابهات من القرآن الكريم...</span>
            </span>
          ) : mutError ? (
            <span className="text-[var(--status-err)]">{mutError}</span>
          ) : (
            <>
              <span className="font-semibold text-[var(--ink-primary)]">
                نسخة المتشابهات ({toArabicDigits(mutData?.totalGroups ?? 0)} موضعاً متشابهاً في الصفحة)
              </span>
              <span className="text-[var(--ink-muted)]">
                تلوين المتشابه فقط · مرّر أو اضغط على أي عبارة ملونة لعرض مواضعها
              </span>
            </>
          )}
        </div>
      )}

      {/* Official Tajweed Color Legend */}
      {!mutashabihatMode && showLegend && showTajweedColors && !tasmiMode && (
        <div className="w-full max-w-[680px] flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] sm:text-xs pt-0.5 px-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#B31B34] dark:text-[#FF7B8E]">
            <span className="w-2.5 h-2.5 rounded-full bg-current" />
            مد لازم / واجب
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#C85A17] dark:text-[#FFA66B]">
            <span className="w-2.5 h-2.5 rounded-full bg-current" />
            مد جائز / عارض
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0E7A4D] dark:text-[#5BE0A5]">
            <span className="w-2.5 h-2.5 rounded-full bg-current" />
            غنة / إخفاء / إدغام بغنة
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0D73A5] dark:text-[#6AD1FF]">
            <span className="w-2.5 h-2.5 rounded-full bg-current" />
            قلقلة / إقلاب
          </span>
          {highlightGharib && (
            <span className="inline-flex items-center gap-1.5 font-medium text-[#9E5210] dark:text-[#F4C276]">
              <span className="w-3 border-b-2 border-dotted border-current" />
              غريب القرآن
            </span>
          )}
        </div>
      )}
    </div>
  );
}

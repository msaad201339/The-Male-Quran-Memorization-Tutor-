import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RectangleVertical,
  RotateCcw,
  Share2,
  SkipForward,
  Square,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BookmarkRecord,
  LearnerAudience,
  RecallMode,
  SurahSummary,
} from '../types/quran';
import type { QcfPageData, QcfWord } from '../types/qcf';
import type {
  MushafCustomization,
  MushafEngine,
  PageBookmark,
  ReaderOrientation,
  ThemeMode,
} from '../types/mushafReader';
import type { AppLocale } from '../i18n';
import { getReciterById } from '../data/reciters';
import type { GharibEntry } from '../data/gharibWords';
import { tokenizeArabicWords } from '../lib/arabic';
import {
  createInitialMatchState,
  extractRecitableWords,
  getQcfWordKey,
  processTranscriptTokens,
  seedMatchStateAtVerse,
  type LiveMatchState,
} from '../lib/liveMatcher';
import { toArabicDigits } from '../lib/tajweed';
import { QcfMadinahPage } from './QcfMadinahPage';
import { OpenBookFrame } from './OpenBookFrame';
import { QuranMainMenu } from './QuranMainMenu';
import { MushafIndexDrawer, type IndexDrawerTab } from './MushafIndexDrawer';
import { MushafCustomizeDrawer } from './MushafCustomizeDrawer';
import { AyahActionSheet, type AyahSheetTab } from './AyahActionSheet';
import { ShareAyahModal } from './ShareAyahModal';
import { RabtaExportModal } from './RabtaExportModal';
import { copyVerifiedAyah, getVerifiedAyahFromJson } from '../lib/localQuran';
import { getTasmiLevelMeta, getTasmiPaceMeta, useTasmiSettings } from '../lib/tasmiSettings';
import { TasmiLevelSelector } from './TasmiLevelSelector';
import { MicClarityMeter } from './MicClarityMeter';
import {
  locateRecitedAyah,
  preloadQuranLocatorIndex,
  trimOpeningRecitationTokens,
} from '../lib/quranLocator';
import { useQuranAudio, type QuranAudioTrack } from '../contexts/QuranAudioContext';
import type { AppRoute } from './TopNav';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const LAST_PAGE_KEY = 'rattil_last_mushaf_page_v1';
const LAST_READING_KEY = 'rattil_last_reading_v1';

interface SavedReadingPosition {
  pageNumber: number;
  juzNumber: number;
  surahNumber: number;
  surahName: string;
  updatedAt: string;
}

function readSavedReadingPosition(): SavedReadingPosition | null {
  try {
    const raw = localStorage.getItem(LAST_READING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedReadingPosition>;
      if (parsed.pageNumber && Number.isInteger(parsed.pageNumber) && parsed.pageNumber >= 1 && parsed.pageNumber <= 604) {
        return {
          pageNumber: parsed.pageNumber,
          juzNumber: parsed.juzNumber || 1,
          surahNumber: parsed.surahNumber || 1,
          surahName: parsed.surahName || '',
          updatedAt: parsed.updatedAt || '',
        };
      }
    }
    const legacy = Number(localStorage.getItem(LAST_PAGE_KEY));
    if (Number.isInteger(legacy) && legacy >= 1 && legacy <= 604) {
      return { pageNumber: legacy, juzNumber: 1, surahNumber: 1, surahName: '', updatedAt: '' };
    }
  } catch {
    // ignore
  }
  return null;
}

interface SelectedAyahInfo {
  surahNumber: number;
  ayahNumber: number;
  surahName: string;
  text: string;
}

interface QuranFirstShellProps {
  allSurahs: SurahSummary[];
  initialPage?: number;
  audience: LearnerAudience;
  reciterId: string;
  onChangeReciter: (id: string) => void;
  darkMode: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onToggleDarkMode: () => void;
  mushafEngine: MushafEngine;
  onChangeMushafEngine: (engine: MushafEngine) => void;
  mushafCustom: MushafCustomization;
  onChangeMushafCustom: (next: MushafCustomization) => void;
  pageBookmarks: PageBookmark[];
  ayahBookmarks: BookmarkRecord[];
  onTogglePageBookmark: (pageNumber: number, surahName: string, juz: number) => void;
  onDeletePageBookmark: (pageNumber: number) => void;
  onToggleAyahBookmark: (surahNumber: number, surahName: string, ayahNumber: number, ayahText: string) => void;
  onDeleteAyahBookmark: (id: string) => void;
  onNavigateRoute: (route: AppRoute) => void;
  onOpenFullTasmi: (surahNumber: number, pageNumber: number) => void;
  onOpenAccount: () => void;
  isSignedIn: boolean;
  accountLabel: string;
  locale: AppLocale;
  onChangeLocale: (loc: AppLocale) => void;
}

export function QuranFirstShell({
  allSurahs,
  initialPage,
  audience,
  reciterId,
  onChangeReciter,
  darkMode,
  themeMode,
  onChangeThemeMode,
  onToggleDarkMode,
  mushafEngine,
  onChangeMushafEngine,
  mushafCustom,
  onChangeMushafCustom,
  pageBookmarks,
  ayahBookmarks,
  onTogglePageBookmark,
  onDeletePageBookmark,
  onToggleAyahBookmark,
  onDeleteAyahBookmark,
  onNavigateRoute,
  onOpenFullTasmi,
  onOpenAccount,
  isSignedIn,
  accountLabel,
  locale,
  onChangeLocale,
}: QuranFirstShellProps) {
  const savedPos = useMemo(() => readSavedReadingPosition(), []);

  const [pageNumber, setPageNumber] = useState<number>(() => {
    if (initialPage && initialPage >= 1 && initialPage <= 604) return initialPage;
    return savedPos?.pageNumber || 1;
  });

  // Track live viewport size & device rotation so mobile landscape unlocks huge readable Quran text
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  const [orientation, setOrientation] = useState<ReaderOrientation>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 && window.innerHeight >= 600
      ? 'landscape'
      : 'portrait'
  );
  const [userPinnedOrientation, setUserPinnedOrientation] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomHudVisible, setZoomHudVisible] = useState(false);
  const zoomHideTimerRef = useRef<number | null>(null);
  const [autoFlipEnabled, setAutoFlipEnabled] = useState(false);
  const [autoFlipSeconds, setAutoFlipSeconds] = useState(30);

  const revealZoomHud = useCallback((durationMs = 2000) => {
    setZoomHudVisible(true);
    if (zoomHideTimerRef.current) window.clearTimeout(zoomHideTimerRef.current);
    zoomHideTimerRef.current = window.setTimeout(() => {
      setZoomHudVisible(false);
      zoomHideTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    if (Math.abs(zoom - 1) <= 0.01) {
      if (zoomHideTimerRef.current) {
        window.clearTimeout(zoomHideTimerRef.current);
        zoomHideTimerRef.current = null;
      }
      setZoomHudVisible(false);
      return;
    }
    revealZoomHud(2000);
  }, [zoom, revealZoomHud]);

  useEffect(() => {
    return () => {
      if (zoomHideTimerRef.current) window.clearTimeout(zoomHideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const syncViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewport({ w, h });
      if (!userPinnedOrientation) {
        // Large tablet/desktop landscape -> authentic 2-page spread; phone rotation -> single wide large-text page
        setOrientation(w >= 1024 && h >= 600 ? 'landscape' : 'portrait');
      }
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    const mq = window.matchMedia?.('(orientation: landscape)');
    mq?.addEventListener?.('change', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      mq?.removeEventListener?.('change', syncViewport);
    };
  }, [userPinnedOrientation]);

  const isPhoneLandscape = viewport.w > viewport.h && viewport.w < 1024;

  // Menu & Drawers
  const [menuOpen, setMenuOpen] = useState(false);
  const [editionMenuOpen, setEditionMenuOpen] = useState(false);
  const editionMenuRef = useRef<HTMLDivElement | null>(null);
  const [indexOpen, setIndexOpen] = useState(false);
  const [indexTab, setIndexTab] = useState<IndexDrawerTab>('surahs');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [selectedGharib, setSelectedGharib] = useState<{ word: string; entry: GharibEntry } | null>(null);
  const [ayahSheetOpen, setAyahSheetOpen] = useState(false);
  const [ayahSheetTab, setAyahSheetTab] = useState<AyahSheetTab>('tafsir');
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [rabtaExportOpen, setRabtaExportOpen] = useState(false);

  // Immersive Full-Screen Auto-Hiding Taskbar (desktop & mobile)
  const [chromeVisible, setChromeVisible] = useState(true);
  const [edgesVisible, setEdgesVisible] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const chromeHideTimerRef = useRef<number | null>(null);
  const anyOverlayOpen =
    menuOpen ||
    editionMenuOpen ||
    indexOpen ||
    customizeOpen ||
    ayahSheetOpen ||
    shareModalOpen ||
    rabtaExportOpen ||
    tourActive;

  useEffect(() => {
    const onTourState = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      setTourActive(active);
      if (active) setChromeVisible(true);
    };
    window.addEventListener('rattil:tour-state', onTourState);
    return () => window.removeEventListener('rattil:tour-state', onTourState);
  }, []);

  const scheduleChromeHide = useCallback((delayMs = 2800) => {
    if (chromeHideTimerRef.current) window.clearTimeout(chromeHideTimerRef.current);
    chromeHideTimerRef.current = window.setTimeout(() => {
      setChromeVisible(false);
    }, delayMs);
  }, []);

  const revealChrome = useCallback(
    (delayMs = 3500) => {
      setChromeVisible(true);
      scheduleChromeHide(delayMs);
    },
    [scheduleChromeHide]
  );

  // Auto-hide taskbar shortly after initial load (and keep visible while any menu/sheet is open)
  useEffect(() => {
    if (anyOverlayOpen) {
      if (chromeHideTimerRef.current) window.clearTimeout(chromeHideTimerRef.current);
      setChromeVisible(true);
      return;
    }
    scheduleChromeHide(2600);
    return () => {
      if (chromeHideTimerRef.current) window.clearTimeout(chromeHideTimerRef.current);
    };
  }, [anyOverlayOpen, scheduleChromeHide]);

  // Track native browser fullscreen state (for OS/browser taskbar hiding)
  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(fs);
      if (!fs) setIsPseudoFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const isFullscreenActive = isNativeFullscreen || isPseudoFullscreen;
  const isMobileFullscreen = isFullscreenActive && viewport.w < 1024;
  const isMobilePortraitFullscreen = isMobileFullscreen && viewport.h >= viewport.w;

  const toggleNativeFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
      setIsPseudoFullscreen(false);
      return;
    }
    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }
    // Hide floating bars immediately so the page fills the screen unobstructed
    setChromeVisible(false);
    const req = document.documentElement.requestFullscreen;
    if (typeof req === 'function') {
      req
        .call(document.documentElement)
        .catch(() => setIsPseudoFullscreen(true));
    } else {
      // Fallback for iOS Safari where element.requestFullscreen is unavailable
      setIsPseudoFullscreen(true);
    }
  }, [isPseudoFullscreen]);

  // Keyboard toggle ('m' reveals taskbar cleanly; Escape exits CSS fallback fullscreen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (anyOverlayOpen) return;
      if (e.key === 'Escape' && isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
        setChromeVisible(true);
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        setChromeVisible((v) => {
          const next = !v;
          if (next) scheduleChromeHide(3500);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyOverlayOpen, isPseudoFullscreen, scheduleChromeHide]);

  useEffect(() => {
    if (!editionMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (editionMenuRef.current && !editionMenuRef.current.contains(e.target as Node)) {
        setEditionMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditionMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editionMenuOpen]);

  // Loaded QCF page data cache for metadata, audio queue & Tasmi
  const [loadedPages, setLoadedPages] = useState<Record<number, QcfPageData>>({});

  // Contextual Ayah selection & playback
  const [selectedAyah, setSelectedAyah] = useState<SelectedAyahInfo | null>(null);
  const [ayahActionToast, setAyahActionToast] = useState('');
  const [ayahCopiedKey, setAyahCopiedKey] = useState('');
  const {
    currentTrack: globalAudioTrack,
    isPlaying: isPlayingAudio,
    isLoading: audioLoading,
    hasActiveSession: hasGlobalAudioSession,
    playbackRate,
    repeatAyah,
    error: audioError,
    playQueue: playGlobalAudioQueue,
    togglePlayPause: toggleGlobalPlayPause,
    pause: pauseGlobalAudio,
    setPlaybackRate,
    toggleRepeatAyah,
  } = useQuranAudio();

  // Memorization reveal / recall state (in-place on the 15-line QCF V2 page)
  const [revealMode, setRevealMode] = useState<'all' | 'sequential' | 'custom'>('all');
  const [revealedUpToAyah, setRevealedUpToAyah] = useState(1);
  const [recallMode, setRecallMode] = useState<RecallMode>('full');
  const [revealedWordKeys, setRevealedWordKeys] = useState<Set<string>>(new Set());

  // In-place Blank-Page Live Word-by-Word Tasmi state
  const [tasmiActive, setTasmiActive] = useState(false);
  const [strictBlankOnly, setStrictBlankOnly] = useState(true);
  const [peekAll, setPeekAll] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [tasmiError, setTasmiError] = useState('');
  const [matchState, setMatchState] = useState<LiveMatchState>(() => createInitialMatchState());
  const [tasmiSettingsOpen, setTasmiSettingsOpen] = useState(false);
  const [tasmiStartOpen, setTasmiStartOpen] = useState(false);
  const [tasmiStartSurah, setTasmiStartSurah] = useState<number>(1);
  const [tasmiStartAyah, setTasmiStartAyah] = useState<number>(1);
  const [tasmiStartBusy, setTasmiStartBusy] = useState(false);
  const [autoLocateMode, setAutoLocateMode] = useState(false);
  const [autoLocateStatus, setAutoLocateStatus] = useState('');
  const { tasmiLevel, setTasmiLevel, tasmiPace, setTasmiPace } = useTasmiSettings();

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const committedTokensRef = useRef<string[]>([]);
  const skipSessionFinalCountRef = useRef<number>(0);
  const jumpPendingOverlapNormRef = useRef<string[]>([]);
  const finalMatchRef = useRef<LiveMatchState>(createInitialMatchState());
  const pageWordsRef = useRef<QcfWord[]>([]);
  const autoLocateModeRef = useRef(false);
  const locatingInFlightRef = useRef(false);
  const autoFlippingRef = useRef(false);
  const pendingTasmiStartRef = useRef<{
    verseKey: string;
    page: number;
    initialTokens: string[];
    startWordOffset: number;
  } | null>(null);
  const tasmiLevelRef = useRef(tasmiLevel);
  const tasmiPaceRef = useRef(tasmiPace);
  tasmiLevelRef.current = tasmiLevel;
  tasmiPaceRef.current = tasmiPace;
  autoLocateModeRef.current = autoLocateMode;

  // Swipe & two-finger pinch-to-zoom tracking
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartZoom = useRef<number>(1);

  const selectedReciter = useMemo(() => getReciterById(reciterId), [reciterId]);

  const surahNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const s of allSurahs) map.set(s.number, s.name);
    return map;
  }, [allSurahs]);

  // Arabic Mushaf open-book pairing: odd page on RIGHT, even page on LEFT ([1,2], [3,4], [299,300], ...)
  // When Tasmi is active, focus strictly on the single active page so recitation stays laser-sharp!
  const displayedPages = useMemo(() => {
    if (orientation === 'landscape' && !tasmiActive) {
      const rightPage = pageNumber % 2 === 1 ? pageNumber : Math.max(1, pageNumber - 1);
      const leftPage = rightPage + 1 <= 604 ? rightPage + 1 : null;
      return leftPage ? [rightPage, leftPage] : [rightPage];
    }
    return [pageNumber];
  }, [orientation, pageNumber, tasmiActive]);

  const currentPageData = loadedPages[pageNumber] ?? null;
  const pageWords = useMemo(() => extractRecitableWords(currentPageData), [currentPageData]);

  const allowBismillahSkip = useMemo(() => {
    if (!currentPageData) return true;
    return !currentPageData.surah_numbers.includes(1);
  }, [currentPageData]);

  useEffect(() => {
    pageWordsRef.current = pageWords;
  }, [pageWords]);

  // Derived page label (falls back immediately to last saved Juz/Surah while fetching)
  const currentSurahNumber = currentPageData?.surah_numbers?.[0] ?? savedPos?.surahNumber ?? 1;
  const currentSurahName =
    surahNameMap.get(currentSurahNumber) ||
    savedPos?.surahName ||
    `سورة ${toArabicDigits(currentSurahNumber)}`;
  const currentJuz = currentPageData?.juz_number ?? savedPos?.juzNumber ?? 1;

  // Persist complete last reading location (page + Juz + Surah) so reopening lands directly where you stopped
  useEffect(() => {
    try {
      localStorage.setItem(LAST_PAGE_KEY, String(pageNumber));
      const payload: SavedReadingPosition = {
        pageNumber,
        juzNumber: currentPageData?.juz_number ?? (savedPos?.pageNumber === pageNumber ? savedPos.juzNumber : currentJuz),
        surahNumber: currentPageData?.surah_numbers?.[0] ?? (savedPos?.pageNumber === pageNumber ? savedPos.surahNumber : currentSurahNumber),
        surahName: currentPageData ? currentSurahName : savedPos?.pageNumber === pageNumber ? savedPos.surahName : currentSurahName,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(LAST_READING_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }, [pageNumber, currentPageData, currentJuz, currentSurahNumber, currentSurahName, savedPos]);

  // Keep selectedAyah highlight synced when global audio auto-advances on this page (including from lock screen)
  useEffect(() => {
    if (!globalAudioTrack || !pageWords.length || tasmiActive) return;
    const matchOnPage = pageWords.find(
      (w) =>
        w.surah_number === globalAudioTrack.surahNumber &&
        w.ayah_number === globalAudioTrack.ayahNumber
    );
    if (!matchOnPage) return;
    setSelectedAyah((curr) => {
      if (
        curr &&
        curr.surahNumber === globalAudioTrack.surahNumber &&
        curr.ayahNumber === globalAudioTrack.ayahNumber
      ) {
        return curr;
      }
      if (!curr) return curr;
      return {
        surahNumber: globalAudioTrack.surahNumber,
        ayahNumber: globalAudioTrack.ayahNumber,
        surahName: globalAudioTrack.surahName,
        text: '',
      };
    });
  }, [globalAudioTrack, pageWords, tasmiActive]);

  const isCurrentPageBookmarked = useMemo(
    () => pageBookmarks.some((b) => b.pageNumber === pageNumber),
    [pageBookmarks, pageNumber]
  );

  const isSelectedAyahBookmarked = useMemo(
    () =>
      selectedAyah
        ? ayahBookmarks.some(
            (b) =>
              b.surahNumber === selectedAyah.surahNumber &&
              b.ayahNumber === selectedAyah.ayahNumber
          )
        : false,
    [ayahBookmarks, selectedAyah]
  );

  // Ordered distinct ayahs on the current page (for sequential reveal & continuous audio)
  const pageAyahList = useMemo(() => {
    const seen = new Set<string>();
    const list: SelectedAyahInfo[] = [];
    for (const w of pageWords) {
      if (seen.has(w.verse_key)) continue;
      seen.add(w.verse_key);
      list.push({
        surahNumber: w.surah_number,
        ayahNumber: w.ayah_number,
        surahName: surahNameMap.get(w.surah_number) || `سورة ${toArabicDigits(w.surah_number)}`,
        text: '',
      });
    }
    return list;
  }, [pageWords, surahNameMap]);

  // Helper to get ayah text from loaded page words
  const getAyahText = useCallback(
    (sNum: number, aNum: number): string => {
      const targetKey = `${sNum}:${aNum}`;
      return pageWords
        .filter((w) => w.verse_key === targetKey)
        .map((w) => w.text_uthmani)
        .join(' ');
    },
    [pageWords]
  );

  // === GLOBAL BACKGROUND AUDIO PLAYBACK (works across screens & locked screens) ===
  const playFromAyah = useCallback(
    (startTarget: SelectedAyahInfo) => {
      setSelectedAyah(startTarget);
      const startIdx = pageAyahList.findIndex(
        (a) => a.surahNumber === startTarget.surahNumber && a.ayahNumber === startTarget.ayahNumber
      );
      const sourceItems = startIdx >= 0 ? pageAyahList.slice(startIdx) : [startTarget];
      const tracks: QuranAudioTrack[] = sourceItems.map((item) => ({
        surahNumber: item.surahNumber,
        ayahNumber: item.ayahNumber,
        surahName: item.surahName,
        reciterId: selectedReciter.id,
        pageNumber,
        surahTotalAyahs: allSurahs.find((s) => s.number === item.surahNumber)?.numberOfAyahs,
      }));
      playGlobalAudioQueue(tracks, 0, {
        reciterId: selectedReciter.id,
        continueInSurah: true,
      });
    },
    [allSurahs, pageAyahList, pageNumber, playGlobalAudioQueue, selectedReciter.id]
  );

  function handleTogglePlaySelected() {
    const target = selectedAyah || pageAyahList[0];
    if (
      target &&
      globalAudioTrack &&
      globalAudioTrack.surahNumber === target.surahNumber &&
      globalAudioTrack.ayahNumber === target.ayahNumber &&
      globalAudioTrack.reciterId === selectedReciter.id
    ) {
      toggleGlobalPlayPause();
      return;
    }
    if (target) playFromAyah(target);
  }

  function handleStepAyah(delta: number) {
    if (!selectedAyah || pageAyahList.length === 0) return;
    const idx = pageAyahList.findIndex(
      (a) => a.surahNumber === selectedAyah.surahNumber && a.ayahNumber === selectedAyah.ayahNumber
    );
    const nextIdx = Math.max(0, Math.min(pageAyahList.length - 1, idx + delta));
    const next = pageAyahList[nextIdx];
    if (!next) return;
    setSelectedAyah(next);
    if (isPlayingAudio) playFromAyah(next);
  }

  // === LIVE BLANK-PAGE TASMI ENGINE ===
  const stopLiveListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop race
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  const resetTasmiMatch = useCallback(() => {
    stopLiveListening();
    committedTokensRef.current = [];
    skipSessionFinalCountRef.current = 0;
    jumpPendingOverlapNormRef.current = [];
    const fresh = createInitialMatchState();
    finalMatchRef.current = fresh;
    setMatchState(fresh);
    setInterimText('');
    setTasmiError('');
    setPeekAll(false);
  }, [stopLiveListening]);

  const startLiveListening = useCallback(() => {
    setTasmiError('');
    setPeekAll(false);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setTasmiError('متصفحك لا يدعم التعرّف الصوتي الحي — يمكنك استخدام التسميع الكتابي أو التسجيل الكامل.');
      return;
    }
    if (pageWordsRef.current.length === 0) {
      setTasmiError('انتظر لحظة حتى يكتمل تحميل كلمات الصفحة.');
      return;
    }

    shouldKeepListeningRef.current = true;
    const bootRecognizer = () => {
      if (!shouldKeepListeningRef.current) return;
      const rec = new Ctor();
      rec.lang = 'ar-SA';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      let sessionFinalTokens: string[] = [];

      rec.onresult = (ev) => {
        const finalParts: string[] = [];
        const interimParts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item?.[0]?.transcript?.trim() || '';
          if (!text) continue;
          if (item.isFinal) finalParts.push(text);
          else interimParts.push(text);
        }
        const newFinalTokens = tokenizeArabicWords(finalParts.join(' '));
        sessionFinalTokens = newFinalTokens;
        const interimTokens = tokenizeArabicWords(interimParts.join(' '));

        // Trim any final tokens that were already consumed during an auto-locate jump in this same session
        const postJumpFinals =
          skipSessionFinalCountRef.current > 0
            ? newFinalTokens.slice(skipSessionFinalCountRef.current)
            : newFinalTokens;

        // Free-Recitation Auto-Locate: detect recited verse from anywhere in the Quran, jump straight to its page, keep prior ayahs visible & mark spoken words immediately as correct!
        if (autoLocateModeRef.current) {
          const allProbeTokens = [...committedTokensRef.current, ...newFinalTokens, ...interimTokens];
          const probeText = allProbeTokens.join(' ').trim();
          setInterimText(probeText);
          if (!locatingInFlightRef.current && allProbeTokens.length >= 2) {
            locatingInFlightRef.current = true;
            setAutoLocateStatus('جارٍ تحديد الموضع من القرآن الكريم...');
            void locateRecitedAyah(probeText)
              .then((found) => {
                if (!found || !autoLocateModeRef.current) {
                  setAutoLocateStatus('واصل القراءة بوضوح لتحديد الآية...');
                  return;
                }
                const targetVerseKey = `${found.surah}:${found.ayah}`;
                const trimmedSpoken = trimOpeningRecitationTokens(allProbeTokens);
                const startOffset = Math.max(0, found.matchedStartIndex || 0);
                autoLocateModeRef.current = false;
                setAutoLocateMode(false);
                setAutoLocateStatus(
                  `تم الفتح على ${found.surahName} — آية ${toArabicDigits(found.ayah)} (ص ${toArabicDigits(found.page)})`
                );

                // Remember how many session tokens have already been consumed so subsequent onresult events
                // continue matching smoothly right from the next word without replaying pre-jump words as errors!
                skipSessionFinalCountRef.current = sessionFinalTokens.length;
                jumpPendingOverlapNormRef.current = [...interimTokens]
                  .map((t) => t.trim())
                  .filter(Boolean);
                committedTokensRef.current = [];
                pendingTasmiStartRef.current = {
                  verseKey: targetVerseKey,
                  page: found.page,
                  initialTokens: trimmedSpoken,
                  startWordOffset: startOffset,
                };

                if (found.page === pageNumber && pageWordsRef.current.length > 0) {
                  const seeded = seedMatchStateAtVerse(
                    pageWordsRef.current,
                    targetVerseKey,
                    startOffset
                  );
                  const progressed =
                    trimmedSpoken.length > 0
                      ? processTranscriptTokens(seeded, pageWordsRef.current, trimmedSpoken, {
                          allowBismillahSkip,
                          isFinalChunk: false,
                          level: tasmiLevelRef.current,
                          pace: tasmiPaceRef.current,
                        })
                      : seeded;
                  finalMatchRef.current = {
                    ...seeded,
                    wordStates: progressed.wordStates,
                    cursor: progressed.cursor,
                    correctCount: progressed.correctCount,
                    lastFeedback: progressed.lastFeedback,
                    lastProcessedTokenCount: 0,
                    spokenTokensHistory: [...trimmedSpoken],
                    finished: progressed.finished,
                  };
                  setMatchState(finalMatchRef.current);
                  pendingTasmiStartRef.current = null;
                } else {
                  setMatchState(createInitialMatchState());
                  finalMatchRef.current = createInitialMatchState();
                  setPageNumber(found.page);
                }
                window.setTimeout(() => setAutoLocateStatus(''), 3500);
              })
              .catch(() => {
                setAutoLocateStatus('تعذر تحديد الموضع مؤقتاً، أعد المحاولة.');
              })
              .finally(() => {
                locatingInFlightRef.current = false;
              });
          }
          return;
        }

        // Wait cleanly if a cross-page auto-locate jump is still loading target page glyphs
        if (pendingTasmiStartRef.current) {
          setInterimText(interimParts.join(' ').trim());
          return;
        }

        // Drop already-revealed interim tokens echoed by the same recognition frame immediately after jump
        let effectiveInterim = interimTokens;
        if (jumpPendingOverlapNormRef.current.length > 0) {
          const overlapLen = jumpPendingOverlapNormRef.current.length;
          if (postJumpFinals.length > 0) {
            jumpPendingOverlapNormRef.current = [];
          } else if (interimTokens.length >= overlapLen) {
            effectiveInterim = interimTokens.slice(overlapLen);
          } else {
            effectiveInterim = [];
          }
        }

        const combinedFinal = [...committedTokensRef.current, ...postJumpFinals];

        if (combinedFinal.length > finalMatchRef.current.lastProcessedTokenCount) {
          finalMatchRef.current = processTranscriptTokens(
            finalMatchRef.current,
            pageWordsRef.current,
            combinedFinal,
            {
              allowBismillahSkip,
              isFinalChunk: true,
              level: tasmiLevelRef.current,
              pace: tasmiPaceRef.current,
            }
          );
        }

        let displayState = finalMatchRef.current;
        if (effectiveInterim.length > 0) {
          displayState = processTranscriptTokens(
            finalMatchRef.current,
            pageWordsRef.current,
            [...combinedFinal, ...effectiveInterim],
            {
              allowBismillahSkip,
              isFinalChunk: false,
              level: tasmiLevelRef.current,
              pace: tasmiPaceRef.current,
            }
          );
        }
        setMatchState(displayState);
        setInterimText(interimParts.join(' ').trim());
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setTasmiError('يرجى السماح بالوصول إلى الميكروفون لبدء التسميع الحي.');
          stopLiveListening();
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setTasmiError('تعذر التقاط الصوت مؤقتاً، أعد المحاولة.');
        }
      };

      rec.onend = () => {
        const leftoverFinals =
          skipSessionFinalCountRef.current > 0
            ? sessionFinalTokens.slice(skipSessionFinalCountRef.current)
            : sessionFinalTokens;
        if (leftoverFinals.length > 0) {
          committedTokensRef.current = [...committedTokensRef.current, ...leftoverFinals];
        }
        skipSessionFinalCountRef.current = 0;
        jumpPendingOverlapNormRef.current = [];
        if (shouldKeepListeningRef.current) {
          const delay = getTasmiPaceMeta(tasmiPaceRef.current).restartDelayMs;
          window.setTimeout(() => bootRecognizer(), delay);
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        setIsListening(true);
      } catch {
        setTasmiError('تعذر تشغيل الميكروفون.');
        stopLiveListening();
      }
    };

    bootRecognizer();
  }, [allowBismillahSkip, pageNumber, stopLiveListening]);

  function handleStartTasmi(autoListen = false) {
    pauseGlobalAudio();
    void preloadQuranLocatorIndex().catch(() => undefined);
    setSelectedAyah(null);
    setRevealMode('all');
    setRecallMode('full');
    setChromeVisible(false);
    setEdgesVisible(false);
    setTasmiActive(true);
    setTasmiStartOpen(false);
    setTasmiStartSurah(currentSurahNumber);
    setTasmiStartAyah(pageAyahList[0]?.ayahNumber || 1);
    setAutoLocateMode(false);
    setAutoLocateStatus('');
    pendingTasmiStartRef.current = null;
    resetTasmiMatch();
    if (autoListen) {
      window.setTimeout(() => startLiveListening(), 140);
    }
  }

  function handleToggleAutoLocate() {
    if (autoLocateMode) {
      setAutoLocateMode(false);
      setAutoLocateStatus('');
      return;
    }
    pauseGlobalAudio();
    void preloadQuranLocatorIndex().catch(() => undefined);
    setTasmiActive(true);
    setTasmiStartOpen(false);
    setAutoLocateMode(true);
    setAutoLocateStatus('اقرأ أي آية من القرآن الكريم وسيفتح التطبيق على موضعها فوراً...');
    if (!isListening) {
      window.setTimeout(() => startLiveListening(), 100);
    }
  }

  function handleSetTasmiStartVerse(surahNum: number, ayahNum: number, targetPage: number) {
    const verseKey = `${surahNum}:${ayahNum}`;
    committedTokensRef.current = [];
    setAutoLocateMode(false);
    setTasmiStartOpen(false);
    setPeekAll(false);
    setTasmiError('');
    setAutoLocateStatus(
      `بدء التسميع من ${surahNameMap.get(surahNum) || `سورة ${toArabicDigits(surahNum)}`} — آية ${toArabicDigits(ayahNum)}`
    );
    window.setTimeout(() => setAutoLocateStatus(''), 3000);

    if (targetPage === pageNumber && pageWordsRef.current.length > 0) {
      const seeded = seedMatchStateAtVerse(pageWordsRef.current, verseKey);
      finalMatchRef.current = seeded;
      setMatchState(seeded);
      pendingTasmiStartRef.current = null;
    } else {
      pendingTasmiStartRef.current = {
        verseKey,
        page: targetPage,
        initialTokens: [],
        startWordOffset: 0,
      };
      const fresh = createInitialMatchState();
      finalMatchRef.current = fresh;
      setMatchState(fresh);
      setPageNumber(targetPage);
    }
  }

  async function handleJumpAndStartCustomTasmi() {
    const sNum = Math.max(1, Math.min(114, tasmiStartSurah));
    const maxA = allSurahs.find((s) => s.number === sNum)?.numberOfAyahs || 286;
    const aNum = Math.max(1, Math.min(maxA, tasmiStartAyah));
    setTasmiStartBusy(true);
    try {
      const verified = await getVerifiedAyahFromJson(sNum, aNum);
      handleSetTasmiStartVerse(verified.surah, verified.ayah, verified.page);
    } catch {
      setTasmiError('تعذر تحديد رقم الآية، تحقق من الاختيار.');
    } finally {
      setTasmiStartBusy(false);
    }
  }

  // Apply pending Free Tasmi or custom-start seed immediately once the target page finishes loading
  useEffect(() => {
    const pending = pendingTasmiStartRef.current;
    if (!tasmiActive || !pending || pending.page !== pageNumber || pageWords.length === 0) {
      return;
    }
    const seeded = seedMatchStateAtVerse(pageWords, pending.verseKey, pending.startWordOffset);
    const progressed =
      pending.initialTokens.length > 0
        ? processTranscriptTokens(seeded, pageWords, pending.initialTokens, {
            allowBismillahSkip,
            isFinalChunk: false,
            level: tasmiLevelRef.current,
            pace: tasmiPaceRef.current,
          })
        : seeded;
    finalMatchRef.current = {
      ...seeded,
      wordStates: progressed.wordStates,
      cursor: progressed.cursor,
      correctCount: progressed.correctCount,
      lastFeedback: progressed.lastFeedback,
      lastProcessedTokenCount: 0,
      spokenTokensHistory: [...pending.initialTokens],
      finished: progressed.finished,
    };
    setMatchState(finalMatchRef.current);
    pendingTasmiStartRef.current = null;
  }, [tasmiActive, pageNumber, pageWords, allowBismillahSkip]);

  function playCorrectionSheikhAudio(verseKey?: string) {
    if (!verseKey) return;
    const [sStr, aStr] = verseKey.split(':');
    const sNum = Number(sStr);
    const aNum = Number(aStr);
    if (!Number.isInteger(sNum) || !Number.isInteger(aNum) || sNum < 1 || aNum < 1) return;
    const sName = surahNameMap.get(sNum) || `سورة ${toArabicDigits(sNum)}`;
    playGlobalAudioQueue(
      [
        {
          surahNumber: sNum,
          ayahNumber: aNum,
          surahName: sName,
          reciterId: selectedReciter.id,
          pageNumber,
          surahTotalAyahs: allSurahs.find((s) => s.number === sNum)?.numberOfAyahs,
        },
      ],
      0,
      {
        reciterId: selectedReciter.id,
        continueInSurah: false,
      }
    );
  }

  function handleExitTasmi() {
    setAutoLocateMode(false);
    setAutoLocateStatus('');
    resetTasmiMatch();
    setTasmiActive(false);
  }

  function handleSkipTasmiWord() {
    if (matchState.cursor >= pageWords.length) return;
    const word = pageWords[matchState.cursor];
    const key = getQcfWordKey(word);
    const nextState: LiveMatchState = {
      ...matchState,
      wordStates: { ...matchState.wordStates, [key]: 'skipped' },
      skippedCount: matchState.skippedCount + 1,
      cursor: matchState.cursor + 1,
      finished: matchState.cursor + 1 >= pageWords.length,
    };
    finalMatchRef.current = nextState;
    setMatchState(nextState);
  }

  // Auto-flip seamlessly to the next page during live Tasmi while keeping the microphone running!
  useEffect(() => {
    if (
      tasmiActive &&
      isListening &&
      matchState.finished &&
      pageWords.length > 0 &&
      !autoLocateMode
    ) {
      if (pageNumber < 604 && !autoFlippingRef.current) {
        autoFlippingRef.current = true;
        setAutoLocateStatus(`أحسنت! جارٍ الانتقال تلقائياً للصفحة ${toArabicDigits(pageNumber + 1)}...`);
        const t = window.setTimeout(() => {
          committedTokensRef.current = [];
          const fresh = createInitialMatchState();
          finalMatchRef.current = fresh;
          setMatchState(fresh);
          setInterimText('');
          setPageNumber((p) => Math.min(604, p + 1));
          autoFlippingRef.current = false;
          window.setTimeout(() => setAutoLocateStatus(''), 2500);
        }, 700);
        return () => window.clearTimeout(t);
      }
      if (pageNumber >= 604) {
        stopLiveListening();
      }
    }
    return undefined;
  }, [tasmiActive, isListening, matchState.finished, pageWords.length, pageNumber, autoLocateMode, stopLiveListening]);

  // Cleanup mic on unmount ONLY — keep background audio playing seamlessly across screens!
  useEffect(() => {
    return () => {
      stopLiveListening();
    };
  }, [stopLiveListening]);

  // Navigation helpers
  const stepPage = useCallback(
    (delta: number) => {
      setSelectedAyah(null);
      setSelectedGharib(null);
      setRevealedWordKeys(new Set());
      setRevealedUpToAyah(1);
      if (tasmiActive) resetTasmiMatch();

      const stepSize = orientation === 'landscape' && !tasmiActive ? 2 : 1;
      setPageNumber((prev) => {
        const next = prev + delta * stepSize;
        return Math.max(1, Math.min(604, next));
      });
    },
    [orientation, resetTasmiMatch, tasmiActive]
  );

  const handleJumpToPage = useCallback(
    (targetPage: number, highlightAyah?: { surahNumber: number; numberInSurah: number }) => {
      const clamped = Math.max(1, Math.min(604, targetPage));
      setSelectedGharib(null);
      setRevealedWordKeys(new Set());
      setRevealedUpToAyah(1);
      if (tasmiActive) resetTasmiMatch();
      setPageNumber(clamped);
      if (highlightAyah) {
        setSelectedAyah({
          surahNumber: highlightAyah.surahNumber,
          ayahNumber: highlightAyah.numberInSurah,
          surahName:
            surahNameMap.get(highlightAyah.surahNumber) ||
            `سورة ${toArabicDigits(highlightAyah.surahNumber)}`,
          text: '',
        });
      } else {
        setSelectedAyah(null);
      }
    },
    [resetTasmiMatch, surahNameMap, tasmiActive]
  );

  // Keyboard navigation (RTL: ArrowLeft = Next page, ArrowRight = Prev page)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (menuOpen || indexOpen || customizeOpen || ayahSheetOpen || shareModalOpen || rabtaExportOpen) return;
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement) return;
      if (ev.key === 'ArrowLeft') stepPage(1);
      else if (ev.key === 'ArrowRight') stepPage(-1);
      else if (ev.key === 'Escape') {
        if (tasmiActive) handleExitTasmi();
        else if (selectedAyah) {
          setSelectedAyah(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Auto-flip timer
  useEffect(() => {
    if (!autoFlipEnabled || tasmiActive || isPlayingAudio) return;
    const id = window.setInterval(() => stepPage(1), Math.max(5, autoFlipSeconds) * 1000);
    return () => window.clearInterval(id);
  }, [autoFlipEnabled, autoFlipSeconds, isPlayingAudio, stepPage, tasmiActive]);

  // Swipe & two-finger pinch-to-zoom gestures (true vector zoom preserves 100% sharpness & line order)
  function handleTouchStart(ev: React.TouchEvent) {
    if (anyOverlayOpen) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    const target = ev.target as HTMLElement | null;
    if (target?.closest('[data-floating-bar="true"], [role="dialog"], [role="menu"]')) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    if (ev.touches.length === 2) {
      const dx = ev.touches[0].clientX - ev.touches[1].clientX;
      const dy = ev.touches[0].clientY - ev.touches[1].clientY;
      pinchStartDist.current = Math.hypot(dx, dy);
      pinchStartZoom.current = zoom;
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    if (zoom > 1.05) return;
    touchStartX.current = ev.touches[0]?.clientX ?? null;
    touchStartY.current = ev.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(ev: React.TouchEvent) {
    if (anyOverlayOpen) return;
    if (ev.touches.length === 2 && pinchStartDist.current) {
      const dx = ev.touches[0].clientX - ev.touches[1].clientX;
      const dy = ev.touches[0].clientY - ev.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = Math.max(0.85, Math.min(2.6, Number((pinchStartZoom.current * (dist / pinchStartDist.current)).toFixed(2))));
      setZoom(next);
    }
  }

  function handleTouchEnd(ev: React.TouchEvent) {
    if (ev.touches.length < 2 && pinchStartDist.current) {
      pinchStartDist.current = null;
      if (Math.abs(zoom - 1) > 0.01) {
        revealZoomHud(2000);
      }
    } else if (ev.touches.length < 2) {
      pinchStartDist.current = null;
    }
    if (anyOverlayOpen) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = (ev.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    const dy = (ev.changedTouches[0]?.clientY ?? touchStartY.current) - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      // RTL swipe: drag right -> next page, drag left -> prev page
      if (dx > 0) stepPage(1);
      else stepPage(-1);
    }
  }

  function handleWheelZoom(ev: React.WheelEvent) {
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      const delta = ev.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.max(0.85, Math.min(2.6, Number((z + delta).toFixed(2)))));
    }
  }

  const handleToggleRevealWord = useCallback((wordKey: string) => {
    setRevealedWordKeys((prev) => {
      const next = new Set(prev);
      if (next.has(wordKey)) next.delete(wordKey);
      else next.add(wordKey);
      return next;
    });
  }, []);

  const handlePageLoaded = useCallback((loaded: QcfPageData) => {
    setLoadedPages((prev) =>
      prev[loaded.page_number] === loaded ? prev : { ...prev, [loaded.page_number]: loaded }
    );
  }, []);

  const handleWordClick = useCallback(
    (word: QcfWord) => {
      if (tasmiActive) return;
      const clicked: SelectedAyahInfo = {
        surahNumber: word.surah_number,
        ayahNumber: word.ayah_number,
        surahName:
          surahNameMap.get(word.surah_number) || `سورة ${toArabicDigits(word.surah_number)}`,
        text: getAyahText(word.surah_number, word.ayah_number) || word.text_uthmani,
      };
      setSelectedAyah(clicked);
    },
    [getAyahText, surahNameMap, tasmiActive]
  );

  // Paper colors
  const effectivePageBg = darkMode ? '#0F1816' : mushafCustom.pageBg || '#FBF4E1';
  const effectiveTextColor = darkMode ? '#EEF3F0' : mushafCustom.textColor || '#161D18';
  const effectiveMarginBg = darkMode ? '#080F0D' : mushafCustom.marginBg || '#EFE5C8';

  const activeAyahKey = selectedAyah
    ? `${selectedAyah.surahNumber}:${selectedAyah.ayahNumber}`
    : tasmiActive && matchState.cursor < pageWords.length && isListening
    ? pageWords[matchState.cursor].verse_key
    : undefined;

  const tasmiProgressPct =
    pageWords.length > 0 ? Math.min(100, Math.round((matchState.cursor / pageWords.length) * 100)) : 0;
  const tasmiAttempted = matchState.correctCount + matchState.wrongCount + matchState.skippedCount;
  const tasmiAccuracy =
    tasmiAttempted > 0 ? Math.round((matchState.correctCount / tasmiAttempted) * 100) : 100;

  const showTopBar = chromeVisible || anyOverlayOpen;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 h-[100dvh] w-screen flex flex-col overflow-hidden select-none transition-colors"
      style={{
        backgroundColor: isMobileFullscreen ? effectivePageBg : effectiveMarginBg,
        color: effectiveTextColor,
      }}
      onWheel={handleWheelZoom}
      onMouseMove={(e) => {
        // Desktop: hovering near top edge reveals the taskbar; hovering near side edges reveals page arrows
        if (e.clientY <= 64) {
          revealChrome(3200);
        }
        const nearSide = e.clientX <= 76 || e.clientX >= viewport.w - 76;
        if (nearSide !== edgesVisible) setEdgesVisible(nearSide);
      }}
    >
      {/* Subtle Top Tap / Hover Strip to Reveal Hidden Taskbar (mobile & desktop) */}
      {!showTopBar && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            revealChrome(3800);
          }}
          aria-label="إظهار شريط الأدوات"
          className="fixed top-0 inset-x-0 h-8 z-30 flex items-start justify-center pt-1.5 bg-transparent focus:outline-none touch-manipulation"
        >
          <span className="w-10 h-1 rounded-full bg-[#B88E3B]/45" />
        </button>
      )}

      {/* Auto-Hiding Floating Overlay Top Bar — Never pushes or shrinks the Quran page */}
      <header
        className={`fixed top-0 inset-x-0 z-30 flex items-center justify-between gap-2 px-2.5 sm:px-4 pt-2 pb-1.5 transition-[transform,opacity] duration-250 ease-out ${
          showTopBar
            ? 'translate-y-0 opacity-100'
            : '-translate-y-full opacity-0 pointer-events-none'
        }`}
      >
        {/* Right: Single Clean Hierarchical Dropdown Menu Trigger */}
        <QuranMainMenu
          open={menuOpen}
          onToggleOpen={() => setMenuOpen((o) => !o)}
          onClose={() => setMenuOpen(false)}
          onOpenIndex={(t) => {
            setIndexTab(t);
            setIndexOpen(true);
          }}
          onOpenCustomize={() => setCustomizeOpen(true)}
          onOpenRabtaExport={() => setRabtaExportOpen(true)}
          onNavigateRoute={onNavigateRoute}
          onOpenAccount={onOpenAccount}
          isSignedIn={isSignedIn}
          accountLabel={accountLabel}
          orientation={orientation}
          onChangeOrientation={setOrientation}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
          onZoomOut={() => setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}
          onZoomReset={() => setZoom(1)}
          autoFlipEnabled={autoFlipEnabled}
          autoFlipSeconds={autoFlipSeconds}
          onToggleAutoFlip={() => setAutoFlipEnabled((v) => !v)}
          engine={mushafEngine}
          onChangeEngine={onChangeMushafEngine}
          custom={mushafCustom}
          onChangeCustom={onChangeMushafCustom}
          themeMode={themeMode}
          onChangeThemeMode={onChangeThemeMode}
          darkMode={darkMode}
          isCurrentPageBookmarked={isCurrentPageBookmarked}
          onToggleCurrentPageBookmark={() =>
            onTogglePageBookmark(pageNumber, currentSurahName, currentJuz)
          }
          reciterId={reciterId}
          onChangeReciter={onChangeReciter}
          playbackRate={playbackRate}
          onChangePlaybackRate={setPlaybackRate}
          repeatAyah={repeatAyah}
          onToggleRepeatAyah={toggleRepeatAyah}
          isPlayingAudio={isPlayingAudio || audioLoading}
          onTogglePlayPageAudio={handleTogglePlaySelected}
          tasmiActive={tasmiActive}
          strictBlankOnly={strictBlankOnly}
          onStartTasmi={handleStartTasmi}
          onExitTasmi={handleExitTasmi}
          onToggleStrictBlank={() => setStrictBlankOnly((v) => !v)}
          onOpenFullTasmiStudio={() => onOpenFullTasmi(currentSurahNumber, pageNumber)}
          revealMode={revealMode}
          onChangeRevealMode={(m) => {
            setRevealMode(m);
            setRevealedUpToAyah(1);
          }}
          recallMode={recallMode}
          onChangeRecallMode={(m) => {
            setRecallMode(m);
            setRevealedWordKeys(new Set());
          }}
        />

        {/* Center: Subtle Clickable Surah & Page Indicator */}
        <button
          type="button"
          data-tour="surah-indicator"
          onClick={() => {
            setIndexTab('surahs');
            setIndexOpen(true);
          }}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[var(--bg-surface)]/82 backdrop-blur-md border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] transition-colors shadow-sm truncate max-w-[52vw]"
        >
          <span className="font-quran text-sm leading-none truncate">{currentSurahName}</span>
          <span className="opacity-40 hidden sm:inline">·</span>
          <span className="text-[11px] opacity-80 hidden sm:inline shrink-0">
            ج {toArabicDigits(currentJuz)}
          </span>
          <span className="opacity-45">·</span>
          <span className="font-mono-num text-[11px] opacity-80 shrink-0">
            {displayedPages.length === 2
              ? `${toArabicDigits(displayedPages[0])}–${toArabicDigits(displayedPages[1])}`
              : `ص ${toArabicDigits(pageNumber)}`}
          </span>
        </button>

        {/* Left: Minimal Utility Icons (Mushaf Edition Dropdown + Spread Toggle + Day/Night) */}
        <div data-tour="utility-controls" className="flex items-center gap-1.5 shrink-0">
          {/* Quick Mushaf Edition Dropdown directly beside the 1/2-page spread toggle */}
          <div ref={editionMenuRef} data-tour="edition-menu" className="relative">
            <button
              type="button"
              onClick={() => setEditionMenuOpen((v) => !v)}
              aria-label="اختيار نسخة المصحف"
              aria-expanded={editionMenuOpen}
              title="اختيار نسخة المصحف"
              className={`inline-flex items-center justify-center gap-0.5 h-9 px-2 rounded-xl border active:scale-95 transition-[background-color,transform] duration-75 shadow-sm touch-manipulation ${
                editionMenuOpen
                  ? 'bg-[var(--bg-accent-soft)] border-[#1C5A3C]/50 text-[#1C5A3C] dark:text-[#7FD1A6]'
                  : 'bg-[var(--bg-surface)]/85 border-[var(--border-hairline)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {editionMenuOpen && (
              <div
                role="menu"
                aria-label="نسخ المصحف"
                className="absolute left-0 top-[calc(100%+6px)] z-50 w-64 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5 animate-fade-in"
              >
                <p className="px-2.5 pt-1 pb-1 text-[11px] font-bold text-[var(--ink-muted)]">
                  اختر نسخة المصحف
                </p>
                {(
                  [
                    {
                      id: 'interactive',
                      label: 'التفاعلي ١٥ سطراً',
                      sub: 'ألوان التجويد وغريب القرآن',
                    },
                    {
                      id: 'mutashabihat',
                      label: 'مصحف المتشابهات',
                      sub: 'تلوين المتشابه فقط مع مواضعه',
                    },
                    {
                      id: 'qcf-v2',
                      label: 'مصحف المدينة ١٥ سطراً',
                      sub: 'خط عثمان طه الأصلي (QCF V2)',
                    },
                    {
                      id: 'maknon-hd',
                      label: 'مصحف مصوّر HD',
                      sub: 'صفحات مصوّرة عالية الدقة',
                    },
                  ] as { id: MushafEngine; label: string; sub: string }[]
                ).map((opt) => {
                  const active =
                    mushafEngine === opt.id ||
                    (opt.id === 'maknon-hd' && mushafEngine === 'maknon-std');
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onChangeMushafEngine(opt.id);
                        setEditionMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-right transition-colors touch-manipulation ${
                        active
                          ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                          : 'hover:bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{opt.label}</p>
                        <p className="text-[10.5px] text-[var(--ink-muted)] truncate">{opt.sub}</p>
                      </div>
                      {active && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setUserPinnedOrientation(true);
              setOrientation((o) => (o === 'landscape' ? 'portrait' : 'landscape'));
            }}
            aria-label={orientation === 'landscape' ? 'عرض صفحة واحدة' : 'عرض صفحتين متجاورتين'}
            title={orientation === 'landscape' ? 'صفحة واحدة' : 'صفحتان متجاورتان'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--bg-surface)]/85 border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-[background-color,transform] duration-75 shadow-sm touch-manipulation"
          >
            {orientation === 'landscape' ? (
              <RectangleVertical className="w-4 h-4" />
            ) : (
              <Columns2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleNativeFullscreen}
            aria-label={isFullscreenActive ? 'الخروج من ملء الشاشة' : 'ملء الشاشة الكامل'}
            title={isFullscreenActive ? 'الخروج من ملء الشاشة' : 'ملء الشاشة الكامل'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--bg-surface)]/85 border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-[background-color,transform] duration-75 shadow-sm touch-manipulation"
          >
            {isFullscreenActive ? (
              <Minimize2 className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            title={darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--bg-surface)]/85 border border-[var(--border-hairline)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] active:scale-95 transition-[background-color,transform] duration-75 shadow-sm touch-manipulation"
          >
            {darkMode ? (
              <Sun className="w-4 h-4 text-[#E5C57B]" />
            ) : (
              <Moon className="w-4 h-4 text-[#1C5A3C]" />
            )}
          </button>
        </div>
      </header>

      {/* Main Fullscreen Mushaf Canvas — Fills 100dvh edge-to-edge; tap margin/empty area to toggle taskbar */}
      <main
        data-tour="mushaf-canvas"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={() => {
          if (anyOverlayOpen) return;
          if (chromeVisible) setChromeVisible(false);
          else revealChrome(3500);
        }}
        className={`relative flex-1 min-h-0 h-full w-full flex flex-col items-center ${
          isMobilePortraitFullscreen && zoom <= 1.02 ? 'overflow-hidden' : 'overflow-auto'
        } ${isMobileFullscreen ? 'p-0' : 'px-0 sm:px-2 pb-1.5 pt-0.5 sm:pb-2 sm:pt-1'}`}
      >
        {/* Subtle Desktop Edge Page Arrows (appear only when hovering near sides or when taskbar is shown) */}
        <button
          type="button"
          disabled={pageNumber <= 1}
          onClick={(e) => {
            e.stopPropagation();
            stepPage(-1);
          }}
          aria-label="الصفحة السابقة"
          className={`hidden md:flex fixed right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-14 items-center justify-center rounded-xl bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-primary)] shadow-md disabled:opacity-0 transition-[background-color,opacity,transform] duration-200 active:scale-95 touch-manipulation ${
            showTopBar || edgesVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <button
          type="button"
          disabled={pageNumber >= 604}
          onClick={(e) => {
            e.stopPropagation();
            stepPage(1);
          }}
          aria-label="الصفحة التالية"
          className={`hidden md:flex fixed left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-14 items-center justify-center rounded-xl bg-[var(--bg-surface)]/85 hover:bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-primary)] shadow-md disabled:opacity-0 transition-[background-color,opacity,transform] duration-200 active:scale-95 touch-manipulation ${
            showTopBar || edgesVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* True Vector-Zoomable Page: balanced proportionally on tall mobile screens & centered vertically */}
        {(() => {
          const baseWidth = isMobileFullscreen
            ? viewport.w
            : displayedPages.length === 2
              ? Math.min(1440, Math.max(640, viewport.w - 16))
              : isPhoneLandscape
                ? Math.max(480, viewport.w - 4)
                : Math.min(920, Math.max(320, viewport.w - 2));
          const targetWidth = Math.round(baseWidth * zoom);

          const renderSingleMushafPage = (
            pNum: number,
            side: 'right' | 'left' | 'single'
          ) =>
            mushafEngine === 'maknon-hd' || mushafEngine === 'maknon-std' ? (
              <div
                key={pNum}
                onClick={() => {
                  const firstAyah = loadedPages[pNum]?.lines
                    .flatMap((l) => l.words)
                    .find((w) => w.char_type_name === 'word');
                  if (firstAyah) handleWordClick(firstAyah);
                }}
                className={`relative w-full overflow-hidden flex items-center justify-center p-0 cursor-pointer ${
                  isMobilePortraitFullscreen
                    ? 'h-[100dvh]'
                    : pNum === 1 || pNum === 2
                      ? 'aspect-[1542/2074]'
                      : 'aspect-[1875/3104]'
                }`}
                style={{
                  backgroundColor: effectivePageBg,
                }}
              >
                <img
                  src={`/api/quran/image/${mushafEngine === 'maknon-std' ? 'std' : 'high'}/${pNum}`}
                  alt={`صفحة ${pNum} من مصحف المدينة المصوّر`}
                  style={{
                    ...(darkMode
                      ? { filter: 'invert(0.92) hue-rotate(180deg) brightness(1.04) contrast(1.03)' }
                      : {}),
                    ...(isMobileFullscreen
                      ? { transform: 'scale(1.13)', transformOrigin: 'center center' }
                      : {}),
                  }}
                  className="w-full h-full object-contain select-none"
                />
              </div>
            ) : (
              <QcfMadinahPage
                key={pNum}
                pageNumber={pNum}
                allSurahs={allSurahs}
                pageBg={effectivePageBg}
                textColor={effectiveTextColor}
                highlightColor={mushafCustom.highlightColor}
                bookmarkColor={mushafCustom.bookmarkColor}
                darkMode={darkMode}
                activeAyahKey={activeAyahKey}
                tasmiMode={tasmiActive && !peekAll && pNum === pageNumber}
                strictBlankMarkersOnly={tasmiActive && strictBlankOnly}
                wordStates={tasmiActive && pNum === pageNumber ? matchState.wordStates : undefined}
                onPageLoaded={handlePageLoaded}
                onChangePage={(p) => handleJumpToPage(p)}
                mutashabihatMode={!tasmiActive && mushafEngine === 'mutashabihat'}
                showTajweedColors={
                  !tasmiActive && mushafEngine === 'interactive' && mushafCustom.highlightTajweed
                }
                highlightGharib={
                  !tasmiActive && mushafEngine === 'interactive' && mushafCustom.highlightGharib
                }
                highlightAllahName={
                  !tasmiActive && mushafEngine === 'interactive' && mushafCustom.highlightAllahName
                }
                showLegend={false}
                revealMode={!tasmiActive ? revealMode : 'all'}
                revealedUpToIndex={revealedUpToAyah}
                recallMode={!tasmiActive ? recallMode : 'full'}
                revealedWordKeys={revealedWordKeys}
                onToggleRevealWord={handleToggleRevealWord}
                onSelectGharib={(word, entry) => setSelectedGharib({ word, entry })}
                spreadSide={side}
                fullBleed={isMobileFullscreen}
                fillViewportHeight={isMobilePortraitFullscreen}
                onSelectWord={handleWordClick}
              />
            );

          return (
            <div
              className={`mx-auto my-auto shrink-0 flex flex-col items-center ${
                isMobileFullscreen ? 'p-0' : 'px-0 sm:px-2'
              }`}
              style={{
                width: `${targetWidth}px`,
                maxWidth: 'none',
              }}
            >
              <OpenBookFrame
                pageNumber={pageNumber}
                isSpread={displayedPages.length === 2}
                displayedPages={displayedPages}
                renderPage={renderSingleMushafPage}
                frameless={isMobileFullscreen}
                pageBg={effectivePageBg}
                darkMode={darkMode}
              >
                <div
                  className={`w-full grid gap-0 ${
                    displayedPages.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {displayedPages.map((pNum, idx) =>
                    renderSingleMushafPage(
                      pNum,
                      displayedPages.length === 2 ? (idx === 0 ? 'right' : 'left') : 'single'
                    )
                  )}
                </div>
              </OpenBookFrame>
            </div>
          );
        })()}
      </main>

      {/* Inline Gharib Word Meaning Popover */}
      {selectedGharib && !tasmiActive && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[#B88E3B]/60 shadow-2xl p-4 flex items-start justify-between gap-3 animate-fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="space-y-0.5">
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
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* CONTEXTUAL FLOATING BAR 1: Ayah Interactive Actions (تشغيل · حفظ · تفسير · ربط · متشابه) */}
      {selectedAyah && !tasmiActive && (
        <div
          data-floating-bar="true"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={`fixed left-1/2 -translate-x-1/2 z-40 w-[min(95vw,560px)] rounded-2xl bg-[var(--bg-surface)]/96 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl px-3 py-2.5 space-y-2 animate-fade-in transition-[bottom] duration-200 ${
            hasGlobalAudioSession ? 'bottom-[74px]' : 'bottom-4'
          }`}
        >
          {/* Top Row: Ayah Info + Prev/Next + Bookmark + Close */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--ink-primary)] truncate">
                {selectedAyah.surahName} · آية {toArabicDigits(selectedAyah.ayahNumber)}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                {ayahActionToast || audioError || `${selectedReciter.shortName} · ${playbackRate}×`}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleStepAyah(-1)}
                aria-label="الآية السابقة"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleStepAyah(1)}
                aria-label="الآية التالية"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const key = `${selectedAyah.surahNumber}:${selectedAyah.ayahNumber}`;
                  void copyVerifiedAyah(selectedAyah.surahNumber, selectedAyah.ayahNumber)
                    .then(() => {
                      setAyahCopiedKey(key);
                      setAyahActionToast('تم نسخ الآية مع اسم السورة والرقم');
                      setTimeout(() => {
                        setAyahCopiedKey('');
                        setAyahActionToast('');
                      }, 2200);
                    })
                    .catch(() => {
                      setAyahActionToast('تعذر نسخ الآية حالياً');
                      setTimeout(() => setAyahActionToast(''), 2200);
                    });
                }}
                aria-label="نسخ الآية"
                title="نسخ الآية"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                {ayahCopiedKey === `${selectedAyah.surahNumber}:${selectedAyah.ayahNumber}` ? (
                  <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                aria-label="مشاركة الآية"
                title="مشاركة الآية"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onToggleAyahBookmark(
                    selectedAyah.surahNumber,
                    selectedAyah.surahName,
                    selectedAyah.ayahNumber,
                    selectedAyah.text || getAyahText(selectedAyah.surahNumber, selectedAyah.ayahNumber)
                  )
                }
                aria-label="وضع علامة مرجعية للآية"
                title={isSelectedAyahBookmarked ? 'إزالة العلامة' : 'علامة مرجعية'}
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <Bookmark
                  className="w-4 h-4 text-[#B88E3B]"
                  fill={isSelectedAyahBookmarked ? '#B88E3B' : 'none'}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAyahSheetOpen(false);
                  setSelectedAyah(null);
                }}
                aria-label="إغلاق شريط الآية"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Action Row: تشغيل · حفظ · تفسير · ربط · متشابه */}
          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlaySelected}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl bg-[#1C5A3C] text-white text-[11px] font-bold hover:bg-[#15452E] active:scale-[0.97] transition-[background-color,transform] shadow-sm touch-manipulation"
            >
              {audioLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlayingAudio ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              <span>{isPlayingAudio ? 'إيقاف' : 'تشغيل'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleStartTasmi(true)}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] text-[11px] font-bold hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] touch-manipulation"
            >
              <Mic className="w-4 h-4" />
              <span>حفظ</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAyahSheetTab('tafsir');
                setAyahSheetOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-primary)] text-[11px] font-semibold hover:bg-[var(--bg-accent-soft)] active:scale-[0.97] transition-[background-color,transform] touch-manipulation"
            >
              <BookOpenText className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
              <span>تفسير</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAyahSheetTab('link');
                setAyahSheetOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-primary)] text-[11px] font-semibold hover:bg-[var(--bg-accent-soft)] active:scale-[0.97] transition-[background-color,transform] touch-manipulation"
            >
              <GitBranch className="w-4 h-4 text-[#2A4E94] dark:text-[#91B4FF]" />
              <span>ربط</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAyahSheetTab('mutashabihat');
                setAyahSheetOpen(true);
              }}
              className="flex flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-primary)] text-[11px] font-semibold hover:bg-[var(--bg-accent-soft)] active:scale-[0.97] transition-[background-color,transform] touch-manipulation"
            >
              <Layers className="w-4 h-4 text-[#0B646F] dark:text-[#6FE0EC]" />
              <span>متشابه</span>
            </button>
          </div>
        </div>
      )}

      {/* CONTEXTUAL FLOATING BAR 2: Live Blank-Page Tasmi Play / Stop Bar */}
      {tasmiActive && (
        <div
          data-floating-bar="true"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={`fixed left-1/2 -translate-x-1/2 z-40 w-[min(95vw,600px)] flex flex-col gap-2 animate-fade-in transition-[bottom] duration-200 ${
            hasGlobalAudioSession ? 'bottom-[74px]' : 'bottom-4'
          }`}
        >
          {tasmiStartOpen && (
            <div className="rounded-2xl bg-[var(--bg-surface)]/97 backdrop-blur-md border border-[var(--border-strong)] shadow-xl p-3 space-y-2.5 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--ink-primary)]">اختر نقطة بداية التسميع</p>
                <button
                  type="button"
                  onClick={() => setTasmiStartOpen(false)}
                  className="text-[11px] px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                >
                  إغلاق
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTasmiStartOpen(false);
                    pendingTasmiStartRef.current = null;
                    committedTokensRef.current = [];
                    const fresh = createInitialMatchState();
                    finalMatchRef.current = fresh;
                    setMatchState(fresh);
                    setAutoLocateStatus('بدء التسميع من أول الصفحة الحالية');
                    window.setTimeout(() => setAutoLocateStatus(''), 2500);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] hover:opacity-90"
                >
                  بداية الصفحة الحالية
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTasmiStartOpen(false);
                    if (!autoLocateMode) handleToggleAutoLocate();
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#B88E3B]/18 text-[#8C6820] dark:text-[#E8C57B] hover:opacity-90"
                >
                  تسميع حر تلقائي بالصوت
                </button>
              </div>

              {pageAyahList.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold text-[var(--ink-muted)]">أو ابدأ من آية في هذه الصفحة:</p>
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {pageAyahList.map((a) => (
                      <button
                        key={`start-${a.surahNumber}:${a.ayahNumber}`}
                        type="button"
                        onClick={() => handleSetTasmiStartVerse(a.surahNumber, a.ayahNumber, pageNumber)}
                        className="px-2 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] font-medium hover:bg-[var(--bg-accent-soft)]"
                      >
                        آية {toArabicDigits(a.ayahNumber)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
                <select
                  value={tasmiStartSurah}
                  onChange={(e) => {
                    setTasmiStartSurah(Number(e.target.value));
                    setTasmiStartAyah(1);
                  }}
                  aria-label="اختر سورة بداية التسميع"
                  className="flex-1 min-w-[120px] min-h-[34px] px-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs"
                >
                  {allSurahs.map((s) => (
                    <option key={s.number} value={s.number}>
                      {toArabicDigits(s.number)}. {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={allSurahs.find((s) => s.number === tasmiStartSurah)?.numberOfAyahs || 286}
                  value={tasmiStartAyah}
                  onChange={(e) => setTasmiStartAyah(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="رقم آية بداية التسميع"
                  className="w-16 min-h-[34px] px-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs text-center font-mono-num"
                />
                <button
                  type="button"
                  disabled={tasmiStartBusy}
                  onClick={() => void handleJumpAndStartCustomTasmi()}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1C5A3C] text-white text-[11px] font-bold disabled:opacity-50"
                >
                  {tasmiStartBusy ? '...' : 'ابدأ من هنا'}
                </button>
              </div>
            </div>
          )}

          {tasmiSettingsOpen && (
            <div className="rounded-2xl bg-[var(--bg-surface)]/97 backdrop-blur-md border border-[var(--border-strong)] shadow-xl p-3 space-y-2 animate-fade-in">
              <TasmiLevelSelector
                level={tasmiLevel}
                onChangeLevel={setTasmiLevel}
                pace={tasmiPace}
                onChangePace={setTasmiPace}
                detectedPace={matchState.detectedPace}
                compact
                showDescriptions
              />
              {tasmiLevel !== 'beginner' && (
                <p className="text-[10px] text-[var(--ink-muted)] leading-relaxed border-t border-[var(--border-hairline)] pt-1.5">
                  لتدقيق التشكيل والتجويد كاملاً بالصوت اضغط على «عرض التصحيح المفصّل» أو استخدم التسميع الصوتي الكامل.
                </p>
              )}
            </div>
          )}

          {(autoLocateStatus || interimText || tasmiError || matchState.finished || matchState.lastFeedback?.status === 'wrong') && (
            <div className="mx-auto max-w-full rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-hairline)] shadow-lg px-3.5 py-2 text-xs text-center space-y-1.5">
              {tasmiError ? (
                <span className="text-[#A62E2E] dark:text-[#F88A8A] font-medium">{tasmiError}</span>
              ) : autoLocateStatus ? (
                <span className="text-[#1C5A3C] dark:text-[#7FD1A6] font-bold">{autoLocateStatus}</span>
              ) : matchState.lastFeedback?.status === 'wrong' ? (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <span className="text-[#A62E2E] dark:text-[#F88A8A] font-bold">
                    الصواب: <span className="font-quran text-lg mr-0.5">{matchState.lastFeedback.expectedText}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => playCorrectionSheikhAudio(matchState.lastFeedback?.verseKey)}
                    className="inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-lg bg-[#1C5A3C] text-white text-[11px] font-bold hover:bg-[#15452E]"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>استمع للشيخ</span>
                  </button>
                </div>
              ) : matchState.finished ? (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <span className="font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                    أتممت الصفحة · الدقة {toArabicDigits(tasmiAccuracy)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenFullTasmi(currentSurahNumber, pageNumber)}
                    className="underline font-semibold text-[#9C762F] dark:text-[#E8C57B]"
                  >
                    عرض التصحيح المفصّل
                  </button>
                </div>
              ) : (
                <span className="text-[var(--ink-secondary)] font-quran text-base leading-snug">
                  {interimText}
                </span>
              )}
            </div>
          )}

          <div className="rounded-2xl bg-[var(--bg-surface)]/96 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={isListening ? stopLiveListening : startLiveListening}
                aria-label={isListening ? 'إيقاف التسميع' : 'تشغيل التسميع الحي'}
                className={`inline-flex items-center gap-2 min-h-[42px] px-3.5 rounded-xl font-bold text-xs sm:text-sm shrink-0 transition-colors shadow-sm ${
                  isListening
                    ? 'bg-[#A62E2E] text-white hover:bg-[#8E2525]'
                    : 'bg-[#1C5A3C] text-white hover:bg-[#15452E]'
                }`}
              >
                {isListening ? (
                  <>
                    <Square className="w-4 h-4 fill-current" />
                    <span>إيقاف</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>تشغيل التسميع</span>
                  </>
                )}
              </button>

              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <MicClarityMeter active={isListening} compact />
                </div>
                <p className="text-[11px] font-mono-num text-[var(--ink-muted)] truncate">
                  {matchState.cursor}/{pageWords.length} كلمة · {tasmiProgressPct}% · دقة {tasmiAccuracy}% · {getTasmiLevelMeta(tasmiLevel).label}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleToggleAutoLocate}
                aria-label="تسميع حر يحدد الموضع تلقائياً"
                title="تحديد الموضع تلقائياً بدون اختيار سورة أو آية"
                className={`h-9 px-2 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                  autoLocateMode
                    ? 'bg-[#B88E3B] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-accent-soft)]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">تسميع حر</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTasmiSettingsOpen(false);
                  setTasmiStartOpen((v) => !v);
                  if (!tasmiStartOpen) {
                    setTasmiStartSurah(currentSurahNumber);
                    setTasmiStartAyah(pageAyahList[0]?.ayahNumber || 1);
                  }
                }}
                aria-label="تحديد بداية التسميع"
                title="تحديد السورة أو الآية التي يبدأ منها التسميع"
                className={`h-9 px-2 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors ${
                  tasmiStartOpen
                    ? 'bg-[#1C5A3C] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-accent-soft)]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">البداية</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTasmiStartOpen(false);
                  setTasmiSettingsOpen((v) => !v);
                }}
                aria-label="مستوى التسميع والسرعة"
                title="مستوى التسميع وسرعة القراءة"
                className={`h-9 px-2 rounded-lg text-[10px] font-bold flex items-center justify-center transition-colors ${
                  tasmiSettingsOpen
                    ? 'bg-[#1C5A3C] text-white'
                    : 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                }`}
              >
                {getTasmiLevelMeta(tasmiLevel).label}
              </button>
              <button
                type="button"
                onClick={() => setPeekAll((v) => !v)}
                aria-label={peekAll ? 'إخفاء الصفحة' : 'كشف الصفحة'}
                title={peekAll ? 'إخفاء' : 'كشف'}
                className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                {peekAll ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleSkipTasmiWord}
                aria-label="تخطي الكلمة الحالية"
                title="تخطي"
                className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={resetTasmiMatch}
                aria-label="إعادة التسميع"
                title="إعادة"
                className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:bg-[var(--bg-accent-soft)]"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleExitTasmi}
                aria-label="إغلاق التسميع والعودة للمصحف"
                title="إغلاق التسميع"
                className="w-9 h-9 rounded-lg bg-[#FDEAEA] dark:bg-[#3A1B1B] text-[#A62E2E] dark:text-[#F88A8A] flex items-center justify-center hover:opacity-90"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONTEXTUAL FLOATING BAR 3: Sequential Ayah Reveal Bar */}
      {!tasmiActive && !selectedAyah && revealMode === 'sequential' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl px-3 py-2 flex items-center gap-2 animate-fade-in">
          <button
            type="button"
            onClick={() =>
              setRevealedUpToAyah((v) => Math.min(Math.max(1, pageAyahList.length), v + 1))
            }
            className="min-h-[38px] px-3.5 rounded-xl bg-[#1C5A3C] text-white text-xs font-bold"
          >
            إظهار الآية التالية ({toArabicDigits(Math.min(revealedUpToAyah, pageAyahList.length))}/
            {toArabicDigits(Math.max(1, pageAyahList.length))})
          </button>
          <button
            type="button"
            onClick={() => {
              setRevealMode('all');
              setRevealedUpToAyah(1);
            }}
            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium"
          >
            إظهار الكل
          </button>
        </div>
      )}

      {/* CONTEXTUAL FLOATING BAR 4: Active Recall Masking Bar */}
      {!tasmiActive && !selectedAyah && recallMode !== 'full' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl px-3 py-2 flex items-center gap-2 animate-fade-in">
          <span className="text-xs font-medium text-[var(--ink-secondary)] px-1">
            اضغط على الكلمة لكشفها
          </span>
          <button
            type="button"
            onClick={() => {
              if (revealedWordKeys.size > 0) setRevealedWordKeys(new Set());
              else setRevealedWordKeys(new Set(pageWords.map((w) => getQcfWordKey(w))));
            }}
            className="min-h-[36px] px-3 rounded-xl bg-[#1C5A3C] text-white text-xs font-bold"
          >
            {revealedWordKeys.size > 0 ? 'إخفاء' : 'كشف الكل'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRecallMode('full');
              setRevealedWordKeys(new Set());
            }}
            className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Compact Floating Vector Zoom Controls (auto-hides 2 seconds after zooming) */}
      {Math.abs(zoom - 1) > 0.01 && (
        <div
          data-floating-bar="true"
          onClick={(e) => e.stopPropagation()}
          className={`fixed top-14 left-3 z-30 flex items-center gap-1 rounded-xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-lg px-2 py-1 text-xs transition-opacity duration-300 ${
            zoomHudVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))));
              revealZoomHud(2000);
            }}
            aria-label="تصغير الصفحة"
            className="w-7 h-7 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center touch-manipulation active:scale-95"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="إعادة الحجم ١٠٠٪"
            className="min-w-[44px] text-center font-mono-num font-bold text-[11px] touch-manipulation"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))));
              revealZoomHud(2000);
            }}
            aria-label="تكبير الصفحة"
            className="w-7 h-7 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center touch-manipulation active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Index / Search / Surah Info / Bookmarks Drawer */}
      <MushafIndexDrawer
        open={indexOpen}
        initialTab={indexTab}
        onClose={() => setIndexOpen(false)}
        allSurahs={allSurahs}
        currentPage={pageNumber}
        currentSurahNumber={currentSurahNumber}
        currentSurahName={currentSurahName}
        pageBookmarks={pageBookmarks}
        ayahBookmarks={ayahBookmarks}
        onJumpToPage={handleJumpToPage}
        onDeletePageBookmark={onDeletePageBookmark}
        onDeleteAyahBookmark={onDeleteAyahBookmark}
      />

      {/* Full Appearance / Paper / Tajweed Customization Drawer */}
      <MushafCustomizeDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        engine={mushafEngine}
        onChangeEngine={onChangeMushafEngine}
        themeMode={themeMode}
        onChangeThemeMode={onChangeThemeMode}
        custom={mushafCustom}
        onChangeCustom={onChangeMushafCustom}
        autoFlipEnabled={autoFlipEnabled}
        autoFlipSeconds={autoFlipSeconds}
        onToggleAutoFlip={() => setAutoFlipEnabled((v) => !v)}
        onChangeAutoFlipSeconds={setAutoFlipSeconds}
        locale={locale}
        onChangeLocale={onChangeLocale}
      />
      {/* In-Place Selected Ayah Sheet: تفسير · ربط · متشابه */}
      {selectedAyah && (
        <AyahActionSheet
          open={ayahSheetOpen}
          tab={ayahSheetTab}
          onChangeTab={setAyahSheetTab}
          onClose={() => setAyahSheetOpen(false)}
          surahNumber={selectedAyah.surahNumber}
          surahName={selectedAyah.surahName}
          surahTotalAyahs={
            allSurahs.find((s) => s.number === selectedAyah.surahNumber)?.numberOfAyahs || 286
          }
          ayahNumber={selectedAyah.ayahNumber}
          ayahText={
            selectedAyah.text || getAyahText(selectedAyah.surahNumber, selectedAyah.ayahNumber)
          }
          pageNumber={pageNumber}
          audience={audience}
          darkMode={darkMode}
          onJumpToPage={(targetPage, highlightAyah) =>
            handleJumpToPage(targetPage, highlightAyah)
          }
          onOpenMutashabihatEdition={() => onChangeMushafEngine('mutashabihat')}
        />
      )}

      {/* Unified 4-option Share Modal (Image, Word, Ayah Only, Explanation Only) */}
      {selectedAyah && (
        <ShareAyahModal
          open={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
          surahNumber={selectedAyah.surahNumber}
          surahName={selectedAyah.surahName}
          ayahNumber={selectedAyah.ayahNumber}
        />
      )}

      {/* Full Quran Link Map Export Modal (Word / PDF) */}
      <RabtaExportModal
        open={rabtaExportOpen}
        onClose={() => setRabtaExportOpen(false)}
        defaultScope="full"
        surahNumber={selectedAyah?.surahNumber || currentSurahNumber}
        surahName={selectedAyah?.surahName || currentSurahName}
        pageNumber={pageNumber}
      />
    </div>
  );
}

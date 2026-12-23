import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Gauge,
  ListOrdered,
  Loader2,
  Maximize2,
  Mic,
  Palette,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  BookOpen,
  X,
} from 'lucide-react';
import type {
  AIExplanationResult,
  BookmarkRecord,
  ExplainMode,
  LearnerAudience,
  MadinahAyahData,
  MadinahPageData,
  MindMapScope,
  RecallMode,
  SurahDetail,
  SurahProgress,
  SurahSummary,
} from '../types/quran';
import type {
  MushafCustomization,
  MushafEngine,
  PageBookmark,
  ReaderOrientation,
  ThemeMode,
} from '../types/mushafReader';
import type { AppLocale } from '../i18n';
import { getReciterById, RECITERS } from '../data/reciters';
import { extractGharibFromAyah } from '../data/gharibWords';
import { SURAH_START_PAGES } from '../data/mushafMetadata';
import { paginateSurahIntoPages, toArabicDigits } from '../lib/tajweed';
import {
  AI_GENERATED_LABEL,
  buildExplainClientKey,
  EXPLAIN_PROMPT_VERSION,
  getCachedEntry,
  sanitizeFriendlyError,
  setCachedEntry,
} from '../lib/aiCache';
import {
  getLocalExplanationSync,
  getOriginBadgeText,
  loadKhareetatAlrabt,
  type LocalExplanationBundle,
} from '../lib/khareetatAlrabt';
import { MushafSpread } from './MushafSpread';
import { ShareAyahModal } from './ShareAyahModal';
import { RabtaExportModal } from './RabtaExportModal';
import type { ShareExplanationPayload } from '../lib/shareAyah';
import { useQuranAudio } from '../contexts/QuranAudioContext';
import { QcfMadinahPage } from './QcfMadinahPage';
import { FullScreenMushafReader } from './FullScreenMushafReader';
import { MushafIndexDrawer, type IndexDrawerTab } from './MushafIndexDrawer';
import { MushafCustomizeDrawer } from './MushafCustomizeDrawer';

type LayoutMode = 'madinah' | 'spread';

const STARTER_START_PAGES: Record<number, number> = {
  1: 1,
  94: 596,
  103: 601,
  106: 602,
  108: 602,
  109: 603,
  110: 603,
  112: 604,
  113: 604,
  114: 604,
};

function resolveSurahStartPage(surah: SurahDetail): number {
  return surah.startPage || SURAH_START_PAGES[surah.number] || STARTER_START_PAGES[surah.number] || 1;
}

interface MemorizerViewProps {
  surah: SurahDetail;
  allSurahs: SurahSummary[];
  loadingSurah: boolean;
  audience: LearnerAudience;
  onChangeAudience: (a: LearnerAudience) => void;
  reciterId: string;
  onChangeReciter: (id: string) => void;
  progress: SurahProgress | undefined;
  bookmarks: BookmarkRecord[];
  pageBookmarks: PageBookmark[];
  onTogglePageBookmark: (pageNumber: number, surahName: string, juz: number) => void;
  onDeletePageBookmark: (pageNumber: number) => void;
  onRateMastery: (quality: number, memorizedAyahCount: number) => void;
  onSaveBookmark: (ayahNumber: number, ayahText: string, note: string) => void;
  onDeleteBookmark: (id: string) => void;
  onOpenTasmi: (surahNumber: number, startAyah: number, endAyah: number, pageNumber?: number) => void;
  onOpenSurahPicker: () => void;
  onSelectSurah?: (surahNumber: number) => void;
  darkMode: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (m: ThemeMode) => void;
  onToggleDarkMode: () => void;
  mushafEngine: MushafEngine;
  onChangeMushafEngine: (e: MushafEngine) => void;
  mushafCustom: MushafCustomization;
  onChangeMushafCustom: (c: MushafCustomization) => void;
  locale: AppLocale;
  onChangeLocale: (l: AppLocale) => void;
}

const RECALL_MODES: { id: RecallMode; label: string }[] = [
  { id: 'full', label: 'إظهار كامل' },
  { id: 'cloze', label: 'إخفاء جزئي' },
  { id: 'first-letter', label: 'أول حرف' },
  { id: 'hidden', label: 'غيباً بالكامل' },
];

const EXPLAIN_TABS: { id: ExplainMode; label: string }[] = [
  { id: 'modern', label: 'المعنى والتطبيق' },
  { id: 'story', label: 'القصة والسياق' },
  { id: 'words', label: 'المفردات' },
  { id: 'mindmap', label: 'خريطة الربط' },
  { id: 'tajweed', label: 'التجويد' },
];

const MINDMAP_SCOPES: { id: MindMapScope; label: string }[] = [
  { id: 'surah', label: 'السورة كاملة' },
  { id: 'page', label: 'صفحة' },
  { id: 'passage', label: 'مقطع' },
];

const SPEED_LEVELS: { rate: number; short: string; label: string }[] = [
  { rate: 0.6, short: '0.6×', label: 'بطيء جداً' },
  { rate: 0.75, short: '0.75×', label: 'متأنٍّ' },
  { rate: 0.9, short: '0.9×', label: 'هادئ' },
  { rate: 1.0, short: '1×', label: 'طبيعي' },
  { rate: 1.25, short: '1.25×', label: 'مراجعة' },
  { rate: 1.5, short: '1.5×', label: 'سريع' },
];

type RevealMode = 'all' | 'sequential' | 'custom';

export function MemorizerView({
  surah,
  allSurahs,
  loadingSurah,
  audience,
  onChangeAudience,
  reciterId,
  onChangeReciter,
  progress,
  bookmarks,
  pageBookmarks,
  onTogglePageBookmark,
  onDeletePageBookmark,
  onRateMastery,
  onSaveBookmark,
  onDeleteBookmark,
  onOpenTasmi,
  onOpenSurahPicker,
  onSelectSurah,
  darkMode,
  themeMode,
  onChangeThemeMode,
  onToggleDarkMode,
  mushafEngine,
  onChangeMushafEngine,
  mushafCustom,
  onChangeMushafCustom,
  locale,
  onChangeLocale,
}: MemorizerViewProps) {
  const [ayahIndex, setAyahIndex] = useState(0);
  const [spreadIndex, setSpreadIndex] = useState(0);

  // Full-Screen Reader & Drawers State
  const [fullScreenOpen, setFullScreenOpen] = useState(false);
  const [readerOrientation, setReaderOrientation] = useState<ReaderOrientation>('portrait');
  const [indexOpen, setIndexOpen] = useState(false);
  const [indexTab, setIndexTab] = useState<IndexDrawerTab>('surahs');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [controlsDrawerOpen, setControlsDrawerOpen] = useState(false);
  const [ayahPanelOpen, setAyahPanelOpen] = useState(false);
  const [localMapReady, setLocalMapReady] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [rabtaExportOpen, setRabtaExportOpen] = useState(false);
  const {
    playQueue: playGlobalAudioQueue,
    pause: pauseGlobalAudio,
    setPlaybackRate: setGlobalPlaybackRate,
  } = useQuranAudio();
  const [autoFlipEnabled, setAutoFlipEnabled] = useState(false);
  const [autoFlipSeconds, setAutoFlipSeconds] = useState(20);
  const fetchingPagesRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void loadKhareetatAlrabt().then((ds) => {
      if (!cancelled && ds) setLocalMapReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!controlsDrawerOpen && !ayahPanelOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (ayahPanelOpen) setAyahPanelOpen(false);
        else if (controlsDrawerOpen) setControlsDrawerOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controlsDrawerOpen, ayahPanelOpen]);

  // Mushaf Layout Mode (default: authentic vertical portrait Madinah edition)
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => {
    try {
      const saved = localStorage.getItem('rattil_mushaf_layout');
      return saved === 'spread' ? 'spread' : 'madinah';
    } catch {
      return 'madinah';
    }
  });

  // Authentic Madinah Mushaf Page State (Pages 1 - 604)
  const [madinahPageNumber, setMadinahPageNumber] = useState<number>(() =>
    resolveSurahStartPage(surah)
  );
  const [madinahPageCache, setMadinahPageCache] = useState<Record<number, MadinahPageData>>({});
  const [madinahLoading, setMadinahLoading] = useState(false);
  const [madinahError, setMadinahError] = useState('');
  const [madinahAyahIndex, setMadinahAyahIndex] = useState(0);

  // Sequential Ayah Reveal State
  const [revealMode, setRevealMode] = useState<RevealMode>('all');
  const [revealedUpToAyah, setRevealedUpToAyah] = useState<number>(1);

  // Active Recall & Tajweed Mushaf Style State
  const [recallMode, setRecallMode] = useState<RecallMode>('full');
  const [revealedWordKeys, setRevealedWordKeys] = useState<Set<string>>(new Set());
  const [showTajweedColors, setShowTajweedColors] = useState(true);
  const [showTajweedLabels, setShowTajweedLabels] = useState(true);

  // Classical Talqin Repetition & Speed State
  const [chainMode, setChainMode] = useState(false);
  const [continuousPlay, setContinuousPlay] = useState(true);
  const [targetRepeats, setTargetRepeats] = useState(1);
  const [completedRepeats, setCompletedRepeats] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('rattil_playback_rate'));
      return SPEED_LEVELS.some((s) => s.rate === saved) ? saved : 1.0;
    } catch {
      return 1.0;
    }
  });
  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackRateRef = useRef<number>(playbackRate);
  const loopCancelRef = useRef(false);
  const selectedReciter = useMemo(() => getReciterById(reciterId), [reciterId]);

  // Concept & AI Explanation State
  const [explainTab, setExplainTab] = useState<ExplainMode>('modern');
  const [mindmapScope, setMindmapScope] = useState<MindMapScope>(() => {
    try {
      const saved = localStorage.getItem('rattil_mindmap_scope');
      return saved === 'surah' || saved === 'page' || saved === 'passage' ? saved : 'page';
    } catch {
      return 'page';
    }
  });
  const [passageStart, setPassageStart] = useState<number>(1);
  const [passageEnd, setPassageEnd] = useState<number>(5);
  const [aiCache, setAiCache] = useState<Record<string, AIExplanationResult>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Personal reflection / bookmark note
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [ratedFeedback, setRatedFeedback] = useState('');

  const pages = useMemo(() => paginateSurahIntoPages(surah.ayahs, 520), [surah.ayahs]);

  useEffect(() => {
    setAyahIndex(0);
    setSpreadIndex(0);
    setMadinahPageNumber(resolveSurahStartPage(surah));
    setMadinahAyahIndex(0);
    setRevealedUpToAyah(1);
    setRevealedWordKeys(new Set());
    setCompletedRepeats(0);
    setRatedFeedback('');
    stopAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surah.number]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_mushaf_layout', layoutMode);
    } catch {
      // ignore
    }
  }, [layoutMode]);

  const activeMadinahPage = madinahPageCache[madinahPageNumber] || null;

  async function fetchMadinahPage(pageNum: number, force = false) {
    if (!force && (madinahPageCache[pageNum] || fetchingPagesRef.current.has(pageNum))) {
      setMadinahError('');
      return;
    }
    fetchingPagesRef.current.add(pageNum);
    if (pageNum === madinahPageNumber) {
      setMadinahLoading(true);
      setMadinahError('');
    }
    try {
      const resp = await fetch(`/api/quran/page/${pageNum}`);
      const data = await resp.json();
      if (!resp.ok || !data?.page) {
        throw new Error(data?.error || 'تعذر تحميل صفحة مصحف المدينة.');
      }
      setMadinahPageCache((prev) => ({ ...prev, [pageNum]: data.page as MadinahPageData }));
    } catch (err) {
      if (pageNum === madinahPageNumber) {
        setMadinahError(err instanceof Error ? err.message : 'حدث خطأ أثناء فتح الصفحة.');
      }
    } finally {
      fetchingPagesRef.current.delete(pageNum);
      if (pageNum === madinahPageNumber) setMadinahLoading(false);
    }
  }

  useEffect(() => {
    if (layoutMode === 'madinah') {
      fetchMadinahPage(madinahPageNumber);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutMode, madinahPageNumber]);

  // Align active ayah index when a newly fetched Madinah page loads for current Surah
  useEffect(() => {
    if (!activeMadinahPage) return;
    const matchIdx = activeMadinahPage.ayahs.findIndex(
      (a) => a.surahNumber === surah.number && a.numberInSurah === (surah.ayahs[ayahIndex]?.numberInSurah ?? 1)
    );
    if (matchIdx >= 0) {
      setMadinahAyahIndex(matchIdx);
    } else if (madinahAyahIndex >= activeMadinahPage.ayahs.length) {
      setMadinahAyahIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMadinahPage]);

  useEffect(() => {
    stopAudio();
    setCompletedRepeats(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciterId]);

  // Keep audio playbackRate synced live even while reciting
  useEffect(() => {
    playbackRateRef.current = playbackRate;
    try {
      localStorage.setItem('rattil_playback_rate', String(playbackRate));
    } catch {
      // ignore
    }
    if (audioRef.current) {
      applyPlaybackRate(audioRef.current, playbackRate);
    }
  }, [playbackRate]);

  function applyPlaybackRate(audio: HTMLAudioElement, rate: number) {
    audio.playbackRate = rate;
    const anyAudio = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in anyAudio) anyAudio.preservesPitch = true;
    if ('mozPreservesPitch' in anyAudio) anyAudio.mozPreservesPitch = true;
    if ('webkitPreservesPitch' in anyAudio) anyAudio.webkitPreservesPitch = true;
  }

  function jumpSpreadToAyah(ayahNum: number) {
    const pIdx = pages.findIndex((p) => p.ayahs.some((a) => a.numberInSurah === ayahNum));
    if (pIdx >= 0) {
      setSpreadIndex(Math.floor(pIdx / 2));
    }
  }

  const activeMadinahAyah: MadinahAyahData | undefined =
    layoutMode === 'madinah' && activeMadinahPage
      ? activeMadinahPage.ayahs[madinahAyahIndex] || activeMadinahPage.ayahs[0]
      : undefined;

  const currentAyah = surah.ayahs[ayahIndex] || surah.ayahs[0];
  const displaySurahNumber = activeMadinahAyah?.surahNumber ?? surah.number;
  const displaySurahName =
    activeMadinahAyah && activeMadinahAyah.surahNumber !== surah.number
      ? activeMadinahAyah.surahName
      : surah.name;
  const displayAyahNumber = activeMadinahAyah?.numberInSurah ?? currentAyah?.numberInSurah ?? 1;
  const displayAyahText = activeMadinahAyah?.text ?? currentAyah?.text ?? '';
  const displayTafsir =
    activeMadinahAyah && activeMadinahAyah.surahNumber !== surah.number
      ? activeMadinahAyah.tafsir
      : currentAyah?.tafsir || activeMadinahAyah?.tafsir;
  const isSameSurahAsSelected = displaySurahNumber === surah.number;

  const existingBookmark = useMemo(
    () =>
      bookmarks.find(
        (b) => b.surahNumber === displaySurahNumber && b.ayahNumber === displayAyahNumber
      ),
    [bookmarks, displaySurahNumber, displayAyahNumber]
  );

  const displaySurahTotalAyahs = useMemo(() => {
    if (activeMadinahAyah?.numberOfAyahs) return activeMadinahAyah.numberOfAyahs;
    const summary = allSurahs.find((s) => s.number === displaySurahNumber);
    return summary?.numberOfAyahs || surah.numberOfAyahs || 1;
  }, [activeMadinahAyah?.numberOfAyahs, allSurahs, displaySurahNumber, surah.numberOfAyahs]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_mindmap_scope', mindmapScope);
    } catch {
      // ignore
    }
  }, [mindmapScope]);

  // Keep passage bounds valid whenever the active surah changes
  useEffect(() => {
    const start = Math.max(1, Math.min(displaySurahTotalAyahs, displayAyahNumber || 1));
    const end = Math.min(displaySurahTotalAyahs, start + 4);
    setPassageStart(start);
    setPassageEnd(end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displaySurahNumber, displaySurahTotalAyahs]);

  useEffect(() => {
    setNoteDraft(existingBookmark?.personalNote || '');
  }, [existingBookmark]);

  function stopAudio() {
    loopCancelRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlayingAudio(false);
    setAudioLoading(false);
  }

  function getAyahAudioUrl(targetSurahNum: number, targetAyahNum: number): string {
    return `/api/quran/audio/${encodeURIComponent(selectedReciter.id)}/${targetSurahNum}/${targetAyahNum}`;
  }

  async function playSingleClip(url: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(url);
      audio.preload = 'auto';
      applyPlaybackRate(audio, playbackRateRef.current);
      audioRef.current = audio;
      audio.oncanplay = () => {
        if (!loopCancelRef.current) {
          applyPlaybackRate(audio, playbackRateRef.current);
          setAudioLoading(false);
          setIsPlayingAudio(true);
        }
      };
      audio.onended = () => resolve();
      audio.onerror = () =>
        reject(new Error('تعذر تحميل تلاوة الآية. تأكد من الاتصال بالإنترنت أو اختر قارئاً آخر.'));
      audio.play().catch(reject);
    });
  }

  async function playTalqinLoop() {
    if (isPlayingAudio || audioLoading) {
      stopAudio();
      return;
    }

    const usingMadinahQueue = layoutMode === 'madinah' && activeMadinahPage && activeMadinahPage.ayahs.length > 0;
    const queue = usingMadinahQueue
      ? activeMadinahPage.ayahs.map((a) => ({
          surahNumber: a.surahNumber,
          numberInSurah: a.numberInSurah,
        }))
      : surah.ayahs.map((a) => ({
          surahNumber: surah.number,
          numberInSurah: a.numberInSurah,
        }));

    if (queue.length === 0) return;

    // For normal continuous or single-ayah listening, delegate to the global background audio engine
    // so playback continues seamlessly across screens & locked phone/PC screens!
    if (targetRepeats === 1 && !chainMode) {
      const startIdx = usingMadinahQueue ? madinahAyahIndex : ayahIndex;
      const tracks = (continuousPlay ? queue.slice(startIdx) : [queue[startIdx]]).map((it) => ({
        surahNumber: it.surahNumber,
        ayahNumber: it.numberInSurah,
        surahName:
          allSurahs.find((s) => s.number === it.surahNumber)?.name ||
          `سورة ${toArabicDigits(it.surahNumber)}`,
        reciterId: selectedReciter.id,
        pageNumber: madinahPageNumber,
        surahTotalAyahs: allSurahs.find((s) => s.number === it.surahNumber)?.numberOfAyahs,
      }));
      setGlobalPlaybackRate(playbackRate);
      playGlobalAudioQueue(tracks, 0, {
        reciterId: selectedReciter.id,
        continueInSurah: continuousPlay,
      });
      return;
    }

    // Custom drill loop (repeat/chain): pause global player first so audio never overlaps
    pauseGlobalAudio();
    loopCancelRef.current = false;
    setAudioError('');
    setAudioLoading(true);

    try {
      const startIdx = usingMadinahQueue ? madinahAyahIndex : ayahIndex;
      const endIdx = continuousPlay ? queue.length - 1 : startIdx;

      for (let idx = startIdx; idx <= endIdx; idx++) {
        if (loopCancelRef.current) break;
        const item = queue[idx];

        if (usingMadinahQueue) {
          setMadinahAyahIndex(idx);
          if (item.surahNumber === surah.number) {
            const sIdx = surah.ayahs.findIndex((a) => a.numberInSurah === item.numberInSurah);
            if (sIdx >= 0) setAyahIndex(sIdx);
          }
          if (revealMode === 'sequential') {
            setRevealedUpToAyah((prev) => Math.max(prev, idx + 1));
          }
        } else {
          setAyahIndex(idx);
          jumpSpreadToAyah(item.numberInSurah);
          if (revealMode === 'sequential') {
            setRevealedUpToAyah((prev) => Math.max(prev, item.numberInSurah));
          }
        }

        const clipTargets =
          chainMode && idx > 0 ? [queue[idx - 1], item] : [item];

        setCompletedRepeats(0);
        for (let r = 0; r < targetRepeats; r++) {
          if (loopCancelRef.current) break;
          for (let k = 0; k < clipTargets.length; k++) {
            if (loopCancelRef.current) break;
            const c = clipTargets[k];
            await playSingleClip(getAyahAudioUrl(c.surahNumber, c.numberInSurah));
            if (k < clipTargets.length - 1 && !loopCancelRef.current) {
              await new Promise((res) => setTimeout(res, 300));
            }
          }
          if (!loopCancelRef.current) {
            setCompletedRepeats(r + 1);
          }
          if (r < targetRepeats - 1 && !loopCancelRef.current) {
            await new Promise((res) => setTimeout(res, 650));
          }
        }

        if (idx < endIdx && !loopCancelRef.current) {
          await new Promise((res) => setTimeout(res, 450));
        }
      }
    } catch (err) {
      if (!loopCancelRef.current) {
        setAudioError(err instanceof Error ? err.message : 'تعذر تشغيل التلاوة.');
      }
    } finally {
      setAudioLoading(false);
      setIsPlayingAudio(false);
    }
  }

  const effectivePassageStart = Math.max(1, Math.min(displaySurahTotalAyahs, passageStart));
  const effectivePassageEnd = Math.max(
    effectivePassageStart,
    Math.min(displaySurahTotalAyahs, passageEnd)
  );

  const aiCacheKey = buildExplainClientKey({
    mode: explainTab,
    scope: explainTab === 'mindmap' ? mindmapScope : 'ayah',
    surahNumber: displaySurahNumber,
    startAyah:
      explainTab === 'mindmap' && mindmapScope === 'surah'
        ? 1
        : explainTab === 'mindmap' && mindmapScope === 'passage'
          ? effectivePassageStart
          : displayAyahNumber,
    endAyah:
      explainTab === 'mindmap' && mindmapScope === 'surah'
        ? displaySurahTotalAyahs
        : explainTab === 'mindmap' && mindmapScope === 'passage'
          ? effectivePassageEnd
          : displayAyahNumber,
    pageNumber:
      explainTab === 'mindmap' && mindmapScope === 'page' && layoutMode === 'madinah'
        ? madinahPageNumber
        : undefined,
    audience,
  });
  const currentAI = aiCache[aiCacheKey];
  const localExplainBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: explainTab,
      scope: explainTab === 'mindmap' ? mindmapScope : 'ayah',
      surahNumber: displaySurahNumber,
      surahName: displaySurahName,
      ayahNumber: displayAyahNumber,
      pageNumber: explainTab === 'mindmap' && mindmapScope === 'page' ? madinahPageNumber : undefined,
      startAyah: explainTab === 'mindmap' && mindmapScope === 'passage' ? effectivePassageStart : undefined,
      endAyah: explainTab === 'mindmap' && mindmapScope === 'passage' ? effectivePassageEnd : undefined,
    });
  }, [
    localMapReady,
    explainTab,
    mindmapScope,
    displaySurahNumber,
    displaySurahName,
    displayAyahNumber,
    madinahPageNumber,
    effectivePassageStart,
    effectivePassageEnd,
  ]);
  const displayAI = currentAI || localExplainBundle?.explanation || null;
  const showingLocalExplain = !currentAI && Boolean(localExplainBundle);

  useEffect(() => {
    if (aiCache[aiCacheKey]) return;
    let cancelled = false;
    void getCachedEntry<AIExplanationResult>(aiCacheKey, EXPLAIN_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) {
        setAiCache((prev) => ({ ...prev, [aiCacheKey]: cached }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [aiCacheKey, aiCache]);

  async function requestDeepExplanation() {
    const isScopedMindmap = explainTab === 'mindmap';
    const isServerLoadedScope =
      isScopedMindmap &&
      (mindmapScope === 'surah' ||
        mindmapScope === 'passage' ||
        (mindmapScope === 'page' && layoutMode === 'madinah'));

    let payloadText = isServerLoadedScope ? undefined : displayAyahText;
    let ayahsText = '';

    if (isScopedMindmap && mindmapScope === 'page' && layoutMode !== 'madinah') {
      const spreadPage = pages[spreadIndex * 2];
      const spreadNext = pages[spreadIndex * 2 + 1];
      const combined = [...(spreadPage?.ayahs || []), ...(spreadNext?.ayahs || [])];
      if (combined.length > 0) {
        ayahsText = combined.map((a) => `(${a.numberInSurah}) ${a.text}`).join(' ');
        if (ayahsText.length > 24000) {
          ayahsText = ayahsText.slice(0, 24000);
        }
        payloadText = undefined;
      }
    }

    if (!payloadText && !ayahsText && !isServerLoadedScope) {
      return;
    }

    setAiLoading(true);
    setAiError('');
    try {
      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName: displaySurahName,
          surahNumber: displaySurahNumber,
          ayahNumber: displayAyahNumber,
          ayahText: payloadText,
          audience,
          mode: explainTab,
          scope: isScopedMindmap ? mindmapScope : 'ayah',
          pageNumber: isScopedMindmap && mindmapScope === 'page' ? madinahPageNumber : undefined,
          startAyah: isScopedMindmap && mindmapScope === 'passage' ? effectivePassageStart : undefined,
          endAyah: isScopedMindmap && mindmapScope === 'passage' ? effectivePassageEnd : undefined,
          ayahsText: isScopedMindmap && ayahsText ? ayahsText : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data?.explanation) {
        const fallbackCached = await getCachedEntry<AIExplanationResult>(
          aiCacheKey,
          EXPLAIN_PROMPT_VERSION
        );
        if (fallbackCached) {
          setAiCache((prev) => ({ ...prev, [aiCacheKey]: fallbackCached }));
          return;
        }
        setAiError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(aiCacheKey, data.explanation as AIExplanationResult, {
        source: data.source === 'cache' ? 'cache' : 'generated',
        promptVersion: EXPLAIN_PROMPT_VERSION,
      });
      setAiCache((prev) => ({ ...prev, [aiCacheKey]: data.explanation }));
    } catch {
      const fallbackCached = await getCachedEntry<AIExplanationResult>(
        aiCacheKey,
        EXPLAIN_PROMPT_VERSION
      );
      if (fallbackCached) {
        setAiCache((prev) => ({ ...prev, [aiCacheKey]: fallbackCached }));
      } else {
        setAiError(sanitizeFriendlyError(0));
      }
    } finally {
      setAiLoading(false);
    }
  }

  function handleSelectAyah(ayahNumber: number, openPanel = true) {
    const idx = surah.ayahs.findIndex((a) => a.numberInSurah === ayahNumber);
    if (idx >= 0) {
      setAyahIndex(idx);
      setCompletedRepeats(0);
      setNoteOpen(false);
      jumpSpreadToAyah(ayahNumber);
      if (activeMadinahPage) {
        const mIdx = activeMadinahPage.ayahs.findIndex(
          (a) => a.surahNumber === surah.number && a.numberInSurah === ayahNumber
        );
        if (mIdx >= 0) setMadinahAyahIndex(mIdx);
      }
      if (openPanel) setAyahPanelOpen(true);
    }
  }

  function handleSelectMadinahAyah(ayah: MadinahAyahData, indexOnPage: number, openPanel = true) {
    setMadinahAyahIndex(indexOnPage);
    setCompletedRepeats(0);
    setNoteOpen(false);
    if (ayah.surahNumber === surah.number) {
      const sIdx = surah.ayahs.findIndex((a) => a.numberInSurah === ayah.numberInSurah);
      if (sIdx >= 0) {
        setAyahIndex(sIdx);
        jumpSpreadToAyah(ayah.numberInSurah);
      }
    }
    if (openPanel) setAyahPanelOpen(true);
  }

  function handleChangeMadinahPage(nextPage: number) {
    const clamped = Math.max(1, Math.min(604, nextPage));
    stopAudio();
    setMadinahPageNumber(clamped);
    setMadinahAyahIndex(0);
    setRevealedUpToAyah(1);
    setRevealedWordKeys(new Set());
  }

  const maxRevealCount =
    layoutMode === 'madinah' && activeMadinahPage
      ? activeMadinahPage.ayahs.length
      : surah.ayahs.length;

  function handleRevealNext() {
    const nextNum = Math.min(maxRevealCount, revealedUpToAyah + 1);
    setRevealedUpToAyah(nextNum);
    if (layoutMode === 'madinah' && activeMadinahPage) {
      const target = activeMadinahPage.ayahs[nextNum - 1];
      if (target) handleSelectMadinahAyah(target, nextNum - 1);
    } else {
      handleSelectAyah(nextNum);
    }
  }

  function handleToggleRevealWord(key: string) {
    setRevealedWordKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleRate(quality: number, label: string) {
    const reachedAyahs = Math.max(progress?.memorizedAyahs ?? 0, ayahIndex + 1);
    onRateMastery(quality, reachedAyahs);
    setRatedFeedback(`تم تسجيل التقييم (${label}) وجدولة المراجعة القادمة بنجاح.`);
    setTimeout(() => setRatedFeedback(''), 3500);
  }

  if (loadingSurah) {
    return (
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-20 flex flex-col items-center justify-center gap-3 text-[var(--ink-secondary)]">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-emerald)]" />
        <p className="text-sm">جارٍ تحميل السورة بالرسم العثماني الموثوق...</p>
      </div>
    );
  }

  const isKids = audience === 'kids';
  const currentSpeedInfo = SPEED_LEVELS.find((s) => s.rate === playbackRate) || SPEED_LEVELS[3];

  return (
    <div className="max-w-[1400px] mx-auto px-3 sm:px-6 md:px-8 py-5 md:py-8 space-y-6 animate-fade-in">
      {/* Compact Top Workspace Strip — All Controls Live in the Side Drawer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl md:text-2xl font-bold text-[var(--ink-primary)]">{surah.name}</h1>
            <button
              type="button"
              onClick={onOpenSurahPicker}
              className="text-xs font-medium text-[var(--accent-emerald)] hover:underline px-2 py-1"
            >
              تغيير السورة
            </button>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            {surah.revelationType} · <span className="font-mono-num">{surah.numberOfAyahs}</span> آيات · الجزء{' '}
            <span className="font-mono-num">{surah.juz}</span>
            {progress ? ` · محفوظ ${progress.memorizedAyahs} من ${surah.numberOfAyahs}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setControlsDrawerOpen(true)}
            aria-expanded={controlsDrawerOpen}
            aria-controls="memorizer-controls-drawer"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-4 h-4 text-[var(--accent-emerald)]" />
            <span>أدوات التلاوة والعرض</span>
            {isPlayingAudio && (
              <span className="w-2 h-2 rounded-full bg-[var(--accent-emerald)] animate-pulse" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenTasmi(
                displaySurahNumber,
                chainMode && displayAyahNumber > 1 ? displayAyahNumber - 1 : displayAyahNumber,
                displayAyahNumber,
                layoutMode === 'madinah' ? madinahPageNumber : undefined
              )
            }
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[var(--accent-emerald)] text-white text-xs font-medium hover:bg-[var(--accent-emerald-hover)] transition-colors whitespace-nowrap"
          >
            <Mic className="w-4 h-4" />
            <span>سمّع</span>
          </button>
        </div>
      </div>

      {/* Collapsible Side Drawer for Reading, Audio, Speed, Tajweed & Active Recall Controls */}
      {controlsDrawerOpen && (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-black/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setControlsDrawerOpen(false)}
          dir="rtl"
        >
          <aside
            id="memorizer-controls-drawer"
            onClick={(e) => e.stopPropagation()}
            aria-label="قائمة أدوات التلاوة والعرض"
            className="w-full max-w-sm sm:max-w-md h-full bg-[var(--bg-surface)] text-[var(--ink-primary)] border-r border-[var(--border-hairline)] flex flex-col shadow-2xl"
          >
            <header className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--border-hairline)] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold truncate">أدوات التلاوة والعرض</h2>
                  <p className="text-[11px] text-[var(--ink-muted)] truncate">{surah.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setControlsDrawerOpen(false)}
                aria-label="إغلاق قائمة الأدوات"
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[var(--bg-subtle)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Group 1: View & Quick Actions */}
              <div className="space-y-3">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">العرض والأدوات</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setControlsDrawerOpen(false);
                      setReaderOrientation('portrait');
                      setFullScreenOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-xl bg-[#1C5A3C] text-white text-xs font-medium hover:bg-[#15482F] transition-colors whitespace-nowrap"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>ملء الشاشة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setControlsDrawerOpen(false);
                      setIndexTab('search');
                      setIndexOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                    <span>بحث وفهارس</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setControlsDrawerOpen(false);
                      setCustomizeOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] whitespace-nowrap"
                  >
                    <Palette className="w-3.5 h-3.5 text-[var(--accent-brass)]" />
                    <span>تخصيص</span>
                  </button>
                </div>

                {/* Layout Edition Switch */}
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--ink-muted)]">نمط عرض صفحة المصحف</span>
                  <div
                    role="group"
                    aria-label="نمط عرض صفحة المصحف"
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
                  >
                    <button
                      type="button"
                      onClick={() => setLayoutMode('madinah')}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        layoutMode === 'madinah'
                          ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      طبعة المدينة (طولي)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayoutMode('spread')}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        layoutMode === 'spread'
                          ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      كتاب مفتوح (صفحتان)
                    </button>
                  </div>
                </div>

                {/* Audience Switch */}
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--ink-muted)]">مستوى الشرح</span>
                  <div
                    role="group"
                    aria-label="مستوى الشرح"
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeAudience('adults')}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        !isKids ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm' : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      كبار
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeAudience('kids')}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        isKids ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm' : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      أطفال
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setControlsDrawerOpen(false);
                    onOpenTasmi(
                      displaySurahNumber,
                      chainMode && displayAyahNumber > 1 ? displayAyahNumber - 1 : displayAyahNumber,
                      displayAyahNumber,
                      layoutMode === 'madinah' ? madinahPageNumber : undefined
                    );
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-emerald)] text-white text-xs md:text-sm font-medium hover:bg-[var(--accent-emerald-hover)] transition-colors whitespace-nowrap"
                >
                  <Mic className="w-4 h-4" />
                  <span>سمّع على صفحة فارغة</span>
                </button>
              </div>

              {/* Group 2: Sheikh Recitation Audio */}
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                <p className="text-xs font-bold text-[var(--ink-secondary)]">التلاوة والقارئ</p>
                <button
                  type="button"
                  onClick={playTalqinLoop}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[var(--accent-emerald)] text-white text-sm font-medium hover:bg-[var(--accent-emerald-hover)] transition-colors whitespace-nowrap"
                >
                  {audioLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlayingAudio ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>
                    {audioLoading
                      ? 'جارٍ التحميل...'
                      : isPlayingAudio
                        ? 'إيقاف القراءة'
                        : 'تشغيل التلاوة'}
                  </span>
                </button>

                <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
                  <Volume2 className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                  <select
                    aria-label="اختيار القارئ"
                    value={selectedReciter.id}
                    onChange={(e) => onChangeReciter(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                  >
                    {RECITERS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setContinuousPlay((v) => !v)}
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                      continuousPlay
                        ? 'bg-[var(--bg-accent-soft)] border-[var(--accent-emerald)] text-[var(--accent-emerald)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {continuousPlay ? 'تلاوة متتابعة للآيات' : 'آية واحدة فقط'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setChainMode((v) => !v)}
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                      chainMode
                        ? 'bg-[var(--bg-brass-soft)] border-[var(--accent-brass)] text-[var(--accent-brass)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {chainMode ? '✓ الربط بالسابقة' : 'ربط بالسابقة'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 p-1 rounded-xl bg-[var(--bg-subtle)]">
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)] pr-2">
                    <Repeat className="w-3.5 h-3.5" />
                    <span>التكرار:</span>
                  </span>
                  <div className="inline-flex items-center gap-1">
                    {[1, 3, 5, 10].map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => {
                          setTargetRepeats(count);
                          setCompletedRepeats(0);
                        }}
                        className={`min-w-[36px] min-h-[32px] rounded-lg text-xs font-mono-num font-medium transition-colors ${
                          targetRepeats === count
                            ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {count}×
                      </button>
                    ))}
                    {isPlayingAudio && targetRepeats > 1 && (
                      <span className="text-[11px] font-mono-num text-[var(--ink-muted)] px-1">
                        {completedRepeats}/{targetRepeats}
                      </span>
                    )}
                  </div>
                </div>

                {audioError && <p className="text-xs text-[var(--status-err)]">{audioError}</p>}
              </div>

              {/* Group 3: Speed Levels */}
              <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[var(--ink-secondary)]">
                    <Gauge className="w-4 h-4 text-[var(--accent-emerald)]" />
                    <span>سرعة الشيخ</span>
                  </span>
                  <strong className="text-[var(--ink-primary)]">{currentSpeedInfo.label}</strong>
                </div>
                <div
                  role="group"
                  aria-label="مستويات سرعة التلاوة"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
                >
                  {SPEED_LEVELS.map((s) => (
                    <button
                      key={s.rate}
                      type="button"
                      onClick={() => setPlaybackRate(s.rate)}
                      title={s.label}
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                        playbackRate === s.rate
                          ? 'bg-[var(--bg-surface)] text-[var(--accent-emerald)] shadow-sm font-semibold'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      <span className="font-mono-num">{s.short}</span>
                      <span className="mr-1 opacity-80">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Group 4: Sequential Reveal & Tajweed */}
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink-secondary)]">
                  <ListOrdered className="w-4 h-4 text-[var(--accent-emerald)]" />
                  <span>طريقة إظهار الآيات والتجويد</span>
                </div>
                <div
                  role="group"
                  aria-label="طريقة إظهار الآيات"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
                >
                  {(
                    [
                      { id: 'all', label: 'كل الآيات' },
                      { id: 'sequential', label: 'آية تلو آية' },
                      { id: 'custom', label: 'عدد مخصص' },
                    ] as { id: RevealMode; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setRevealMode(m.id);
                        if (m.id === 'sequential' && revealedUpToAyah < 1) setRevealedUpToAyah(1);
                        if (m.id === 'custom') {
                          setRevealedUpToAyah(Math.min(surah.ayahs.length, Math.max(1, ayahIndex + 1)));
                        }
                      }}
                      className={`min-h-[36px] px-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                        revealMode === m.id
                          ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {revealMode !== 'all' && (
                  <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3">
                    <button
                      type="button"
                      disabled={revealedUpToAyah >= maxRevealCount}
                      onClick={handleRevealNext}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-lg bg-[#1C5A3C] text-white text-xs font-medium disabled:opacity-40 hover:bg-[#15482F] transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>إظهار الآية التالية ({toArabicDigits(Math.min(maxRevealCount, revealedUpToAyah + 1))})</span>
                    </button>

                    {revealMode === 'custom' && (
                      <label className="flex items-center justify-between gap-2 text-xs text-[var(--ink-secondary)]">
                        <span>عدد الآيات الظاهرة:</span>
                        <input
                          type="range"
                          min={1}
                          max={Math.max(1, maxRevealCount)}
                          value={Math.min(maxRevealCount, revealedUpToAyah)}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setRevealedUpToAyah(val);
                            if (layoutMode === 'spread') jumpSpreadToAyah(val);
                          }}
                          className="w-28 accent-[#1C5A3C]"
                        />
                        <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
                          {Math.min(maxRevealCount, revealedUpToAyah)}/{maxRevealCount}
                        </span>
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setRevealedUpToAyah(1);
                        setAyahIndex(0);
                        setMadinahAyahIndex(0);
                        setSpreadIndex(0);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1 min-h-[34px] px-3 rounded-lg bg-[var(--bg-surface)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة من البداية</span>
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTajweedColors((v) => !v)}
                    className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-medium border whitespace-nowrap ${
                      showTajweedColors
                        ? 'bg-[#E9F2F7] dark:bg-[#173038] border-[#2A6F9E]/50 text-[#1E567E] dark:text-[#89C2E3]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {showTajweedColors ? 'تلوين التجويد: مفعّل' : 'تلوين التجويد'}
                  </button>

                  {showTajweedColors && (
                    <button
                      type="button"
                      onClick={() => setShowTajweedLabels((v) => !v)}
                      className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-medium border whitespace-nowrap ${
                        showTajweedLabels
                          ? 'bg-[var(--bg-brass-soft)] border-[var(--accent-brass)]/50 text-[var(--accent-brass)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {showTajweedLabels ? 'أحكام فوق الكلمات' : 'بدون مسميات'}
                    </button>
                  )}
                </div>
              </div>

              {/* Group 5: Active Recall */}
              <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
                <span className="block text-xs font-bold text-[var(--ink-secondary)]">الاسترجاع النشط</span>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
                  {RECALL_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setRecallMode(m.id);
                        setRevealedWordKeys(new Set());
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        recallMode === m.id
                          ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                          : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {recallMode !== 'full' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (revealedWordKeys.size > 0) setRevealedWordKeys(new Set());
                      else {
                        const allKeys = new Set<string>();
                        if (layoutMode === 'madinah' && activeMadinahPage) {
                          activeMadinahPage.ayahs.forEach((a) => {
                            a.text
                              .split(/\s+/)
                              .forEach((_, i) => allKeys.add(`${a.surahNumber}:${a.numberInSurah}:${i}`));
                          });
                        } else {
                          surah.ayahs.forEach((a) => {
                            a.text.split(/\s+/).forEach((_, i) => allKeys.add(`${a.numberInSurah}:${i}`));
                          });
                        }
                        setRevealedWordKeys(allKeys);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-emerald)] hover:underline px-1"
                  >
                    {revealedWordKeys.size > 0 ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{revealedWordKeys.size > 0 ? 'إخفاء' : 'كشف الكل'}</span>
                  </button>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Centerpiece: Vertical Portrait Madinah Mushaf (QCF V2 15-Line / Interactive Tajweed / Maknon HD) OR Two-Page Open Book Spread */}
      {layoutMode === 'madinah' ? (
        <div className="space-y-3">
          {/* Quick Inline Edition Switcher */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {(
              [
                { id: 'qcf-v2', label: 'مصحف المدينة ١٥ سطراً (QCF V2)' },
                { id: 'interactive', label: 'التفاعلي (تجويد + غريب)' },
                { id: 'mutashabihat', label: 'المتشابهات (تلوين المتشابه فقط)' },
                { id: 'maknon-hd', label: 'مصوّر HD' },
              ] as { id: MushafEngine; label: string }[]
            ).map((opt) => {
              const active =
                mushafEngine === opt.id ||
                (opt.id === 'maknon-hd' && mushafEngine === 'maknon-std');
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeMushafEngine(opt.id)}
                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {mushafEngine === 'qcf-v2' ||
          mushafEngine === 'interactive' ||
          mushafEngine === 'mutashabihat' ? (
            <div className="mx-auto w-full max-w-[680px]">
              <QcfMadinahPage
                pageNumber={madinahPageNumber}
                allSurahs={allSurahs}
                pageBg={darkMode ? '#0F1816' : mushafCustom.pageBg}
                textColor={darkMode ? '#EEF3F0' : mushafCustom.textColor}
                highlightColor={mushafCustom.highlightColor}
                bookmarkColor={mushafCustom.bookmarkColor}
                darkMode={darkMode}
                activeAyahKey={`${displaySurahNumber}:${displayAyahNumber}`}
                showNavBar
                onChangePage={handleChangeMadinahPage}
                mutashabihatMode={mushafEngine === 'mutashabihat'}
                showTajweedColors={mushafEngine === 'interactive' && showTajweedColors}
                highlightGharib={mushafEngine === 'interactive' && mushafCustom.highlightGharib}
                highlightAllahName={mushafEngine === 'interactive' && mushafCustom.highlightAllahName}
                showLegend={mushafEngine === 'interactive' && showTajweedColors}
                revealMode={mushafEngine === 'interactive' ? revealMode : 'all'}
                revealedUpToIndex={mushafEngine === 'interactive' ? revealedUpToAyah : undefined}
                recallMode={mushafEngine === 'interactive' ? recallMode : 'full'}
                revealedWordKeys={mushafEngine === 'interactive' ? revealedWordKeys : undefined}
                onToggleRevealWord={mushafEngine === 'interactive' ? handleToggleRevealWord : undefined}
                onSelectWord={(word) => {
                  if (!activeMadinahPage) return;
                  const idx = activeMadinahPage.ayahs.findIndex(
                    (a) =>
                      a.surahNumber === word.surah_number &&
                      a.numberInSurah === word.ayah_number
                  );
                  if (idx >= 0) {
                    handleSelectMadinahAyah(activeMadinahPage.ayahs[idx], idx);
                  }
                }}
              />
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[680px] space-y-2.5">
              <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={madinahPageNumber <= 1}
                    onClick={() => handleChangeMadinahPage(Math.max(1, madinahPageNumber - 1))}
                    className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>السابقة</span>
                  </button>
                  <button
                    type="button"
                    disabled={madinahPageNumber >= 604}
                    onClick={() => handleChangeMadinahPage(Math.min(604, madinahPageNumber + 1))}
                    className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-35"
                  >
                    <span>التالية</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
                <span className="text-xs font-mono-num text-[var(--ink-muted)]">
                  ص {madinahPageNumber} / 604
                </span>
              </div>
              <div
                className="relative w-full aspect-[1/1.45] rounded-lg overflow-hidden shadow-xl border border-[#B88E3B]/35 flex items-center justify-center p-2"
                style={{ backgroundColor: darkMode ? '#0D1513' : mushafCustom.pageBg }}
              >
                <img
                  src={`/api/quran/image/${mushafEngine === 'maknon-std' ? 'std' : 'high'}/${madinahPageNumber}`}
                  alt={`صفحة ${madinahPageNumber} من مصحف المدينة المصوّر`}
                  style={
                    darkMode
                      ? { filter: 'invert(0.92) hue-rotate(180deg) brightness(1.04) contrast(1.03)' }
                      : undefined
                  }
                  className="w-full h-full object-contain select-none"
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <MushafSpread
          surah={surah}
          pages={pages}
          spreadIndex={spreadIndex}
          onChangeSpread={setSpreadIndex}
          activeAyahNumber={currentAyah?.numberInSurah ?? 1}
          onSelectAyah={handleSelectAyah}
          revealMode={revealMode}
          revealedUpToAyah={revealedUpToAyah}
          onRevealNextAyah={handleRevealNext}
          recallMode={recallMode}
          revealedWordKeys={revealedWordKeys}
          onToggleRevealWord={handleToggleRevealWord}
          showTajweedColors={showTajweedColors}
          showTajweedLabels={showTajweedLabels}
          audience={audience}
          hasNextSurah={surah.number < 114 && Boolean(onSelectSurah)}
          onNextSurah={onSelectSurah ? () => onSelectSurah(surah.number + 1) : undefined}
        />
      )}

      <p className="text-center text-xs text-[var(--ink-muted)]">
        اضغط على أي آية لعرض الشرح والمفردات وخريطة الربط والتجويد وتقييم الحفظ.
      </p>

      {/* Ayah Companion & SM-2 Modal — Opens when Clicking an Ayah */}
      {ayahPanelOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
          onClick={() => setAyahPanelOpen(false)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`شرح وتقييم الآية ${toArabicDigits(displayAyahNumber)} من ${displaySurahName}`}
            className="w-full max-w-5xl max-h-[90vh] bg-[var(--bg-canvas)] rounded-t-3xl sm:rounded-3xl border border-[var(--border-hairline)] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-5 py-3 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] shrink-0">
              <div className="min-w-0">
                <h2 className="text-base md:text-lg font-bold text-[var(--ink-primary)] truncate">
                  شرح الآية {toArabicDigits(displayAyahNumber)} · {displaySurahName}
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  {isKids ? 'مبسّط بأسلوب قصصي محبّب للصغار' : 'تفسير ميسّر وتدبر عملي للكبار'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAyahPanelOpen(false)}
                aria-label="إغلاق لوحة الآية"
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[var(--bg-subtle)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Active Ayah Concept, Tafsir, Words, Story & Tajweed */}
                <section className="lg:col-span-8 surface-card rounded-2xl p-4 md:p-5 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                    <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                      الآية {toArabicDigits(displayAyahNumber)} من {toArabicDigits(displaySurahTotalAyahs)}
                    </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={
                  layoutMode === 'madinah' && activeMadinahPage
                    ? madinahAyahIndex === 0
                    : ayahIndex === 0
                }
                onClick={() => {
                  if (layoutMode === 'madinah' && activeMadinahPage && madinahAyahIndex > 0) {
                    handleSelectMadinahAyah(activeMadinahPage.ayahs[madinahAyahIndex - 1], madinahAyahIndex - 1);
                  } else if (ayahIndex > 0) {
                    handleSelectAyah(surah.ayahs[ayahIndex - 1].numberInSurah);
                  }
                }}
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
                <span>السابقة</span>
              </button>
              <button
                type="button"
                disabled={
                  layoutMode === 'madinah' && activeMadinahPage
                    ? madinahAyahIndex >= activeMadinahPage.ayahs.length - 1
                    : ayahIndex >= surah.ayahs.length - 1
                }
                onClick={() => {
                  if (
                    layoutMode === 'madinah' &&
                    activeMadinahPage &&
                    madinahAyahIndex < activeMadinahPage.ayahs.length - 1
                  ) {
                    handleSelectMadinahAyah(activeMadinahPage.ayahs[madinahAyahIndex + 1], madinahAyahIndex + 1);
                  } else if (ayahIndex < surah.ayahs.length - 1) {
                    handleSelectAyah(surah.ayahs[ayahIndex + 1].numberInSurah);
                  }
                }}
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium disabled:opacity-40"
              >
                <span>التالية</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                aria-label="مشاركة الآية والشرح"
                title="مشاركة الآية والشرح"
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <Share2 className="w-4 h-4" />
                <span className="hidden sm:inline">مشاركة</span>
              </button>
              <button
                type="button"
                onClick={() => setNoteOpen((v) => !v)}
                aria-label="حفظ علامة مرجعية"
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]"
              >
                {existingBookmark ? (
                  <BookmarkCheck className="w-4 h-4 text-[var(--accent-brass)]" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">{existingBookmark ? 'محفوظة' : 'ملاحظة'}</span>
              </button>
            </div>
          </div>

          {noteOpen && (
            <div className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
              <textarea
                rows={2}
                maxLength={500}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="دوّن خاطرة أو فائدة تثبّت هذه الآية..."
                className="w-full p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent-emerald)]"
              />
              <div className="flex items-center justify-end gap-2">
                {existingBookmark && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteBookmark(existingBookmark.id);
                      setNoteOpen(false);
                    }}
                    className="min-h-[36px] px-3 rounded-lg text-xs text-[var(--status-err)] hover:bg-[var(--status-err-bg)]"
                  >
                    حذف
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!displayAyahText) return;
                    onSaveBookmark(displayAyahNumber, displayAyahText, noteDraft.trim());
                    setNoteOpen(false);
                  }}
                  className="min-h-[36px] px-4 rounded-lg bg-[var(--accent-emerald)] text-white text-xs font-medium"
                >
                  حفظ العلامة
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {EXPLAIN_TABS.map((t) =>
              t.id === 'mindmap' ? (
                <div
                  key={t.id}
                  className={`flex-1 min-w-fit flex items-center gap-0.5 rounded-lg p-0.5 transition-colors ${
                    explainTab === 'mindmap'
                      ? 'bg-[var(--bg-surface)] shadow-sm'
                      : 'hover:bg-[var(--bg-surface)]/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExplainTab('mindmap')}
                    className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      explainTab === 'mindmap'
                        ? 'text-[var(--ink-primary)] font-semibold'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                  <select
                    aria-label="نطاق خريطة الربط"
                    title="اختر نطاق الربط: السورة كاملة أو صفحة أو مقطع"
                    value={mindmapScope}
                    onChange={(e) => {
                      const next = e.target.value as MindMapScope;
                      setMindmapScope(next);
                      setExplainTab('mindmap');
                    }}
                    className={`min-h-[28px] px-1.5 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer focus:outline-none focus:border-[var(--accent-emerald)] transition-colors ${
                      explainTab === 'mindmap'
                        ? 'border-[var(--accent-emerald)]/40 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {MINDMAP_SCOPES.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setExplainTab(t.id)}
                  className={`flex-1 min-w-fit min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    explainTab === t.id
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              )
            )}
          </div>

          <div className="space-y-4 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {displayAI && (
              <div className="space-y-1.5 text-[11px] font-medium text-[var(--ink-muted)] px-2.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <p>{AI_GENERATED_LABEL}</p>
                {showingLocalExplain && localExplainBundle && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                      جاهز محليًا · {getOriginBadgeText(localExplainBundle.origin)}
                    </span>
                    {explainTab === 'mindmap' &&
                      mindmapScope === 'page' &&
                      !localExplainBundle.isDetailedPage && (
                        <span>مستخلص من محاور السورة</span>
                      )}
                  </div>
                )}
              </div>
            )}
            {explainTab === 'modern' && (
              <>
                <p>
                  {displayAI?.simpleMeaning ||
                    (isKids && isSameSurahAsSelected ? currentAyah?.kidsMeaning : null) ||
                    displayTafsir ||
                    'اضغط على زر التوضيح الذكي بالأسفل لتوليد شرح مبسط وتطبيقي لهذه الآية.'}
                </p>
                <div className="pt-3 border-t border-[var(--border-hairline)]">
                  <p className="text-xs font-semibold text-[var(--ink-primary)] mb-1">
                    {isKids ? 'كيف نطبّقها اليوم؟' : 'التدبر والتطبيق العملي'}
                  </p>
                  <p>
                    {displayAI?.modernApplication ||
                      (isSameSurahAsSelected
                        ? isKids
                          ? currentAyah?.kidsMeaning
                          : currentAyah?.adultReflection
                        : null) ||
                      (isSameSurahAsSelected ? surah.modernTip : null) ||
                      'اضغط على زر التوضيح الذكي بالأسفل للحصول على مثال معاصر.'}
                  </p>
                </div>
                {displayAI?.reflectionQuestion && (
                  <div className="rounded-xl bg-[var(--bg-brass-soft)] p-3.5 text-xs text-[var(--ink-primary)]">
                    <span className="font-semibold block mb-1">فائدة وتأمل:</span>
                    {displayAI.reflectionQuestion}
                  </div>
                )}
              </>
            )}

            {explainTab === 'story' && (
              <div className="space-y-3">
                <p className="whitespace-pre-line">
                  {displayAI?.storyOrContext ||
                    (isSameSurahAsSelected ? (isKids ? surah.overviewKids : surah.overviewAdults) : null) ||
                    'اضغط على زر التوضيح الذكي لسرد السياق القصصي لهذه الآية.'}
                </p>
                {(displayAI?.memoryAnchor || (isSameSurahAsSelected ? currentAyah?.memoryAnchor : null)) && (
                  <div className="rounded-xl bg-[var(--bg-accent-soft)] p-3.5 text-xs text-[var(--ink-primary)]">
                    <span className="font-semibold block mb-1">مرساة الذاكرة:</span>
                    {displayAI?.memoryAnchor || (isSameSurahAsSelected ? currentAyah?.memoryAnchor : '')}
                  </div>
                )}
              </div>
            )}

            {explainTab === 'words' && (
              <div className="space-y-4">
                {(() => {
                  const gharibHits = extractGharibFromAyah(displayAyahText);
                  if (gharibHits.length === 0) return null;
                  return (
                    <div className="rounded-xl border border-[#B46A1A]/30 bg-[var(--bg-brass-soft)]/70 p-3.5 space-y-2">
                      <p className="text-xs font-bold text-[#9E5210] dark:text-[#F4C276]">
                        غريب كلمات القرآن في هذه الآية
                      </p>
                      <ul className="divide-y divide-[#B46A1A]/15">
                        {gharibHits.map((g) => (
                          <li key={g.word} className="py-1.5 flex items-baseline justify-between gap-3 text-xs">
                            <span className="font-quran text-lg text-[#9E5210] dark:text-[#F4C276] shrink-0">
                              {g.word}
                            </span>
                            <span className="text-[var(--ink-primary)] text-left">{g.meaning}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}

                {(displayAI?.wordMeanings || (isSameSurahAsSelected ? currentAyah?.words : null) || []).length > 0 ? (
                  <ul className="divide-y divide-[var(--border-hairline)]">
                    {(displayAI?.wordMeanings || (isSameSurahAsSelected ? currentAyah?.words : null) || []).map((w, i) => (
                      <li key={`${w.word}-${i}`} className="py-2.5 flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-quran text-xl text-[var(--ink-primary)]">{w.word}</span>
                          {w.visualCue && (
                            <span className="text-xs text-[var(--accent-brass)]">{w.visualCue}</span>
                          )}
                        </div>
                        <span className="text-xs text-[var(--ink-secondary)]">{w.meaning}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--ink-muted)]">
                    اضغط على زر التوضيح الذكي بالأسفل لتفكيك كل مفردة في الآية.
                  </p>
                )}
              </div>
            )}

            {explainTab === 'mindmap' && (
              <div className="space-y-3.5 text-xs">
                {/* Active scope summary & passage range controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--ink-primary)]">
                      {mindmapScope === 'surah'
                        ? `ربط سورة ${displaySurahName} كاملة`
                        : mindmapScope === 'page'
                          ? layoutMode === 'madinah'
                            ? `ربط صفحة ${toArabicDigits(madinahPageNumber)} كاملة`
                            : `ربط الصفحتين الظاهرتين من ${displaySurahName}`
                          : `ربط مقطع من ${displaySurahName}`}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {mindmapScope === 'surah'
                        ? `إجمالي الآيات: ${toArabicDigits(displaySurahTotalAyahs)} آية`
                        : mindmapScope === 'page'
                          ? activeMadinahPage && layoutMode === 'madinah'
                            ? `تشمل ${toArabicDigits(activeMadinahPage.ayahs.length)} آيات`
                            : 'ربط متسلسل بين آيات الصفحة'
                          : `من الآية ${toArabicDigits(effectivePassageStart)} إلى الآية ${toArabicDigits(effectivePassageEnd)}`}
                    </p>
                  </div>

                  {mindmapScope === 'passage' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-secondary)]">
                        <span>من</span>
                        <input
                          type="number"
                          min={1}
                          max={displaySurahTotalAyahs}
                          value={effectivePassageStart}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Math.min(displaySurahTotalAyahs, Number(e.target.value) || 1)
                            );
                            setPassageStart(val);
                            if (val > passageEnd) setPassageEnd(val);
                          }}
                          className="w-14 min-h-[32px] px-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center text-xs text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-secondary)]">
                        <span>إلى</span>
                        <input
                          type="number"
                          min={effectivePassageStart}
                          max={displaySurahTotalAyahs}
                          value={effectivePassageEnd}
                          onChange={(e) => {
                            const val = Math.max(
                              effectivePassageStart,
                              Math.min(displaySurahTotalAyahs, Number(e.target.value) || effectivePassageStart)
                            );
                            setPassageEnd(val);
                          }}
                          className="w-14 min-h-[32px] px-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center text-xs text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {displayAI?.memoryAnchor && (
                  <div className="rounded-xl bg-[var(--bg-accent-soft)] p-3.5 text-[var(--ink-primary)]">
                    <span className="font-semibold block mb-1">الخيط الرابط:</span>
                    {displayAI.memoryAnchor}
                  </div>
                )}

                {displayAI?.linkMapSteps && displayAI.linkMapSteps.length > 0 && (
                  <ol className="relative space-y-2.5 pr-4 border-r-2 border-[var(--accent-emerald)]/35">
                    {displayAI.linkMapSteps.map((step, idx) => (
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
                            <span className="text-[var(--accent-brass)] font-semibold">المطلع / المفتاح: </span>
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

                {mindmapScope === 'surah' &&
                  isSameSurahAsSelected &&
                  surah.structureSteps &&
                  surah.structureSteps.length > 0 &&
                  !(displayAI?.linkMapSteps && displayAI.linkMapSteps.length > 0) && (
                    <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5 space-y-1.5">
                      <p className="font-semibold text-[var(--ink-primary)]">محاور السورة:</p>
                      <ul className="list-disc pr-4 space-y-1 text-[var(--ink-secondary)]">
                        {surah.structureSteps.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {isSameSurahAsSelected && surah.classicalTip && (
                  <p>
                    <strong className="text-[var(--ink-primary)]">الطريقة القديمة: </strong>
                    {surah.classicalTip}
                  </p>
                )}
                {isSameSurahAsSelected && surah.modernTip && (
                  <p>
                    <strong className="text-[var(--ink-primary)]">الطريقة الحديثة: </strong>
                    {surah.modernTip}
                  </p>
                )}
                {!displayAI?.memoryAnchor &&
                  !(displayAI?.linkMapSteps && displayAI.linkMapSteps.length > 0) &&
                  !isSameSurahAsSelected && (
                    <p className="text-[var(--ink-muted)]">
                      اضغط على الزر بالأسفل لبناء خريطة الربط الذهني وفق النطاق الذي اخترته.
                    </p>
                  )}
              </div>
            )}

            {explainTab === 'tajweed' && (
              <div>
                {(displayAI?.tajweedHighlights || (isSameSurahAsSelected ? currentAyah?.tajweedNotes : null) || []).length > 0 ? (
                  <ul className="space-y-2.5">
                    {(displayAI?.tajweedHighlights || (isSameSurahAsSelected ? currentAyah?.tajweedNotes : null) || []).map((tj, i) => (
                      <li key={`${tj.rule}-${i}`} className="p-3 rounded-xl bg-[var(--bg-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--ink-primary)]">{tj.rule}</span>
                          <span className="font-quran text-base text-[var(--accent-emerald)]">{tj.example}</span>
                        </div>
                        <p className="text-xs text-[var(--ink-secondary)]">{tj.howToRead}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--ink-muted)]">
                    اضغط على زر التوضيح الذكي لاستخراج أحكام التجويد في هذه الآية.
                  </p>
                )}
              </div>
            )}

            {showingLocalExplain && localExplainBundle && localExplainBundle.refs.length > 0 && (
              <p className="text-[11px] text-[var(--ink-muted)] pt-2 border-t border-[var(--border-hairline)] leading-relaxed">
                <span className="font-semibold text-[var(--ink-secondary)]">المراجع: </span>
                {localExplainBundle.refs.join(' · ')}
              </p>
            )}

            {explainTab === 'mindmap' && (
              <button
                type="button"
                onClick={() => setRabtaExportOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] hover:bg-[var(--bg-accent-soft)] text-xs font-semibold text-[var(--ink-primary)] transition-colors"
              >
                <Download className="w-4 h-4 text-[#2B579A] dark:text-[#7FB2F0]" />
                <span>تحميل خريطة الربط (Word / PDF)</span>
              </button>
            )}
          </div>

          {aiError && !displayAI && (
            <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{aiError}</p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={requestDeepExplanation}
                  disabled={aiLoading}
                  className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                >
                  إعادة المحاولة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiError('');
                    setExplainTab('modern');
                  }}
                  className="text-xs font-semibold text-[var(--ink-secondary)] underline underline-offset-2"
                >
                  عرض التفسير المعتمد
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={requestDeepExplanation}
            disabled={aiLoading}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-[var(--accent-emerald)] text-[var(--accent-emerald)] text-sm font-medium hover:bg-[var(--bg-accent-soft)] disabled:opacity-60 transition-colors"
          >
            {aiLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جارٍ إعداد الشرح من المحفظ...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>
                  {explainTab === 'mindmap'
                    ? mindmapScope === 'surah'
                      ? displayAI
                        ? 'توليد نسخة أخرى لخريطة السورة بالذكاء الاصطناعي'
                        : 'بناء خريطة ربط السورة كاملة'
                      : mindmapScope === 'page'
                        ? displayAI
                          ? 'توليد نسخة أخرى لخريطة الصفحة بالذكاء الاصطناعي'
                          : 'بناء خريطة ربط الصفحة'
                        : displayAI
                          ? 'توليد نسخة أخرى لخريطة المقطع بالذكاء الاصطناعي'
                          : 'بناء خريطة ربط المقطع'
                    : displayAI
                      ? 'توليد شرح آخر من المعلم الذكي'
                      : 'توضيح عميق من المعلم الذكي'}
                </span>
              </>
            )}
          </button>
        </section>

        {/* Right Side: SM-2 Mastery & Quick Ayah Index */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <p className="text-sm font-bold text-[var(--ink-primary)]">
              قيّم إتقانك لتحديث جدول SM-2
            </p>
            {progress && (
              <p className="text-xs text-[var(--ink-muted)]">
                المراجعة القادمة: <span className="font-mono-num">{progress.nextReviewDate}</span>
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRate(1, 'تحتاج تكراراً')}
                className="min-h-[42px] rounded-xl bg-[var(--status-err-bg)] text-[var(--status-err)] text-xs font-medium hover:opacity-90"
              >
                صعبة · غداً
              </button>
              <button
                type="button"
                onClick={() => handleRate(3, 'مقبول')}
                className="min-h-[42px] rounded-xl bg-[var(--status-warn-bg)] text-[var(--status-warn)] text-xs font-medium hover:opacity-90"
              >
                تحتاج مراجعة
              </button>
              <button
                type="button"
                onClick={() => handleRate(4, 'جيد جداً')}
                className="min-h-[42px] rounded-xl bg-[var(--bg-accent-soft)] text-[var(--accent-emerald)] text-xs font-medium hover:opacity-90"
              >
                جيدة · أثبّتها
              </button>
              <button
                type="button"
                onClick={() => handleRate(5, 'متقنة')}
                className="min-h-[42px] rounded-xl bg-[var(--status-ok-bg)] text-[var(--status-ok)] text-xs font-medium hover:opacity-90"
              >
                متقنة تماماً
              </button>
            </div>
            {ratedFeedback && (
              <p className="text-xs font-medium text-[var(--status-ok)]">{ratedFeedback}</p>
            )}
          </div>

          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent-emerald)]" />
                <span>
                  {layoutMode === 'madinah' && activeMadinahPage
                    ? `آيات صفحة ${toArabicDigits(madinahPageNumber)}`
                    : 'انتقال سريع للآية'}
                </span>
              </div>
              {layoutMode === 'madinah' && (
                <span className="text-[11px] font-mono-num text-[var(--ink-muted)]">
                  {madinahPageNumber}/604
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
              {layoutMode === 'madinah' && activeMadinahPage
                ? activeMadinahPage.ayahs.map((a, idx) => {
                    const isCurrent = idx === madinahAyahIndex;
                    return (
                      <button
                        key={`${a.surahNumber}:${a.numberInSurah}`}
                        type="button"
                        title={`${a.surahName} — آية ${a.numberInSurah}`}
                        onClick={() => handleSelectMadinahAyah(a, idx)}
                        className={`min-w-[38px] min-h-[38px] px-1.5 rounded-xl font-mono-num text-xs font-medium transition-colors ${
                          isCurrent
                            ? 'bg-[#1C5A3C] text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {activeMadinahPage.surahNames.length > 1
                          ? `${a.surahNumber}:${a.numberInSurah}`
                          : a.numberInSurah}
                      </button>
                    );
                  })
                : surah.ayahs.map((a, idx) => (
                    <button
                      key={a.numberInSurah}
                      type="button"
                      onClick={() => handleSelectAyah(a.numberInSurah)}
                      className={`min-w-[38px] min-h-[38px] rounded-xl font-mono-num text-xs font-medium transition-colors ${
                        idx === ayahIndex
                          ? 'bg-[#2A6F9E] text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {a.numberInSurah}
                    </button>
                  ))}
            </div>
          </div>
        </aside>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Immersive Mushaf Reader (Portrait / Landscape Two-Page Spread / Zoom / Swipe / Auto-Flip) */}
      <FullScreenMushafReader
        open={fullScreenOpen}
        onClose={() => setFullScreenOpen(false)}
        pageNumber={madinahPageNumber}
        onChangePage={handleChangeMadinahPage}
        pageCache={madinahPageCache}
        allSurahs={allSurahs}
        onEnsurePageLoaded={(p) => {
          void fetchMadinahPage(p);
        }}
        engine={mushafEngine}
        orientation={readerOrientation}
        onChangeOrientation={setReaderOrientation}
        darkMode={darkMode}
        onToggleDarkMode={onToggleDarkMode}
        custom={mushafCustom}
        pageBookmarks={pageBookmarks}
        onTogglePageBookmark={onTogglePageBookmark}
        activeAyahKey={`${displaySurahNumber}:${displayAyahNumber}`}
        onSelectAyah={(ayah) => {
          const pData = madinahPageCache[ayah.page];
          const idx = pData
            ? pData.ayahs.findIndex(
                (x) => x.surahNumber === ayah.surahNumber && x.numberInSurah === ayah.numberInSurah
              )
            : 0;
          handleSelectMadinahAyah(ayah, Math.max(0, idx));
        }}
        autoFlipEnabled={autoFlipEnabled}
        autoFlipSeconds={autoFlipSeconds}
        onToggleAutoFlip={() => setAutoFlipEnabled((v) => !v)}
        onOpenIndex={(t) => {
          setIndexTab(t);
          setIndexOpen(true);
        }}
        onOpenCustomize={() => setCustomizeOpen(true)}
      />

      {/* Interactive Indexes, Uthmani Search & Scholarly Mushaf Guide Drawer */}
      <MushafIndexDrawer
        open={indexOpen}
        initialTab={indexTab}
        onClose={() => setIndexOpen(false)}
        allSurahs={allSurahs}
        currentPage={madinahPageNumber}
        currentSurahNumber={displaySurahNumber}
        currentSurahName={displaySurahName}
        pageBookmarks={pageBookmarks}
        ayahBookmarks={bookmarks}
        onJumpToPage={(pageNum, highlightAyah) => {
          setLayoutMode('madinah');
          handleChangeMadinahPage(pageNum);
          if (highlightAyah && highlightAyah.surahNumber !== surah.number && onSelectSurah) {
            onSelectSurah(highlightAyah.surahNumber);
          }
        }}
        onDeletePageBookmark={onDeletePageBookmark}
        onDeleteAyahBookmark={onDeleteBookmark}
      />

      {/* Color Customization, Theme Mode (Auto/Light/Dark), Auto-Flip & Language Drawer */}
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

      <ShareAyahModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        surahNumber={displaySurahNumber}
        surahName={displaySurahName}
        ayahNumber={displayAyahNumber}
        initialExplanation={(() => {
          if (!displayAI) return null;
          if (explainTab === 'modern') {
            const body = [
              displayAI.simpleMeaning || displayTafsir,
              displayAI.modernApplication ? `التطبيق العملي: ${displayAI.modernApplication}` : '',
              displayAI.reflectionQuestion ? `فائدة وتأمل: ${displayAI.reflectionQuestion}` : '',
            ]
              .filter(Boolean)
              .join('\n\n');
            if (!body) return null;
            return {
              label: 'المعنى والتدبر',
              body,
              source:
                showingLocalExplain && localExplainBundle?.refs.length
                  ? `المراجع: ${localExplainBundle.refs.join(' · ')}`
                  : undefined,
              isGenerated: true,
            } satisfies ShareExplanationPayload;
          }
          if (explainTab === 'story') {
            const body = [
              displayAI.storyOrContext,
              displayAI.memoryAnchor ? `مرساة الذاكرة: ${displayAI.memoryAnchor}` : '',
            ]
              .filter(Boolean)
              .join('\n\n');
            if (!body) return null;
            return {
              label: 'القصة والسياق',
              body,
              source:
                showingLocalExplain && localExplainBundle?.refs.length
                  ? `المراجع: ${localExplainBundle.refs.join(' · ')}`
                  : undefined,
              isGenerated: true,
            } satisfies ShareExplanationPayload;
          }
          if (explainTab === 'words' && displayAI.wordMeanings?.length) {
            return {
              label: 'معاني المفردات',
              body: displayAI.wordMeanings
                .slice(0, 14)
                .map((w) => `• ${w.word}: ${w.meaning}`)
                .join('\n'),
              source:
                showingLocalExplain && localExplainBundle?.refs.length
                  ? `المراجع: ${localExplainBundle.refs.join(' · ')}`
                  : undefined,
              isGenerated: true,
            } satisfies ShareExplanationPayload;
          }
          if (explainTab === 'tajweed' && displayAI.tajweedHighlights?.length) {
            return {
              label: 'أحكام التجويد',
              body: displayAI.tajweedHighlights
                .map((t) => `• ${t.rule} (${t.example}): ${t.howToRead}`)
                .join('\n'),
              isGenerated: true,
            } satisfies ShareExplanationPayload;
          }
          if (explainTab === 'mindmap' && displayAI.linkMapSteps?.length) {
            return {
              label: 'خريطة الربط',
              body: [
                displayAI.memoryAnchor ? `الخيط الرابط: ${displayAI.memoryAnchor}` : '',
                ...displayAI.linkMapSteps.map(
                  (s) =>
                    `• ${s.label}${s.range ? ` (${s.range})` : ''}: ${s.theme}${
                      s.connection ? ` — الرابط: ${s.connection}` : ''
                    }`
                ),
              ]
                .filter(Boolean)
                .join('\n\n'),
              source:
                showingLocalExplain && localExplainBundle?.refs.length
                  ? `المراجع: ${localExplainBundle.refs.join(' · ')}`
                  : undefined,
              isGenerated: true,
            } satisfies ShareExplanationPayload;
          }
          return null;
        })()}
      />

      <RabtaExportModal
        open={rabtaExportOpen}
        onClose={() => setRabtaExportOpen(false)}
        defaultScope={
          mindmapScope === 'page'
            ? 'page'
            : mindmapScope === 'passage'
              ? 'passage'
              : 'surah'
        }
        surahNumber={displaySurahNumber}
        surahName={displaySurahName}
        pageNumber={madinahPageNumber}
        startAyah={effectivePassageStart}
        endAyah={effectivePassageEnd}
      />
    </div>
  );
}

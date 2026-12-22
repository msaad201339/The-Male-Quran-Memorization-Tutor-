import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, testConnection } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopNav, type AppRoute } from './components/TopNav';
import { HomeView } from './components/HomeView';
import { MemorizerView } from './components/MemorizerView';
import { TasmiView } from './components/TasmiView';
import { PlanLibraryView } from './components/PlanLibraryView';
import { QuranFirstShell } from './components/QuranFirstShell';
import { AuthSheet } from './components/AuthSheet';
import { SurahPickerModal } from './components/SurahPickerModal';
import { OfflineBanner } from './components/OfflineBanner';
import {
  IntroVideoModal,
  markIntroVideoSeen,
  shouldAutoShowIntroVideos,
} from './components/IntroVideoModal';
import { hasSeenTour, InteractiveTour } from './components/InteractiveTour';
import { GlobalAudioPlayerBar } from './components/GlobalAudioPlayerBar';
import { GentleReminderToast } from './components/GentleReminderToast';
import { QuranAudioProvider } from './contexts/QuranAudioContext';
import { FULL_QURAN_INDEX_FALLBACK, STARTER_SURAHS } from './data/starterSurahs';
import { DEFAULT_RECITER_ID } from './data/reciters';
import { addDaysISO, computeSM2Update, getTodayISO } from './lib/sm2';
import {
  DEFAULT_PREFS,
  deleteCloudBookmark,
  loadCloudState,
  loadLocalState,
  saveCloudBookmark,
  saveCloudPrefs,
  saveCloudRecitation,
  saveCloudSurahProgress,
  saveLocalBookmarks,
  saveLocalPrefs,
  saveLocalProgress,
  saveLocalRecitations,
} from './lib/cloudStore';
import type {
  BookmarkRecord,
  LearnerAudience,
  RecitationRecord,
  SurahDetail,
  SurahProgress,
  SurahSummary,
  TasmiEvaluationResult,
  UserPreferences,
} from './types/quran';
import {
  DEFAULT_LIGHT_CUSTOMIZATION,
  type MushafCustomization,
  type MushafEngine,
  type PageBookmark,
  type ThemeMode,
} from './types/mushafReader';
import type { AppLocale } from './i18n';

function RattilApp() {
  const [route, setRoute] = useState<AppRoute>('mushaf');
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('rattil_theme_mode');
      if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
      const legacy = localStorage.getItem('rattil_theme');
      if (legacy === 'dark') return 'dark';
      if (legacy === 'light') return 'light';
      return 'auto';
    } catch {
      return 'auto';
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [mushafCustom, setMushafCustom] = useState<MushafCustomization>(() => {
    try {
      const saved = localStorage.getItem('rattil_mushaf_custom_v1');
      if (saved) return { ...DEFAULT_LIGHT_CUSTOMIZATION, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return DEFAULT_LIGHT_CUSTOMIZATION;
  });
  const [mushafEngine, setMushafEngine] = useState<MushafEngine>(() => {
    try {
      const saved = localStorage.getItem('rattil_mushaf_engine_v2');
      if (
        saved === 'qcf-v2' ||
        saved === 'maknon-hd' ||
        saved === 'maknon-std' ||
        saved === 'interactive' ||
        saved === 'mutashabihat'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'interactive';
  });
  const [pageBookmarks, setPageBookmarks] = useState<PageBookmark[]>(() => {
    try {
      const saved = localStorage.getItem('rattil_page_bookmarks_v1');
      if (saved) return JSON.parse(saved) as PageBookmark[];
    } catch {
      // ignore
    }
    return [];
  });
  const [locale, setLocale] = useState<AppLocale>('ar');

  const [reciterId, setReciterId] = useState<string>(() => {
    try {
      return localStorage.getItem('rattil_reciter_id') || DEFAULT_RECITER_ID;
    } catch {
      return DEFAULT_RECITER_ID;
    }
  });

  // Firebase Auth & Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);

  // User Data State
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [progressMap, setProgressMap] = useState<Record<number, SurahProgress>>({});
  const [recitations, setRecitations] = useState<RecitationRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [hasLocalPendingSync, setHasLocalPendingSync] = useState(false);

  // Surah Catalog & Active Surah
  const [allSurahs, setAllSurahs] = useState<SurahSummary[]>(FULL_QURAN_INDEX_FALLBACK);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [activeSurah, setActiveSurah] = useState<SurahDetail>(STARTER_SURAHS[0]);
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState<boolean>(() => shouldAutoShowIntroVideos());
  const [tourOpen, setTourOpen] = useState<boolean>(() => !hasSeenTour());
  const [tasmiRange, setTasmiRange] = useState<{ start: number; end?: number; pageNumber?: number }>({ start: 1 });

  // Allow any settings drawer / modal / menu button to replay the live interactive walkthrough or intro/install videos
  useEffect(() => {
    const onStartTour = () => {
      setRoute('mushaf');
      setIntroOpen(false);
      setTourOpen(true);
    };
    const onOpenIntro = () => {
      setTourOpen(false);
      setIntroOpen(true);
    };
    window.addEventListener('rattil:start-tour', onStartTour);
    window.addEventListener('rattil:open-intro', onOpenIntro);
    return () => {
      window.removeEventListener('rattil:start-tour', onStartTour);
      window.removeEventListener('rattil:open-intro', onOpenIntro);
    };
  }, []);

  // Listen to OS dark mode preference changes in real time
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (ev: MediaQueryListEvent) => setSystemPrefersDark(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Resolve effective dark mode (manual OR auto OS sync OR optional night schedule)
  const isNightByClock = (() => {
    if (!mushafCustom.autoNightBySchedule) return false;
    const h = new Date().getHours();
    const s = mushafCustom.autoNightStartHour;
    const e = mushafCustom.autoNightEndHour;
    return s > e ? h >= s || h < e : h >= s && h < e;
  })();

  const darkMode =
    themeMode === 'dark' ||
    (themeMode === 'auto' && (systemPrefersDark || isNightByClock));

  // Sync dark mode class & theme persistence on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('rattil_theme_mode', themeMode);
      localStorage.setItem('rattil_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode, themeMode]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_mushaf_custom_v1', JSON.stringify(mushafCustom));
    } catch {
      // ignore
    }
  }, [mushafCustom]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_mushaf_engine_v2', mushafEngine);
    } catch {
      // ignore
    }
  }, [mushafEngine]);

  useEffect(() => {
    try {
      localStorage.setItem('rattil_page_bookmarks_v1', JSON.stringify(pageBookmarks));
    } catch {
      // ignore
    }
  }, [pageBookmarks]);

  function handleTogglePageBookmark(pageNumber: number, surahName: string, juz: number) {
    setPageBookmarks((prev) => {
      const exists = prev.some((p) => p.pageNumber === pageNumber);
      if (exists) return prev.filter((p) => p.pageNumber !== pageNumber);
      return [
        { pageNumber, surahName, juz, createdAt: new Date().toISOString() },
        ...prev,
      ].sort((a, b) => a.pageNumber - b.pageNumber);
    });
  }

  function handleDeletePageBookmark(pageNumber: number) {
    setPageBookmarks((prev) => prev.filter((p) => p.pageNumber !== pageNumber));
  }

  function handleToggleManualDark() {
    setThemeMode(darkMode ? 'light' : 'dark');
  }

  // Boot Firestore connection check & local state
  useEffect(() => {
    testConnection();
    const local = loadLocalState();
    setPrefs(local.prefs);
    setProgressMap(local.progress);
    setRecitations(local.recitations);
    setBookmarks(local.bookmarks);

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        const localSnapshot = loadLocalState();
        const hasLocal =
          Object.keys(localSnapshot.progress).length > 0 ||
          localSnapshot.recitations.length > 0 ||
          localSnapshot.bookmarks.length > 0;
        try {
          const cloud = await loadCloudState(
            currentUser.uid,
            currentUser.displayName || undefined
          );
          setPrefs(cloud.prefs);
          setProgressMap(cloud.progress);
          setRecitations(cloud.recitations);
          setBookmarks(cloud.bookmarks);
          const cloudEmpty =
            Object.keys(cloud.progress).length === 0 &&
            cloud.recitations.length === 0 &&
            cloud.bookmarks.length === 0;
          setHasLocalPendingSync(hasLocal && cloudEmpty);
        } catch (err) {
          console.error('Failed loading cloud state:', err);
        }
      } else {
        setHasLocalPendingSync(false);
      }
    });

    return () => unsub();
  }, []);

  // Load full 114-Surah index in background
  useEffect(() => {
    let cancelled = false;
    async function loadIndex() {
      setLoadingIndex(true);
      try {
        const resp = await fetch('/api/quran/surahs');
        if (!resp.ok) return;
        const data = await resp.json();
        if (!cancelled && Array.isArray(data?.surahs) && data.surahs.length === 114) {
          const starterNums = new Set(STARTER_SURAHS.map((s) => s.number));
          const merged: SurahSummary[] = data.surahs.map((s: SurahSummary) => {
            const bundled = STARTER_SURAHS.find((b) => b.number === s.number);
            return {
              ...s,
              name: bundled?.name || s.name,
              theme: bundled?.theme,
              isBundled: starterNums.has(s.number),
            };
          });
          setAllSurahs(merged);
        }
      } catch {
        // Fallback index remains active
      } finally {
        if (!cancelled) setLoadingIndex(false);
      }
    }
    loadIndex();
    return () => {
      cancelled = true;
    };
  }, []);

  async function selectSurah(surahNumber: number): Promise<SurahDetail | null> {
    const bundled = STARTER_SURAHS.find((s) => s.number === surahNumber);
    if (bundled) {
      setActiveSurah(bundled);
      return bundled;
    }

    setLoadingSurah(true);
    try {
      const resp = await fetch(`/api/quran/surah/${surahNumber}`);
      const data = await resp.json();
      if (!resp.ok || !data?.surah) {
        throw new Error(data?.error || 'تعذر تحميل السورة.');
      }
      setActiveSurah(data.surah);
      return data.surah;
    } catch {
      return null;
    } finally {
      setLoadingSurah(false);
    }
  }

  async function handleOpenSurah(surahNumber: number) {
    setRoute('memorize');
    await selectSurah(surahNumber);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleOpenTasmi(
    surahNumber?: number,
    startAyah = 1,
    endAyah?: number,
    pageNumber?: number
  ) {
    setRoute('tasmi');
    if (surahNumber && surahNumber !== activeSurah.number) {
      await selectSurah(surahNumber);
    }
    setTasmiRange({ start: startAyah, end: endAyah, pageNumber });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function updateStreak(current: UserPreferences): { streakDays: number; lastActiveDate: string } {
    const today = getTodayISO();
    if (current.lastActiveDate === today) {
      return { streakDays: Math.max(1, current.streakDays), lastActiveDate: today };
    }
    const yesterday = addDaysISO(today, -1);
    if (current.lastActiveDate === yesterday) {
      return { streakDays: current.streakDays + 1, lastActiveDate: today };
    }
    return { streakDays: 1, lastActiveDate: today };
  }

  async function handleUpdatePrefs(patch: Partial<UserPreferences>) {
    const next = { ...prefs, ...patch, updatedAt: new Date().toISOString() };
    setPrefs(next);
    if (user && authReady) {
      await saveCloudPrefs(user.uid, next).catch(console.error);
    } else {
      saveLocalPrefs(next);
    }
  }

  function handleChangeAudience(audience: LearnerAudience) {
    void handleUpdatePrefs({ audience });
  }

  function handleChangeReciter(id: string) {
    setReciterId(id);
    try {
      localStorage.setItem('rattil_reciter_id', id);
    } catch {
      // ignore storage errors
    }
  }

  async function handleRateMastery(quality: number, memorizedAyahCount: number) {
    const existing = progressMap[activeSurah.number];
    const approxAcc = quality * 20;
    const updatedProg = computeSM2Update(
      existing,
      activeSurah.number,
      activeSurah.name,
      activeSurah.numberOfAyahs,
      memorizedAyahCount,
      quality,
      approxAcc
    );

    const nextMap = { ...progressMap, [activeSurah.number]: updatedProg };
    setProgressMap(nextMap);

    const totalMem = Object.values(nextMap).reduce((sum, p) => sum + p.memorizedAyahs, 0);
    const streak = updateStreak(prefs);
    const nextPrefs = {
      ...prefs,
      totalMemorizedAyahs: totalMem,
      streakDays: streak.streakDays,
      lastActiveDate: streak.lastActiveDate,
    };
    setPrefs(nextPrefs);

    if (user && authReady) {
      await Promise.all([
        saveCloudSurahProgress(user.uid, updatedProg),
        saveCloudPrefs(user.uid, nextPrefs),
      ]).catch(console.error);
    } else {
      saveLocalProgress(nextMap);
      saveLocalPrefs(nextPrefs);
    }
  }

  async function handleEvaluationSaved(result: TasmiEvaluationResult, ayahRange: string) {
    const rec: RecitationRecord = {
      id: `r_${Date.now()}`,
      surahNumber: activeSurah.number,
      surahName: activeSurah.name,
      ayahRange,
      accuracy: result.accuracy,
      sm2Quality: result.sm2Quality,
      overallRating: result.overallRating,
      inputMode: result.inputMode,
      transcriptExcerpt: result.transcript.slice(0, 220),
      teacherSummary: result.summaryFeedback.slice(0, 380),
      mistakesCount: result.alignedWords.filter((w) => w.status !== 'correct').length,
      audience: prefs.audience,
      createdAt: new Date().toISOString(),
    };

    const nextRecs = [rec, ...recitations].slice(0, 50);
    setRecitations(nextRecs);

    const existing = progressMap[activeSurah.number];
    const updatedProg = computeSM2Update(
      existing,
      activeSurah.number,
      activeSurah.name,
      activeSurah.numberOfAyahs,
      Math.max(existing?.memorizedAyahs ?? 0, tasmiRange.end || activeSurah.numberOfAyahs),
      result.sm2Quality,
      result.accuracy
    );
    const nextMap = { ...progressMap, [activeSurah.number]: updatedProg };
    setProgressMap(nextMap);

    const totalMem = Object.values(nextMap).reduce((sum, p) => sum + p.memorizedAyahs, 0);
    const streak = updateStreak(prefs);
    const nextPrefs = {
      ...prefs,
      totalMemorizedAyahs: totalMem,
      totalRecitations: prefs.totalRecitations + 1,
      streakDays: streak.streakDays,
      lastActiveDate: streak.lastActiveDate,
    };
    setPrefs(nextPrefs);

    if (user && authReady) {
      await Promise.all([
        saveCloudRecitation(user.uid, rec),
        saveCloudSurahProgress(user.uid, updatedProg),
        saveCloudPrefs(user.uid, nextPrefs),
      ]).catch(console.error);
    } else {
      saveLocalRecitations(nextRecs);
      saveLocalProgress(nextMap);
      saveLocalPrefs(nextPrefs);
    }
  }

  async function handleSaveBookmark(ayahNumber: number, ayahText: string, note: string) {
    const id = `b_${activeSurah.number}_${ayahNumber}`;
    const now = new Date().toISOString();
    const record: BookmarkRecord = {
      id,
      surahNumber: activeSurah.number,
      surahName: activeSurah.name,
      ayahNumber,
      ayahText,
      personalNote: note,
      createdAt: now,
      updatedAt: now,
    };
    const next = [record, ...bookmarks.filter((b) => b.id !== id)];
    setBookmarks(next);
    if (user && authReady) {
      await saveCloudBookmark(user.uid, record).catch(console.error);
    } else {
      saveLocalBookmarks(next);
    }
  }

  async function handleDeleteBookmark(id: string) {
    const next = bookmarks.filter((b) => b.id !== id);
    setBookmarks(next);
    if (user && authReady) {
      await deleteCloudBookmark(user.uid, id).catch(console.error);
    } else {
      saveLocalBookmarks(next);
    }
  }

  async function handleToggleAyahBookmark(
    surahNumber: number,
    surahName: string,
    ayahNumber: number,
    ayahText: string
  ) {
    const id = `b_${surahNumber}_${ayahNumber}`;
    const exists = bookmarks.some((b) => b.id === id);
    if (exists) {
      await handleDeleteBookmark(id);
      return;
    }
    const now = new Date().toISOString();
    const record: BookmarkRecord = {
      id,
      surahNumber,
      surahName,
      ayahNumber,
      ayahText,
      personalNote: '',
      createdAt: now,
      updatedAt: now,
    };
    const next = [record, ...bookmarks];
    setBookmarks(next);
    if (user && authReady) {
      await saveCloudBookmark(user.uid, record).catch(console.error);
    } else {
      saveLocalBookmarks(next);
    }
  }

  async function handleSignIn() {
    setAuthLoading(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('تم إغلاق نافذة تسجيل الدخول.');
      } else {
        setAuthError('تعذر تسجيل الدخول في هذا المتصفح حالياً.');
      }
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
    const local = loadLocalState();
    setPrefs(local.prefs);
    setProgressMap(local.progress);
    setRecitations(local.recitations);
    setBookmarks(local.bookmarks);
    setAccountOpen(false);
  }

  async function handleSyncLocalToCloud() {
    if (!user) return;
    setSyncingCloud(true);
    try {
      const local = loadLocalState();
      await saveCloudPrefs(user.uid, local.prefs);
      await Promise.all([
        ...Object.values(local.progress).map((p) => saveCloudSurahProgress(user.uid, p)),
        ...local.recitations.slice(0, 15).map((r) => saveCloudRecitation(user.uid, r)),
        ...local.bookmarks.slice(0, 20).map((b) => saveCloudBookmark(user.uid, b)),
      ]);
      setPrefs(local.prefs);
      setProgressMap(local.progress);
      setRecitations(local.recitations);
      setBookmarks(local.bookmarks);
      setHasLocalPendingSync(false);
    } finally {
      setSyncingCloud(false);
    }
  }

  return (
    <div dir="rtl" className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <OfflineBanner />
      {route !== 'mushaf' && (
        <TopNav
          activeRoute={route}
          onNavigate={(r) => {
            setRoute(r);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenAccount={() => setAccountOpen(true)}
          accountLabel={user?.displayName?.split(' ')[0] || prefs.displayName.split(' ')[0]}
          isSignedIn={Boolean(user)}
          darkMode={darkMode}
          onToggleDarkMode={handleToggleManualDark}
        />
      )}

      {route === 'mushaf' && (
        <QuranFirstShell
          allSurahs={allSurahs}
          audience={prefs.audience}
          reciterId={reciterId}
          onChangeReciter={handleChangeReciter}
          darkMode={darkMode}
          themeMode={themeMode}
          onChangeThemeMode={setThemeMode}
          onToggleDarkMode={handleToggleManualDark}
          mushafEngine={mushafEngine}
          onChangeMushafEngine={setMushafEngine}
          mushafCustom={mushafCustom}
          onChangeMushafCustom={setMushafCustom}
          pageBookmarks={pageBookmarks}
          ayahBookmarks={bookmarks}
          onTogglePageBookmark={handleTogglePageBookmark}
          onDeletePageBookmark={handleDeletePageBookmark}
          onToggleAyahBookmark={(sNum, sName, aNum, text) => {
            void handleToggleAyahBookmark(sNum, sName, aNum, text);
          }}
          onDeleteAyahBookmark={(id) => {
            void handleDeleteBookmark(id);
          }}
          onNavigateRoute={(r) => {
            setRoute(r);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenFullTasmi={(sNum, pNum) => {
            void handleOpenTasmi(sNum, 1, undefined, pNum);
          }}
          onOpenAccount={() => setAccountOpen(true)}
          isSignedIn={Boolean(user)}
          accountLabel={user?.displayName?.split(' ')[0] || prefs.displayName.split(' ')[0]}
          locale={locale}
          onChangeLocale={setLocale}
        />
      )}

      {route !== 'mushaf' && (
      <main className="flex-1 pb-20 md:pb-10">
        {route === 'home' && (
          <HomeView
            audience={prefs.audience}
            onChangeAudience={handleChangeAudience}
            starterSurahs={STARTER_SURAHS}
            progressMap={progressMap}
            streakDays={prefs.streakDays}
            dailyGoalAyahs={prefs.dailyGoalAyahs}
            totalRecitations={prefs.totalRecitations}
            onOpenSurah={handleOpenSurah}
            onGoToTasmi={(num) => handleOpenTasmi(num)}
            onGoToPlan={() => setRoute('plan')}
          />
        )}

        {route === 'memorize' && (
          <MemorizerView
            surah={activeSurah}
            allSurahs={allSurahs}
            loadingSurah={loadingSurah}
            audience={prefs.audience}
            onChangeAudience={handleChangeAudience}
            reciterId={reciterId}
            onChangeReciter={handleChangeReciter}
            progress={progressMap[activeSurah.number]}
            bookmarks={bookmarks}
            pageBookmarks={pageBookmarks}
            onTogglePageBookmark={handleTogglePageBookmark}
            onDeletePageBookmark={handleDeletePageBookmark}
            onRateMastery={handleRateMastery}
            onSaveBookmark={handleSaveBookmark}
            onDeleteBookmark={handleDeleteBookmark}
            onOpenTasmi={(num, s, e, p) => handleOpenTasmi(num, s, e, p)}
            onOpenSurahPicker={() => setPickerOpen(true)}
            onSelectSurah={(num) => {
              void selectSurah(num);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            darkMode={darkMode}
            themeMode={themeMode}
            onChangeThemeMode={setThemeMode}
            onToggleDarkMode={handleToggleManualDark}
            mushafEngine={mushafEngine}
            onChangeMushafEngine={setMushafEngine}
            mushafCustom={mushafCustom}
            onChangeMushafCustom={setMushafCustom}
            locale={locale}
            onChangeLocale={setLocale}
          />
        )}

        {route === 'tasmi' && (
          <TasmiView
            surah={activeSurah}
            allSurahs={allSurahs}
            initialStartAyah={tasmiRange.start}
            initialEndAyah={tasmiRange.end}
            initialPageNumber={tasmiRange.pageNumber}
            audience={prefs.audience}
            onChangeAudience={handleChangeAudience}
            recentRecitations={recitations}
            onEvaluationSaved={handleEvaluationSaved}
            onOpenSurahPicker={() => setPickerOpen(true)}
            darkMode={darkMode}
            mushafCustom={mushafCustom}
          />
        )}

        {route === 'plan' && (
          <PlanLibraryView
            audience={prefs.audience}
            allSurahs={allSurahs}
            loadingIndex={loadingIndex}
            progressMap={progressMap}
            bookmarks={bookmarks}
            recitations={recitations}
            streakDays={prefs.streakDays}
            dailyGoalAyahs={prefs.dailyGoalAyahs}
            onOpenSurah={handleOpenSurah}
            onOpenTasmi={(num) => handleOpenTasmi(num)}
            onDeleteBookmark={handleDeleteBookmark}
          />
        )}
      </main>
      )}

      {route !== 'mushaf' && (
        <footer className="hidden md:block border-t border-[var(--border-hairline)] py-6">
          <div className="max-w-7xl mx-auto px-8 flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>المحفظ الذكي · رفيق التحفيظ والتدبر للأطفال والكبار</span>
            <span>بُني لتيسير الحفظ والمراجعة والتسميع الصوتي</span>
          </div>
        </footer>
      )}

      <AuthSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={
          user
            ? { uid: user.uid, displayName: user.displayName, email: user.email }
            : null
        }
        authLoading={authLoading}
        authError={authError}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        prefs={prefs}
        onUpdatePrefs={handleUpdatePrefs}
        reciterId={reciterId}
        onChangeReciter={handleChangeReciter}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleManualDark}
        hasLocalDataToSync={hasLocalPendingSync}
        onSyncLocalToCloud={handleSyncLocalToCloud}
        syncingCloud={syncingCloud}
      />

      <SurahPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        surahs={allSurahs}
        currentSurahNumber={activeSurah.number}
        onSelect={(num) => {
          void selectSurah(num);
        }}
      />

      <InteractiveTour
        open={tourOpen && !introOpen}
        onClose={() => {
          setTourOpen(false);
          markIntroVideoSeen();
        }}
        onOpenVideo={() => setIntroOpen(true)}
      />

      <IntroVideoModal open={introOpen} onClose={() => setIntroOpen(false)} />

      {/* Gentle on-screen reading reminders & prophetic dhikr notifications */}
      <GentleReminderToast
        paused={introOpen || tourOpen}
        onOpenMushaf={() => setRoute('mushaf')}
      />

      {/* Persistent global audio mini-player across all routes (works with locked screens) */}
      <GlobalAudioPlayerBar onReturnToMushaf={() => setRoute('mushaf')} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QuranAudioProvider>
        <RattilApp />
      </QuranAudioProvider>
    </ErrorBoundary>
  );
}

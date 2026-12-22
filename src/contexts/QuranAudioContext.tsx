import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getReciterById } from '../data/reciters';
import { toArabicDigits } from '../lib/tajweed';

export interface QuranAudioTrack {
  surahNumber: number;
  ayahNumber: number;
  surahName: string;
  reciterId: string;
  pageNumber?: number;
  /** Optional total ayahs in surah for seamless background continuation after a page finishes */
  surahTotalAyahs?: number;
}

interface PlayQueueOptions {
  /** Override reciter for the queue (defaults to each item's reciterId) */
  reciterId?: string;
  /** Continue automatically into remaining ayahs of the surah when the explicit queue ends */
  continueInSurah?: boolean;
}

interface QuranAudioContextValue {
  currentTrack: QuranAudioTrack | null;
  queue: QuranAudioTrack[];
  currentIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  hasActiveSession: boolean;
  playbackRate: number;
  repeatAyah: boolean;
  currentTime: number;
  duration: number;
  error: string;
  playQueue: (items: QuranAudioTrack[], startIndex?: number, opts?: PlayQueueOptions) => void;
  togglePlayPause: () => void;
  pause: () => void;
  resume: () => void;
  stopAndClose: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (seconds: number) => void;
  setPlaybackRate: (rate: number) => void;
  toggleRepeatAyah: () => void;
  setRepeatAyah: (val: boolean) => void;
  clearError: () => void;
}

const QuranAudioContext = createContext<QuranAudioContextValue | null>(null);

function buildAudioUrl(reciterId: string, surahNumber: number, ayahNumber: number): string {
  return `/api/quran/audio/${encodeURIComponent(reciterId)}/${surahNumber}/${ayahNumber}`;
}

export function QuranAudioProvider({ children }: { children: ReactNode }) {
  // Single persistent DOM <audio> element stays alive across routes & locked screens
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const prefetchRef = useRef<string>('');

  const [queue, setQueue] = useState<QuranAudioTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [currentTrack, setCurrentTrack] = useState<QuranAudioTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState('');
  const [repeatAyah, setRepeatAyah] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('rattil_playback_rate'));
      if (Number.isFinite(saved) && saved >= 0.5 && saved <= 2) return saved;
    } catch {
      // ignore storage errors
    }
    return 1;
  });

  // Live refs so mediaSession & DOM <audio> event handlers never capture stale closures
  const queueRef = useRef<QuranAudioTrack[]>([]);
  const indexRef = useRef<number>(-1);
  const trackRef = useRef<QuranAudioTrack | null>(null);
  const repeatRef = useRef<boolean>(false);
  const rateRef = useRef<number>(playbackRate);
  const continueInSurahRef = useRef<boolean>(false);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    indexRef.current = currentIndex;
  }, [currentIndex]);
  useEffect(() => {
    trackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    repeatRef.current = repeatAyah;
  }, [repeatAyah]);
  useEffect(() => {
    rateRef.current = playbackRate;
    try {
      localStorage.setItem('rattil_playback_rate', String(playbackRate));
    } catch {
      // ignore storage errors
    }
    if (audioElRef.current) {
      audioElRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.max(0.5, Math.min(2, Number(rate.toFixed(2))));
    setPlaybackRateState(clamped);
  }, []);

  const toggleRepeatAyah = useCallback(() => {
    setRepeatAyah((v) => !v);
  }, []);

  const clearError = useCallback(() => setError(''), []);

  const syncMediaSessionMetadata = useCallback((track: QuranAudioTrack | null) => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!track) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      } catch {
        // ignore unsupported browser behavior
      }
      return;
    }

    const reciter = getReciterById(track.reciterId);
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `${track.surahName} — الآية ${toArabicDigits(track.ayahNumber)}`,
        artist: reciter.name,
        album: 'المحفظ الذكي · القرآن الكريم',
        artwork: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {
      // ignore unsupported MediaMetadata constructor
    }
  }, []);

  const syncPositionState = useCallback(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const el = audioElRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration: el.duration,
        playbackRate: el.playbackRate || 1,
        position: Math.min(el.duration, Math.max(0, el.currentTime || 0)),
      });
    } catch {
      // ignore browsers with strict position state validation
    }
  }, []);

  const prefetchNext = useCallback((q: QuranAudioTrack[], idx: number) => {
    let next: QuranAudioTrack | null = null;
    if (idx + 1 < q.length) {
      next = q[idx + 1];
    } else if (
      continueInSurahRef.current &&
      q[idx] &&
      q[idx].surahTotalAyahs &&
      q[idx].ayahNumber < q[idx].surahTotalAyahs!
    ) {
      next = {
        ...q[idx],
        ayahNumber: q[idx].ayahNumber + 1,
      };
    }
    if (!next) return;
    const url = buildAudioUrl(next.reciterId, next.surahNumber, next.ayahNumber);
    if (prefetchRef.current === url) return;
    prefetchRef.current = url;
    try {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'audio';
      link.href = url;
      document.head.appendChild(link);
      setTimeout(() => {
        if (link.parentNode) link.parentNode.removeChild(link);
      }, 25000);
    } catch {
      // non-fatal prefetch
    }
  }, []);

  const playTrackAt = useCallback(
    (track: QuranAudioTrack, nextIndex: number, activeQueue: QuranAudioTrack[]) => {
      const el = audioElRef.current;
      if (!el) return;

      setError('');
      setIsLoading(true);
      setCurrentTime(0);
      setDuration(0);
      setCurrentTrack(track);
      setCurrentIndex(nextIndex);
      trackRef.current = track;
      indexRef.current = nextIndex;
      queueRef.current = activeQueue;

      syncMediaSessionMetadata(track);

      const url = buildAudioUrl(track.reciterId, track.surahNumber, track.ayahNumber);
      // Reuse the exact same <audio> element so OS background playback session stays alive on locked screen
      if (el.getAttribute('data-current-src') !== url) {
        el.src = url;
        el.setAttribute('data-current-src', url);
      } else {
        el.currentTime = 0;
      }
      el.playbackRate = rateRef.current;

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          // AbortError happens when quickly skipping ayahs — safe to ignore
          if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') return;
          setIsLoading(false);
          setIsPlaying(false);
          setError('تعذر تشغيل تلاوة الآية حالياً.');
        });
      }

      prefetchNext(activeQueue, nextIndex);
    },
    [prefetchNext, syncMediaSessionMetadata]
  );

  const playQueue = useCallback(
    (items: QuranAudioTrack[], startIndex = 0, opts?: PlayQueueOptions) => {
      if (!items.length) return;
      const normalized = opts?.reciterId
        ? items.map((it) => ({ ...it, reciterId: opts.reciterId! }))
        : items;
      const clampedIdx = Math.max(0, Math.min(normalized.length - 1, startIndex));
      continueInSurahRef.current = Boolean(opts?.continueInSurah);
      setQueue(normalized);
      playTrackAt(normalized[clampedIdx], clampedIdx, normalized);
    },
    [playTrackAt]
  );

  const pause = useCallback(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.pause();
    setIsPlaying(false);
    setIsLoading(false);
  }, []);

  const resume = useCallback(() => {
    const el = audioElRef.current;
    const tr = trackRef.current;
    if (!el || !tr) return;
    setError('');
    el.playbackRate = rateRef.current;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setIsPlaying(false);
        setIsLoading(false);
        setError('اضغط تشغيل مرة أخرى لمتابعة التلاوة.');
      });
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    if (!trackRef.current) return;
    if (isPlaying || isLoading) pause();
    else resume();
  }, [isLoading, isPlaying, pause, resume]);

  const stopAndClose = useCallback(() => {
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.removeAttribute('data-current-src');
      try {
        el.load();
      } catch {
        // ignore
      }
    }
    setQueue([]);
    setCurrentIndex(-1);
    setCurrentTrack(null);
    setIsPlaying(false);
    setIsLoading(false);
    setCurrentTime(0);
    setDuration(0);
    setError('');
    queueRef.current = [];
    indexRef.current = -1;
    trackRef.current = null;
    syncMediaSessionMetadata(null);
  }, [syncMediaSessionMetadata]);

  const advanceNext = useCallback(
    (fromEndedEvent = false) => {
      const q = queueRef.current;
      const idx = indexRef.current;
      const tr = trackRef.current;
      if (!tr) return;

      if (fromEndedEvent && repeatRef.current) {
        playTrackAt(tr, idx, q);
        return;
      }

      if (idx + 1 < q.length) {
        playTrackAt(q[idx + 1], idx + 1, q);
        return;
      }

      // Seamless continuation through the rest of the surah (even with screen locked)
      if (
        continueInSurahRef.current &&
        tr.surahTotalAyahs &&
        tr.ayahNumber < tr.surahTotalAyahs
      ) {
        const nextItem: QuranAudioTrack = {
          ...tr,
          ayahNumber: tr.ayahNumber + 1,
        };
        const expanded = [...q, nextItem];
        setQueue(expanded);
        playTrackAt(nextItem, expanded.length - 1, expanded);
        return;
      }

      if (fromEndedEvent) {
        setIsPlaying(false);
        setIsLoading(false);
        setCurrentTime(0);
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          try {
            navigator.mediaSession.playbackState = 'paused';
          } catch {
            // ignore
          }
        }
      }
    },
    [playTrackAt]
  );

  const nextTrack = useCallback(() => advanceNext(false), [advanceNext]);

  const prevTrack = useCallback(() => {
    const q = queueRef.current;
    const idx = indexRef.current;
    const tr = trackRef.current;
    const el = audioElRef.current;
    if (!tr) return;
    if (el && el.currentTime > 3) {
      el.currentTime = 0;
      setCurrentTime(0);
      syncPositionState();
      return;
    }
    if (idx > 0 && q[idx - 1]) {
      playTrackAt(q[idx - 1], idx - 1, q);
      return;
    }
    if (tr.ayahNumber > 1) {
      const prevItem: QuranAudioTrack = {
        ...tr,
        ayahNumber: tr.ayahNumber - 1,
      };
      const prepended = [prevItem, ...q];
      setQueue(prepended);
      playTrackAt(prevItem, 0, prepended);
    }
  }, [playTrackAt, syncPositionState]);

  const seekTo = useCallback(
    (seconds: number) => {
      const el = audioElRef.current;
      if (!el || !Number.isFinite(seconds)) return;
      const target = Math.max(0, Math.min(el.duration || seconds, seconds));
      el.currentTime = target;
      setCurrentTime(target);
      syncPositionState();
    },
    [syncPositionState]
  );

  // Wire persistent DOM <audio> events once
  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;

    const onPlay = () => {
      setIsPlaying(true);
      setIsLoading(false);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'playing';
        } catch {
          // ignore
        }
      }
      syncPositionState();
    };

    const onPause = () => {
      setIsPlaying(false);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = trackRef.current ? 'paused' : 'none';
        } catch {
          // ignore
        }
      }
      syncPositionState();
    };

    const onWaiting = () => setIsLoading(true);
    const onCanPlay = () => {
      el.playbackRate = rateRef.current;
      setIsLoading(false);
      syncPositionState();
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration)) setDuration(el.duration);
      el.playbackRate = rateRef.current;
      syncPositionState();
    };
    const onTimeUpdate = () => {
      setCurrentTime(el.currentTime || 0);
      if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    };
    const onEnded = () => {
      advanceNext(true);
    };
    const onError = () => {
      // Ignore empty src clears when user closes the player
      if (!trackRef.current || !el.getAttribute('data-current-src')) return;
      setIsLoading(false);
      setIsPlaying(false);
      setError('تعذر تحميل تلاوة الآية. تأكد من الاتصال بالإنترنت أو اختر قارئاً آخر.');
    };

    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
    };
  }, [advanceNext, syncPositionState]);

  // Register W3C Media Session action handlers for Lock Screen / Notification Shade / Hardware keys
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // unsupported action in this browser
      }
    };

    safeSet('play', () => resume());
    safeSet('pause', () => pause());
    safeSet('stop', () => stopAndClose());
    safeSet('nexttrack', () => nextTrack());
    safeSet('previoustrack', () => prevTrack());
    safeSet('seekbackward', (details) => {
      const el = audioElRef.current;
      if (!el) return;
      seekTo((el.currentTime || 0) - (details.seekOffset || 5));
    });
    safeSet('seekforward', (details) => {
      const el = audioElRef.current;
      if (!el) return;
      seekTo((el.currentTime || 0) + (details.seekOffset || 5));
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime);
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('stop', null);
      safeSet('nexttrack', null);
      safeSet('previoustrack', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
    };
  }, [nextTrack, pause, prevTrack, resume, seekTo, stopAndClose]);

  const value = useMemo<QuranAudioContextValue>(
    () => ({
      currentTrack,
      queue,
      currentIndex,
      isPlaying,
      isLoading,
      hasActiveSession: currentTrack !== null,
      playbackRate,
      repeatAyah,
      currentTime,
      duration,
      error,
      playQueue,
      togglePlayPause,
      pause,
      resume,
      stopAndClose,
      nextTrack,
      prevTrack,
      seekTo,
      setPlaybackRate,
      toggleRepeatAyah,
      setRepeatAyah,
      clearError,
    }),
    [
      clearError,
      currentIndex,
      currentTime,
      currentTrack,
      duration,
      error,
      isLoading,
      isPlaying,
      nextTrack,
      pause,
      playQueue,
      playbackRate,
      prevTrack,
      queue,
      repeatAyah,
      resume,
      seekTo,
      setPlaybackRate,
      stopAndClose,
      togglePlayPause,
      toggleRepeatAyah,
    ]
  );

  return (
    <QuranAudioContext.Provider value={value}>
      {children}
      {/* Single persistent DOM audio element enables continuous playback across screens & locked phone/PC screens */}
      <audio
        ref={audioElRef}
        preload="auto"
        playsInline
        aria-hidden="true"
        className="hidden"
      />
    </QuranAudioContext.Provider>
  );
}

export function useQuranAudio(): QuranAudioContextValue {
  const ctx = useContext(QuranAudioContext);
  if (!ctx) {
    throw new Error('useQuranAudio must be used within QuranAudioProvider');
  }
  return ctx;
}

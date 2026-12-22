import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  Repeat,
  Volume2,
  X,
} from 'lucide-react';
import { getReciterById } from '../data/reciters';
import { useQuranAudio } from '../contexts/QuranAudioContext';
import { toArabicDigits } from '../lib/tajweed';

interface GlobalAudioPlayerBarProps {
  /** Navigate back to the Mushaf screen when tapping the currently playing ayah title */
  onReturnToMushaf?: () => void;
}

export function GlobalAudioPlayerBar({ onReturnToMushaf }: GlobalAudioPlayerBarProps) {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    hasActiveSession,
    playbackRate,
    repeatAyah,
    currentTime,
    duration,
    error,
    togglePlayPause,
    stopAndClose,
    nextTrack,
    prevTrack,
    toggleRepeatAyah,
    setPlaybackRate,
  } = useQuranAudio();

  if (!hasActiveSession || !currentTrack) return null;

  const SPEED_STEPS = [0.75, 0.85, 1, 1.15, 1.25, 1.5];
  const handleCycleSpeed = () => {
    const idx = SPEED_STEPS.findIndex((s) => Math.abs(s - playbackRate) < 0.03);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    setPlaybackRate(next);
  };

  const reciter = getReciterById(currentTrack.reciterId);
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, Math.round((currentTime / duration) * 100))) : 0;

  return (
    <div
      dir="rtl"
      data-floating-bar="true"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      role="region"
      aria-label="مشغّل التلاوة الصوتي"
      className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-[65] w-[min(96vw,560px)] rounded-2xl bg-[var(--bg-surface)]/97 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl overflow-hidden animate-fade-in"
    >
      {/* Subtle top playback progress bar */}
      <div className="h-[3px] w-full bg-[var(--bg-subtle)] overflow-hidden">
        <div
          className="h-full bg-[#1C5A3C] dark:bg-[#7FD1A6] transition-[width] duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="px-2.5 sm:px-3.5 py-2 flex items-center gap-2">
        {/* Main Play / Pause button */}
        <button
          type="button"
          onClick={togglePlayPause}
          aria-label={isPlaying || isLoading ? 'إيقاف التلاوة مؤقتاً' : 'تشغيل التلاوة'}
          title={isPlaying || isLoading ? 'إيقاف مؤقت' : 'تشغيل'}
          className="w-10 h-10 rounded-xl bg-[#1C5A3C] text-white hover:bg-[#15452E] active:scale-95 transition-[background-color,transform] flex items-center justify-center shrink-0 shadow-sm touch-manipulation"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4" />
          )}
        </button>

        {/* Track info (tap to return to Mushaf) */}
        <button
          type="button"
          onClick={() => onReturnToMushaf?.()}
          className="flex-1 min-w-0 text-right focus:outline-none touch-manipulation"
          title="العودة إلى المصحف"
        >
          <p className="text-xs font-bold text-[var(--ink-primary)] truncate flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0" />
            <span className="truncate">
              {currentTrack.surahName} · آية {toArabicDigits(currentTrack.ayahNumber)}
            </span>
          </p>
          <p className="text-[11px] text-[var(--ink-muted)] truncate">
            {error || `${reciter.shortName}${repeatAyah ? ' · تكرار' : ''}`}
          </p>
        </button>

        {/* Secondary controls: Speed / Prev / Next / Repeat / Close */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCycleSpeed}
            aria-label={`سرعة التلاوة ${playbackRate}×`}
            title="تغيير سرعة التلاوة (بطيء / طبيعي / سريع)"
            className={`min-w-[36px] h-8 px-1.5 rounded-lg text-[10px] font-bold font-mono-num flex items-center justify-center transition-colors touch-manipulation ${
              playbackRate !== 1
                ? 'bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {playbackRate}×
          </button>

          <button
            type="button"
            onClick={prevTrack}
            aria-label="الآية السابقة"
            title="الآية السابقة"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] flex items-center justify-center touch-manipulation"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={nextTrack}
            aria-label="الآية التالية"
            title="الآية التالية"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] flex items-center justify-center touch-manipulation"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleRepeatAyah}
            aria-label="تكرار الآية"
            title="تكرار الآية"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors touch-manipulation ${
              repeatAyah
                ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={stopAndClose}
            aria-label="إيقاف وإغلاق المشغل"
            title="إغلاق التلاوة"
            className="w-8 h-8 rounded-lg bg-[var(--status-err-bg)]/80 text-[var(--status-err)] hover:opacity-90 flex items-center justify-center touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

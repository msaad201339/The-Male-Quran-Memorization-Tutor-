import { Award, CheckCircle2, Gauge, Sparkles } from 'lucide-react';
import {
  getTasmiLevelMeta,
  TASMI_LEVELS,
  TASMI_PACES,
} from '../lib/tasmiSettings';
import type { TasmiLevel, TasmiPace } from '../types/quran';

interface TasmiLevelSelectorProps {
  level: TasmiLevel;
  onChangeLevel: (next: TasmiLevel) => void;
  pace?: TasmiPace;
  onChangePace?: (next: TasmiPace) => void;
  detectedPace?: 'slow' | 'normal' | 'fast';
  compact?: boolean;
  showDescriptions?: boolean;
}

const DETECTED_PACE_LABELS: Record<'slow' | 'normal' | 'fast', string> = {
  slow: 'هادئ / بطيء',
  normal: 'متوازن',
  fast: 'سريع',
};

export function TasmiLevelSelector({
  level,
  onChangeLevel,
  pace,
  onChangePace,
  detectedPace,
  compact = false,
  showDescriptions = false,
}: TasmiLevelSelectorProps) {
  const activeLevelMeta = getTasmiLevelMeta(level);

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-3'}>
      {/* 3-Level Accuracy / Error Counting Selector */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-[var(--ink-muted)] inline-flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6]" />
            <span>مستوى التسميع وحساب الأخطاء</span>
          </span>
        </div>

        <div
          className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-hairline)]"
          role="radiogroup"
          aria-label="مستوى التسميع وحساب الأخطاء"
        >
          {TASMI_LEVELS.map((item) => {
            const active = item.id === level;
            const Icon =
              item.id === 'beginner'
                ? CheckCircle2
                : item.id === 'pro'
                ? Award
                : Sparkles;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeLevel(item.id)}
                title={item.fullDesc}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 transition-colors touch-manipulation ${
                  compact ? 'min-h-[34px] py-1' : 'min-h-[44px] py-1.5'
                } ${
                  active
                    ? 'bg-[#1C5A3C] text-white shadow-sm'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/70'
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold leading-none">
                  {!compact && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{item.label}</span>
                </span>
                {!compact && (
                  <span
                    className={`text-[10px] leading-tight text-center ${
                      active ? 'text-white/90' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {item.shortDesc}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {showDescriptions && (
          <p className="text-[11px] text-[var(--ink-muted)] leading-relaxed px-0.5">
            {activeLevelMeta.fullDesc}
          </p>
        )}
      </div>

      {/* Adaptive Reading Speed / Pace Selector */}
      {pace && onChangePace && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--ink-muted)] inline-flex items-center gap-1">
              <Gauge className="w-3.5 h-3.5 text-[#B88E3B]" />
              <span>مراعاة سرعة القراءة</span>
            </span>
            {pace === 'auto' && detectedPace && (
              <span className="text-[10px] font-semibold text-[#1C5A3C] dark:text-[#7FD1A6]">
                سرعتك الحالية: {DETECTED_PACE_LABELS[detectedPace]}
              </span>
            )}
          </div>

          <div
            className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-hairline)]"
            role="radiogroup"
            aria-label="سرعة التسميع"
          >
            {TASMI_PACES.map((p) => {
              const active = p.id === pace;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangePace(p.id)}
                  title={p.shortDesc}
                  className={`min-h-[30px] px-1 rounded-lg text-[10px] sm:text-[11px] font-bold transition-colors touch-manipulation truncate ${
                    active
                      ? 'bg-[#B88E3B] text-white shadow-sm'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/70'
                  }`}
                >
                  {p.id === 'slow' && compact ? 'بطيء' : p.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

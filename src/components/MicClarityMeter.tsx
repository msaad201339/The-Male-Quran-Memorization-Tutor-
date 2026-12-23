import { useEffect, useRef, useState } from 'react';

export interface MicClarityState {
  /** 0..100 normalized microphone clarity score */
  clarityPct: number;
  /** 0..1 instantaneous audio energy level */
  level: number;
  label: string;
  tone: 'excellent' | 'good' | 'low' | 'silent';
}

const SILENT_STATE: MicClarityState = {
  clarityPct: 0,
  level: 0,
  label: 'صامت',
  tone: 'silent',
};

/**
 * Measures real-time microphone clarity using Web Audio API AnalyserNode
 * (RMS volume + peak-to-noise ratio estimate) with safe cleanup.
 */
export function useMicClarity(active: boolean): MicClarityState {
  const [state, setState] = useState<MicClarityState>(SILENT_STATE);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const smoothedRef = useRef(0);

  useEffect(() => {
    if (!active) {
      smoothedRef.current = 0;
      setState(SILENT_STATE);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setState({ clarityPct: 0, level: 0, label: 'غير متاح', tone: 'silent' });
      return;
    }

    let cancelled = false;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        const ctx = new AudioCtx();
        ctxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);

        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastUiTick = 0;

        const tick = (now: number) => {
          if (cancelled) return;
          analyser.getByteFrequencyData(data);

          // Focus slightly on human vocal band (roughly bins 2..65)
          let sum = 0;
          let peak = 0;
          const endBin = Math.min(data.length, 68);
          for (let i = 2; i < endBin; i++) {
            const v = data[i];
            sum += v * v;
            if (v > peak) peak = v;
          }
          const rms = Math.sqrt(sum / Math.max(1, endBin - 2)) / 255;
          const peakNorm = peak / 255;
          const combined = Math.min(1, rms * 1.9 + peakNorm * 0.25);

          smoothedRef.current = smoothedRef.current * 0.72 + combined * 0.28;

          if (now - lastUiTick > 90) {
            lastUiTick = now;
            const lv = smoothedRef.current;
            const pct = Math.min(100, Math.round(lv * 115));

            let tone: MicClarityState['tone'] = 'silent';
            let label = 'صامت';
            if (pct >= 52) {
              tone = 'excellent';
              label = 'نقاوة ممتازة';
            } else if (pct >= 24) {
              tone = 'good';
              label = 'نقاوة جيدة';
            } else if (pct >= 8) {
              tone = 'low';
              label = 'صوت منخفض';
            }
            setState({ clarityPct: pct, level: lv, label, tone });
          }

          rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setState({ clarityPct: 0, level: 0, label: 'تحقق من المايك', tone: 'low' });
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => undefined);
        ctxRef.current = null;
      }
    };
  }, [active]);

  return state;
}

interface MicClarityMeterProps {
  active: boolean;
  compact?: boolean;
  className?: string;
}

export function MicClarityMeter({
  active,
  compact = false,
  className = '',
}: MicClarityMeterProps) {
  const clarity = useMicClarity(active);

  const bars = compact ? 5 : 9;
  const toneColor =
    clarity.tone === 'excellent'
      ? 'bg-[#1C5A3C] dark:bg-[#57C792]'
      : clarity.tone === 'good'
      ? 'bg-[#B88E3B] dark:bg-[#E8C57B]'
      : clarity.tone === 'low'
      ? 'bg-[#D97706] dark:bg-[#FBBF24]'
      : 'bg-[var(--border-strong)]';

  const textTone =
    clarity.tone === 'excellent'
      ? 'text-[#1C5A3C] dark:text-[#7FD1A6]'
      : clarity.tone === 'good'
      ? 'text-[#9C762F] dark:text-[#E8C57B]'
      : clarity.tone === 'low'
      ? 'text-[#B45309] dark:text-[#FCD34D]'
      : 'text-[var(--ink-muted)]';

  return (
    <div
      dir="rtl"
      className={`inline-flex items-center gap-1.5 ${className}`}
      aria-live="polite"
      aria-label={active ? `مؤشر نقاوة الصوت: ${clarity.label}` : 'الميكروفون متوقف'}
    >
      <div className={`flex items-end gap-[2px] ${compact ? 'h-4' : 'h-7'}`} aria-hidden="true">
        {Array.from({ length: bars }).map((_, idx) => {
          const threshold = ((idx + 1) / bars) * 90;
          const lit = active && clarity.clarityPct >= threshold;
          const hPct = 28 + Math.round(((idx + 1) / bars) * 72);
          return (
            <span
              key={idx}
              className={`${compact ? 'w-[3px]' : 'w-[4px]'} rounded-full transition-all duration-100 ${
                lit ? toneColor : 'bg-[var(--border-strong)]/60'
              }`}
              style={{ height: `${hPct}%` }}
            />
          );
        })}
      </div>
      <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold whitespace-nowrap ${active ? textTone : 'text-[var(--ink-muted)]'}`}>
        {active ? `${clarity.label} (${clarity.clarityPct}%)` : 'جاهز للالتقاط'}
      </span>
    </div>
  );
}

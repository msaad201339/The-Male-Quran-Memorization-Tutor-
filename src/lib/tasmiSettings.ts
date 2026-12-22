import { useCallback, useEffect, useState } from 'react';
import type { TasmiLevel, TasmiPace } from '../types/quran';

export const TASMI_LEVEL_KEY = 'rattil_tasmi_level_v1';
export const TASMI_PACE_KEY = 'rattil_tasmi_pace_v1';
const SYNC_EVENT = 'rattil:tasmi-settings-changed';

export interface TasmiLevelMeta {
  id: TasmiLevel;
  label: string;
  shortDesc: string;
  fullDesc: string;
}

export const TASMI_LEVELS: TasmiLevelMeta[] = [
  {
    id: 'beginner',
    label: 'مبتدئ',
    shortDesc: 'مجرد نطق الكلمة إنجاز',
    fullDesc: 'يُحسب مجرد نطق الكلمة إنجازاً وتُقبل الكلمة صحيحة مع تجاوز أخطاء التشكيل والتجويد البسيطة.',
  },
  {
    id: 'intermediate',
    label: 'متوسط',
    shortDesc: 'ضبط الكلمة والتشكيل',
    fullDesc: 'يتحقق من صحة الكلمة مع التأكيد على نطق الحركات والتشكيل (الفتحة والضمة والكسرة والشدة والسكون والتنوين).',
  },
  {
    id: 'pro',
    label: 'احترافي',
    shortDesc: 'النطق السليم والتجويد',
    fullDesc: 'تدقيق كامل للنطق الصحيح والتشكيل وأحكام التجويد (المدود، الغنة، القلقلة، الإدغام، الإخفاء، والمخارج).',
  },
];

export interface TasmiPaceMeta {
  id: TasmiPace;
  label: string;
  shortDesc: string;
  /** Recommended Sheikh audio playback rate for comfortable listening/following */
  recommendedAudioRate: number;
  /** STT auto-restart grace window (ms) */
  restartDelayMs: number;
  /** Lookahead window adjustment (words) */
  lookaheadBonus: number;
  /** Whether to wait gently instead of immediately flagging hesitated tokens */
  patientErrorCheck: boolean;
}

export const TASMI_PACES: TasmiPaceMeta[] = [
  {
    id: 'auto',
    label: 'تلقائي',
    shortDesc: 'يتكيّف مع سرعتك',
    recommendedAudioRate: 1,
    restartDelayMs: 180,
    lookaheadBonus: 0,
    patientErrorCheck: true,
  },
  {
    id: 'slow',
    label: 'هادئ / بطيء',
    shortDesc: 'راحة وتريّث بلا استعجال',
    recommendedAudioRate: 0.85,
    restartDelayMs: 280,
    lookaheadBonus: -1,
    patientErrorCheck: true,
  },
  {
    id: 'normal',
    label: 'متوازن',
    shortDesc: 'سرعة التلاوة المعتادة',
    recommendedAudioRate: 1,
    restartDelayMs: 160,
    lookaheadBonus: 0,
    patientErrorCheck: false,
  },
  {
    id: 'fast',
    label: 'سريع',
    shortDesc: 'مرونة للمراجعة السريعة',
    recommendedAudioRate: 1.25,
    restartDelayMs: 90,
    lookaheadBonus: 2,
    patientErrorCheck: false,
  },
];

export function getTasmiLevelMeta(level: TasmiLevel): TasmiLevelMeta {
  return TASMI_LEVELS.find((l) => l.id === level) || TASMI_LEVELS[1];
}

export function getTasmiPaceMeta(pace: TasmiPace): TasmiPaceMeta {
  return TASMI_PACES.find((p) => p.id === pace) || TASMI_PACES[0];
}

export function loadTasmiLevel(): TasmiLevel {
  try {
    const raw = localStorage.getItem(TASMI_LEVEL_KEY);
    if (raw === 'beginner' || raw === 'intermediate' || raw === 'pro') return raw;
  } catch {
    // ignore storage errors
  }
  return 'intermediate';
}

export function loadTasmiPace(): TasmiPace {
  try {
    const raw = localStorage.getItem(TASMI_PACE_KEY);
    if (raw === 'auto' || raw === 'slow' || raw === 'normal' || raw === 'fast') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveTasmiLevel(level: TasmiLevel): void {
  try {
    localStorage.setItem(TASMI_LEVEL_KEY, level);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  }
}

export function saveTasmiPace(pace: TasmiPace): void {
  try {
    localStorage.setItem(TASMI_PACE_KEY, pace);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  }
}

/**
 * Shared React hook keeping Tasmi error-checking level and adaptive reading pace
 * synchronized live across the main dropdown menu, live blank-page bar, and full Tasmi studio.
 */
export function useTasmiSettings() {
  const [tasmiLevel, setLevelState] = useState<TasmiLevel>(() => loadTasmiLevel());
  const [tasmiPace, setPaceState] = useState<TasmiPace>(() => loadTasmiPace());

  useEffect(() => {
    const handleSync = () => {
      setLevelState(loadTasmiLevel());
      setPaceState(loadTasmiPace());
    };
    window.addEventListener(SYNC_EVENT, handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener(SYNC_EVENT, handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const setTasmiLevel = useCallback((next: TasmiLevel) => {
    setLevelState(next);
    saveTasmiLevel(next);
  }, []);

  const setTasmiPace = useCallback((next: TasmiPace) => {
    setPaceState(next);
    saveTasmiPace(next);
  }, []);

  return { tasmiLevel, setTasmiLevel, tasmiPace, setTasmiPace };
}

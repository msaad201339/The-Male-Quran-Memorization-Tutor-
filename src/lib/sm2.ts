import type { SurahProgress } from '../types/quran';

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateISO: string, days: number): string {
  const base = new Date(`${dateISO}T00:00:00`);
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * SuperMemo-2 (SM-2) spaced repetition update tailored for Quran memorization.
 * quality: 0 (forgot completely) to 5 (perfect fluent recall with Tajweed).
 */
export function computeSM2Update(
  existing: SurahProgress | undefined,
  surahNumber: number,
  surahName: string,
  totalAyahs: number,
  memorizedAyahs: number,
  quality: number,
  accuracy: number
): SurahProgress {
  const today = getTodayISO();
  const q = Math.max(0, Math.min(5, Math.round(quality)));

  let easeFactor = existing?.easeFactor ?? 2.5;
  let intervalDays = existing?.intervalDays ?? 0;
  let repetitions = existing?.repetitions ?? 0;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 3;
    } else if (repetitions === 2) {
      intervalDays = 7;
    } else {
      intervalDays = Math.round(intervalDays * easeFactor);
    }
    repetitions += 1;
  }

  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  easeFactor = Math.max(1.3, Number(easeFactor.toFixed(2)));
  intervalDays = Math.min(180, Math.max(1, intervalDays));

  const nextMem = Math.min(totalAyahs, Math.max(existing?.memorizedAyahs ?? 0, memorizedAyahs));
  let status: SurahProgress['status'] = 'learning';
  if (nextMem >= totalAyahs && repetitions >= 2 && accuracy >= 88) {
    status = 'mastered';
  } else if (nextMem >= totalAyahs && q >= 3) {
    status = 'review';
  } else if (nextMem > 0) {
    status = 'learning';
  } else {
    status = 'new';
  }

  return {
    surahNumber,
    surahName,
    memorizedAyahs: nextMem,
    totalAyahs,
    status,
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewDate: addDaysISO(today, intervalDays),
    lastAccuracy: Math.max(0, Math.min(100, Math.round(accuracy))),
    bestAccuracy: Math.max(existing?.bestAccuracy ?? 0, Math.round(accuracy)),
    updatedAt: new Date().toISOString(),
  };
}

export function accuracyToSM2Quality(accuracy: number): number {
  if (accuracy >= 96) return 5;
  if (accuracy >= 88) return 4;
  if (accuracy >= 75) return 3;
  if (accuracy >= 55) return 2;
  if (accuracy >= 30) return 1;
  return 0;
}

export function isDueForReview(progress: SurahProgress): boolean {
  const today = getTodayISO();
  return progress.memorizedAyahs > 0 && progress.nextReviewDate <= today;
}

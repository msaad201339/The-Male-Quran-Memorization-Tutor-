import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SurahSummary } from '../types/quran';
import { normalizeArabic } from '../lib/arabic';

interface SurahPickerModalProps {
  open: boolean;
  onClose: () => void;
  surahs: SurahSummary[];
  currentSurahNumber: number;
  onSelect: (surahNumber: number) => void;
}

export function SurahPickerModal({
  open,
  onClose,
  surahs,
  currentSurahNumber,
  onSelect,
}: SurahPickerModalProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const qRaw = query.trim().toLowerCase();
    const qNorm = normalizeArabic(query);
    if (!qRaw) return surahs;
    return surahs.filter(
      (s) =>
        normalizeArabic(s.name).includes(qNorm) ||
        s.name.includes(qRaw) ||
        s.englishName.toLowerCase().includes(qRaw) ||
        String(s.number) === qRaw
    );
  }, [surahs, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="اختيار السورة"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-xl rounded-t-3xl md:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 md:p-6 space-y-4 max-h-[82vh] flex flex-col animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">اختر سورة</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم السورة أو رقمها..."
            className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent-emerald)]"
          />
        </div>

        <div className="overflow-y-auto flex-1 divide-y divide-[var(--border-hairline)]">
          {filtered.map((s) => (
            <button
              key={s.number}
              type="button"
              onClick={() => {
                onSelect(s.number);
                onClose();
              }}
              className={`w-full py-3 px-2 flex items-center justify-between text-right transition-colors rounded-xl hover:bg-[var(--bg-subtle)] ${
                s.number === currentSurahNumber ? 'bg-[var(--bg-accent-soft)]' : ''
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center font-mono-num text-xs font-semibold text-[var(--accent-emerald)]">
                  {s.number}
                </span>
                <div>
                  <p className="text-sm font-bold text-[var(--ink-primary)]">{s.name}</p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {s.revelationType} · <span className="font-mono-num">{s.numberOfAyahs}</span> آيات
                  </p>
                </div>
              </div>
              <span className="text-xs text-[var(--ink-muted)]">جزء {s.juz}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

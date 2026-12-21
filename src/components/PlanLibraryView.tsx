import { useMemo, useState } from 'react';
import { BookOpen, Mic, Search, Trash2, ArrowLeft } from 'lucide-react';
import type {
  BookmarkRecord,
  LearnerAudience,
  RecitationRecord,
  SurahProgress,
  SurahSummary,
} from '../types/quran';
import { isDueForReview } from '../lib/sm2';
import { normalizeArabic } from '../lib/arabic';

interface PlanLibraryViewProps {
  audience: LearnerAudience;
  allSurahs: SurahSummary[];
  loadingIndex: boolean;
  progressMap: Record<number, SurahProgress>;
  bookmarks: BookmarkRecord[];
  recitations: RecitationRecord[];
  streakDays: number;
  dailyGoalAyahs: number;
  onOpenSurah: (surahNumber: number) => void;
  onOpenTasmi: (surahNumber: number) => void;
  onDeleteBookmark: (id: string) => void;
}

const LANTERN_IMG = '/src/assets/images/achievement_lantern_1797715030900.jpg';

export function PlanLibraryView({
  audience,
  allSurahs,
  loadingIndex,
  progressMap,
  bookmarks,
  recitations,
  streakDays,
  dailyGoalAyahs,
  onOpenSurah,
  onOpenTasmi,
  onDeleteBookmark,
}: PlanLibraryViewProps) {
  const [search, setSearch] = useState('');
  const [revelationFilter, setRevelationFilter] = useState<'all' | 'مكية' | 'مدنية'>('all');
  const [activeTab, setActiveTab] = useState<'index' | 'review' | 'bookmarks'>('index');

  const progressList = Object.values(progressMap);
  const dueReviews = useMemo(
    () => progressList.filter(isDueForReview).sort((a, b) => (a.nextReviewDate < b.nextReviewDate ? -1 : 1)),
    [progressList]
  );
  const totalMemorizedAyahs = progressList.reduce((s, p) => s + p.memorizedAyahs, 0);
  const masteredSurahs = progressList.filter((p) => p.status === 'mastered').length;
  const averageAccuracy =
    recitations.length > 0
      ? Math.round(recitations.reduce((s, r) => s + r.accuracy, 0) / recitations.length)
      : 0;

  const filteredSurahs = useMemo(() => {
    const qRaw = search.trim().toLowerCase();
    const qNorm = normalizeArabic(search);
    return allSurahs.filter((s) => {
      if (revelationFilter !== 'all' && s.revelationType !== revelationFilter) return false;
      if (!qRaw) return true;
      return (
        normalizeArabic(s.name).includes(qNorm) ||
        s.name.includes(qRaw) ||
        s.englishName.toLowerCase().includes(qRaw) ||
        String(s.number) === qRaw
      );
    });
  }, [allSurahs, search, revelationFilter]);

  const isKids = audience === 'kids';

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-10 space-y-8 animate-fade-in">
      {/* Banner Split with Achievement Lantern */}
      <section className="surface-card rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-8 p-6 md:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[var(--accent-brass)]">
              {isKids ? 'حديقة إنجازاتك المباركة' : 'لوحة المتابعة وخطة التكرار المتباعد'}
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-[var(--ink-primary)]">
              {isKids ? 'كل آية تحفظها تضيء لك فانوساً من النور' : 'ورْدك اليومي وفهرس المصحف الكامل'}
            </h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              هدفك اليومي <span className="font-mono-num font-semibold">{dailyGoalAyahs}</span> آيات · لديك{' '}
              <span className="font-mono-num font-semibold text-[var(--accent-emerald)]">{dueReviews.length}</span>{' '}
              مراجعة مستحقة اليوم.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[var(--border-hairline)]">
            <div>
              <p className="text-xs text-[var(--ink-muted)]">آيات محفوظة</p>
              <p className="text-xl font-bold font-mono-num text-[var(--ink-primary)]">
                {totalMemorizedAyahs}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--ink-muted)]">سور متقنة</p>
              <p className="text-xl font-bold font-mono-num text-[var(--ink-primary)]">
                {masteredSurahs}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--ink-muted)]">سلسلة الأيام</p>
              <p className="text-xl font-bold font-mono-num text-[var(--accent-emerald)]">
                {streakDays}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--ink-muted)]">متوسط الدقة</p>
              <p className="text-xl font-bold font-mono-num text-[var(--ink-primary)]">
                {recitations.length > 0 ? `${averageAccuracy}%` : '—'}
              </p>
            </div>
          </div>
        </div>

        <div className="md:col-span-4 relative min-h-[200px] bg-[#112220]">
          <img
            src={LANTERN_IMG}
            alt="فانوس نحاسي مضيء يرمز إلى نور الحفظ والمثابرة"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
          <div className="absolute bottom-4 right-5 left-5 text-white">
            <p className="text-xs opacity-80">الوسام الحالي</p>
            <p className="text-sm font-semibold">
              {masteredSurahs >= 5
                ? 'مثابر متقن'
                : totalMemorizedAyahs >= 10
                ? 'بداية مباركة راسخة'
                : 'طالب نور في أول الخطوات'}
            </p>
          </div>
        </div>
      </section>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-3">
        <div role="tablist" className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'index'}
            onClick={() => setActiveTab('index')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'index'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            سور المصحف ({allSurahs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'review'}
            onClick={() => setActiveTab('review')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'review'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            مراجعات SM-2 ({dueReviews.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bookmarks'}
            onClick={() => setActiveTab('bookmarks')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              activeTab === 'bookmarks'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            علاماتي وتأملاتي ({bookmarks.length})
          </button>
        </div>
      </div>

      {/* Tab 1: Full 114 Surah Index */}
      {activeTab === 'index' && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث باسم السورة أو رقمها (مثال: الفاتحة، الملك، 36)..."
                className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--accent-emerald)]"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
              {(['all', 'مكية', 'مدنية'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setRevelationFilter(f)}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    revelationFilter === f
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  {f === 'all' ? 'الكل' : f}
                </button>
              ))}
            </div>
          </div>

          {loadingIndex && allSurahs.length <= 10 && (
            <p className="text-xs text-[var(--ink-muted)]">
              جارٍ تحميل الفهرس الكامل للسور الـ 114...
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredSurahs.map((s) => {
              const p = progressMap[s.number];
              const pct = p ? Math.round((p.memorizedAyahs / Math.max(1, s.numberOfAyahs)) * 100) : 0;

              return (
                <div
                  key={s.number}
                  className="surface-card rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-[var(--accent-emerald)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenSurah(s.number)}
                    className="flex items-center gap-3 text-right flex-1 min-w-0"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center font-mono-num text-xs font-semibold text-[var(--accent-emerald)] shrink-0">
                      {s.number}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--ink-primary)] truncate">{s.name}</p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {s.revelationType} · <span className="font-mono-num">{s.numberOfAyahs}</span> آيات
                        {pct > 0 ? ` · ${pct}%` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenSurah(s.number)}
                      aria-label={`تحفيظ ${s.name}`}
                      className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)]"
                    >
                      <BookOpen className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenTasmi(s.number)}
                      aria-label={`تسميع ${s.name}`}
                      className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[var(--bg-accent-soft)] flex items-center justify-center text-[var(--accent-emerald)]"
                    >
                      <Mic className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tab 2: SM-2 Due Review Queue */}
      {activeTab === 'review' && (
        <section className="space-y-4">
          {progressList.length === 0 ? (
            <div className="surface-card rounded-2xl p-10 text-center space-y-3">
              <p className="text-base font-semibold text-[var(--ink-primary)]">
                جدول المراجعة الذكي بانتظار أول سورة
              </p>
              <p className="text-sm text-[var(--ink-secondary)]">
                عندما تحفظ سورة أو تجري تسميعاً، سيحسب النظام تلقائياً أنسب موعد لمراجعتها قبل أن تُنسى.
              </p>
              <button
                type="button"
                onClick={() => onOpenSurah(1)}
                className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[var(--accent-emerald)] text-white text-sm font-medium mt-2"
              >
                <span>ابدأ بسورة الفاتحة</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {progressList
                .slice()
                .sort((a, b) => (a.nextReviewDate < b.nextReviewDate ? -1 : 1))
                .map((p) => {
                  const due = isDueForReview(p);
                  return (
                    <div
                      key={p.surahNumber}
                      className="surface-card rounded-2xl p-5 flex items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="text-base font-bold text-[var(--ink-primary)]">{p.surahName}</p>
                        <p className="text-xs text-[var(--ink-muted)]">
                          {due ? 'مستحقة للمراجعة الآن' : `الموعد القادم: ${p.nextReviewDate}`} · أعلى دقة:{' '}
                          <span className="font-mono-num">{p.bestAccuracy}%</span>
                        </p>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          الفاصل الحالي: <span className="font-mono-num">{p.intervalDays}</span> يوم ·{' '}
                          <span className="font-mono-num">{p.memorizedAyahs}/{p.totalAyahs}</span> آية
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenTasmi(p.surahNumber)}
                        className="min-h-[42px] px-4 rounded-xl bg-[var(--accent-emerald)] text-white text-xs font-medium whitespace-nowrap hover:bg-[var(--accent-emerald-hover)]"
                      >
                        مراجعة وتسميع
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Bookmarks & Reflections */}
      {activeTab === 'bookmarks' && (
        <section className="space-y-4">
          {bookmarks.length === 0 ? (
            <div className="surface-card rounded-2xl p-10 text-center space-y-2">
              <p className="text-base font-semibold text-[var(--ink-primary)]">
                لا توجد علامات مرجعية محفوظة بعد
              </p>
              <p className="text-sm text-[var(--ink-secondary)]">
                أثناء الحفظ والتدبر يمكنك حفظ أي آية مع ملاحظتك الشخصية للعودة إليها لاحقاً.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bookmarks.map((bm) => (
                <article key={bm.id} className="surface-card rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                    <span className="font-semibold text-[var(--accent-emerald)]">
                      {bm.surahName} · الآية {bm.ayahNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteBookmark(bm.id)}
                      aria-label="حذف العلامة"
                      className="p-2 rounded-lg hover:bg-[var(--status-err-bg)] text-[var(--ink-muted)] hover:text-[var(--status-err)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="font-quran text-2xl text-[var(--ink-primary)] leading-loose">
                    {bm.ayahText}
                  </p>
                  {bm.personalNote && (
                    <p className="text-xs text-[var(--ink-secondary)] pt-2 border-t border-[var(--border-hairline)]">
                      {bm.personalNote}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

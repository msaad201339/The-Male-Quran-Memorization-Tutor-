import { X, LogOut, Moon, Sun, Cloud, CheckCircle2 } from 'lucide-react';
import type { LearnerAudience, UserPreferences } from '../types/quran';
import { RECITERS } from '../data/reciters';

interface AuthSheetProps {
  open: boolean;
  onClose: () => void;
  user: { uid: string; displayName: string | null; email: string | null } | null;
  authLoading: boolean;
  authError: string;
  onSignIn: () => void;
  onSignOut: () => void;
  prefs: UserPreferences;
  onUpdatePrefs: (next: Partial<UserPreferences>) => void;
  reciterId: string;
  onChangeReciter: (id: string) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  hasLocalDataToSync: boolean;
  onSyncLocalToCloud: () => void;
  syncingCloud: boolean;
}

export function AuthSheet({
  open,
  onClose,
  user,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  prefs,
  onUpdatePrefs,
  reciterId,
  onChangeReciter,
  darkMode,
  onToggleDarkMode,
  hasLocalDataToSync,
  onSyncLocalToCloud,
  syncingCloud,
}: AuthSheetProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full md:max-w-lg rounded-t-3xl md:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 md:p-8 space-y-6 max-h-[90vh] overflow-y-auto animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden w-10 h-1.5 bg-[var(--border-strong)] rounded-full mx-auto -mt-2 mb-2" />

        <div className="flex items-center justify-between">
          <h2 id="account-sheet-title" className="text-xl font-bold text-[var(--ink-primary)]">
            الحساب وإعدادات التعلّم
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cloud Sync / Google Auth */}
        <section className="space-y-3 border-b border-[var(--border-hairline)] pb-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
            <Cloud className="w-4 h-4 text-[var(--accent-emerald)]" />
            <span>المزامنة بين الجوال والكمبيوتر</span>
          </div>

          {user ? (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-[var(--bg-accent-soft)] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                    {user.displayName || prefs.displayName}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)] flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-ok)] shrink-0" />
                    <span className="truncate">الحساب متصل ومحفوظ سحابياً</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>خروج</span>
                </button>
              </div>

              {hasLocalDataToSync && (
                <button
                  type="button"
                  onClick={onSyncLocalToCloud}
                  disabled={syncingCloud}
                  className="w-full min-h-[44px] rounded-xl bg-[var(--accent-emerald)] text-white text-sm font-medium hover:bg-[var(--accent-emerald-hover)] disabled:opacity-60 transition-colors"
                >
                  {syncingCloud ? 'جارٍ رفع التقدم...' : 'دمج التقدم المحلي مع حسابك السحابي'}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                تقدمك محفوظ الآن على هذا الجهاز. سجّل دخولك بحساب Google لمزامنة خطة الحفظ وسجل التسميع بين الجوال والكمبيوتر تلقائياً.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="w-full min-h-[46px] rounded-xl bg-[var(--accent-emerald)] text-white text-sm font-medium hover:bg-[var(--accent-emerald-hover)] disabled:opacity-60 transition-colors"
              >
                {authLoading ? 'جارٍ فتح نافذة الدخول...' : 'المتابعة بحساب Google'}
              </button>
              {authError && (
                <p className="text-xs text-[var(--status-err)]">{authError}</p>
              )}
            </div>
          )}
        </section>

        {/* Preferences */}
        <section className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="learner-name" className="text-sm font-medium text-[var(--ink-primary)]">
              اسم المتعلم
            </label>
            <input
              id="learner-name"
              type="text"
              maxLength={80}
              value={prefs.displayName}
              onChange={(e) => onUpdatePrefs({ displayName: e.target.value })}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
              placeholder="مثال: أحمد / سارة"
            />
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium text-[var(--ink-primary)] block">
              أسلوب الشرح والتحفيظ
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--bg-subtle)]">
              {(
                [
                  { id: 'adults', label: 'الكبار والتدبر' },
                  { id: 'kids', label: 'الأطفال والقصص' },
                ] as { id: LearnerAudience; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ audience: opt.id })}
                  className={`min-h-[40px] rounded-lg text-sm font-medium transition-all ${
                    prefs.audience === opt.id
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="daily-goal" className="text-sm font-medium text-[var(--ink-primary)]">
                الورد اليومي المستهدف
              </label>
              <span className="text-sm font-mono-num font-semibold text-[var(--accent-emerald)]">
                {prefs.dailyGoalAyahs} آيات / يوم
              </span>
            </div>
            <input
              id="daily-goal"
              type="range"
              min={1}
              max={20}
              value={prefs.dailyGoalAyahs}
              onChange={(e) => onUpdatePrefs({ dailyGoalAyahs: Number(e.target.value) })}
              className="w-full accent-[var(--accent-emerald)]"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="preferred-reciter" className="text-sm font-medium text-[var(--ink-primary)] block">
              القارئ المفضّل للتلاوة والتلقين
            </label>
            <select
              id="preferred-reciter"
              value={reciterId}
              onChange={(e) => onChangeReciter(e.target.value)}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} — {r.style}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)]">
            <span className="text-sm font-medium text-[var(--ink-primary)]">المظهر</span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-[var(--bg-subtle)] text-sm font-medium text-[var(--ink-primary)] hover:opacity-90 transition-opacity"
            >
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[var(--accent-brass)]" />
                  <span>الوضع النهاري</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[var(--accent-emerald)]" />
                  <span>القراءة الليلية</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

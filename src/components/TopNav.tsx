import { BookOpen, Home, Mic, CalendarCheck, User, Sun, Moon, BookMarked } from 'lucide-react';

export type AppRoute = 'mushaf' | 'home' | 'memorize' | 'tasmi' | 'plan';

interface TopNavProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenAccount: () => void;
  accountLabel: string;
  isSignedIn: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

const NAV_ITEMS: { id: AppRoute; label: string; icon: typeof Home }[] = [
  { id: 'mushaf', label: 'المصحف', icon: BookMarked },
  { id: 'home', label: 'الرئيسية', icon: Home },
  { id: 'memorize', label: 'المحفظ', icon: BookOpen },
  { id: 'tasmi', label: 'التسميع', icon: Mic },
  { id: 'plan', label: 'خطتي', icon: CalendarCheck },
];

export function TopNav({
  activeRoute,
  onNavigate,
  onOpenAccount,
  accountLabel,
  isSignedIn,
  darkMode,
  onToggleDarkMode,
}: TopNavProps) {
  return (
    <>
      {/* Desktop & Mobile Top Bar — Clean 3-Zone Contract */}
      <header className="sticky top-0 z-40 h-14 md:h-16 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-hairline)]">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-4 md:px-8 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-[var(--accent-emerald)] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent-emerald)] rounded"
          >
            المحفظ الذكي
          </button>

          {/* Zone 2: 4 clean single-line text nav links (Desktop) */}
          <nav aria-label="التنقل الرئيسي" className="hidden md:flex items-center gap-8">
            {NAV_ITEMS.map((item) => {
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent-emerald)] rounded ${
                    active
                      ? 'text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="block absolute bottom-0 inset-x-0 h-0.5 bg-[var(--accent-emerald)] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Day/Night Toggle + Account Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
              title={darkMode ? 'الوضع النهاري' : 'الوضع الليلي'}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-emerald)]"
            >
              {darkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[var(--accent-brass)] shrink-0" />
                  <span className="hidden sm:inline">نهاري</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                  <span className="hidden sm:inline">ليلي</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenAccount}
              className="inline-flex items-center gap-2 min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-[var(--accent-emerald)] text-white text-xs md:text-sm font-medium hover:bg-[var(--accent-emerald-hover)] transition-colors whitespace-nowrap shrink-0 max-w-[140px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-emerald)]"
            >
              <User className="w-4 h-4 shrink-0" />
              <span className="truncate">{isSignedIn ? accountLabel : 'حسابي'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="التنقل السريع للجوال"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-15 pb-safe bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-hairline)]"
      >
        <div className="grid grid-cols-5 h-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  active
                    ? 'text-[var(--accent-emerald)] font-semibold'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.3 : 1.75} />
                <span className="text-[11px] leading-tight whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}

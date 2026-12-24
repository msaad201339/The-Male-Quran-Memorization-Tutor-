import { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Bookmark,
  BookOpen,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Home,
  Info,
  List,
  Menu,
  Mic,
  Moon,
  Palette,
  Pause,
  Play,
  PlayCircle,
  RectangleVertical,
  Repeat,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Timer,
  User,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { RECITERS } from '../data/reciters';
import { useTasmiSettings } from '../lib/tasmiSettings';
import type { MushafCustomization, MushafEngine, ReaderOrientation, ThemeMode } from '../types/mushafReader';
import type { RecallMode } from '../types/quran';
import type { AppRoute } from './TopNav';
import type { IndexDrawerTab } from './MushafIndexDrawer';
import { TasmiLevelSelector } from './TasmiLevelSelector';
import {
  DESKTOP_INTERVAL_OPTIONS,
  loadReminderPrefs,
  REMINDER_AWAY_OPTIONS,
  saveReminderPrefs,
  sendDeviceNotification,
  type ReminderPrefs,
} from './GentleReminderToast';

export type MenuPanel =
  | 'root'
  | 'index'
  | 'edition'
  | 'view'
  | 'audio'
  | 'reciters'
  | 'speed'
  | 'tasmi_memorize'
  | 'notifications'
  | 'more';

export const PLAYBACK_SPEED_LEVELS: { rate: number; label: string; desc: string }[] = [
  { rate: 0.75, label: '0.75×', desc: 'بطيء جداً للضبط' },
  { rate: 0.85, label: '0.85×', desc: 'هادئ للتلقين' },
  { rate: 1, label: '1×', desc: 'السرعة الطبيعية' },
  { rate: 1.15, label: '1.15×', desc: 'أسرع قليلاً' },
  { rate: 1.25, label: '1.25×', desc: 'مراجعة سريعة' },
  { rate: 1.5, label: '1.5×', desc: 'مراجعة متقنة' },
];

interface QuranMainMenuProps {
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  // Navigation & drawers
  onOpenIndex: (tab: IndexDrawerTab) => void;
  onOpenCustomize: () => void;
  onOpenRabtaExport?: () => void;
  onOpenIntro?: () => void;
  onNavigateRoute: (route: AppRoute) => void;
  onOpenAccount: () => void;
  isSignedIn: boolean;
  accountLabel: string;
  // Page / view
  orientation: ReaderOrientation;
  onChangeOrientation: (o: ReaderOrientation) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  autoFlipEnabled: boolean;
  autoFlipSeconds: number;
  onToggleAutoFlip: () => void;
  // Engine & styling
  engine: MushafEngine;
  onChangeEngine: (e: MushafEngine) => void;
  custom: MushafCustomization;
  onChangeCustom: (next: MushafCustomization) => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  darkMode: boolean;
  // Bookmarks
  isCurrentPageBookmarked: boolean;
  onToggleCurrentPageBookmark: () => void;
  // Audio
  reciterId: string;
  onChangeReciter: (id: string) => void;
  playbackRate: number;
  onChangePlaybackRate: (rate: number) => void;
  repeatAyah: boolean;
  onToggleRepeatAyah: () => void;
  isPlayingAudio: boolean;
  onTogglePlayPageAudio: () => void;
  // Tasmi & Memorization
  tasmiActive: boolean;
  strictBlankOnly: boolean;
  onStartTasmi: (autoListen?: boolean) => void;
  onExitTasmi: () => void;
  onToggleStrictBlank: () => void;
  onOpenFullTasmiStudio: () => void;
  revealMode: 'all' | 'sequential' | 'custom';
  onChangeRevealMode: (m: 'all' | 'sequential' | 'custom') => void;
  recallMode: RecallMode;
  onChangeRecallMode: (m: RecallMode) => void;
}

const PANEL_TITLES: Record<MenuPanel, string> = {
  root: 'القائمة الرئيسية',
  index: 'الفهارس والبحث',
  edition: 'نسخة المصحف والألوان',
  view: 'عرض الصفحة والتنقل',
  audio: 'الاستماع والشيخ',
  reciters: 'اختيار القارئ',
  speed: 'سرعة القراءة',
  tasmi_memorize: 'الحفظ والتسميع الحي',
  notifications: 'إشعارات التذكير والذكر',
  more: 'الأقسام والحساب',
};

export function QuranMainMenu({
  open,
  onToggleOpen,
  onClose,
  onOpenIndex,
  onOpenCustomize,
  onOpenRabtaExport,
  onOpenIntro,
  onNavigateRoute,
  onOpenAccount,
  isSignedIn,
  accountLabel,
  orientation,
  onChangeOrientation,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  autoFlipEnabled,
  autoFlipSeconds,
  onToggleAutoFlip,
  engine,
  onChangeEngine,
  custom,
  onChangeCustom,
  themeMode,
  onChangeThemeMode,
  darkMode,
  isCurrentPageBookmarked,
  onToggleCurrentPageBookmark,
  reciterId,
  onChangeReciter,
  playbackRate,
  onChangePlaybackRate,
  repeatAyah,
  onToggleRepeatAyah,
  isPlayingAudio,
  onTogglePlayPageAudio,
  tasmiActive,
  strictBlankOnly,
  onStartTasmi,
  onExitTasmi,
  onToggleStrictBlank,
  onOpenFullTasmiStudio,
  revealMode,
  onChangeRevealMode,
  recallMode,
  onChangeRecallMode,
}: QuranMainMenuProps) {
  const [panel, setPanel] = useState<MenuPanel>('root');
  const { tasmiLevel, setTasmiLevel, tasmiPace, setTasmiPace } = useTasmiSettings();
  const [remPrefs, setRemPrefs] = useState<ReminderPrefs>(() => loadReminderPrefs());
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  function updateMenuRemPrefs(patch: Partial<ReminderPrefs>) {
    setRemPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReminderPrefs(next, true);
      return next;
    });
  }

  async function toggleMenuDeviceNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (remPrefs.nativeNotifications) {
      updateMenuRemPrefs({ nativeNotifications: false });
      return;
    }
    if (Notification.permission === 'granted') {
      setNotifPerm('granted');
      updateMenuRemPrefs({ nativeNotifications: true, enabled: true });
      return;
    }
    if (Notification.permission !== 'denied') {
      try {
        const res = await Notification.requestPermission();
        setNotifPerm(res);
        if (res === 'granted') {
          updateMenuRemPrefs({ nativeNotifications: true, enabled: true });
        }
      } catch {
        // ignore
      }
    } else {
      setNotifPerm('denied');
    }
  }

  useEffect(() => {
    if (!open) {
      setPanel('root');
    } else {
      setRemPrefs(loadReminderPrefs());
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setNotifPerm(Notification.permission);
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const currentReciter = RECITERS.find((r) => r.id === reciterId) || RECITERS[0];

  function act(fn: () => void) {
    fn();
    onClose();
  }

  function handleBack() {
    if (panel === 'reciters' || panel === 'speed') setPanel('audio');
    else setPanel('root');
  }

  const rowBtnClass =
    'w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-right text-xs sm:text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)] active:scale-[0.985] active:bg-[var(--bg-accent-soft)] transition-[background-color,transform] duration-75 min-h-[42px] touch-manipulation';

  return (
    <div className="relative z-40">
      {/* Compact Trigger Button */}
      <button
        type="button"
        data-tour="main-menu"
        onClick={(e) => {
          e.stopPropagation();
          onToggleOpen();
        }}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="فتح قائمة خيارات المصحف"
        className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border text-xs sm:text-sm font-semibold shadow-sm transition-[background-color,transform] duration-75 active:scale-[0.97] touch-manipulation ${
          open
            ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
            : 'bg-[var(--bg-surface)]/95 text-[var(--ink-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-accent-soft)]'
        }`}
      >
        {open ? <X className="w-4 h-4 shrink-0" /> : <Menu className="w-4 h-4 shrink-0" />}
        <span>القائمة</span>
      </button>

      {/* Backdrop click closes dropdown immediately */}
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/20"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        />
      )}

      {/* Animated Hierarchical Dropdown Panel */}
      {open && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="absolute top-[calc(100%+8px)] right-0 z-50 w-[min(92vw,320px)] max-h-[calc(100dvh-90px)] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl overflow-hidden animate-fade-in"
        >
          {/* Dropdown Header */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {panel !== 'root' && (
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="الرجوع للقائمة السابقة"
                  className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--bg-surface)] text-[var(--ink-secondary)] shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              <span className="text-xs sm:text-sm font-bold text-[var(--ink-primary)] truncate">
                {PANEL_TITLES[panel]}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق القائمة"
              className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--bg-surface)] text-[var(--ink-muted)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Menu Body */}
          <div className="overflow-y-auto p-2 space-y-1">
            {panel === 'root' && (
              <>
                <button type="button" onClick={() => setPanel('index')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <List className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>الفهارس والبحث</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                </button>

                <button type="button" onClick={() => setPanel('tasmi_memorize')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Mic className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>الحفظ والتسميع الحي</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    {(tasmiActive || recallMode !== 'full' || revealMode !== 'all') && (
                      <span className="text-[10px] font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">مفعّل</span>
                    )}
                    <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('audio')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Volume2 className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>الاستماع والشيخ</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[var(--ink-muted)] max-w-[90px] truncate">{currentReciter.shortName}</span>
                    <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('edition')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Palette className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>نسخة المصحف والألوان</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                </button>

                <button type="button" onClick={() => setPanel('view')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Columns2 className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>عرض الصفحة والتنقل</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />

                <button
                  type="button"
                  onClick={() => act(onToggleCurrentPageBookmark)}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Bookmark className="w-4 h-4 text-[#B88E3B]" fill={isCurrentPageBookmarked ? '#B88E3B' : 'none'} />
                    <span>{isCurrentPageBookmarked ? 'إزالة علامة الصفحة' : 'حفظ علامة لهذه الصفحة'}</span>
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('notifications')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    {remPrefs.enabled ? (
                      <Bell className="w-4 h-4 text-[#B88E3B]" />
                    ) : (
                      <BellOff className="w-4 h-4 text-[var(--ink-muted)]" />
                    )}
                    <span>إشعارات التذكير والذكر</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {remPrefs.enabled ? 'مفعّلة' : 'متوقفة'}
                    </span>
                    <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('more')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[var(--ink-secondary)]" />
                    <span>الأقسام والحساب</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      if (onOpenIntro) {
                        onOpenIntro();
                      } else {
                        window.dispatchEvent(new CustomEvent('rattil:open-intro'));
                      }
                    })
                  }
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <PlayCircle className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>التعريف بالتطبيق وتثبيته</span>
                  </span>
                </button>
              </>
            )}

            {panel === 'index' && (
              <>
                <button type="button" onClick={() => act(() => onOpenIndex('surahs'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>فهرس السور (١١٤)</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onOpenIndex('juz'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <List className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>فهرس الأجزاء والأحزاب (٣٠)</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onOpenIndex('pages'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <RectangleVertical className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>الانتقال برقم الصفحة (١–٦٠٤)</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onOpenIndex('search'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Search className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>البحث بالرسم العثماني</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onOpenIndex('info'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Info className="w-4 h-4 text-[#B88E3B]" />
                    <span>معلومات السورة وأسباب النزول</span>
                  </span>
                </button>
              </>
            )}

            {panel === 'edition' && (
              <>
                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">النسخة</p>
                {(
                  [
                    { id: 'qcf-v2', label: 'مصحف المدينة ١٥ سطراً (QCF V2)' },
                    { id: 'interactive', label: 'التفاعلي ١٥ سطراً (تجويد + غريب)' },
                    { id: 'mutashabihat', label: 'مصحف المتشابهات (تلوين المتشابه فقط)' },
                    { id: 'maknon-hd', label: 'مصحف مصوّر عالي الدقة HD' },
                  ] as { id: MushafEngine; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => act(() => onChangeEngine(opt.id))}
                    className={rowBtnClass}
                  >
                    <span>{opt.label}</span>
                    {engine === opt.id && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                  </button>
                ))}

                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">التمييز اللوني</p>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onChangeEngine('interactive');
                      onChangeCustom({ ...custom, highlightTajweed: !custom.highlightTajweed });
                    })
                  }
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#B31B34] dark:text-[#FF7B8E]" />
                    <span>ألوان التجويد الرسمية</span>
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {custom.highlightTajweed ? 'مفعّل' : 'مغلق'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onChangeEngine('interactive');
                      onChangeCustom({ ...custom, highlightGharib: !custom.highlightGharib });
                    })
                  }
                  className={rowBtnClass}
                >
                  <span>تمييز غريب كلمات القرآن</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {custom.highlightGharib ? 'مفعّل' : 'مغلق'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onChangeEngine('interactive');
                      onChangeCustom({ ...custom, highlightAllahName: !custom.highlightAllahName });
                    })
                  }
                  className={rowBtnClass}
                >
                  <span>تمييز لفظ الجلالة</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {custom.highlightAllahName ? 'مفعّل' : 'مغلق'}
                  </span>
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">الإضاءة</p>
                <div className="grid grid-cols-3 gap-1.5 px-2 pb-1">
                  {(
                    [
                      { id: 'light', label: 'نهاري', icon: Sun },
                      { id: 'dark', label: 'ليلي', icon: Moon },
                      { id: 'auto', label: 'تلقائي', icon: Palette },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = themeMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => act(() => onChangeThemeMode(m.id))}
                        className={`flex flex-col items-center gap-1 py-2 rounded-xl border text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                            : 'border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button type="button" onClick={() => act(onOpenCustomize)} className={rowBtnClass}>
                  <span className="flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[#B88E3B]" />
                    <span>تخصيص كامل للألوان والورق</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-[var(--ink-muted)]" />
                </button>
              </>
            )}

            {panel === 'view' && (
              <>
                <button
                  type="button"
                  onClick={() => act(() => onChangeOrientation('portrait'))}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <RectangleVertical className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>صفحة واحدة (طولي)</span>
                  </span>
                  {orientation === 'portrait' && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                </button>

                <button
                  type="button"
                  onClick={() => act(() => onChangeOrientation('landscape'))}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Columns2 className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>صفحتان متجاورتان (عرضي)</span>
                  </span>
                  {orientation === 'landscape' && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">
                  التكبير ({Math.round(zoom * 100)}%)
                </p>
                <div className="grid grid-cols-3 gap-1.5 px-2 pb-1">
                  <button
                    type="button"
                    onClick={onZoomOut}
                    className="min-h-[38px] rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center gap-1 text-xs font-medium"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                    <span>تصغير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => act(onZoomReset)}
                    className="min-h-[38px] rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center gap-1 text-xs font-medium"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>١٠٠٪</span>
                  </button>
                  <button
                    type="button"
                    onClick={onZoomIn}
                    className="min-h-[38px] rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center gap-1 text-xs font-medium"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>تكبير</span>
                  </button>
                </div>

                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <button
                  type="button"
                  onClick={() => act(onToggleAutoFlip)}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Timer className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>التقليب التلقائي ({autoFlipSeconds} ث)</span>
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {autoFlipEnabled ? 'يعمل' : 'متوقف'}
                  </span>
                </button>
              </>
            )}

            {panel === 'audio' && (
              <>
                <button
                  type="button"
                  onClick={() => act(onTogglePlayPageAudio)}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    {isPlayingAudio ? (
                      <Pause className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    ) : (
                      <Play className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    )}
                    <span>{isPlayingAudio ? 'إيقاف التلاوة الحالية' : 'تشغيل تلاوة الصفحة'}</span>
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('reciters')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Volume2 className="w-4 h-4 text-[#B88E3B]" />
                    <span>اختيار القارئ / الشيخ</span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                    <span className="max-w-[95px] truncate">{currentReciter.shortName}</span>
                    <ChevronLeft className="w-4 h-4" />
                  </span>
                </button>

                <button type="button" onClick={() => setPanel('speed')} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Gauge className="w-4 h-4 text-[#B88E3B]" />
                    <span>سرعة القراءة</span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] font-mono-num text-[var(--ink-muted)]">
                    <span>{playbackRate}×</span>
                    <ChevronLeft className="w-4 h-4" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => act(onToggleRepeatAyah)}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Repeat className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>تكرار الآية تلقائياً</span>
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {repeatAyah ? 'مفعّل' : 'مغلق'}
                  </span>
                </button>
              </>
            )}

            {panel === 'reciters' && (
              <>
                {RECITERS.map((r) => {
                  const selected = r.id === reciterId;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => act(() => onChangeReciter(r.id))}
                      className={rowBtnClass}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--ink-primary)] truncate">{r.shortName}</p>
                        <p className="text-[11px] text-[var(--ink-muted)] truncate">{r.style}</p>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0" />}
                    </button>
                  );
                })}
              </>
            )}

            {panel === 'speed' && (
              <>
                {PLAYBACK_SPEED_LEVELS.map((lvl) => (
                  <button
                    key={lvl.rate}
                    type="button"
                    onClick={() => act(() => onChangePlaybackRate(lvl.rate))}
                    className={rowBtnClass}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="font-mono-num text-xs font-bold w-11 text-[#1C5A3C] dark:text-[#7FD1A6]">
                        {lvl.label}
                      </span>
                      <span className="text-xs text-[var(--ink-secondary)]">{lvl.desc}</span>
                    </span>
                    {playbackRate === lvl.rate && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                  </button>
                ))}
              </>
            )}

            {panel === 'tasmi_memorize' && (
              <>
                <div className="px-1.5 pt-1 pb-2 border-b border-[var(--border-hairline)] mb-1">
                  <TasmiLevelSelector
                    level={tasmiLevel}
                    onChangeLevel={setTasmiLevel}
                    pace={tasmiPace}
                    onChangePace={setTasmiPace}
                    compact
                  />
                </div>

                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">
                  التسميع الحي على الصفحة
                </p>
                <button
                  type="button"
                  onClick={() => act(() => onStartTasmi(false))}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Mic className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>تفعيل التسميع الحي على الصفحة</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => act(() => onStartTasmi(true))}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Play className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>بدء التسجيل والتسميع مباشرة</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => act(onToggleStrictBlank)}
                  className={rowBtnClass}
                >
                  <span>إخفاء أسماء السور والبسملة</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {strictBlankOnly ? 'نعم' : 'لا'}
                  </span>
                </button>

                {tasmiActive && (
                  <button type="button" onClick={() => act(onExitTasmi)} className={rowBtnClass}>
                    <span className="flex items-center gap-2.5 text-[#A62E2E] dark:text-[#F88A8A]">
                      <X className="w-4 h-4" />
                      <span>إغلاق التسميع والعودة للمصحف</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => act(onOpenFullTasmiStudio)}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[#B88E3B]" />
                    <span>التسميع الكتابي / التسجيل الصوتي الكامل</span>
                  </span>
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <p className="px-3 pt-1 pb-0.5 text-[11px] font-bold text-[var(--ink-muted)]">
                  الحفظ والاسترجاع النشط
                </p>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onExitTasmi();
                      onChangeEngine('interactive');
                      onChangeRevealMode('all');
                      onChangeRecallMode('full');
                    })
                  }
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Eye className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>إظهار كامل الصفحة</span>
                  </span>
                  {revealMode === 'all' && recallMode === 'full' && !tasmiActive && (
                    <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onExitTasmi();
                      onChangeEngine('interactive');
                      onChangeRevealMode('sequential');
                      onChangeRecallMode('full');
                    })
                  }
                  className={rowBtnClass}
                >
                  <span>إظهار تتابعي آية بآية</span>
                  {revealMode === 'sequential' && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onExitTasmi();
                      onChangeEngine('interactive');
                      onChangeRevealMode('all');
                      onChangeRecallMode('cloze');
                    })
                  }
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <EyeOff className="w-4 h-4 text-[#B88E3B]" />
                    <span>إخفاء كلمات متفرقة (فراغات)</span>
                  </span>
                  {recallMode === 'cloze' && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    act(() => {
                      onExitTasmi();
                      onChangeEngine('interactive');
                      onChangeRevealMode('all');
                      onChangeRecallMode('hidden');
                    })
                  }
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <EyeOff className="w-4 h-4 text-[#A62E2E] dark:text-[#F88A8A]" />
                    <span>إخفاء كامل الكلمات (اضغط للكشف)</span>
                  </span>
                  {recallMode === 'hidden' && <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />}
                </button>

                <div className="my-1 border-t border-[var(--border-hairline)]" />

                <button
                  type="button"
                  onClick={() => act(() => onNavigateRoute('memorize'))}
                  className={rowBtnClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Sparkles className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>لوحة التحفيظ والتفسير والاختبار</span>
                  </span>
                </button>
              </>
            )}

            {panel === 'notifications' && (
              <div className="p-1.5 space-y-2.5 text-xs">
                <p className="text-[11px] leading-relaxed text-[var(--ink-muted)] bg-[var(--bg-subtle)]/75 rounded-xl p-2.5">
                  اختر متى تظهر الإشعارات: عند كل فتح لشاشة الجوال، أو والجوال مقفل/في الخلفية (بعد السماح والتثبيت)، وأثناء فتح الكمبيوتر.
                </p>

                {/* Explicit فعال / متوقف segmented toggle */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                  <span className="flex items-center gap-2 font-bold">
                    {remPrefs.enabled ? (
                      <Bell className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    ) : (
                      <BellOff className="w-4 h-4 text-[var(--ink-muted)]" />
                    )}
                    <span>الإشعارات</span>
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => updateMenuRemPrefs({ enabled: true })}
                      className={`min-h-[28px] px-3 rounded-md text-[11px] font-bold transition-colors ${
                        remPrefs.enabled
                          ? 'bg-[#1C5A3C] text-white'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      فعال
                    </button>
                    <button
                      type="button"
                      onClick={() => updateMenuRemPrefs({ enabled: false })}
                      className={`min-h-[28px] px-3 rounded-md text-[11px] font-bold transition-colors ${
                        !remPrefs.enabled
                          ? 'bg-[#A62E2E] text-white'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      متوقف
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 px-1">
                  <p className="text-[11px] font-bold text-[var(--ink-muted)]">
                    موعد الظهور عند الفتح / الانقطاع
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {REMINDER_AWAY_OPTIONS.map((opt) => (
                      <button
                        key={opt.minutes}
                        type="button"
                        onClick={() => updateMenuRemPrefs({ idleReturnMinutes: opt.minutes })}
                        className={`min-h-[34px] px-1.5 rounded-lg text-[10.5px] font-bold border transition-colors ${
                          remPrefs.idleReturnMinutes === opt.minutes
                            ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                            : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)]'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)]/65 border border-[var(--border-hairline)] p-2 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => updateMenuRemPrefs({ desktopOpenAlerts: !remPrefs.desktopOpenAlerts })}
                    className="w-full flex items-center justify-between text-[11px] font-bold"
                  >
                    <span>إشعارات أثناء فتح الكمبيوتر</span>
                    <span className={remPrefs.desktopOpenAlerts ? 'text-[#1C5A3C] dark:text-[#7FD1A6]' : 'text-[var(--ink-muted)]'}>
                      {remPrefs.desktopOpenAlerts ? 'فعال' : 'متوقف'}
                    </span>
                  </button>
                  {remPrefs.desktopOpenAlerts && (
                    <div className="grid grid-cols-3 gap-1">
                      {DESKTOP_INTERVAL_OPTIONS.map((opt) => (
                        <button
                          key={opt.minutes}
                          type="button"
                          onClick={() => updateMenuRemPrefs({ desktopIntervalMinutes: opt.minutes })}
                          className={`min-h-[28px] rounded-lg text-[10px] font-semibold border transition-colors ${
                            remPrefs.desktopIntervalMinutes === opt.minutes
                              ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                              : 'bg-[var(--bg-surface)] text-[var(--ink-secondary)] border-[var(--border-hairline)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {typeof window !== 'undefined' && 'Notification' in window && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => void toggleMenuDeviceNotifications()}
                      className={rowBtnClass}
                    >
                      <span>إشعارات الجهاز (مقفل / عند الفتح)</span>
                      <span
                        className={`text-[11px] font-bold ${
                          notifPerm === 'denied'
                            ? 'text-[#A62E2E] dark:text-[#F88A8A]'
                            : remPrefs.nativeNotifications
                            ? 'text-[#1C5A3C] dark:text-[#7FD1A6]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {notifPerm === 'denied'
                          ? 'مرفوضة'
                          : remPrefs.nativeNotifications
                          ? 'فعال'
                          : 'متوقف'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (Notification.permission !== 'granted') {
                          const res = await Notification.requestPermission().catch(
                            () => 'denied' as NotificationPermission
                          );
                          setNotifPerm(res);
                          if (res !== 'granted') return;
                          updateMenuRemPrefs({ nativeNotifications: true, enabled: true });
                        }
                        await sendDeviceNotification(
                          'تذكير تجريبي من رَتّل',
                          'الإشعارات فعّالة على جهازك — اذكر الله يذكرك.',
                          'rattil-menu-test-notification'
                        );
                      }}
                      className="w-full min-h-[32px] px-2.5 rounded-lg border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-[10.5px] font-bold flex items-center justify-center gap-1.5 hover:opacity-90"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>إرسال إشعار تجريبي الآن</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 px-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => updateMenuRemPrefs({ includeQuran: !remPrefs.includeQuran })}
                    className={`min-h-[34px] rounded-lg text-[11px] font-bold border ${
                      remPrefs.includeQuran
                        ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] border-[#1C5A3C]/40'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {remPrefs.includeQuran ? '✓ ' : ''}تذكير القراءة
                  </button>
                  <button
                    type="button"
                    onClick={() => updateMenuRemPrefs({ includeDhikr: !remPrefs.includeDhikr })}
                    className={`min-h-[34px] rounded-lg text-[11px] font-bold border ${
                      remPrefs.includeDhikr
                        ? 'bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] border-[#B88E3B]/40'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {remPrefs.includeDhikr ? '✓ ' : ''}حثّ على الذكر
                  </button>
                </div>
              </div>
            )}

            {panel === 'more' && (
              <>
                <button type="button" onClick={() => act(() => onNavigateRoute('home'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Home className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>الرئيسية وورد اليوم</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onNavigateRoute('plan'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <CalendarCheck className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>خطتي وسجل التسميع</span>
                  </span>
                </button>
                <button type="button" onClick={() => act(() => onOpenIndex('info'))} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <Info className="w-4 h-4 text-[#B88E3B]" />
                    <span>التعريف بالمصحف وإسناده</span>
                  </span>
                </button>
                {onOpenRabtaExport && (
                  <button type="button" onClick={() => act(onOpenRabtaExport)} className={rowBtnClass}>
                    <span className="flex items-center gap-2.5">
                      <Download className="w-4 h-4 text-[#2B579A] dark:text-[#7FB2F0]" />
                      <span>تحميل خريطة الربط (Word / PDF)</span>
                    </span>
                  </button>
                )}
                <div className="my-1 border-t border-[var(--border-hairline)]" />
                <button type="button" onClick={() => act(onOpenAccount)} className={rowBtnClass}>
                  <span className="flex items-center gap-2.5">
                    <User className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                    <span>{isSignedIn ? `حسابي (${accountLabel})` : 'تسجيل الدخول والمزامنة'}</span>
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

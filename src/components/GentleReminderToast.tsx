import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BookOpen,
  Check,
  Heart,
  Settings2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  GENTLE_REMINDERS,
  QURAN_VIRTUE_REMINDERS,
  type GentleReminderItem,
} from '../data/dhikrReminders';
import {
  installAudioAutoUnlock,
  playGentleNotificationSound,
} from '../lib/pageFlipSound';

const STORAGE_KEY = 'rattil_gentle_reminders_v2';
const OPEN_SETTINGS_EVENT = 'rattil:open-reminder-settings';
export const REMINDER_PREFS_CHANGED_EVENT = 'rattil:reminder-prefs-changed';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReminderAwayOption {
  minutes: number;
  label: string;
  shortLabel: string;
}

export const REMINDER_AWAY_OPTIONS: ReminderAwayOption[] = [
  { minutes: 0, label: 'عند كل فتح للشاشة', shortLabel: 'كل فتح' },
  { minutes: 60, label: 'بعد ساعة', shortLabel: 'ساعة' },
  { minutes: 360, label: 'بعد ٦ ساعات', shortLabel: '٦ ساعات' },
  { minutes: 1440, label: 'بعد يوم', shortLabel: 'يوم' },
  { minutes: 4320, label: 'بعد ٣ أيام', shortLabel: '٣ أيام' },
  { minutes: 10080, label: 'بعد أسبوع', shortLabel: 'أسبوع' },
];

export const DESKTOP_INTERVAL_OPTIONS = [
  { minutes: 30, label: 'كل ٣٠ دقيقة' },
  { minutes: 60, label: 'كل ساعة' },
  { minutes: 120, label: 'كل ساعتين' },
];

export interface ReminderPrefs {
  enabled: boolean;
  /** Minimum minutes away/background before sending a gentle unlock/return reminder (0 = every unlock/wake) */
  idleReturnMinutes: number;
  includeQuran: boolean;
  includeDhikr: boolean;
  nativeNotifications: boolean;
  /** Play a soft thin-paper flip sound when a notification appears */
  soundEnabled: boolean;
  /** Periodic gentle notification while computer/desktop tab stays open */
  desktopOpenAlerts: boolean;
  desktopIntervalMinutes: number;
  dhikrDoneCount: number;
  /** Epoch ms of last active app usage */
  lastActiveAt: number;
}

const DEFAULT_PREFS: ReminderPrefs = {
  enabled: true,
  idleReturnMinutes: 0,
  includeQuran: true,
  includeDhikr: true,
  nativeNotifications: false,
  soundEnabled: true,
  desktopOpenAlerts: true,
  desktopIntervalMinutes: 60,
  dhikrDoneCount: 0,
  lastActiveAt: Date.now(),
};

export function loadReminderPrefs(): ReminderPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, lastActiveAt: Date.now() };
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      idleReturnMinutes:
        typeof parsed.idleReturnMinutes === 'number' && parsed.idleReturnMinutes >= 0
          ? parsed.idleReturnMinutes
          : 0,
      includeQuran: typeof parsed.includeQuran === 'boolean' ? parsed.includeQuran : true,
      includeDhikr: typeof parsed.includeDhikr === 'boolean' ? parsed.includeDhikr : true,
      nativeNotifications:
        typeof parsed.nativeNotifications === 'boolean' ? parsed.nativeNotifications : false,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      desktopOpenAlerts:
        typeof parsed.desktopOpenAlerts === 'boolean' ? parsed.desktopOpenAlerts : true,
      desktopIntervalMinutes:
        typeof parsed.desktopIntervalMinutes === 'number' && parsed.desktopIntervalMinutes >= 15
          ? parsed.desktopIntervalMinutes
          : 60,
      dhikrDoneCount:
        typeof parsed.dhikrDoneCount === 'number' && parsed.dhikrDoneCount >= 0
          ? parsed.dhikrDoneCount
          : 0,
      lastActiveAt:
        typeof parsed.lastActiveAt === 'number' && parsed.lastActiveAt > 0
          ? parsed.lastActiveAt
          : Date.now(),
    };
  } catch {
    return { ...DEFAULT_PREFS, lastActiveAt: Date.now() };
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs, notify = true): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    if (notify && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(REMINDER_PREFS_CHANGED_EVENT, { detail: prefs }));
    }
  } catch {
    // ignore storage errors
  }
}

function loadPrefs(): ReminderPrefs {
  return loadReminderPrefs();
}

function savePrefs(prefs: ReminderPrefs): void {
  saveReminderPrefs(prefs, false);
}

function formatDaysAwayLabel(awayMs: number): string {
  const days = Math.floor(awayMs / DAY_MS);
  if (days <= 1) return 'مضى يومٌ منذ آخر قراءة';
  if (days === 2) return 'مضى يومان منذ آخر قراءة';
  if (days <= 10) return `مضت ${days} أيام منذ آخر قراءة`;
  return `مضى ${days} يوماً منذ آخر قراءة`;
}

export async function sendDeviceNotification(
  title: string,
  body: string,
  tag: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg?.active) {
        reg.active.postMessage({
          type: 'SHOW_DEVICE_NOTIFICATION',
          title,
          body,
          tag,
        });
        return true;
      }
      if (reg?.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          dir: 'rtl',
          lang: 'ar',
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'ar',
    });
    return true;
  } catch {
    return false;
  }
}

async function scheduleSwBgNotification(
  delayMs: number,
  title: string,
  body: string,
  tag: string
): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    reg?.active?.postMessage({
      type: 'SCHEDULE_BG_NOTIFICATION',
      delayMs,
      title,
      body,
      tag,
    });
  } catch {
    // ignore restricted SW states
  }
}

async function cancelSwBgNotification(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    reg?.active?.postMessage({ type: 'CANCEL_BG_NOTIFICATION' });
  } catch {
    // ignore
  }
}

async function tryRegisterDailyPeriodicSync(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & {
      periodicSync?: { register: (tag: string, options: { minInterval: number }) => Promise<void> };
    };
    if (reg.periodicSync) {
      await reg.periodicSync.register('rattil-daily-reminder', {
        minInterval: DAY_MS,
      });
    }
  } catch {
    // Not supported on all browsers / non-installed sites
  }
}

interface GentleReminderToastProps {
  /** Hold automatic return card while intro video or guided tour is visible */
  paused?: boolean;
  onOpenMushaf?: () => void;
}

export function GentleReminderToast({
  paused = false,
  onOpenMushaf,
}: GentleReminderToastProps) {
  const [prefs, setPrefs] = useState<ReminderPrefs>(() => loadPrefs());
  const [activeReminder, setActiveReminder] = useState<GentleReminderItem | null>(null);
  const [daysAwayBanner, setDaysAwayBanner] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [permissionState, setPermissionState] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );

  const prefsRef = useRef<ReminderPrefs>(prefs);
  prefsRef.current = prefs;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const checkedLaunchRef = useRef(false);
  const lastUnlockNotifyAtRef = useRef(0);
  const bgIdleTimerRef = useRef<number | null>(null);
  const bgDailyTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const [testFeedback, setTestFeedback] = useState('');

  const updatePrefs = useCallback((patch: Partial<ReminderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const pickVirtueReminder = useCallback((): GentleReminderItem => {
    const dayIndex = Math.floor(Date.now() / DAY_MS) % QURAN_VIRTUE_REMINDERS.length;
    return QURAN_VIRTUE_REMINDERS[dayIndex];
  }, []);

  const pickReturnReminder = useCallback((): GentleReminderItem | null => {
    const p = prefsRef.current;
    const pool = GENTLE_REMINDERS.filter(
      (item) =>
        (item.kind === 'quran' && p.includeQuran) ||
        (item.kind === 'dhikr' && p.includeDhikr)
    );
    if (pool.length === 0) return null;
    const idx = Math.floor(Date.now() / 60_000) % pool.length;
    return pool[idx];
  }, []);

  const clearBackgroundTimers = useCallback(() => {
    if (bgIdleTimerRef.current) {
      window.clearTimeout(bgIdleTimerRef.current);
      bgIdleTimerRef.current = null;
    }
    if (bgDailyTimerRef.current) {
      window.clearTimeout(bgDailyTimerRef.current);
      bgDailyTimerRef.current = null;
    }
  }, []);

  const checkAwayAndShowReturnReminder = useCallback(
    (awayMs: number, options?: { fromUnlock?: boolean }) => {
      const p = prefsRef.current;
      if (!p.enabled || pausedRef.current) return;

      const now = Date.now();
      const isEveryUnlock = p.idleReturnMinutes === 0;
      if (isEveryUnlock && options?.fromUnlock && now - lastUnlockNotifyAtRef.current < 25_000) {
        return;
      }

      // Priority 1: Inactive for 1 day or more (24h+) -> Quran reading & its virtues (فضل القراءة)
      if (awayMs >= DAY_MS && p.includeQuran) {
        const virtue = pickVirtueReminder();
        const awayLabel = formatDaysAwayLabel(awayMs);
        lastUnlockNotifyAtRef.current = now;
        setDaysAwayBanner(awayLabel);
        setAcknowledged(false);
        setActiveReminder(virtue);
        if (p.soundEnabled) playGentleNotificationSound();
        if (p.nativeNotifications && Notification.permission === 'granted' && options?.fromUnlock) {
          void sendDeviceNotification(virtue.title, virtue.text, 'rattil-unlock-virtue');
        }
        return;
      }

      // Priority 2: Every phone unlock/wake (0) OR after selected away duration
      const meetsThreshold = isEveryUnlock ? awayMs >= 2_500 : awayMs >= p.idleReturnMinutes * 60_000;
      if (meetsThreshold) {
        const ret = pickReturnReminder();
        if (ret) {
          lastUnlockNotifyAtRef.current = now;
          setDaysAwayBanner('');
          setAcknowledged(false);
          setActiveReminder(ret);
          if (p.soundEnabled) playGentleNotificationSound();
          if (p.nativeNotifications && Notification.permission === 'granted' && options?.fromUnlock) {
            void sendDeviceNotification(ret.title, ret.text, 'rattil-unlock-reminder');
          }
        }
      }
    },
    [pickReturnReminder, pickVirtueReminder]
  );

  // Open settings listener (from customize drawer) & sync from main menu controls
  useEffect(() => {
    const onOpenSettings = () => {
      setSettingsOpen(true);
    };
    const onPrefsChanged = () => {
      const fresh = loadReminderPrefs();
      setPrefs(fresh);
      if (!fresh.enabled) setActiveReminder(null);
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPermissionState(Notification.permission);
      }
    };
    installAudioAutoUnlock();
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'RATTIL_NOTIFICATION_SOUND' && prefsRef.current.soundEnabled) {
        playGentleNotificationSound();
      }
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpenSettings);
    window.addEventListener(REMINDER_PREFS_CHANGED_EVENT, onPrefsChanged);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpenSettings);
      window.removeEventListener(REMINDER_PREFS_CHANGED_EVENT, onPrefsChanged);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, []);

  // On app open: evaluate how long since last usage (NEVER shows periodic popups while actively using!)
  useEffect(() => {
    if (checkedLaunchRef.current) return;
    if (paused) return;
    checkedLaunchRef.current = true;

    const stored = loadPrefs();
    const awayMs = Date.now() - stored.lastActiveAt;
    if (stored.enabled && (awayMs >= DAY_MS || stored.idleReturnMinutes === 0 || awayMs >= stored.idleReturnMinutes * 60_000)) {
      // Wait 1.2s softly so the app shell paints cleanly before showing the return card
      const t = window.setTimeout(() => {
        checkAwayAndShowReturnReminder(Math.max(awayMs, 3_000), { fromUnlock: false });
      }, 1200);
      updatePrefs({ lastActiveAt: Date.now() });
      return () => window.clearTimeout(t);
    }

    updatePrefs({ lastActiveAt: Date.now() });
    return undefined;
  }, [paused, checkAwayAndShowReturnReminder, updatePrefs]);

  // Listen for phone lock/background vs every screen unlock/return & computer wake
  useEffect(() => {
    const stampLastActive = () => {
      updatePrefs({ lastActiveAt: Date.now() });
    };

    const scheduleBackgroundDeviceNotifications = () => {
      clearBackgroundTimers();
      const p = prefsRef.current;
      if (!p.enabled || !p.nativeNotifications) return;

      const bgDelayMs = Math.max(2, p.idleReturnMinutes === 0 ? 2 : p.idleReturnMinutes) * 60_000;
      if (p.includeDhikr || p.includeQuran) {
        const item = pickReturnReminder();
        if (item) {
          void scheduleSwBgNotification(bgDelayMs, item.title, item.text, 'rattil-away-return');
          bgIdleTimerRef.current = window.setTimeout(() => {
            if (!document.hidden) return;
            void sendDeviceNotification(item.title, item.text, 'rattil-away-return');
          }, bgDelayMs);
        }
      }

      // Daily Quran virtue notification after 24h away (backup to SW Periodic Sync)
      if (p.includeQuran) {
        bgDailyTimerRef.current = window.setTimeout(() => {
          if (!document.hidden) return;
          const virtue = pickVirtueReminder();
          void sendDeviceNotification(
            'تذكير بالقراءة وفضل القرآن',
            `${virtue.text}`,
            'rattil-daily-virtue'
          );
        }, DAY_MS);
      }
    };

    const handleWakeOrReturn = () => {
      clearBackgroundTimers();
      void cancelSwBgNotification();
      const stored = loadPrefs();
      const awayMs = Date.now() - stored.lastActiveAt;
      updatePrefs({ lastActiveAt: Date.now() });
      checkAwayAndShowReturnReminder(awayMs, { fromUnlock: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stampLastActive();
        scheduleBackgroundDeviceNotifications();
      } else if (document.visibilityState === 'visible') {
        handleWakeOrReturn();
      }
    };

    const handlePageShow = () => {
      if (document.visibilityState === 'visible') {
        handleWakeOrReturn();
      }
    };

    const handlePageHide = () => {
      stampLastActive();
      scheduleBackgroundDeviceNotifications();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', stampLastActive);

    return () => {
      clearBackgroundTimers();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', stampLastActive);
    };
  }, [
    checkAwayAndShowReturnReminder,
    clearBackgroundTimers,
    pickReturnReminder,
    pickVirtueReminder,
    updatePrefs,
  ]);

  // Periodic gentle alerts while computer / desktop screen remains open (user-configurable)
  useEffect(() => {
    if (!prefs.enabled || !prefs.desktopOpenAlerts || paused) return;
    const intervalMs = Math.max(15, prefs.desktopIntervalMinutes) * 60_000;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const item = pickReturnReminder();
      if (!item) return;
      setDaysAwayBanner('');
      setAcknowledged(false);
      setActiveReminder(item);
      if (prefsRef.current.soundEnabled) playGentleNotificationSound();
      if (prefsRef.current.nativeNotifications && Notification.permission === 'granted') {
        void sendDeviceNotification(item.title, item.text, 'rattil-desktop-open');
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [prefs.enabled, prefs.desktopOpenAlerts, prefs.desktopIntervalMinutes, paused, pickReturnReminder]);

  // Register SW periodic sync if device notifications are already enabled and permitted
  useEffect(() => {
    if (prefs.enabled && prefs.nativeNotifications && permissionState === 'granted') {
      void tryRegisterDailyPeriodicSync();
    }
  }, [permissionState, prefs.enabled, prefs.nativeNotifications]);

  // Gentle auto-dismiss for return card (18s, paused on hover or when settings are open)
  useEffect(() => {
    if (!activeReminder || isHovered || settingsOpen) return;
    dismissTimerRef.current = window.setTimeout(() => {
      setActiveReminder(null);
    }, 18_000);
    return () => {
      if (dismissTimerRef.current) window.clearTimeout(dismissTimerRef.current);
    };
  }, [activeReminder, isHovered, settingsOpen]);

  async function handleToggleNativeNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      updatePrefs({ nativeNotifications: false });
      return;
    }
    if (prefs.nativeNotifications) {
      updatePrefs({ nativeNotifications: false });
      clearBackgroundTimers();
      return;
    }
    if (Notification.permission === 'granted') {
      setPermissionState('granted');
      updatePrefs({ nativeNotifications: true });
      await tryRegisterDailyPeriodicSync();
      return;
    }
    if (Notification.permission !== 'denied') {
      try {
        const res = await Notification.requestPermission();
        setPermissionState(res);
        updatePrefs({ nativeNotifications: res === 'granted' });
        if (res === 'granted') {
          await tryRegisterDailyPeriodicSync();
        }
      } catch {
        updatePrefs({ nativeNotifications: false });
      }
    } else {
      setPermissionState('denied');
    }
  }

  function handleAcknowledge() {
    setAcknowledged(true);
    if (activeReminder?.kind === 'dhikr') {
      updatePrefs({ dhikrDoneCount: prefs.dhikrDoneCount + 1 });
    }
    window.setTimeout(() => {
      setActiveReminder(null);
    }, 700);
  }

  if (!activeReminder && !settingsOpen) return null;

  const notificationSupported = typeof window !== 'undefined' && 'Notification' in window;
  const isVirtue = activeReminder?.kind === 'virtue';

  return (
    <div
      dir="rtl"
      data-floating-bar="true"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="fixed top-[max(3.25rem,calc(env(safe-area-inset-top,0px)+2.75rem))] sm:top-16 left-1/2 -translate-x-1/2 z-[72] w-[min(94vw,470px)] space-y-2 pointer-events-auto animate-fade-in"
    >
      {/* Gentle Return / Virtue Notification Card */}
      {activeReminder && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-2xl bg-[var(--bg-surface)]/97 backdrop-blur-md border shadow-xl px-3.5 py-3 space-y-2 ${
            isVirtue ? 'border-[#1C5A3C]/55' : 'border-[#B88E3B]/45'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                  activeReminder.kind === 'dhikr'
                    ? 'bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B]'
                    : 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                }`}
              >
                {activeReminder.kind === 'dhikr' ? (
                  <Heart className="w-4 h-4" />
                ) : isVirtue ? (
                  <Sparkles className="w-4 h-4" />
                ) : (
                  <BookOpen className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-[11px] font-bold text-[#9C762F] dark:text-[#E8C57B]">
                    {activeReminder.title}
                  </p>
                  {isVirtue && daysAwayBanner && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]">
                      {daysAwayBanner}
                    </span>
                  )}
                </div>
                <p
                  className={`leading-relaxed text-[var(--ink-primary)] ${
                    activeReminder.kind === 'dhikr' || isVirtue
                      ? 'font-quran text-lg sm:text-xl'
                      : 'text-xs sm:text-sm font-semibold'
                  }`}
                >
                  {activeReminder.text}
                </p>
                {activeReminder.subtext && (
                  <p className="text-[11px] text-[var(--ink-muted)] leading-snug">
                    {activeReminder.subtext}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                aria-label="إعدادات التذكير والذكر"
                title="ضبط الإشعارات"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setActiveReminder(null)}
                aria-label="إخفاء التذكير"
                title="إغلاق"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {activeReminder.kind === 'dhikr' ? (
              <button
                type="button"
                onClick={handleAcknowledge}
                className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg text-[11px] font-bold transition-colors ${
                  acknowledged
                    ? 'bg-[#1C5A3C] text-white'
                    : 'bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] hover:opacity-90'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{acknowledged ? 'تقبّل الله منك' : 'تمّ الذكر'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onOpenMushaf?.();
                  setActiveReminder(null);
                }}
                className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-[#1C5A3C] text-white text-[11px] font-bold hover:bg-[#15452E]"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>ابدأ القراءة الآن</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                updatePrefs({ enabled: false });
                setActiveReminder(null);
              }}
              className="text-[10px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink-primary)] px-1.5 py-1"
            >
              إيقاف التذكيرات
            </button>
          </div>
        </div>
      )}

      {/* Reminder Settings Panel */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-label="إعدادات إشعارات التذكير والذكر"
          className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
            <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[var(--ink-primary)]">
              <Bell className="w-4 h-4 text-[#B88E3B]" />
              <span>إشعارات التذكير بالقراءة والذكر</span>
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="إغلاق إعدادات التذكير"
              className="w-7 h-7 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--ink-muted)] bg-[var(--bg-subtle)]/70 rounded-xl p-2.5">
            تعمل الإشعارات حسب اختيارك: عند فتح شاشة الجوال، أو والجوال مقفل/في الخلفية (بعد السماح والتثبيت على الشاشة الرئيسية)، وأثناء فتح الكمبيوتر.
          </p>

          <div className="space-y-2.5 text-xs">
            {/* Explicit فعال / متوقف segmented toggle */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
              <span className="inline-flex items-center gap-2 font-bold">
                {prefs.enabled ? (
                  <Bell className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                ) : (
                  <BellOff className="w-4 h-4 text-[var(--ink-muted)]" />
                )}
                <span>حالة الإشعارات</span>
              </span>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => updatePrefs({ enabled: true })}
                  className={`min-h-[28px] px-3 rounded-md text-[11px] font-bold transition-colors ${
                    prefs.enabled
                      ? 'bg-[#1C5A3C] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  فعال
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updatePrefs({ enabled: false });
                    clearBackgroundTimers();
                    void cancelSwBgNotification();
                    setActiveReminder(null);
                  }}
                  className={`min-h-[28px] px-3 rounded-md text-[11px] font-bold transition-colors ${
                    !prefs.enabled
                      ? 'bg-[#A62E2E] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  متوقف
                </button>
              </div>
            </div>

            {/* Soft paper-flip notification sound toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !prefs.soundEnabled;
                updatePrefs({ soundEnabled: next });
                if (next) playGentleNotificationSound();
              }}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] font-semibold"
            >
              <span className="inline-flex items-center gap-2">
                {prefs.soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[var(--ink-muted)]" />
                )}
                <span>صوت خفيف كتقليب الورقة</span>
              </span>
              <span
                className={`text-[11px] font-bold ${
                  prefs.soundEnabled ? 'text-[#1C5A3C] dark:text-[#7FD1A6]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {prefs.soundEnabled ? 'فعال' : 'صامت'}
              </span>
            </button>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[var(--ink-muted)]">موعد الظهور عند الفتح / الانقطاع</p>
              <div className="grid grid-cols-3 gap-1.5">
                {REMINDER_AWAY_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => updatePrefs({ idleReturnMinutes: opt.minutes })}
                    className={`min-h-[34px] px-1 rounded-lg text-[10.5px] font-bold border transition-colors ${
                      prefs.idleReturnMinutes === opt.minutes
                        ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)]/65 border border-[var(--border-hairline)] p-2.5 space-y-2">
              <button
                type="button"
                onClick={() => updatePrefs({ desktopOpenAlerts: !prefs.desktopOpenAlerts })}
                className="w-full flex items-center justify-between text-[11.5px] font-bold"
              >
                <span>إشعارات أثناء فتح الكمبيوتر / التطبيق</span>
                <span className={prefs.desktopOpenAlerts ? 'text-[#1C5A3C] dark:text-[#7FD1A6]' : 'text-[var(--ink-muted)]'}>
                  {prefs.desktopOpenAlerts ? 'فعال' : 'متوقف'}
                </span>
              </button>
              {prefs.desktopOpenAlerts && (
                <div className="grid grid-cols-3 gap-1.5">
                  {DESKTOP_INTERVAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() => updatePrefs({ desktopIntervalMinutes: opt.minutes })}
                      className={`min-h-[30px] rounded-lg text-[10px] font-semibold border transition-colors ${
                        prefs.desktopIntervalMinutes === opt.minutes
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

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => updatePrefs({ includeQuran: !prefs.includeQuran })}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  prefs.includeQuran
                    ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] border-[#1C5A3C]/40'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] border-[var(--border-hairline)]'
                }`}
              >
                {prefs.includeQuran ? '✓ ' : ''}القراءة وفضلها (يوم+)
              </button>
              <button
                type="button"
                onClick={() => updatePrefs({ includeDhikr: !prefs.includeDhikr })}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  prefs.includeDhikr
                    ? 'bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] border-[#B88E3B]/40'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)] border-[var(--border-hairline)]'
                }`}
              >
                {prefs.includeDhikr ? '✓ ' : ''}حثّ على الذكر
              </button>
            </div>

            {notificationSupported && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleNativeNotifications()}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] font-semibold"
                >
                  <span>إشعارات الجهاز (والجوال مقفل / بالخلفية)</span>
                  <span className={`text-[11px] font-bold ${
                    permissionState === 'denied'
                      ? 'text-[#A62E2E] dark:text-[#F88A8A]'
                      : prefs.nativeNotifications
                      ? 'text-[#1C5A3C] dark:text-[#7FD1A6]'
                      : 'text-[var(--ink-muted)]'
                  }`}>
                    {permissionState === 'denied'
                      ? 'مرفوضة من المتصفح'
                      : prefs.nativeNotifications
                      ? 'فعال'
                      : 'متوقف'}
                  </span>
                </button>
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={async () => {
                      if (Notification.permission !== 'granted') {
                        const res = await Notification.requestPermission().catch(() => 'denied' as NotificationPermission);
                        setPermissionState(res);
                        if (res !== 'granted') {
                          setTestFeedback('يرجى السماح بالإشعارات من إعدادات المتصفح أولاً.');
                          return;
                        }
                        updatePrefs({ nativeNotifications: true, enabled: true });
                      }
                      if (prefsRef.current.soundEnabled) playGentleNotificationSound();
                      const ok = await sendDeviceNotification(
                        'تذكير تجريبي من رَتّل',
                        'الإشعارات فعّالة على جهازك — سبحان الله وبحمده، سبحان الله العظيم.',
                        'rattil-test-notification'
                      );
                      setTestFeedback(ok ? 'تم إرسال إشعار تجريبي لجهازك مع الصوت.' : 'تعذر إرسال الإشعار حالياً.');
                      window.setTimeout(() => setTestFeedback(''), 3500);
                    }}
                    className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-[10.5px] font-bold hover:opacity-90"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>إرسال إشعار تجريبي للجهاز</span>
                  </button>
                  {testFeedback && (
                    <span className="text-[10.5px] text-[var(--ink-secondary)] font-medium">
                      {testFeedback}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
              <span className="text-[11px] text-[var(--ink-muted)]">
                الأذكار المنجزة: <strong className="font-mono-num text-[var(--ink-primary)]">{prefs.dhikrDoneCount}</strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDaysAwayBanner('مضى يومٌ منذ آخر قراءة');
                    setAcknowledged(false);
                    setActiveReminder(pickVirtueReminder());
                    if (prefsRef.current.soundEnabled) playGentleNotificationSound();
                  }}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-[10px] font-bold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>معاينة غياب يوم+</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDaysAwayBanner('');
                    setAcknowledged(false);
                    const dhikr = GENTLE_REMINDERS.find((r) => r.kind === 'dhikr') || GENTLE_REMINDERS[0];
                    setActiveReminder(dhikr);
                    if (prefsRef.current.soundEnabled) playGentleNotificationSound();
                  }}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] text-[10px] font-bold"
                >
                  <Heart className="w-3.5 h-3.5" />
                  <span>معاينة ذكر</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

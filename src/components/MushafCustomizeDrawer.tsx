import { useEffect, useState } from 'react';
import {
  RotateCcw,
  X,
  Sun,
  Moon,
  Monitor,
  Globe,
  Timer,
  Palette,
  Sparkles,
  HardDrive,
  PlayCircle,
  ShieldCheck,
  Compass,
  Bell,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_LIGHT_CUSTOMIZATION,
  type MushafCustomization,
  type MushafEngine,
  type ThemeMode,
} from '../types/mushafReader';
import { SUPPORTED_LOCALES, type AppLocale } from '../i18n';
import {
  isPageFlipSoundEnabled,
  playPageFlipSound,
  setPageFlipSoundEnabled,
} from '../lib/pageFlipSound';
import { SourcesLicensesView } from './SourcesLicensesView';
import { TafsirDownloadsView } from './TafsirDownloadsView';
import { PWAInstallButton } from './PWAInstallButton';
import { IntroVideoModal } from './IntroVideoModal';

interface MushafCustomizeDrawerProps {
  open: boolean;
  onClose: () => void;
  engine: MushafEngine;
  onChangeEngine: (engine: MushafEngine) => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  custom: MushafCustomization;
  onChangeCustom: (next: MushafCustomization) => void;
  autoFlipEnabled: boolean;
  autoFlipSeconds: number;
  onToggleAutoFlip: () => void;
  onChangeAutoFlipSeconds: (sec: number) => void;
  locale: AppLocale;
  onChangeLocale: (loc: AppLocale) => void;
}

const COLOR_PRESETS: {
  id: string;
  label: string;
  pageBg: string;
  textColor: string;
  marginBg: string;
  bookmarkColor: string;
  highlightColor: string;
}[] = [
  {
    id: 'madinah-ivory',
    label: 'عاجي المدينة',
    pageBg: '#FBF4E1',
    textColor: '#161D18',
    marginBg: '#EFE5C8',
    bookmarkColor: '#B88E3B',
    highlightColor: '#EFE2BA',
  },
  {
    id: 'crisp-white',
    label: 'أبيض ناصع',
    pageBg: '#FFFFFF',
    textColor: '#121715',
    marginBg: '#F1F3F2',
    bookmarkColor: '#1C5A3C',
    highlightColor: '#E5EFEA',
  },
  {
    id: 'soft-sage',
    label: 'أخضر هادئ',
    pageBg: '#EEF5EE',
    textColor: '#132119',
    marginBg: '#DCE9DD',
    bookmarkColor: '#0E6B4E',
    highlightColor: '#D6EBDD',
  },
  {
    id: 'warm-sepia',
    label: 'ورق عتيق',
    pageBg: '#F2E5CA',
    textColor: '#2B2114',
    marginBg: '#E3D1AE',
    bookmarkColor: '#9A5B13',
    highlightColor: '#E7D1A4',
  },
];

const AUTO_FLIP_INTERVALS = [5, 10, 20, 30, 45, 60];

export function MushafCustomizeDrawer({
  open,
  onClose,
  engine,
  onChangeEngine,
  themeMode,
  onChangeThemeMode,
  custom,
  onChangeCustom,
  autoFlipEnabled,
  autoFlipSeconds,
  onToggleAutoFlip,
  onChangeAutoFlipSeconds,
  locale,
  onChangeLocale,
}: MushafCustomizeDrawerProps) {
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [flipSoundOn, setFlipSoundOn] = useState<boolean>(() => isPageFlipSoundEnabled());

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setFlipSoundOn(detail);
    };
    window.addEventListener('rattil:page-flip-sound-changed', handler);
    return () => window.removeEventListener('rattil:page-flip-sound-changed', handler);
  }, []);

  if (!open) return null;

  function updateField<K extends keyof MushafCustomization>(key: K, value: MushafCustomization[K]) {
    onChangeCustom({ ...custom, [key]: value });
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-start bg-black/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
      dir="rtl"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        aria-label="إعدادات المصحف وتخصيص الألوان"
        className="w-full max-w-md h-full bg-[var(--bg-surface)] text-[var(--ink-primary)] border-l border-[var(--border-hairline)] flex flex-col shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-[var(--accent-emerald)]" />
            <h2 className="text-base font-bold">التخصيص وإعدادات القراءة</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق لوحة التخصيص"
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--bg-subtle)] hover:opacity-85"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6 text-sm">
          {/* Rendering Engine */}
          <section className="space-y-2.5">
            <p className="text-xs font-bold text-[var(--ink-secondary)]">نسخة عرض المصحف</p>
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    id: 'qcf-v2',
                    title: 'مصحف المدينة الأصلي ١٥ سطراً (خطوط QCF V2)',
                    desc: 'خط عثمان طه الأصلي المحمّل ديناميكياً لكل صفحة، ١٥ سطراً مطابقة للنسخة المطبوعة، دقة فيكتور متناهية عند التكبير',
                  },
                  {
                    id: 'interactive',
                    title: 'المصحف التفاعلي ١٥ سطراً (تجويد + غريب + حفظ)',
                    desc: 'بنفس تنسيق مصحف المدينة ١٥ سطراً (QCF V2) تماماً مع ألوان التجويد الرسمية وغريب الكلمات ولفظ الجلالة وإخفاء الحفظ',
                  },
                  {
                    id: 'mutashabihat',
                    title: 'مصحف المتشابهات ١٥ سطراً (تلوين المتشابه فقط)',
                    desc: 'يلوّن العبارات المتشابهة في القرآن الكريم فقط دون ألوان التجويد، وعند الوقوف أو الضغط عليها تظهر جميع المواضع المتشابهة من السور والآيات',
                  },
                  {
                    id: 'maknon-hd',
                    title: 'مصحف مكنون المصوّر HD (حفص)',
                    desc: 'صفحات أصلية فائقة الدقة 1542×2074 من مستودع maknon/Quran',
                  },
                  {
                    id: 'maknon-std',
                    title: 'مصحف مكنون المصوّر (قياسي)',
                    desc: 'تحميل أسرع مع استهلاك بيانات أقل',
                  },
                ] as { id: MushafEngine; title: string; desc: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeEngine(opt.id)}
                  className={`text-right p-3 rounded-xl border transition-colors ${
                    engine === opt.id
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <p className="text-xs font-bold text-[var(--ink-primary)]">{opt.title}</p>
                  <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">{opt.desc}</p>
                </button>
              ))}
            </div>
          </section>

          {/* Theme Mode (Auto / Light / Dark) + Schedule */}
          <section className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
            <p className="text-xs font-bold text-[var(--ink-secondary)]">الوضع النهاري والليلي</p>
            <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[var(--bg-subtle)]">
              {(
                [
                  { id: 'auto', label: 'تلقائي', icon: Monitor },
                  { id: 'light', label: 'نهاري', icon: Sun },
                  { id: 'dark', label: 'ليلي', icon: Moon },
                ] as { id: ThemeMode; label: string; icon: typeof Sun }[]
              ).map((m) => {
                const Icon = m.icon;
                const active = themeMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChangeThemeMode(m.id)}
                    className={`flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-between gap-3 text-xs text-[var(--ink-secondary)] pt-1 cursor-pointer">
              <span>تفعيل الليلي تلقائياً ليلاً (بالساعة)</span>
              <input
                type="checkbox"
                checked={custom.autoNightBySchedule}
                onChange={(e) => updateField('autoNightBySchedule', e.target.checked)}
                className="w-4 h-4 accent-[#1C5A3C]"
              />
            </label>

            {custom.autoNightBySchedule && (
              <div className="flex items-center gap-3 text-xs bg-[var(--bg-subtle)] p-2.5 rounded-xl">
                <label className="flex items-center gap-1.5">
                  <span>من</span>
                  <input
                    type="number"
                    min={16}
                    max={23}
                    value={custom.autoNightStartHour}
                    onChange={(e) =>
                      updateField('autoNightStartHour', Math.max(16, Math.min(23, Number(e.target.value) || 19)))
                    }
                    className="w-12 px-1.5 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-center font-mono-num"
                  />
                  <span>:00</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <span>إلى</span>
                  <input
                    type="number"
                    min={3}
                    max={9}
                    value={custom.autoNightEndHour}
                    onChange={(e) =>
                      updateField('autoNightEndHour', Math.max(3, Math.min(9, Number(e.target.value) || 5)))
                    }
                    className="w-12 px-1.5 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-center font-mono-num"
                  />
                  <span>:00</span>
                </label>
              </div>
            )}
          </section>

          {/* Preset Palettes + Fine-grained Color Pickers */}
          <section className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[var(--ink-secondary)]">ألوان الصفحة والحواشي</p>
              <button
                type="button"
                onClick={() => onChangeCustom(DEFAULT_LIGHT_CUSTOMIZATION)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-emerald)] hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة الضبط</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    onChangeCustom({
                      ...custom,
                      pageBg: p.pageBg,
                      textColor: p.textColor,
                      marginBg: p.marginBg,
                      bookmarkColor: p.bookmarkColor,
                      highlightColor: p.highlightColor,
                    })
                  }
                  className="flex items-center gap-2 p-2.5 rounded-xl border border-[var(--border-hairline)] hover:border-[#1C5A3C]/50 transition-colors text-xs"
                >
                  <span
                    className="w-5 h-5 rounded-full border border-black/15 shrink-0"
                    style={{ backgroundColor: p.pageBg }}
                  />
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-1">
              {(
                [
                  { key: 'pageBg', label: 'لون الصفحة' },
                  { key: 'textColor', label: 'لون خط الآيات' },
                  { key: 'marginBg', label: 'خلفية الحواشي' },
                  { key: 'bookmarkColor', label: 'لون العلامة المرجعية' },
                  { key: 'highlightColor', label: 'لون تحديد الآية' },
                ] as { key: 'pageBg' | 'textColor' | 'marginBg' | 'bookmarkColor' | 'highlightColor'; label: string }[]
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-subtle)] text-xs"
                >
                  <span>{item.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-[11px] text-[var(--ink-muted)] uppercase">
                      {custom[item.key]}
                    </span>
                    <input
                      type="color"
                      value={custom[item.key]}
                      onChange={(e) => updateField(item.key, e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                    />
                  </div>
                </label>
              ))}
            </div>
          </section>

          {/* Element Color Highlighting */}
          <section className="space-y-2.5 border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink-secondary)]">
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-brass)]" />
              <span>التمييز اللوني لعناصر النص (النص التفاعلي)</span>
            </div>
            {(
              [
                { key: 'highlightTajweed', label: 'أحكام التجويد (مد، غنة، قلقلة، إخفاء، إدغام)' },
                { key: 'highlightGharib', label: 'غريب كلمات القرآن (مع إظهار معناها)' },
                { key: 'highlightAllahName', label: 'لفظ الجلالة (الله / لله)' },
                { key: 'highlightSajda', label: 'مواضع السجدة (۩)' },
              ] as {
                key: 'highlightTajweed' | 'highlightGharib' | 'highlightAllahName' | 'highlightSajda';
                label: string;
              }[]
            ).map((opt) => (
              <label
                key={opt.key}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] text-xs cursor-pointer"
              >
                <span>{opt.label}</span>
                <input
                  type="checkbox"
                  checked={custom[opt.key]}
                  onChange={(e) => updateField(opt.key, e.target.checked)}
                  className="w-4 h-4 accent-[#1C5A3C]"
                />
              </label>
            ))}
          </section>

          {/* Auto-Flip Timer */}
          <section className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink-secondary)]">
                <Timer className="w-4 h-4 text-[var(--accent-emerald)]" />
                <span>التقليب التلقائي للصفحات</span>
              </div>
              <button
                type="button"
                onClick={onToggleAutoFlip}
                className={`min-h-[32px] px-3 rounded-lg text-xs font-medium ${
                  autoFlipEnabled
                    ? 'bg-[#1C5A3C] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                }`}
              >
                {autoFlipEnabled ? 'مفعّل' : 'متوقف'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {AUTO_FLIP_INTERVALS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChangeAutoFlipSeconds(sec)}
                  className={`min-w-[48px] min-h-[34px] px-2.5 rounded-lg text-xs font-mono-num border ${
                    autoFlipSeconds === sec
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[var(--accent-emerald)] font-semibold'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {sec}ث
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !flipSoundOn;
                setFlipSoundOn(next);
                setPageFlipSoundEnabled(next);
                if (next) playPageFlipSound('next', true);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] text-xs hover:opacity-90 transition-opacity"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                {flipSoundOn ? (
                  <Volume2 className="w-4 h-4 text-[var(--accent-emerald)]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[var(--ink-muted)]" />
                )}
                <span>صوت تقليب الورق</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold ${
                  flipSoundOn
                    ? 'bg-[#1C5A3C] text-white'
                    : 'bg-[var(--bg-surface)] text-[var(--ink-muted)] border border-[var(--border-hairline)]'
                }`}
              >
                {flipSoundOn ? 'مفعّل' : 'مكتوم'}
              </span>
            </button>
          </section>

          {/* Multi-language Ready Architecture */}
          <section className="space-y-2.5 border-t border-[var(--border-hairline)] pt-5 pb-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink-secondary)]">
              <Globe className="w-4 h-4 text-[var(--accent-emerald)]" />
              <span>لغة الواجهة (جاهز للغات متعددة)</span>
            </div>
            <div className="space-y-1.5">
              {SUPPORTED_LOCALES.map((loc) => (
                <button
                  key={loc.code}
                  type="button"
                  disabled={!loc.ready}
                  onClick={() => onChangeLocale(loc.code)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs ${
                    locale === loc.code
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] font-semibold'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50'
                  } ${!loc.ready ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <span>{loc.label}</span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {loc.ready ? 'مفعّلة' : loc.progressNote}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Offline Downloads & Sources / Licenses */}
          <section className="space-y-2 border-t border-[var(--border-hairline)] pt-5 pb-4">
            <p className="text-xs font-bold text-[var(--ink-secondary)]">المصادر والتحميلات</p>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setDownloadsOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-xs font-semibold transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[var(--accent-emerald)]" />
                <span>التحميلات (التفاسير بدون اتصال)</span>
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">الطبري، القرطبي، الميسّر، السعدي</span>
            </button>
            <button
              type="button"
              onClick={() => setSourcesOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-xs font-semibold transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--accent-emerald)]" />
                <span>المصادر والتراخيص</span>
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">التحقق والمراجع</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('rattil:start-tour'));
                }, 120);
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)]/70 hover:bg-[var(--bg-accent-soft)] text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Compass className="w-4 h-4" />
                <span>الجولة التفاعلية العملية</span>
              </span>
              <span className="text-[11px] opacity-85">شرح على الشاشة</span>
            </button>
            <button
              type="button"
              onClick={() => setIntroOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-xs font-semibold transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <PlayCircle className="w-4 h-4 text-[var(--accent-emerald)]" />
                <span>التعريف بالتطبيق وتثبيته</span>
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">فيديو التعريف والتثبيت</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('rattil:open-reminder-settings'));
                }, 120);
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-subtle)] text-xs font-semibold transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#B88E3B]" />
                <span>إشعارات التذكير والذكر</span>
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">تخصيص / إيقاف</span>
            </button>
          </section>
        </div>
      </aside>

      <TafsirDownloadsView open={downloadsOpen} onClose={() => setDownloadsOpen(false)} />
      <SourcesLicensesView open={sourcesOpen} onClose={() => setSourcesOpen(false)} />
      <IntroVideoModal open={introOpen} onClose={() => setIntroOpen(false)} />
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Menu,
  Mic,
  Moon,
  PlayCircle,
  X,
} from 'lucide-react';
import { toArabicDigits } from '../lib/tajweed';

export const TOUR_SEEN_KEY = 'rattil_tour_seen_v1';

export function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

interface TourStep {
  id: string;
  section: string;
  title: string;
  body: string;
  tip?: string;
  selector?: string;
  icon: typeof Compass;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    section: 'البداية',
    title: 'أهلًا بك في رَتّل — المحفظ الذكي',
    body: 'جولة تعريفية سريعة على الواجهة الحقيقية تستعرض معك جميع مميزات التطبيق: القراءة بكتاب مفتوح واقعي، نسخ المصحف، التجويد، التسميع الحي، المتشابهات، التفاسير الأربعة، وخرائط الربط.',
    tip: 'يمكنك تخطي الجولة في أي لحظة، أو إعادتها لاحقًا من القائمة ← التخصيص وإعدادات القراءة.',
    icon: Compass,
  },
  {
    id: 'menu',
    section: 'القائمة الرئيسية',
    title: 'مركز التحكم الكامل بالتلاوة والحفظ',
    body: 'من هذه القائمة تصل إلى: الفهارس والبحث العثماني، الحفظ والتسميع الحي، الاستماع واختيار القارئ، نسخ المصحف والألوان، علامات الصفحات، إشعارات الذكر والورد، وحسابك والمزامنة.',
    tip: 'يمكنك أيضًا تشغيل التلاوة أو فتح لوحة التحفيظ والاختبار مباشرة من داخل القائمة.',
    selector: '[data-tour="main-menu"]',
    icon: Menu,
  },
  {
    id: 'index',
    section: 'الفهارس والبحث',
    title: 'الانتقال الفوري والبحث بالرسم العثماني',
    body: 'اضغط على اسم السورة ورقم الصفحة للتنقل السريع عبر فهارس السور (١١٤)، الأجزاء (٣٠)، الركوعات (٥٥٦)، الصفحات (٦٠٤)، البحث في الآيات، ومعلومات السورة وأسباب النزول.',
    selector: '[data-tour="surah-indicator"]',
    icon: BookOpen,
  },
  {
    id: 'edition',
    section: 'نسخ المصحف',
    title: 'أربع نسخ متقنة بضغطة واحدة',
    body: 'بدّل فورًا بين: المصحف التفاعلي ١٥ سطراً (ألوان التجويد الرسمية وغريب الكلمات ولفظ الجلالة)، مصحف المتشابهات (تلوين العبارات المتكررة فقط)، مصحف المدينة الأصلي (QCF V2)، والمصحف المصوّر HD.',
    selector: '[data-tour="edition-menu"]',
    icon: BookOpenText,
  },
  {
    id: 'openbook',
    section: 'تجربة القراءة',
    title: 'كتاب مفتوح واقعي وتقليب طبيعي للورق',
    body: 'تُعرض الصفحات داخل كتاب مفتوح بخياطة وسطية وحركة تقليب ورق طبيعية ثابتة عند المنتصف مع صوت تقليب ورقي هادئ يمكنك كتمه أو تفعيله من إعدادات التخصيص.',
    tip: 'اسحب الصفحة يمينًا أو يسارًا للتقليب، أو خصّص ألوان الورق والخط بما يريح عينيك.',
    selector: '[data-tour="mushaf-canvas"]',
    icon: BookOpen,
  },
  {
    id: 'utilities',
    section: 'العرض والمظهر',
    title: 'صفحتان متجاورتان وملء الشاشة والوضع الليلي',
    body: 'بدّل بين صفحة واحدة أو صفحتين متجاورتين، فعّل وضع ملء الشاشة للتركيز، واختر المظهر النهاري أو الليلي أو التلقائي مع إمكانية جدولة الوضع الليلي وزوم القراءة والتقليب التلقائي.',
    selector: '[data-tour="utility-controls"]',
    icon: Columns2,
  },
  {
    id: 'ayah',
    section: 'التفسير والربط',
    title: 'المس أي آية للتفسير والمتشابهات والربط',
    body: 'عند الضغط على أي آية تفتح لك: التفاسير الأربعة المعتمدة (الميسّر، السعدي، الطبري، القرطبي)، المعنى والقصة والمفردات، المتشابهات، خريطة الربط القابلة للتصدير بصيغة Word أو PDF، وبطاقة مشاركة الآية.',
    tip: 'في وضع ملء الشاشة يختفي الشريط العلوي تلقائيًا؛ المس أعلى الشاشة أو حافتها لإظهاره.',
    selector: '[data-tour="mushaf-canvas"]',
    icon: BookOpenText,
  },
  {
    id: 'tasmi',
    section: 'التسميع الصوتي',
    title: 'التسميع الحي على صفحة فارغة والتكرار',
    body: 'افتح القائمة لتفعيل التسميع الحي كلمة بكلمة بحيث تظهر الآيات فور نطقك مع رصد الخطأ والتجاوز، أو استخدم أوضاع الإخفاء التتابعي والفراغات والتسميع الكتابي والتسجيل الصوتي الكامل.',
    selector: '[data-tour="main-menu"]',
    icon: Mic,
  },
  {
    id: 'audio',
    section: 'الاستماع والمراجعة',
    title: 'سرعات القراءة، الورد اليومي، والعمل بدون إنترنت',
    body: 'اختر القارئ المفضل مع ٦ سرعات قراءة (٠٫٧٥× إلى ١٫٥×) وتكرار الآيات، وحمّل التفاسير للاستخدام بدون اتصال، وفعّل إشعارات الذكر والورد اليومي وتثبيت التطبيق على جهازك مع المزامنة السحابية.',
    icon: AudioLines,
  },
  {
    id: 'done',
    section: 'الختام',
    title: 'أنت الآن جاهز لرحلتك مع رَتّل',
    body: 'ابدأ القراءة والحفظ مباشرة، أو شاهد العرض الدعائي المصوّر الذي يلخص جميع المميزات في دقائق معدودة، أو ثبّت التطبيق على شاشة جهازك ليبقى معك دائمًا.',
    icon: Moon,
  },
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface InteractiveTourProps {
  open: boolean;
  onClose: () => void;
  onOpenVideo: () => void;
}

export function InteractiveTour({ open, onClose, onOpenVideo }: InteractiveTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const progressRatio = (stepIndex + 1) / TOUR_STEPS.length;

  const finishTour = useCallback(() => {
    markTourSeen();
    setStepIndex(0);
    onClose();
  }, [onClose]);

  const measureTarget = useCallback(() => {
    if (!open || !step.selector) {
      setRect(null);
      return;
    }
    const el = document.querySelector(step.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) {
      setRect(null);
      return;
    }
    const isCanvas = step.id === 'ayah' || step.id === 'openbook';
    const pad = isCanvas ? 0 : 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rawTop = Math.max(4, r.top - pad);
    const rawLeft = Math.max(4, r.left - pad);
    const rawWidth = Math.min(vw - rawLeft - 4, r.width + pad * 2);
    const rawHeight = Math.min(vh - rawTop - 4, r.height + pad * 2);
    setRect({
      top: isCanvas ? Math.max(60, r.top + 10) : rawTop,
      left: isCanvas ? Math.max(14, Math.min(vw - 14, r.left + 14)) : rawLeft,
      width: isCanvas ? Math.max(120, Math.min(vw - 28, r.width - 28)) : rawWidth,
      height: isCanvas ? Math.max(130, Math.min(vh * 0.5, r.height - 20)) : rawHeight,
    });
  }, [open, step]);

  // Keep QuranFirstShell top toolbar visible while tour is running
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('rattil:tour-state', { detail: { active: open } }));
    return () => {
      window.dispatchEvent(new CustomEvent('rattil:tour-state', { detail: { active: false } }));
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(measureTarget, 80);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, stepIndex, measureTarget]);

  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  // RTL Keyboard shortcuts: ArrowLeft = Next, ArrowRight = Prev, Escape = Skip
  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        finishTour();
      } else if (ev.key === 'ArrowLeft') {
        setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
      } else if (ev.key === 'ArrowRight') {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, finishTour]);

  if (!open) return null;

  const Icon = step.icon;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const isCanvasTarget = step.id === 'ayah' || step.id === 'openbook';
  const placeBottom = rect ? isCanvasTarget || rect.top + rect.height / 2 < vh * 0.45 : false;

  const cardPositionClass = rect
    ? placeBottom
      ? 'bottom-4 sm:bottom-7'
      : 'top-16 sm:top-20'
    : 'top-1/2 -translate-y-1/2';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[95] pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label="الجولة التعريفية التفاعلية لتطبيق رَتّل"
    >
      {/* Dimmed backdrop OR live spotlight cutout */}
      {rect ? (
        <div
          aria-hidden="true"
          onClick={finishTour}
          className="fixed rounded-2xl border-2 border-[#E8C57B] transition-all duration-300 ease-out pointer-events-auto"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 9999px rgba(6, 24, 18, 0.66)',
          }}
        >
          <span className="tour-spotlight-ring absolute -inset-1.5 rounded-[18px] border border-[#E8C57B]/55 pointer-events-none" />
        </div>
      ) : (
        <div
          aria-hidden="true"
          onClick={finishTour}
          className="fixed inset-0 bg-[#061812]/68 backdrop-blur-[2px]"
        />
      )}

      {/* Redesigned Floating Coach-Mark Card */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 ${cardPositionClass} z-[96] w-[min(94vw,460px)] rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden animate-fade-in`}
      >
        {/* Top Compositor-Only Progress Rail */}
        <div className="relative h-1 w-full bg-[var(--bg-subtle)] overflow-hidden" aria-hidden="true">
          <div
            className="absolute inset-y-0 right-0 w-full bg-[#1C5A3C] dark:bg-[#7FD1A6] origin-right transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>

        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Header Row: Section Metadata + Skip */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" />
              </span>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] truncate">
                <span className="font-bold text-[#1C5A3C] dark:text-[#7FD1A6] whitespace-nowrap">
                  {step.section}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num whitespace-nowrap">
                  {toArabicDigits(stepIndex + 1)} من {toArabicDigits(TOUR_STEPS.length)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={finishTour}
              aria-label="تخطي وإغلاق الجولة التعريفية"
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] whitespace-nowrap shrink-0"
            >
              <span>تخطي</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Editorial Title & Body */}
          <div className="space-y-1.5">
            <h2 className="text-sm sm:text-base font-bold text-[var(--ink-primary)] leading-snug text-balance">
              {step.title}
            </h2>
            <p className="text-xs sm:text-[13px] text-[var(--ink-secondary)] leading-relaxed">
              {step.body}
            </p>
            {step.tip && (
              <p className="text-[11px] text-[#1C5A3C] dark:text-[#7FD1A6] bg-[var(--bg-accent-soft)]/70 rounded-xl px-3 py-2 leading-relaxed">
                {step.tip}
              </p>
            )}
          </div>

          {/* Interactive Step Jump Bar */}
          <div
            className="flex items-center justify-center gap-1 pt-0.5"
            aria-label="الانتقال إلى خطوة محددة"
          >
            {TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`الخطوة ${toArabicDigits(idx + 1)}: ${s.section}`}
                onClick={() => setStepIndex(idx)}
                className={`h-1.5 rounded-full transition-all duration-200 ${
                  idx === stepIndex
                    ? 'w-6 bg-[#1C5A3C] dark:bg-[#7FD1A6]'
                    : idx < stepIndex
                      ? 'w-2 bg-[#1C5A3C]/45 dark:bg-[#7FD1A6]/50 hover:bg-[#1C5A3C]/70'
                      : 'w-2 bg-[var(--border-strong)] hover:bg-[var(--ink-muted)]'
                }`}
              />
            ))}
          </div>

          {/* Footer Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-1.5">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق</span>
                </button>
              )}
              {(isFirst || isLast) && (
                <button
                  type="button"
                  onClick={() => {
                    finishTour();
                    onOpenVideo();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>العرض الدعائي</span>
                </button>
              )}
            </div>

            {isLast ? (
              <button
                type="button"
                onClick={finishTour}
                className="inline-flex items-center justify-center min-h-[38px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E] whitespace-nowrap shrink-0"
              >
                ابدأ القراءة الآن
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
                className="inline-flex items-center gap-1 min-h-[38px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E] whitespace-nowrap shrink-0"
              >
                <span>التالي</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

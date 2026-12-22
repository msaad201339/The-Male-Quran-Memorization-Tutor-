import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Menu,
  PlayCircle,
  Sparkles,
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
  title: string;
  body: string;
  tip?: string;
  selector?: string;
  icon: typeof Compass;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'أهلًا بك في المحفظ الذكي',
    body: 'هذه جولة عملية قصيرة على الشاشة الحقيقية توضّح لك كيف تستخدم المصحف، الفهارس، التفسير المعتمد، وخرائط الربط الجاهزة فورًا دون انتظار.',
    tip: 'يمكنك تخطي الجولة في أي لحظة أو إعادتها لاحقًا من القائمة ← التخصيص.',
    icon: Sparkles,
  },
  {
    id: 'menu',
    title: 'القائمة الرئيسية وأدوات التلاوة',
    body: 'من هنا تصل إلى الفهارس والبحث، تشغيل التلاوة واختيار القارئ وسرعة القراءة، التسميع الحي على صفحة فارغة، إخفاء الكلمات للحفظ، والإعدادات والتحميلات.',
    tip: 'جرّب فتحها بعد انتهاء الجولة لضبط القارئ أو تحميل التفاسير بدون اتصال.',
    selector: '[data-tour="main-menu"]',
    icon: Menu,
  },
  {
    id: 'index',
    title: 'السورة والصفحة والفهرس السريع',
    body: 'اضغط على اسم السورة ورقم الصفحة للانتقال الفوري بين السور (١١٤)، الأجزاء (٣٠)، الركوعات (٥٥٦)، الصفحات (٦٠٤)، والبحث في آيات القرآن الكريم.',
    selector: '[data-tour="surah-indicator"]',
    icon: Compass,
  },
  {
    id: 'edition',
    title: 'نسخة المصحف وأنماط العرض',
    body: 'بدّل بضغطة واحدة بين: المصحف التفاعلي ١٥ سطراً (ألوان التجويد والغريب)، مصحف المتشابهات لتلوين المتشابه فقط، مصحف المدينة الأصلي QCF V2، أو المصحف المصوّر HD.',
    selector: '[data-tour="edition-menu"]',
    icon: BookOpen,
  },
  {
    id: 'utilities',
    title: 'عرض صفحتين وملء الشاشة والوضع الليلي',
    body: 'اعرض صفحتين متجاورتين على الشاشات العريضة، وفعّل ملء الشاشة للتركيز في القراءة، وبدّل بين الوضع النهاري والليلي المريح للعين.',
    selector: '[data-tour="utility-controls"]',
    icon: Columns2,
  },
  {
    id: 'ayah',
    title: 'اضغط على أي آية للتفسير والربط',
    body: 'عند لمس أي آية تظهر لك أدواتها مباشرة: التفسير المعتمد (الميسّر، السعدي، الطبري، القرطبي)، المتشابهات اللفظية، النسخ والمشاركة، بالإضافة إلى خريطة الربط والمعنى والقصة والمفردات والتجويد الجاهزة محليًا لجميع السور (١١٤) والصفحات (٦٠٤).',
    tip: 'للقراءة بملء الشاشة يختفي الشريط العلوي تلقائيًا؛ المس أعلى الشاشة أو حافة الصفحة لإظهاره.',
    selector: '[data-tour="mushaf-canvas"]',
    icon: BookOpenText,
  },
  {
    id: 'done',
    title: 'جاهز للانطلاق!',
    body: 'تستطيع الآن تلاوة القرآن وحفظه ومراجعته بسهولة سواء بالإنترنت أو بدونه. إذا أردت مشاهدة ملخص مصوّر لجميع الأقسام اضغط على زر الفيديو بالأسفل.',
    icon: PlayCircle,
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
    // Clamp large canvas target so spotlight stays pleasing on screen
    const pad = step.id === 'ayah' ? 0 : 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rawTop = Math.max(4, r.top - pad);
    const rawLeft = Math.max(4, r.left - pad);
    const rawWidth = Math.min(vw - rawLeft - 4, r.width + pad * 2);
    const rawHeight = Math.min(vh - rawTop - 4, r.height + pad * 2);
    setRect({
      top: step.id === 'ayah' ? Math.max(62, r.top + 12) : rawTop,
      left: step.id === 'ayah' ? Math.max(16, Math.min(vw - 16, r.left + 16)) : rawLeft,
      width: step.id === 'ayah' ? Math.max(120, Math.min(vw - 32, r.width - 32)) : rawWidth,
      height: step.id === 'ayah' ? Math.max(140, Math.min(vh * 0.56, r.height - 24)) : rawHeight,
    });
  }, [open, step]);

  // Notify QuranFirstShell to keep its auto-hiding top toolbar visible during tour
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('rattil:tour-state', { detail: { active: open } }));
    return () => {
      window.dispatchEvent(new CustomEvent('rattil:tour-state', { detail: { active: false } }));
    };
  }, [open]);

  // Re-measure target rect cleanly when step changes or viewport resizes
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

  // Reset step whenever reopened
  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  // Keyboard navigation (RTL: ArrowLeft = Next, ArrowRight = Prev, Escape = Skip)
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
  const placeBottom = rect ? rect.top + rect.height / 2 < vh * 0.45 : false;

  const cardPositionClass = rect
    ? placeBottom
      ? 'bottom-5 sm:bottom-8'
      : 'top-16 sm:top-20'
    : 'top-1/2 -translate-y-1/2';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[95] pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label="الجولة التفاعلية العملية لتطبيق المحفظ الذكي"
    >
      {/* Dimmed backdrop OR crisp animated spotlight cutout */}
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
            boxShadow: '0 0 0 9999px rgba(7, 26, 20, 0.62)',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          onClick={finishTour}
          className="fixed inset-0 bg-[#071A14]/65 backdrop-blur-[2px]"
        />
      )}

      {/* Floating Coach-Mark Card */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 ${cardPositionClass} z-[96] w-[min(94vw,430px)] rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl p-4 sm:p-5 space-y-3.5 animate-fade-in`}
      >
        {/* Top Row: Step Counter + Skip */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4" />
            </span>
            <span className="text-[11px] font-semibold text-[var(--ink-muted)] font-mono-num">
              الخطوة {toArabicDigits(stepIndex + 1)} من {toArabicDigits(TOUR_STEPS.length)}
            </span>
          </div>
          <button
            type="button"
            onClick={finishTour}
            aria-label="إغلاق الجولة التفاعلية"
            className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            <span>تخطي</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Title & Body */}
        <div className="space-y-1.5">
          <h2 className="text-sm sm:text-base font-bold text-[var(--ink-primary)] leading-snug">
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

        {/* Progress Dots */}
        <div className="flex items-center justify-center gap-1.5 pt-0.5" aria-hidden="true">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              tabIndex={-1}
              onClick={() => setStepIndex(idx)}
              className={`h-1.5 rounded-full transition-all ${
                idx === stepIndex
                  ? 'w-5 bg-[#1C5A3C] dark:bg-[#7FD1A6]'
                  : idx < stepIndex
                    ? 'w-1.5 bg-[#1C5A3C]/45 dark:bg-[#7FD1A6]/50'
                    : 'w-1.5 bg-[var(--border-strong)]'
              }`}
            />
          ))}
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs font-semibold hover:opacity-90"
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
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:opacity-90"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                <span>الفيديو التعريفي</span>
              </button>
            )}
          </div>

          {isLast ? (
            <button
              type="button"
              onClick={finishTour}
              className="inline-flex items-center justify-center min-h-[38px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E]"
            >
              ابدأ القراءة الآن
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
              className="inline-flex items-center gap-1 min-h-[38px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E]"
            >
              <span>التالي</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import {
  BookOpen,
  HardDrive,
  Mic,
  PlayCircle,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';

export const INTRO_VIDEO_SEEN_KEY = 'rattil_intro_seen_v1';

export function markIntroVideoSeen(): void {
  try {
    localStorage.setItem(INTRO_VIDEO_SEEN_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function hasSeenIntroVideo(): boolean {
  try {
    return localStorage.getItem(INTRO_VIDEO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

interface IntroVideoModalProps {
  open: boolean;
  onClose: () => void;
}

const HIGHLIGHTS = [
  { icon: BookOpen, text: 'مصحف المدينة والأجزاء والركوعات (٥٥٦) بالرسم العثماني المحلي' },
  { icon: HardDrive, text: 'تفاسير معتمدة (الطبري، القرطبي، الميسّر، السعدي) للتحميل بدون اتصال' },
  { icon: Mic, text: 'تلاوة صوتية لمشاهير القرّاء وتسميع ومراجعة وحفظ ذكي' },
  { icon: WifiOff, text: 'تطبيق PWA يعمل بدون اتصال مع نسخ ومشاركة الآيات الموثقة' },
];

export function IntroVideoModal({ open, onClose }: IntroVideoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoError, setVideoError] = useState(false);

  if (!open) return null;

  function handleClose() {
    markIntroVideoSeen();
    onClose();
  }

  function handleReplay() {
    const v = videoRef.current;
    if (!v) return;
    setVideoError(false);
    v.currentTime = 0;
    void v.play().catch(() => {
      // user can press play manually
    });
  }

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-5 animate-fade-in"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="الفيديو التعريفي لتطبيق المحفظ الذكي"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <PlayCircle className="w-5 h-5 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                مرحبًا بك في المحفظ الذكي
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                جولة تعريفية سريعة بخدمات التطبيق (يمكنك الرجوع إليها من الإعدادات)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق الفيديو التعريفي"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:opacity-85 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Video Container */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-[#073834] border border-[var(--border-hairline)] aspect-video">
            {videoError ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#FBF4E1] space-y-2">
                <img
                  src="/og-image.png"
                  alt="المحفظ الذكي"
                  className="max-h-36 rounded-lg object-contain opacity-90"
                />
                <p className="text-xs opacity-85">
                  تعذر تشغيل الفيديو حالياً (تحقق من الاتصال بالإنترنت). يمكنك استعراض أبرز خدمات التطبيق أدناه.
                </p>
              </div>
            ) : (
              <video
                ref={videoRef}
                src="/intro.mp4"
                poster="/og-image.png"
                controls
                autoPlay
                muted
                playsInline
                preload="metadata"
                onError={() => setVideoError(true)}
                className="w-full h-full object-cover"
              >
                متصفحك لا يدعم تشغيل الفيديو.
              </video>
            )}
          </div>

          {/* Concise App Highlights */}
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[var(--ink-secondary)]">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.text}
                  className="flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-2.5"
                >
                  <Icon className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{item.text}</span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={handleReplay}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة التشغيل</span>
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center justify-center min-h-[38px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E]"
          >
            تخطي وابدأ الاستخدام
          </button>
        </div>
      </div>
    </div>
  );
}

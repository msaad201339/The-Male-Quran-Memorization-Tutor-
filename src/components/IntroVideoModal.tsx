import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  Compass,
  Download,
  Eye,
  EyeOff,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AI_GENERATION_TRANSPARENCY, APP_REFERENCE_GROUPS } from '../data/appReferences';

export const INTRO_VIDEO_SEEN_KEY = 'rattil_intro_seen_v1';
export const INTRO_HIDE_ON_OPEN_KEY = 'rattil_intro_hide_on_open_v2';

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

export function shouldAutoShowIntroVideos(): boolean {
  try {
    return localStorage.getItem(INTRO_HIDE_ON_OPEN_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setHideIntroOnOpen(hide: boolean): void {
  try {
    localStorage.setItem(INTRO_HIDE_ON_OPEN_KEY, hide ? '1' : '0');
    if (hide) {
      localStorage.setItem(INTRO_VIDEO_SEEN_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

type VideoTabId = 'intro' | 'install' | 'references';

interface VideoChapter {
  label: string;
  time: number;
}

interface GuideVideoItem {
  id: 'intro' | 'install';
  tabLabel: string;
  title: string;
  subtitle: string;
  src: string;
  downloadName: string;
  chapters: VideoChapter[];
}

const GUIDE_VIDEOS: GuideVideoItem[] = [
  {
    id: 'intro',
    tabLabel: 'التعريف بالتطبيق',
    title: 'التعريف بتطبيق رَتّل — المحفظ الذكي للقرآن الكريم',
    subtitle: 'جولة مصورة في المصحف والاستماع والحفظ والتسميع والمتشابهات والتفسير والربط',
    src: '/assets/aistudio/______________9b89433b.mp4',
    downloadName: 'rattil-app-intro.mp4',
    chapters: [
      { label: 'المقدمة', time: 0 },
      { label: 'المصحف والفهارس', time: 8.5 },
      { label: 'الاستماع والتكرار', time: 18 },
      { label: 'الحفظ والتسميع', time: 25.5 },
      { label: 'المتشابهات', time: 36 },
      { label: 'التفسير والربط', time: 43 },
      { label: 'الورد والمراجعة', time: 50 },
    ],
  },
  {
    id: 'install',
    tabLabel: 'تثبيت التطبيق',
    title: 'طريقة تثبيت تطبيق رَتّل على الجوال والكمبيوتر',
    subtitle: 'شرح عملي خطوة بخطوة للتثبيت من المتصفح على أندرويد وآيفون والكمبيوتر',
    src: '/assets/aistudio/___________________21423089.mp4',
    downloadName: 'rattil-install-guide.mp4',
    chapters: [
      { label: 'المقدمة', time: 0 },
      { label: 'أندرويد (كروم)', time: 8 },
      { label: 'آيفون (سفاري)', time: 26 },
      { label: 'الكمبيوتر (كروم)', time: 37 },
      { label: 'جاهز للاستخدام', time: 54 },
    ],
  },
];

interface IntroVideoModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: VideoTabId;
}

export function IntroVideoModal({
  open,
  onClose,
  initialTab = 'intro',
}: IntroVideoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [activeTab, setActiveTab] = useState<VideoTabId>(initialTab);
  const [videoError, setVideoError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [hideOnOpen, setHideOnOpen] = useState<boolean>(() => !shouldAutoShowIntroVideos());

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setVideoError(false);
    setCurrentTime(0);
    setHideOnOpen(!shouldAutoShowIntroVideos());
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeVideo =
    activeTab === 'install' ? GUIDE_VIDEOS[1] : GUIDE_VIDEOS[0];
  const isReferencesTab = activeTab === 'references';

  function switchTab(nextId: VideoTabId) {
    if (nextId === activeTab) return;
    setActiveTab(nextId);
    setVideoError(false);
    setCurrentTime(0);
    if (nextId === 'references') {
      // Pause video cleanly when opening the written references catalog
      videoRef.current?.pause();
      return;
    }
    // Switching explicitly counts as a user gesture, so try playing with sound on.
    setIsMuted(false);
    window.setTimeout(() => {
      const v = videoRef.current;
      if (!v) return;
      v.muted = false;
      v.currentTime = 0;
      void v.play().catch(() => {
        // Fallback silently if browser blocks playback
      });
    }, 40);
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

  function handleToggleMute() {
    const v = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (!v) return;
    v.muted = nextMuted;
    if (!nextMuted && v.paused) {
      void v.play().catch(() => {
        // ignore
      });
    }
  }

  function handleJumpTo(time: number) {
    const v = videoRef.current;
    if (!v) return;
    setVideoError(false);
    v.muted = false;
    setIsMuted(false);
    v.currentTime = time;
    void v.play().catch(() => {
      // user can press play manually
    });
  }

  function handleDontShowAgainClick() {
    if (!hideOnOpen) {
      setHideIntroOnOpen(true);
      setHideOnOpen(true);
      onClose();
    } else {
      setHideIntroOnOpen(false);
      setHideOnOpen(false);
    }
  }

  const activeChapterIdx = activeVideo.chapters.reduce((best, ch, idx) => {
    return currentTime + 0.4 >= ch.time ? idx : best;
  }, 0);

  return (
    <div
      dir="rtl"
      data-floating-bar="true"
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-5 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="التعريف بالتطبيق وتثبيته"
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <PlayCircle className="w-5 h-5 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                التعريف بالتطبيق وتثبيته
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                {isReferencesTab
                  ? 'جميع المراجع والكتب العلمية وكتب الحديث المعتمدة داخل التطبيق'
                  : activeVideo.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الفيديو"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:opacity-85 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher Tabs: Intro · Install · App References */}
        <div className="px-4 sm:px-5 pt-3 pb-2 shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]/60">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {GUIDE_VIDEOS.map((vid) => {
              const active = vid.id === activeTab;
              const Icon = vid.id === 'intro' ? PlayCircle : Smartphone;
              return (
                <button
                  key={vid.id}
                  type="button"
                  onClick={() => switchTab(vid.id)}
                  className={`flex items-center justify-center gap-1.5 min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors touch-manipulation ${
                    active
                      ? 'bg-[#1C5A3C] text-white border-[#1C5A3C] shadow-sm'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span className="truncate">{vid.tabLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => switchTab('references')}
              className={`flex items-center justify-center gap-1.5 min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors touch-manipulation ${
                isReferencesTab
                  ? 'bg-[#1C5A3C] text-white border-[#1C5A3C] shadow-sm'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">مراجع التطبيق</span>
            </button>
          </div>
        </div>

        {/* Body: Video Player OR Scientific References Catalog */}
        {isReferencesTab ? (
          <div className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {/* Key Transparency Notice: Certified References vs Machine Generation */}
            <section className="rounded-xl bg-amber-50/85 dark:bg-amber-950/30 border border-amber-300/75 dark:border-amber-700/60 p-3.5 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h3>{AI_GENERATION_TRANSPARENCY.heading}</h3>
              </div>
              <div className="space-y-1.5 leading-relaxed text-amber-950/90 dark:text-amber-100/90">
                {AI_GENERATION_TRANSPARENCY.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            </section>

            {/* All Verified Reference Groups */}
            {APP_REFERENCE_GROUPS.map((group) => (
              <section
                key={group.id}
                className="rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-3.5 space-y-2.5"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm text-[#1C5A3C] dark:text-[#7FD1A6]">
                    {group.id === 'hadith' ? (
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                    ) : (
                      <BookOpen className="w-4 h-4 shrink-0" />
                    )}
                    <h3>{group.heading}</h3>
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)] leading-snug">
                    {group.subtitle}
                  </p>
                </div>

                <ul className="space-y-2">
                  {group.items.map((item) => (
                    <li
                      key={item.title}
                      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 text-xs space-y-1"
                    >
                      <p className="font-bold text-[var(--ink-primary)]">{item.title}</p>
                      <p className="text-[11px] font-semibold text-[#9C762F] dark:text-[#E8C57B]">
                        {item.authorOrSource}
                      </p>
                      <p className="text-[11px] text-[var(--ink-secondary)] leading-relaxed">
                        {item.role}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <div className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5">
          <div className="relative rounded-xl overflow-hidden bg-[#073834] border border-[var(--border-hairline)] aspect-video shadow-sm">
            {videoError ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#FBF4E1] space-y-2">
                <img
                  src="/og-image.png"
                  alt="تطبيق رَتّل - المحفظ الذكي"
                  className="max-h-36 rounded-lg object-contain opacity-90"
                />
                <p className="text-xs opacity-85">
                  تعذر تشغيل الفيديو حالياً. يمكنك إعادة المحاولة أو تحميل الفيديو مباشرة.
                </p>
              </div>
            ) : (
              <>
                <video
                  key={activeVideo.src}
                  ref={videoRef}
                  src={activeVideo.src}
                  poster="/og-image.png"
                  controls
                  autoPlay
                  muted={isMuted}
                  playsInline
                  preload="metadata"
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onVolumeChange={(e) => setIsMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
                  onError={() => setVideoError(true)}
                  className="w-full h-full object-contain bg-[#073834]"
                >
                  متصفحك لا يدعم تشغيل الفيديو.
                </video>
                {isMuted && (
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/85 text-white text-xs font-bold shadow-md backdrop-blur-sm transition-colors"
                  >
                    <Volume2 className="w-4 h-4 text-[#7FD1A6]" />
                    <span>تشغيل الصوت</span>
                  </button>
                )}
              </>
            )}
          </div>

          {/* Interactive Chapter Jump Chips */}
          {!videoError && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[var(--ink-muted)]">
                انتقل مباشرة إلى قسم داخل الفيديو ({activeVideo.tabLabel}):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {activeVideo.chapters.map((ch, idx) => (
                  <button
                    key={`${activeVideo.id}-${ch.label}`}
                    type="button"
                    onClick={() => handleJumpTo(ch.time)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors touch-manipulation ${
                      activeChapterIdx === idx
                        ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Secondary Utility Controls */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة التشغيل</span>
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              {isMuted ? (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                  <span>إلغاء كتم الصوت</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                  <span>كتم الصوت</span>
                </>
              )}
            </button>
            <a
              href={activeVideo.src}
              download={activeVideo.downloadName}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[#1C5A3C]/40 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:opacity-90"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تحميل الفيديو</span>
            </a>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('rattil:start-tour'));
                }, 140);
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] hover:bg-[var(--bg-subtle)]"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>الجولة التفاعلية</span>
            </button>
          </div>
          </div>
        )}

        {/* Footer: Don't Show Again icon button + Start Reading */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={handleDontShowAgainClick}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors touch-manipulation ${
              hideOnOpen
                ? 'border-[#1C5A3C]/45 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
            title={
              hideOnOpen
                ? 'إعادة إظهار الفيديوهات عند فتح التطبيق'
                : 'إخفاء الفيديوهات عند فتح التطبيق (تبقى في القائمة المنسدلة)'
            }
          >
            {hideOnOpen ? (
              <>
                <Eye className="w-4 h-4 shrink-0" />
                <span>إظهار عند الفتح</span>
              </>
            ) : (
              <>
                <EyeOff className="w-4 h-4 shrink-0 text-[#A62E2E] dark:text-[#F88A8A]" />
                <span>عدم الظهور عند الفتح</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E] active:scale-[0.98] transition-[background-color,transform] touch-manipulation"
          >
            دخول للتطبيق
          </button>
        </div>
      </div>
    </div>
  );
}

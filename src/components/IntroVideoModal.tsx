import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Eye,
  EyeOff,
  Film,
  GitBranch,
  Moon,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AI_GENERATION_TRANSPARENCY, APP_REFERENCE_GROUPS } from '../data/appReferences';
import { toArabicDigits } from '../lib/tajweed';
import { playPageFlipSound } from '../lib/pageFlipSound';
import promoOpenMushaf from '../assets/images/promo_open_mushaf_1798018548572.jpg';
import promoTasmiSanctuary from '../assets/images/promo_tasmi_sanctuary_1798018550702.jpg';
import promoTafsirLibrary from '../assets/images/promo_tafsir_library_1798018550442.jpg';
import promoReflectionNight from '../assets/images/promo_reflection_night_1798018551002.jpg';

export const INTRO_VIDEO_SEEN_KEY = 'rattil_intro_seen_v1';
export const INTRO_HIDE_ON_OPEN_KEY = 'rattil_intro_hide_on_open_v2';

const PROMO_VIDEO_SRC = '/assets/aistudio/WhatsApp_Video_2026-12-23_at_3.43.46_PM_ff6ae397.mp4';
const INSTALL_VIDEO_SRC = '/intro.mp4';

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
type SceneVisualId =
  | 'hero'
  | 'openbook'
  | 'tajweed'
  | 'tasmi'
  | 'mutashabihat'
  | 'tafsir'
  | 'audio'
  | 'daily';

interface PromoScene {
  id: SceneVisualId;
  chapterLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  durationSec: number;
  bgImage: string;
  bgAlt: string;
  kbVariant: 'a' | 'b';
  highlights: string[];
}

const PROMO_SCENES: PromoScene[] = [
  {
    id: 'hero',
    chapterLabel: 'المقدمة',
    eyebrow: 'رَتّل · المحفظ الذكي للقرآن الكريم',
    title: 'المصحف كما تحبّه، والحفظ كما تستحقه',
    subtitle:
      'تطبيق عربي متكامل يجمع دقة المصحف المطبوع مع التسميع الحي، التجويد الرسمي، المتشابهات، التفسير المعتمد، وخرائط الربط في تجربة هادئة تعمل بالإنترنت وبدونه.',
    durationSec: 8,
    bgImage: promoOpenMushaf,
    bgAlt: 'كتاب مفتوح بغلاف أخضر زمردي على مكتب خشبي دافئ تحت ضوء الصباح',
    kbVariant: 'a',
    highlights: ['٦٠٤ صفحات مطابقة للمطبوع', '١١٤ سورة كاملة', 'يعمل بدون إنترنت'],
  },
  {
    id: 'openbook',
    chapterLabel: 'الكتاب والنسخ',
    eyebrow: 'تجربة قراءة تحاكي المصحف الورقي',
    title: 'كتاب مفتوح واقعي بأربع نسخ متقنة',
    subtitle:
      'تصفّح صفحات المصحف مع تجليد مخيط بالمنتصف، حركة تقليب ورق طبيعية ثابتة عند الكعب، وهمس ورقي ناعم عند الانتقال — مع التبديل الفوري بين النسخ الأربع.',
    durationSec: 10,
    bgImage: promoOpenMushaf,
    bgAlt: 'صفحات كتاب مفتوح منحنية بانسيابية مع خياطة واضحة في المنتصف',
    kbVariant: 'b',
    highlights: [
      'مصحف المدينة ١٥ سطراً (QCF V2)',
      'التفاعلي (تجويد + غريب)',
      'مصحف المتشابهات',
      'المصحف المصوّر HD',
    ],
  },
  {
    id: 'tajweed',
    chapterLabel: 'التجويد والغريب',
    eyebrow: 'وضوح بصري يرسّخ الإتقان',
    title: 'ألوان التجويد الرسمية وغريب الكلمات',
    subtitle:
      'تمييز مباشر لأحكام التجويد على خط عثمان طه الأصلي دون تغيير مواضع الكلمات، مع تسطير منقّط لكلمات الغريب يكشف معناها بلمسة واحدة وتمييز لفظ الجلالة.',
    durationSec: 9,
    bgImage: promoTasmiSanctuary,
    bgAlt: 'مجلس دراسة إسلامي هادئ تضيئه الشمس الصباحية عبر أقواس معمارية',
    kbVariant: 'a',
    highlights: ['مد لازم / واجب', 'مد جائز / عارض', 'غنة وإخفاء وإدغام', 'قلقلة وإقلاب'],
  },
  {
    id: 'tasmi',
    chapterLabel: 'التسميع والحفظ',
    eyebrow: 'اختبر حفظك بثقة على صفحة فارغة',
    title: 'تسميع حي بالصوت والكتابة وإخفاء الكلمات',
    subtitle:
      'انطق الآيات لتنتقل الصفحة تلقائياً إلى موضعك وتظهر الكلمات تباعاً في مواضعها الأصلية مع تمييز الصحيح والخطأ والمتجاوز، وإمكانية تحديد بداية التسميع أو استخدام الإخفاء والفراغات.',
    durationSec: 10,
    bgImage: promoTasmiSanctuary,
    bgAlt: 'قاعة قراءة إسلامية مطمئنة مهيأة للتركيز والحفظ',
    kbVariant: 'b',
    highlights: [
      'تسميع حر ينتقل للموضع فوراً',
      'تحديد بداية التسميع اختيارياً',
      'فراغات وكشف الكلمة باللمس',
      'تسميع كتابي وتسجيل كامل',
    ],
  },
  {
    id: 'mutashabihat',
    chapterLabel: 'المتشابهات والربط',
    eyebrow: 'أقوى أداة لتثبيت الحفظ ومنع اللبس',
    title: 'مصحف المتشابهات وخريطة الربط الشاملة',
    subtitle:
      'يلوّن مصحف المتشابهات العبارات المتكررة فقط ويعرض جميع مواضعها مع إبرازها فوراً دون تغطيتها؛ وتقدّم خريطة الربط ربطاً منظماً للسور والصفحات قابلًا للتصدير بصيغتي Word و PDF.',
    durationSec: 9,
    bgImage: promoTafsirLibrary,
    bgAlt: 'مجلدات علمية فاخرة بجلد أخضر زمردي وزخارف ذهبية على مكتب خشبي',
    kbVariant: 'a',
    highlights: [
      'إبراز الكلمات المتشابهة عند الانتقال',
      'خرائط ربط لجميع السور (١١٤)',
      'تصدير خريطة الربط (Word / PDF)',
    ],
  },
  {
    id: 'tafsir',
    chapterLabel: 'التفاسير والمشاركة',
    eyebrow: 'فهم أصيل ومشاركة مرنة للآيات',
    title: 'أربعة تفاسير معتمدة ومشاركة آية أو أكثر',
    subtitle:
      'افتح التفسير الميسّر أو السعدي أو الطبري أو القرطبي دون اتصال، وشارك آية واحدة أو عدة آيات متتالية مع التفسير أو بدونه كصورة أو ملف Word أو نص موثّق.',
    durationSec: 9,
    bgImage: promoTafsirLibrary,
    bgAlt: 'مكتبة تفسير إسلامية كلاسيكية بإضاءة دافئة هادئة',
    kbVariant: 'b',
    highlights: [
      'التفسير الميسّر · السعدي · الطبري · القرطبي',
      'مشاركة آية أو أكثر',
      'مع التفسير أو بدونه',
    ],
  },
  {
    id: 'audio',
    chapterLabel: 'التلاوة والفهارس',
    eyebrow: 'صوت الشيخ المفضل وسرعة الوصول لكل موضع',
    title: 'تلاوة متقنة بتكرار ذكي وفهارس شاملة',
    subtitle:
      'اختر القارئ المفضل وتحكّم بست سرعات للتلاوة مع تكرار الآيات والتقليب التلقائي للصفحات، وانتقل فوراً عبر فهارس السور والأجزاء والركوعات والصفحات والبحث العثماني.',
    durationSec: 8,
    bgImage: promoReflectionNight,
    bgAlt: 'فناء مسجد هادئ ليلًا يتوسطه فانوس نحاسي متوهج بأقواس زمردية',
    kbVariant: 'a',
    highlights: [
      'سرعات قراءة ٠٫٧٥× إلى ١٫٥×',
      'تكرار الآية وتقليب تلقائي',
      'فهرس السور والأجزاء والركوعات',
      'بحث فوري بالرسم العثماني',
    ],
  },
  {
    id: 'daily',
    chapterLabel: 'الورد والمزامنة',
    eyebrow: 'رفيقك الدائم في الليل والنهار',
    title: 'وضع ليلي مريح، ورد يومي، وتثبيت على جهازك',
    subtitle:
      'اعرض صفحتين متجاورتين أو صفحة واحدة، خصّص ألوان الورق والخط، احفظ العلامات، فعّل إشعارات الذكر والورد اليومي، وثبّت التطبيق مع مزامنة حسابك عبر أجهزتك.',
    durationSec: 9,
    bgImage: promoReflectionNight,
    bgAlt: 'أجواء قراءة ليلية هادئة بضوء ذهبي دافئ ينعكس على الماء والأقواس',
    kbVariant: 'b',
    highlights: [
      'صفحة واحدة أو صفحتان متجاورتان',
      'نهاري · ليلي · جدولة تلقائية',
      'ورد يومي وإشعارات تذكير لطيفة',
      'تثبيت PWA ومزامنة سحابية',
    ],
  },
];

const TOTAL_PROMO_DURATION = PROMO_SCENES.reduce((sum, s) => sum + s.durationSec, 0);

function formatTimer(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${toArabicDigits(m)}:${toArabicDigits(s).padStart(2, '٠')}`;
}

const INSTALL_PLATFORMS = [
  {
    id: 'android',
    title: 'أندرويد (متصفح Chrome)',
    steps: [
      'افتح التطبيق داخل متصفح Google Chrome.',
      'اضغط على النقاط الثلاث (⋮) في أعلى المتصفح.',
      'اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».',
      'أكّد التثبيت ليظهر رمز رَتّل على شاشة الجوال ويعمل كتطبيق مستقل.',
    ],
  },
  {
    id: 'ios',
    title: 'آيفون وآيباد (متصفح Safari)',
    steps: [
      'افتح التطبيق داخل متصفح Safari.',
      'اضغط على زر المشاركة (المربع بسهم للأعلى) أسفل الشاشة.',
      'اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).',
      'اضغط «إضافة» في الأعلى ليظهر التطبيق على الشاشة الرئيسية.',
    ],
  },
  {
    id: 'desktop',
    title: 'الكمبيوتر (Chrome / Edge)',
    steps: [
      'افتح التطبيق عبر Google Chrome أو Microsoft Edge.',
      'اضغط على أيقونة التثبيت داخل شريط العنوان أعلى المتصفح.',
      'اختر «تثبيت» (Install) لتشغيله في نافذة مستقلة مع دعم الإشعارات.',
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
  const promoVideoRef = useRef<HTMLVideoElement | null>(null);
  const installVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeTab, setActiveTab] = useState<VideoTabId>(initialTab);
  // Default to the newly uploaded narrated promo video; user can switch to interactive storyboard anytime
  const [useInteractiveReel, setUseInteractiveReel] = useState(false);
  const [promoVideoError, setPromoVideoError] = useState(false);
  const [installVideoError, setInstallVideoError] = useState(false);
  const [promoMuted, setPromoMuted] = useState(false);
  const [installMuted, setInstallMuted] = useState(false);
  const [hideOnOpen, setHideOnOpen] = useState<boolean>(() => !shouldAutoShowIntroVideos());

  // Interactive Storyboard Reel state
  const [sceneIdx, setSceneIdx] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [reelSoundEnabled, setReelSoundEnabled] = useState(false);

  const sceneStartOffsets = useMemo(() => {
    const offsets: number[] = [];
    let acc = 0;
    for (const s of PROMO_SCENES) {
      offsets.push(acc);
      acc += s.durationSec;
    }
    return offsets;
  }, []);

  const currentScene = PROMO_SCENES[sceneIdx] || PROMO_SCENES[0];
  const totalElapsed = sceneStartOffsets[sceneIdx] + sceneProgress * currentScene.durationSec;

  const goToScene = useCallback(
    (nextIdx: number, playAudioCue = false) => {
      const clamped = Math.max(0, Math.min(PROMO_SCENES.length - 1, nextIdx));
      setSceneIdx(clamped);
      setSceneProgress(0);
      if (playAudioCue && reelSoundEnabled) {
        playPageFlipSound(clamped >= sceneIdx ? 'next' : 'prev');
      }
    },
    [sceneIdx, reelSoundEnabled]
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setUseInteractiveReel(false);
    setPromoVideoError(false);
    setInstallVideoError(false);
    setSceneIdx(0);
    setSceneProgress(0);
    setIsPlaying(true);
    setHideOnOpen(!shouldAutoShowIntroVideos());
  }, [open, initialTab]);

  // Smooth storyboard playback timer when interactive reel mode is active
  useEffect(() => {
    if (!open || activeTab !== 'intro' || !useInteractiveReel || !isPlaying) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.12, (now - lastTs) / 1000);
      lastTs = now;
      setSceneProgress((prev) => {
        const next = prev + dtSec / currentScene.durationSec;
        if (next >= 1) {
          if (sceneIdx < PROMO_SCENES.length - 1) {
            if (reelSoundEnabled) playPageFlipSound('next');
            setSceneIdx((i) => Math.min(PROMO_SCENES.length - 1, i + 1));
            return 0;
          }
          setIsPlaying(false);
          return 1;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, activeTab, useInteractiveReel, isPlaying, sceneIdx, currentScene.durationSec, reelSoundEnabled]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      } else if (activeTab === 'intro' && useInteractiveReel) {
        if (ev.key === ' ' && document.activeElement?.tagName !== 'BUTTON') {
          ev.preventDefault();
          setIsPlaying((p) => !p);
        } else if (ev.key === 'ArrowLeft') {
          goToScene(sceneIdx + 1, true);
        } else if (ev.key === 'ArrowRight') {
          goToScene(sceneIdx - 1, true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, activeTab, useInteractiveReel, sceneIdx, goToScene]);

  if (!open) return null;

  const isReferencesTab = activeTab === 'references';
  const isInstallTab = activeTab === 'install';

  function switchTab(nextId: VideoTabId) {
    if (nextId === activeTab) return;
    setActiveTab(nextId);
    setPromoVideoError(false);
    setInstallVideoError(false);
    if (nextId === 'intro') {
      installVideoRef.current?.pause();
      if (useInteractiveReel) setIsPlaying(true);
    } else if (nextId === 'install') {
      setIsPlaying(false);
      promoVideoRef.current?.pause();
    } else {
      setIsPlaying(false);
      promoVideoRef.current?.pause();
      installVideoRef.current?.pause();
    }
  }

  function handleReplayVideo(target: 'promo' | 'install') {
    const ref = target === 'promo' ? promoVideoRef.current : installVideoRef.current;
    if (!ref) return;
    if (target === 'promo') setPromoVideoError(false);
    else setInstallVideoError(false);
    ref.currentTime = 0;
    void ref.play().catch(() => undefined);
  }

  function handleToggleVideoMute(target: 'promo' | 'install') {
    const ref = target === 'promo' ? promoVideoRef.current : installVideoRef.current;
    const nextMuted = target === 'promo' ? !promoMuted : !installMuted;
    if (target === 'promo') setPromoMuted(nextMuted);
    else setInstallMuted(nextMuted);
    if (ref) {
      ref.muted = nextMuted;
      if (!nextMuted && ref.paused) {
        void ref.play().catch(() => undefined);
      }
    }
  }

  function handleStartTour() {
    onClose();
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('rattil:start-tour'));
    }, 150);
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

  function renderSceneVisualLayer(scene: PromoScene) {
    switch (scene.id) {
      case 'openbook':
        return (
          <div
            aria-hidden="true"
            className="hidden sm:flex items-center justify-center shrink-0 w-[184px] lg:w-[214px] select-none"
          >
            <div className="relative w-full aspect-[1.45/1] rounded-[6px] bg-[#163C2E] p-[5px] shadow-[0_18px_40px_rgba(0,0,0,0.45)] border border-[#C7AE73]/45">
              <div className="relative w-full h-full grid grid-cols-2 rounded-[3px] overflow-hidden bg-[#FBF4E1]">
                <div className="relative p-2.5 flex flex-col justify-between bg-gradient-to-l from-[#EDE2C6] via-[#FBF4E1] to-[#F7EED6]">
                  <div className="h-[5px] w-full rounded-[2px] bg-[#d9e8e2] border border-[#b09152]/60" />
                  <div className="space-y-[4px]">
                    {[88, 94, 82, 96, 90, 74].map((w, i) => (
                      <div key={i} className="h-[2.5px] rounded-full bg-[#1C2A24]/65 mr-0 ml-auto" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                  <div className="h-[3px] w-4 rounded-full bg-[#B88E3B]/70 mx-auto" />
                </div>
                <div className="relative p-2.5 flex flex-col justify-between bg-gradient-to-r from-[#EDE2C6] via-[#FBF4E1] to-[#F7EED6]">
                  <div className="space-y-[4px]">
                    {[92, 85, 96, 80, 94, 88, 66].map((w, i) => (
                      <div key={i} className="h-[2.5px] rounded-full bg-[#1C2A24]/65 mr-0 ml-auto" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                  <div className="h-[3px] w-4 rounded-full bg-[#B88E3B]/70 mx-auto" />
                </div>
                <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-black/25 flex flex-col justify-evenly items-center">
                  <span className="w-[1px] h-2 bg-[#FBF4E1]/75" />
                  <span className="w-[1px] h-2 bg-[#FBF4E1]/75" />
                  <span className="w-[1px] h-2 bg-[#FBF4E1]/75" />
                </div>
                <div className="promo-mini-leaf-turn pointer-events-none absolute inset-y-0 right-1/2 w-1/2 bg-gradient-to-l from-[#EDE0BE] via-[#FFFDF6] to-[#F4E9CC] border-l border-[#C7AE73]/40 shadow-md p-2.5 flex flex-col justify-evenly">
                  {[86, 92, 78, 94, 84].map((w, i) => (
                    <div key={i} className="h-[2px] rounded-full bg-[#1C5A3C]/55 mr-0 ml-auto" style={{ width: `${w}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        );

      case 'tajweed':
        return (
          <div className="hidden sm:flex flex-col justify-center shrink-0 w-[210px] lg:w-[238px] rounded-xl bg-[#071F17]/78 border border-[#C7AE73]/30 p-3.5 space-y-2.5 backdrop-blur-sm">
            <p className="font-quran text-center text-[22px] leading-relaxed text-[#FFFDF6]">
              <span>بِسْمِ </span>
              <span className="text-[#FF8B99]">ٱللَّهِ </span>
              <span className="text-[#5BE0A5]">ٱلرَّحْمَـٰنِ </span>
              <span className="text-[#FFA66B]">ٱلرَّحِيمِ</span>
            </p>
            <div className="border-t border-white/12 pt-2 space-y-1.5 text-[11px] text-[#E6ECE8]">
              <div className="flex items-center justify-between">
                <span>غنة وإخفاء</span>
                <span className="w-4 h-1 rounded-full bg-[#5BE0A5]" />
              </div>
              <div className="flex items-center justify-between">
                <span>مد لازم / جائز</span>
                <span className="w-4 h-1 rounded-full bg-[#FFA66B]" />
              </div>
              <div className="flex items-center justify-between">
                <span>لفظ الجلالة</span>
                <span className="w-4 h-1 rounded-full bg-[#FF8B99]" />
              </div>
              <div className="flex items-center justify-between">
                <span>قلقلة وإقلاب</span>
                <span className="w-4 h-1 rounded-full bg-[#6AD1FF]" />
              </div>
            </div>
          </div>
        );

      case 'tasmi':
        return (
          <div className="hidden sm:flex flex-col justify-center items-center shrink-0 w-[206px] lg:w-[232px] rounded-xl bg-[#071F17]/78 border border-[#C7AE73]/30 p-3.5 space-y-3 backdrop-blur-sm">
            <div className="flex items-center justify-center gap-1 h-9">
              {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                <span
                  key={idx}
                  className="promo-wave-bar w-1 rounded-full bg-[#7FD1A6]"
                  style={{ height: idx % 2 === 0 ? '26px' : '18px', animationDelay: `${idx * 0.14}s` }}
                />
              ))}
            </div>
            <div className="w-full space-y-1.5 text-center">
              <p className="font-quran text-lg text-[#FFFDF6] leading-relaxed">
                <span>ٱلْحَمْدُ </span>
                <span className="text-[#7FD1A6]">لِلَّهِ </span>
                <span className="inline-block w-9 border-b border-dashed border-[#C7AE73]/75 mx-1 align-middle" />
                <span className="text-[#E8C57B] text-sm">﴿٢﴾</span>
              </p>
              <p className="text-[11px] text-[#B9CEC3]">تظهر الكلمة فور نطقها مع حفظ موضعها</p>
            </div>
          </div>
        );

      case 'mutashabihat':
        return (
          <div className="hidden sm:flex flex-col justify-center shrink-0 w-[212px] lg:w-[236px] rounded-xl bg-[#071F17]/80 border border-[#C7AE73]/30 p-3.5 space-y-2.5 backdrop-blur-sm text-xs">
            <div className="flex items-center gap-1.5 text-[#E8C57B] font-semibold">
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>خريطة الربط والمتشابهات</span>
            </div>
            <div className="space-y-1.5 text-[11px] text-[#EDF3EF]">
              <p className="border-b border-white/10 pb-1.5">
                <span className="text-[#6FE0EC] font-semibold">موضع متشابه ·</span> البقرة · آل عمران · المائدة
              </p>
              <p className="border-b border-white/10 pb-1.5">
                <span className="text-[#E8C57B] font-semibold">ربط الصفحة ·</span> جاهز بدون إنترنت
              </p>
              <p className="text-[#BFD3C8]">تصدير فوري بصيغة Word أو PDF</p>
            </div>
          </div>
        );

      case 'tafsir':
        return (
          <div className="hidden sm:flex flex-col justify-center shrink-0 w-[206px] lg:w-[232px] rounded-xl bg-[#071F17]/80 border border-[#C7AE73]/30 p-3.5 space-y-2 backdrop-blur-sm text-[11px]">
            <div className="flex items-center gap-1.5 text-[#E8C57B] font-bold text-xs">
              <BookMarked className="w-3.5 h-3.5 shrink-0" />
              <span>المكتبة المعتمدة</span>
            </div>
            <ul className="space-y-1.5 text-[#EDF3EF]">
              {['التفسير الميسّر', 'تفسير السعدي', 'تفسير الطبري', 'تفسير القرطبي'].map((name) => (
                <li
                  key={name}
                  className="flex items-center justify-between border-b border-white/10 last:border-b-0 pb-1 last:pb-0"
                >
                  <span>{name}</span>
                  <span className="text-[10px] text-[#7FD1A6]">محلي</span>
                </li>
              ))}
            </ul>
          </div>
        );

      case 'audio':
        return (
          <div className="hidden sm:flex flex-col justify-center shrink-0 w-[206px] lg:w-[232px] rounded-xl bg-[#071F17]/80 border border-[#C7AE73]/30 p-3.5 space-y-2.5 backdrop-blur-sm text-[11px]">
            <div className="flex items-center gap-1.5 text-[#E8C57B] font-bold text-xs">
              <AudioLines className="w-3.5 h-3.5 shrink-0" />
              <span>تحكم كامل بالتلاوة</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono-num text-[#EDF3EF]">
              {['0.75×', '0.85×', '1×', '1.15×', '1.25×', '1.5×'].map((r) => (
                <span
                  key={r}
                  className={`py-1 rounded-md border ${
                    r === '1×'
                      ? 'bg-[#1C5A3C] border-[#7FD1A6]/60 text-white font-bold'
                      : 'bg-white/6 border-white/12 text-[#D0DDD6]'
                  }`}
                >
                  {r}
                </span>
              ))}
            </div>
            <p className="text-[#BFD3C8] text-center">تكرار آيات وتقليب تلقائي</p>
          </div>
        );

      case 'daily':
        return (
          <div className="hidden sm:flex flex-col justify-center shrink-0 w-[206px] lg:w-[232px] rounded-xl bg-[#071F17]/82 border border-[#C7AE73]/35 p-3.5 space-y-2.5 backdrop-blur-sm text-[11px]">
            <div className="flex items-center gap-1.5 text-[#E8C57B] font-bold text-xs">
              <Moon className="w-3.5 h-3.5 shrink-0" />
              <span>جاهز للاستخدام اليومي</span>
            </div>
            <div className="space-y-1.5 text-[#EDF3EF]">
              <p className="border-b border-white/10 pb-1">عرض صفحة أو صفحتين</p>
              <p className="border-b border-white/10 pb-1">ألوان ورق وخط مخصّصة</p>
              <p className="border-b border-white/10 pb-1">إشعارات ورد وذكر لطيفة</p>
              <p className="text-[#7FD1A6] font-semibold">تثبيت على الجوال والكمبيوتر</p>
            </div>
          </div>
        );

      default:
        return null;
    }
  }

  return (
    <div
      dir="rtl"
      data-floating-bar="true"
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/72 backdrop-blur-sm p-2.5 sm:p-5 animate-fade-in"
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
        aria-label="العرض الدعائي والتعريفي لتطبيق رَتّل وتثبيته"
        className="w-full max-w-4xl max-h-[93vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="w-5 h-5 text-[#1C5A3C] dark:text-[#7FD1A6] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                العرض التعريفي بتطبيق رَتّل
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                {isReferencesTab
                  ? 'جميع المراجع والكتب العلمية وكتب الحديث المعتمدة داخل التطبيق'
                  : isInstallTab
                  ? 'فيديو شرح التثبيت الصوتي مع خطوات التثبيت على الجوال والكمبيوتر'
                  : 'فيديو التعريف الكامل بجميع مميزات المصحف والتسميع والمتشابهات والتفسير'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة العرض التعريفي"
            className="w-9 h-9 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center hover:opacity-85 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Segmented Tabs */}
        <div className="px-4 sm:px-6 py-2.5 shrink-0 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]/70">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => switchTab('intro')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'intro'
                  ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <PlayCircle className="w-3.5 h-3.5 shrink-0" />
              <span>العرض الدعائي</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('install')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                isInstallTab
                  ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>طريقة التثبيت</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('references')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                isReferencesTab
                  ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5 shrink-0" />
              <span>مراجع التطبيق</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {isInstallTab ? (
          <div className="overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {/* Restored Voice-Guided Install Video */}
            <div className="space-y-2.5">
              <div className="relative rounded-2xl overflow-hidden bg-[#06241B] border border-[#B88E3B]/35 aspect-video shadow-sm">
                {installVideoError ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#FBF4E1] space-y-2">
                    <img
                      src="/og-image.png"
                      alt="شرح تثبيت تطبيق رَتّل"
                      referrerPolicy="no-referrer"
                      className="max-h-36 rounded-lg object-contain opacity-90"
                    />
                    <p className="text-xs opacity-85">
                      تعذر تشغيل فيديو طريقة التثبيت حالياً. يمكنك تحميله مباشرة أو اتباع الخطوات أدناه.
                    </p>
                  </div>
                ) : (
                  <>
                    <video
                      ref={installVideoRef}
                      src={INSTALL_VIDEO_SRC}
                      poster="/og-image.png"
                      controls
                      muted={installMuted}
                      playsInline
                      preload="metadata"
                      onVolumeChange={(e) =>
                        setInstallMuted(e.currentTarget.muted || e.currentTarget.volume === 0)
                      }
                      onError={() => setInstallVideoError(true)}
                      className="w-full h-full object-contain bg-[#06241B]"
                    >
                      متصفحك لا يدعم تشغيل الفيديو.
                    </video>
                    {installMuted && (
                      <button
                        type="button"
                        onClick={() => handleToggleVideoMute('install')}
                        className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/85 text-white text-xs font-bold shadow-md backdrop-blur-sm transition-colors"
                      >
                        <Volume2 className="w-4 h-4 text-[#7FD1A6]" />
                        <span>تشغيل الصوت</span>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--ink-secondary)]">
                  فيديو شرح طريقة التثبيت بالصوت والخطوات
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReplayVideo('install')}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleVideoMute('install')}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                  >
                    {installMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                        <span>تشغيل الصوت</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                        <span>كتم</span>
                      </>
                    )}
                  </button>
                  <a
                    href={INSTALL_VIDEO_SRC}
                    download="rattil-install-guide.mp4"
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl border border-[#1C5A3C]/40 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:opacity-90"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تحميل الفيديو</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Written Platform Steps */}
            <div className="space-y-3">
              {INSTALL_PLATFORMS.map((plat) => (
                <section
                  key={plat.id}
                  className="rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] p-4 space-y-2"
                >
                  <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-[#1C5A3C] dark:text-[#7FD1A6]">
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <h3>{plat.title}</h3>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-[var(--ink-secondary)] leading-relaxed">
                    {plat.steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          </div>
        ) : isReferencesTab ? (
          <div className="overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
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
            {!useInteractiveReel ? (
              /* Primary Uploaded Narrated Promo Video */
              <div className="relative rounded-2xl overflow-hidden bg-[#06241B] border border-[#B88E3B]/35 aspect-video shadow-lg">
                {promoVideoError ? (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-[#FBF4E1] space-y-2">
                    <img
                      src="/og-image.png"
                      alt="تطبيق رَتّل - المحفظ الذكي"
                      referrerPolicy="no-referrer"
                      className="max-h-36 rounded-lg object-contain opacity-90"
                    />
                    <p className="text-xs opacity-85">
                      تعذر تشغيل الفيديو حالياً. يمكنك التبديل للعرض التفاعلي أو تحميل الملف مباشرة.
                    </p>
                  </div>
                ) : (
                  <>
                    <video
                      ref={promoVideoRef}
                      src={PROMO_VIDEO_SRC}
                      poster="/og-image.png"
                      controls
                      autoPlay
                      muted={promoMuted}
                      playsInline
                      preload="metadata"
                      onVolumeChange={(e) =>
                        setPromoMuted(e.currentTarget.muted || e.currentTarget.volume === 0)
                      }
                      onError={() => setPromoVideoError(true)}
                      className="w-full h-full object-contain bg-[#06241B]"
                    >
                      متصفحك لا يدعم تشغيل الفيديو.
                    </video>
                    {promoMuted && (
                      <button
                        type="button"
                        onClick={() => handleToggleVideoMute('promo')}
                        className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/85 text-white text-xs font-bold shadow-md backdrop-blur-sm transition-colors"
                      >
                        <Volume2 className="w-4 h-4 text-[#7FD1A6]" />
                        <span>تشغيل الصوت</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              /* Interactive 8-Scene Storyboard Reel */
              <div
                onClick={() => setIsPlaying((p) => !p)}
                className="relative rounded-2xl overflow-hidden bg-[#06231A] border border-[#B88E3B]/35 aspect-[16/11] sm:aspect-video shadow-lg cursor-pointer select-none"
              >
                <img
                  key={`bg-${currentScene.id}`}
                  src={currentScene.bgImage}
                  alt={currentScene.bgAlt}
                  referrerPolicy="no-referrer"
                  className={`absolute inset-0 w-full h-full object-cover ${
                    currentScene.kbVariant === 'a' ? 'promo-kb-a' : 'promo-kb-b'
                  }`}
                  style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(270deg, rgba(5, 25, 18, 0.92) 0%, rgba(7, 34, 25, 0.80) 54%, rgba(5, 23, 17, 0.56) 100%)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#04150F]/92 via-[#04150F]/45 to-transparent"
                />

                <div className="absolute top-3 inset-x-4 sm:inset-x-6 flex items-center gap-1.5 z-20">
                  {PROMO_SCENES.map((s, idx) => {
                    const fillScale =
                      idx < sceneIdx ? 1 : idx === sceneIdx ? Math.min(1, sceneProgress) : 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`الانتقال إلى مشهد ${s.chapterLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          goToScene(idx, true);
                        }}
                        className="relative h-1 flex-1 rounded-full bg-white/24 overflow-hidden cursor-pointer hover:bg-white/35 transition-colors"
                      >
                        <span
                          className="absolute inset-y-0 right-0 w-full bg-[#E8C57B] origin-right"
                          style={{ transform: `scaleX(${fillScale})` }}
                        />
                      </button>
                    );
                  })}
                </div>

                <div
                  key={`content-${currentScene.id}`}
                  className="promo-scene-enter relative z-10 h-full px-5 sm:px-8 pt-10 pb-12 flex items-center justify-between gap-6"
                >
                  <div className="flex-1 min-w-0 max-w-xl space-y-2.5 sm:space-y-3 text-[#FFFDF6]">
                    <div className="flex items-center gap-2 text-[11px] sm:text-xs font-medium text-[#E8C57B] tracking-wide">
                      <span className="font-mono-num">
                        {toArabicDigits(sceneIdx + 1)} / {toArabicDigits(PROMO_SCENES.length)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{currentScene.eyebrow}</span>
                    </div>
                    <h3 className="text-xl sm:text-3xl font-bold leading-snug text-balance text-white">
                      {currentScene.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#DDE7E1] leading-relaxed line-clamp-3 sm:line-clamp-none">
                      {currentScene.subtitle}
                    </p>
                    <div className="pt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] sm:text-xs text-[#C9DFD2]">
                      {currentScene.highlights.map((item, i) => (
                        <span key={item} className="inline-flex items-center gap-2">
                          {i > 0 && (
                            <span aria-hidden="true" className="text-[#E8C57B]/75">
                              ·
                            </span>
                          )}
                          <span>{item}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  {renderSceneVisualLayer(currentScene)}
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute inset-x-0 bottom-0 z-20 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 text-white"
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      aria-label={isPlaying ? 'إيقاف العرض مؤقتاً' : 'تشغيل العرض'}
                      className="w-8 h-8 rounded-lg bg-white/14 hover:bg-white/24 flex items-center justify-center transition-colors"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                    </button>
                    <button
                      type="button"
                      disabled={sceneIdx <= 0}
                      onClick={() => goToScene(sceneIdx - 1, true)}
                      aria-label="المشهد السابق"
                      className="w-8 h-8 rounded-lg bg-white/12 hover:bg-white/22 disabled:opacity-35 flex items-center justify-center transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={sceneIdx >= PROMO_SCENES.length - 1}
                      onClick={() => goToScene(sceneIdx + 1, true)}
                      aria-label="المشهد التالي"
                      className="w-8 h-8 rounded-lg bg-white/12 hover:bg-white/22 disabled:opacity-35 flex items-center justify-center transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] font-mono-num text-[#D6E3DC] pr-1.5 whitespace-nowrap">
                      {formatTimer(totalElapsed)} / {formatTimer(TOTAL_PROMO_DURATION)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !reelSoundEnabled;
                        setReelSoundEnabled(next);
                        if (next) playPageFlipSound('next');
                      }}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white/12 hover:bg-white/22 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      {reelSoundEnabled ? (
                        <>
                          <Volume2 className="w-3.5 h-3.5 text-[#7FD1A6]" />
                          <span className="hidden sm:inline">صوت الورق</span>
                        </>
                      ) : (
                        <>
                          <VolumeX className="w-3.5 h-3.5 text-white/75" />
                          <span className="hidden sm:inline">صامت</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSceneIdx(0);
                        setSceneProgress(0);
                        setIsPlaying(true);
                      }}
                      aria-label="إعادة من البداية"
                      className="w-8 h-8 rounded-lg bg-white/12 hover:bg-white/22 flex items-center justify-center transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Chapter Navigation Strip (interactive reel mode) */}
            {useInteractiveReel && (
              <div className="flex flex-wrap items-center gap-1.5">
                {PROMO_SCENES.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      goToScene(idx, true);
                      setIsPlaying(true);
                    }}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                      idx === sceneIdx
                        ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {toArabicDigits(idx + 1)}. {s.chapterLabel}
                  </button>
                ))}
              </div>
            )}

            {/* Secondary Utility Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                {!useInteractiveReel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleReplayVideo('promo')}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>إعادة التشغيل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleVideoMute('promo')}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0"
                    >
                      {promoMuted ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                          <span>تشغيل الصوت</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                          <span>كتم الصوت</span>
                        </>
                      )}
                    </button>
                    <a
                      href={PROMO_VIDEO_SRC}
                      download="rattil-promo-video.mp4"
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[#1C5A3C]/40 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تحميل الفيديو</span>
                    </a>
                  </>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    setUseInteractiveReel((v) => !v);
                    setPromoVideoError(false);
                    setIsPlaying(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-semibold hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0"
                >
                  <Film className="w-3.5 h-3.5 text-[#1C5A3C] dark:text-[#7FD1A6]" />
                  <span>{useInteractiveReel ? 'العودة للفيديو الدعائي' : 'تصفح العرض التفاعلي'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleStartTour}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl border border-[#1C5A3C]/35 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-bold hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>بدء الجولة التعريفية الحية</span>
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={handleDontShowAgainClick}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors touch-manipulation whitespace-nowrap shrink-0 ${
              hideOnOpen
                ? 'border-[#1C5A3C]/45 bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
            title={
              hideOnOpen
                ? 'إعادة إظهار العرض التعريفي عند فتح التطبيق'
                : 'إخفاء العرض التعريفي عند فتح التطبيق (يبقى في القائمة المنسدلة)'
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
            className="inline-flex items-center justify-center min-h-[40px] px-5 rounded-xl bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E] active:scale-[0.98] transition-[background-color,transform] touch-manipulation whitespace-nowrap shrink-0"
          >
            دخول للتطبيق
          </button>
        </div>
      </div>
    </div>
  );
}

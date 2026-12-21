import { useState } from 'react';
import { ArrowLeft, BookOpen, Mic, RotateCcw, Sparkles } from 'lucide-react';
import type { LearnerAudience, SurahProgress, SurahSummary } from '../types/quran';
import { isDueForReview } from '../lib/sm2';

interface HomeViewProps {
  audience: LearnerAudience;
  onChangeAudience: (a: LearnerAudience) => void;
  starterSurahs: SurahSummary[];
  progressMap: Record<number, SurahProgress>;
  streakDays: number;
  dailyGoalAyahs: number;
  totalRecitations: number;
  onOpenSurah: (surahNumber: number) => void;
  onGoToTasmi: (surahNumber?: number) => void;
  onGoToPlan: () => void;
}

const HERO_IMG = '/src/assets/images/hero_quran_atelier_1797715029156.jpg';
const KIDS_IMG = '/src/assets/images/method_kids_story_1797715030598.jpg';
const ADULTS_IMG = '/src/assets/images/method_adults_tadabbur_1797715030475.jpg';
const TASMI_IMG = '/src/assets/images/method_tasmi_voice_1797715031548.jpg';

function SafeImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[var(--bg-accent-soft)] text-[var(--accent-emerald)] ${className || ''}`}
      >
        <BookOpen className="w-10 h-10 opacity-40" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function HomeView({
  audience,
  onChangeAudience,
  starterSurahs,
  progressMap,
  streakDays,
  dailyGoalAyahs,
  totalRecitations,
  onOpenSurah,
  onGoToTasmi,
  onGoToPlan,
}: HomeViewProps) {
  const progressList = Object.values(progressMap);
  const totalMemorizedAyahs = progressList.reduce((sum, p) => sum + p.memorizedAyahs, 0);
  const masteredCount = progressList.filter((p) => p.status === 'mastered').length;
  const dueCount = progressList.filter(isDueForReview).length;

  const isKids = audience === 'kids';

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-8 md:py-12 space-y-12 md:space-y-16 animate-fade-in">
      {/* Audience Mode Switcher — Placed in workspace below header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div className="flex items-center gap-2 text-xs md:text-sm text-[var(--ink-secondary)]">
          <span>منهج التعلّم</span>
          <span aria-hidden="true">·</span>
          <span>التلقين الأصيل والتكرار المتباعد الذكي</span>
        </div>

        <div
          role="group"
          aria-label="اختيار الفئة العمرية"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
        >
          <button
            type="button"
            onClick={() => onChangeAudience('adults')}
            className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs md:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
              !isKids
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            مسار الكبار والتدبر
          </button>
          <button
            type="button"
            onClick={() => onChangeAudience('kids')}
            className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs md:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
              isKids
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            مسار الأطفال والقصص
          </button>
        </div>
      </div>

      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <p className="text-xs md:text-sm font-medium text-[var(--accent-brass)]">
            {isKids ? 'رفيق البراعم في رحلة النور' : 'محفّظ القرآن الكريم بالجمع بين الأصالة والحداثة'}
          </p>

          <h1
            style={{ textWrap: 'balance' }}
            className="text-3xl md:text-5xl font-bold leading-[1.25] tracking-tight text-[var(--ink-primary)]"
          >
            {isKids
              ? 'نحفظ القرآن بحبٍّ وقصة، ونرتّله بثقة كل يوم'
              : 'احفظ كتاب الله بثبات، وافهم معانيه بعمق، وسمّع بتصحيح فوري'}
          </h1>

          <p className="text-base md:text-lg leading-relaxed text-[var(--ink-secondary)] max-w-xl">
            {isKids
              ? 'معلّمك الهادئ يقرأ لك الآية، يروي لك قصتها الجميلة بكلمات سهلة، يخفي الكلمات لتلعب لعبة التذكّر، ويستمع لتلاوتك ويشجّعك بنجوم الإتقان.'
              : 'يجمع التطبيق بين منهج السلف في التلقين والتكرار والربط، وبين أحدث الأساليب العالمية: الاسترجاع النشط، التكرار المتباعد SM-2، والتسميع الصوتي المصحّح كلمة بكلمة.'}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onOpenSurah(1)}
              className="inline-flex items-center gap-2 min-h-[48px] px-7 py-3 rounded-xl bg-[var(--accent-emerald)] text-white text-sm md:text-base font-medium hover:bg-[var(--accent-emerald-hover)] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{isKids ? 'ابدأ رحلة الحفظ الآن' : 'افتح حلقة التحفيظ'}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onGoToTasmi(112)}
              className="inline-flex items-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--ink-primary)] text-sm md:text-base font-medium hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="w-4 h-4 text-[var(--accent-emerald)]" />
              <span>جرّب التسميع والتصحيح</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative h-72 sm:h-96 lg:h-full lg:min-h-[420px] rounded-2xl overflow-hidden border border-[var(--border-hairline)]">
            <SafeImage
              src={HERO_IMG}
              alt="مصحف مفتوح على حامل خشبي في زاوية هادئة بضوء المشربية"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-6 md:p-8 text-white">
              <p className="font-quran text-2xl md:text-3xl leading-loose">
                وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ
              </p>
              <p className="text-xs text-white/80 mt-1">سورة القمر · الآية 17</p>
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column Quiet Metric Strip */}
      <section
        aria-label="ملخص تقدمك"
        className="grid grid-cols-2 lg:grid-cols-4 border-y border-[var(--border-hairline)] divide-y lg:divide-y-0 divide-[var(--border-hairline)]"
      >
        <div className="py-6 lg:px-6 first:lg:pr-0">
          <p className="text-xs text-[var(--ink-muted)] mb-1">آيات محفوظة</p>
          <p className="text-2xl md:text-3xl font-bold font-mono-num text-[var(--ink-primary)]">
            {totalMemorizedAyahs}
          </p>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">
            وردك اليومي: {dailyGoalAyahs} آيات
          </p>
        </div>

        <div className="py-6 px-4 lg:px-6 lg:border-r border-[var(--border-hairline)]">
          <p className="text-xs text-[var(--ink-muted)] mb-1">سور متقنة</p>
          <p className="text-2xl md:text-3xl font-bold font-mono-num text-[var(--ink-primary)]">
            {masteredCount}
          </p>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">
            {isKids ? 'مكافآت النجوم المحققة' : 'بإتقان يتجاوز 88%'}
          </p>
        </div>

        <div className="py-6 lg:px-6 lg:border-r border-[var(--border-hairline)]">
          <p className="text-xs text-[var(--ink-muted)] mb-1">مراجعات مستحقة اليوم</p>
          <p className="text-2xl md:text-3xl font-bold font-mono-num text-[var(--accent-emerald)]">
            {dueCount}
          </p>
          <button
            type="button"
            onClick={onGoToPlan}
            className="text-xs font-medium text-[var(--accent-emerald)] hover:underline mt-1"
          >
            افتح جدول التكرار المتباعد
          </button>
        </div>

        <div className="py-6 px-4 lg:px-6 lg:border-r border-[var(--border-hairline)]">
          <p className="text-xs text-[var(--ink-muted)] mb-1">جلسات التسميع</p>
          <p className="text-2xl md:text-3xl font-bold font-mono-num text-[var(--ink-primary)]">
            {totalRecitations}
          </p>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">
            سلسلة الاستمرار: <span className="font-mono-num">{streakDays}</span> يوم
          </p>
        </div>
      </section>

      {/* Three Pillars Pedagogy Showcase */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl md:text-3xl font-bold text-[var(--ink-primary)]">
              منهجيات تجمع عراقة الكُتّاب وعلم الذاكرة الحديث
            </h2>
            <p className="text-sm md:text-base text-[var(--ink-secondary)] mt-2">
              ثلاث ركائز متكاملة تجعل الحفظ أيسر وأثبت لجميع الأعمار.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <article className="surface-card rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden bg-[var(--bg-subtle)]">
              <SafeImage
                src={KIDS_IMG}
                alt="حديقة ليلية هادئة بقناديل ذهبية وهلال تمثل التعلم القصصي للأطفال"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex flex-col flex-1 justify-between gap-4">
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-muted)]">01 · للأطفال والناشئة</p>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  التعلم القصصي والصور الذهنية
                </h3>
                <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
                  كل سورة تتحول إلى قصة دافئة ومفاهيم قريبة من عالم الطفل مع إخفاء تدريجي يشبه الألعاب المحفّزة للذاكرة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeAudience('kids');
                  onOpenSurah(112);
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent-emerald)] hover:underline w-fit"
              >
                <Sparkles className="w-4 h-4" />
                <span>افتح مسار الصغار</span>
              </button>
            </div>
          </article>

          <article className="surface-card rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden bg-[var(--bg-subtle)]">
              <SafeImage
                src={ADULTS_IMG}
                alt="دفتر تأمل وقلم ومسبحة وغصن زيتون على حجر فاتح يمثل التدبر للكبار"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex flex-col flex-1 justify-between gap-4">
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-muted)]">02 · للكبار والمتدبرين</p>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  معاني الكلمات والترابط الموضوعي
                </h3>
                <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
                  تفكيك المفردات، ربط الآيات في خريطة ذهنية متماسكة، وتطبيقات حياتية معاصرة تنقل الحفظ من اللسان إلى القلب.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeAudience('adults');
                  onOpenSurah(103);
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent-emerald)] hover:underline w-fit"
              >
                <BookOpen className="w-4 h-4" />
                <span>ابدأ التدبر والحفظ</span>
              </button>
            </div>
          </article>

          <article className="surface-card rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden bg-[var(--bg-subtle)]">
              <SafeImage
                src={TASMI_IMG}
                alt="مشربية خشبية مضيئة ترمز إلى وضوح التلاوة والتسميع الصوتي"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex flex-col flex-1 justify-between gap-4">
              <div className="space-y-2">
                <p className="text-xs text-[var(--ink-muted)]">03 · التثبيت والتقويم</p>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  التسميع الصوتي والتصحيح الدقيق
                </h3>
                <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
                  اقرأ غيباً بالميكروفون أو كتابةً لتحصل على مقارنة كلمة بكلمة، تنبيهات تجويد، وجدولة ذكية للمراجعة القادمة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onGoToTasmi(1)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent-emerald)] hover:underline w-fit"
              >
                <RotateCcw className="w-4 h-4" />
                <span>انتقل للتسميع</span>
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Starter Curriculum Quick Access */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl md:text-3xl font-bold text-[var(--ink-primary)]">
              السور التأسيسية الجاهزة فوراً
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] mt-1">
              مجهزة بالرسم القرآني الموثوق ومعاني الكلمات والتجويد، مع إمكانية فتح أي سورة من السور الـ 114 من صفحة خطتي.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToPlan}
            className="text-sm font-medium text-[var(--accent-emerald)] hover:underline whitespace-nowrap"
          >
            استعراض جميع سور المصحف (114)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {starterSurahs.slice(0, 9).map((surah) => {
            const p = progressMap[surah.number];
            const pct = p ? Math.round((p.memorizedAyahs / Math.max(1, surah.numberOfAyahs)) * 100) : 0;
            const statusText =
              p?.status === 'mastered'
                ? 'متقنة'
                : p?.status === 'review'
                ? 'في المراجعة'
                : p?.status === 'learning'
                ? 'قيد الحفظ'
                : 'جديدة';

            return (
              <button
                key={surah.number}
                type="button"
                onClick={() => onOpenSurah(surah.number)}
                className="surface-card rounded-2xl p-5 text-right hover:border-[var(--accent-emerald)] transition-colors flex flex-col justify-between gap-4 min-h-[124px]"
              >
                <div className="flex items-start justify-between gap-3 w-full">
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-[var(--ink-primary)]">{surah.name}</h3>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {surah.revelationType} · <span className="font-mono-num">{surah.numberOfAyahs}</span> آيات · {statusText}
                    </p>
                  </div>
                  <span className="font-mono-num text-sm font-semibold text-[var(--accent-emerald)]">
                    {surah.number}
                  </span>
                </div>

                <div className="w-full space-y-1.5">
                  {surah.theme && (
                    <p className="text-xs text-[var(--ink-secondary)] line-clamp-1">{surah.theme}</p>
                  )}
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent-emerald)] rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono-num text-xs text-[var(--ink-muted)]">{pct}%</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

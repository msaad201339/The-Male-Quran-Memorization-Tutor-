import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Image as ImageIcon,
  Info,
  Loader2,
  ShieldCheck,
  Type,
  Volume2,
  X,
} from 'lucide-react';
import { AI_GENERATED_LABEL } from '../lib/aiCache';
import {
  fetchTafsirCatalog,
  getCachedTafsirCatalogSync,
  type TafsirCatalogItem,
} from '../lib/tafsirStore';
import { toArabicDigits } from '../lib/tajweed';

interface QuranManifest {
  file?: string;
  source?: string;
  sourceUrl?: string;
  metadataSource?: string;
  verificationSource?: string;
  version?: string;
  downloadedAt?: string;
  sha256?: string;
  byteSize?: number;
  surahCount?: number;
  ayahCount?: number;
}

interface SourcesLicensesViewProps {
  open: boolean;
  onClose: () => void;
}

export function SourcesLicensesView({ open, onClose }: SourcesLicensesViewProps) {
  const [manifest, setManifest] = useState<QuranManifest | null>(null);
  const [manifestError, setManifestError] = useState('');
  const [tafsirs, setTafsirs] = useState<TafsirCatalogItem[]>(
    () => getCachedTafsirCatalogSync() || []
  );
  const [tafsirsError, setTafsirsError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setManifestError('');
    setTafsirsError('');

    const manifestPromise = fetch('/data/manifest.json')
      .then((r) => {
        if (!r.ok) throw new Error('تعذر قراءة ملف manifest.json');
        return r.json() as Promise<QuranManifest>;
      })
      .then((data) => {
        if (!cancelled) setManifest(data);
      })
      .catch(() => {
        if (!cancelled) setManifestError('تعذر تحميل بيانات مصدر النص القرآني حالياً.');
      });

    const tafsirsPromise = fetchTafsirCatalog()
      .then((list) => {
        if (!cancelled) setTafsirs(list);
      })
      .catch(() => {
        if (!cancelled && tafsirs.length === 0) {
          setTafsirsError('تعذر تحديث قائمة التفاسير من الخادم (تحقق من الاتصال).');
        }
      });

    void Promise.allSettled([manifestPromise, tafsirsPromise]).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const formattedDate = manifest?.downloadedAt
    ? new Date(manifest.downloadedAt).toLocaleString('ar-SA', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '—';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-5 animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="المصادر والتراخيص"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--accent-emerald)]" />
            <h2 className="text-base font-bold">المصادر والتراخيص</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[var(--bg-subtle)] hover:opacity-85"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs sm:text-sm">
          {loading && !manifest && (
            <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جارٍ قراءة بيانات المصادر والتحقق...</span>
            </div>
          )}

          {/* 1. Quran Text Source (from manifest.json) */}
          <section className="rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
              <BookOpen className="w-4 h-4" />
              <h3>النص القرآني (الرسم العثماني المحلي)</h3>
            </div>
            {manifestError ? (
              <p className="text-xs text-[var(--status-err)]">{manifestError}</p>
            ) : (
              <dl className="grid grid-cols-1 gap-2 text-xs text-[var(--ink-secondary)]">
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">المصدر المعتمد:</dt>
                  <dd dir="ltr" className="font-mono-num">
                    {manifest?.source || 'Tanzil Project (quran-uthmani)'}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">النسخة:</dt>
                  <dd dir="ltr" className="font-mono-num">
                    {manifest?.version || '—'}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">تاريخ التنزيل:</dt>
                  <dd>{formattedDate}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">مصدر التحقق المقارن:</dt>
                  <dd dir="ltr" className="font-mono-num">
                    {manifest?.verificationSource || 'Quran.com API v4 (text_uthmani)'}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">عدد السور والآيات:</dt>
                  <dd>
                    {toArabicDigits(manifest?.surahCount ?? 114)} سورة ·{' '}
                    {toArabicDigits(manifest?.ayahCount ?? 6236)} آية
                  </dd>
                </div>
                <div className="space-y-1 pt-0.5">
                  <dt className="font-semibold text-[var(--ink-primary)]">
                    بصمة التحقق (SHA-256 Checksum):
                  </dt>
                  <dd
                    dir="ltr"
                    className="font-mono-num text-[11px] break-all bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-2 text-[var(--ink-primary)] select-all"
                  >
                    {manifest?.sha256 || '—'}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          {/* 2. Authentic Tafsirs */}
          <section className="rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center gap-2 font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
              <Info className="w-4 h-4" />
              <h3>مصادر التفاسير المعتمدة</h3>
            </div>
            {tafsirsError && tafsirs.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">{tafsirsError}</p>
            ) : tafsirs.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">جارٍ جلب بيانات التفاسير...</p>
            ) : (
              <ul className="space-y-2.5">
                {tafsirs.map((t) => (
                  <li
                    key={t.slug}
                    className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 text-xs space-y-1"
                  >
                    <p className="font-bold text-[var(--ink-primary)]">{t.bookTitle}</p>
                    <p className="text-[var(--ink-secondary)]">المؤلف: {t.author}</p>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      المصدر: <span dir="ltr">{t.sourceName}</span> · المعرّف:{' '}
                      <span dir="ltr" className="font-mono-num">
                        {t.slug}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-[var(--ink-muted)]">
              التفسير الميسّر للعرض السريع داخل الصفحات يُجلب أيضاً من <span dir="ltr">AlQuran Cloud (ar.muyassar)</span> و<span dir="ltr">Quran.com API v4</span>.
            </p>
          </section>

          {/* 3. Audio, Fonts & Page Images */}
          <section className="rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] p-4 space-y-3 text-xs">
            <h3 className="font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
              التلاوات والخطوط وصور الصفحات
            </h3>
            <div className="space-y-2.5 text-[var(--ink-secondary)]">
              <div className="flex items-start gap-2.5">
                <Volume2 className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent-emerald)]" />
                <div>
                  <p className="font-semibold text-[var(--ink-primary)]">التلاوات الصوتية</p>
                  <p>
                    تُبث التلاوات عبر <span dir="ltr">EveryAyah.com</span> (تسجيلات الحصري والمنشاوي وعبد الباسط والعفاسي وغيرهم من القراء المعتمدين).
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Type className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent-emerald)]" />
                <div>
                  <p className="font-semibold text-[var(--ink-primary)]">الخطوط العثمانية (QCF V2)</p>
                  <p>
                    خطوط صفحات مصحف المدينة (مجمع الملك فهد لطباعة المصحف الشريف) عبر{' '}
                    <span dir="ltr">Quran Foundation (verses.quran.foundation / quran.com)</span>.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <ImageIcon className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent-emerald)]" />
                <div>
                  <p className="font-semibold text-[var(--ink-primary)]">صور الصفحات المصوّرة</p>
                  <p>
                    صفحات مصحف حفص عالية الدقة والقياسية من مستودع{' '}
                    <span dir="ltr">maknon/Quran</span> (<span dir="ltr">pages-hafs-high / pages-hafs</span>).
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 4. AI-Generated Explanations Notice */}
          <section className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/60 p-4 space-y-1.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h3>تنبيه بشأن الشروح والتعليقات الآلية</h3>
            </div>
            <p className="leading-relaxed text-amber-900 dark:text-amber-200/90">
              {AI_GENERATED_LABEL}. وتُحفظ نصوص القرآن والتفاسير المعتمدة (الطبري، القرطبي، الميسّر، السعدي) منفصلة تماماً عن أي محتوى مولَّد آلياً، كما يُعد التسميع الآلي وسيلة مساعدة لا تغني عن العرض على معلّم متقن.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

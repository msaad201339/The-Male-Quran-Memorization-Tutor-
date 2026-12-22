import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  FileDown,
  FileText,
  GitBranch,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { AI_GENERATED_LABEL } from '../lib/aiCache';
import {
  exportRabtaAsPdf,
  exportRabtaAsPrintableHtml,
  exportRabtaAsWord,
  type RabtaExportScope,
} from '../lib/exportRabta';
import { toArabicDigits } from '../lib/tajweed';

export interface RabtaExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultScope?: RabtaExportScope;
  surahNumber?: number;
  surahName?: string;
  pageNumber?: number;
  startAyah?: number;
  endAyah?: number;
}

export function RabtaExportModal({
  open,
  onClose,
  defaultScope = 'full',
  surahNumber,
  surahName,
  pageNumber,
  startAyah,
  endAyah,
}: RabtaExportModalProps) {
  const [scope, setScope] = useState<RabtaExportScope>(defaultScope);
  const [includeSegments, setIncludeSegments] = useState(true);
  const [includeDetailedAyahs, setIncludeDetailedAyahs] = useState(true);
  const [includePages, setIncludePages] = useState(true);
  const [includeQuranText, setIncludeQuranText] = useState(defaultScope !== 'full');

  const [busy, setBusy] = useState<'word' | 'pdf' | 'html' | null>(null);
  const [progressText, setProgressText] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setScope(defaultScope);
    setIncludeQuranText(defaultScope !== 'full');
    setFeedback(null);
    setProgressText('');
  }, [open, defaultScope]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasSurah = Boolean(surahNumber && surahNumber >= 1 && surahNumber <= 114);
  const hasPage = Boolean(pageNumber && pageNumber >= 1 && pageNumber <= 604);
  const hasPassage = Boolean(hasSurah && startAyah && endAyah && endAyah >= startAyah);

  const runExport = async (kind: 'word' | 'pdf' | 'html') => {
    if (!includeSegments && !includeDetailedAyahs && !includePages && !includeQuranText) {
      setFeedback({ kind: 'err', text: 'اختر قسماً واحداً على الأقل لتضمينه في الملف.' });
      return;
    }
    setBusy(kind);
    setFeedback(null);
    setProgressText('جارٍ التحضير...');
    const opts = {
      scope,
      surahNumber,
      pageNumber,
      startAyah,
      endAyah,
      includeSegments,
      includeDetailedAyahs,
      includePages: scope === 'passage' ? false : includePages,
      includeQuranText,
      onProgress: (label: string) => setProgressText(label),
    };
    try {
      if (kind === 'word') {
        await exportRabtaAsWord(opts);
        setFeedback({
          kind: 'ok',
          text: 'تم تنزيل ملف الوورد (.docx) لخريطة الربط بنجاح.',
        });
      } else if (kind === 'pdf') {
        await exportRabtaAsPdf(opts);
        setFeedback({
          kind: 'ok',
          text: 'تم فتح نافذة الطباعة — اختر «حفظ كـ PDF» للحصول على ملف PDF عربي واضح.',
        });
      } else {
        await exportRabtaAsPrintableHtml(opts);
        setFeedback({
          kind: 'ok',
          text: 'تم تنزيل النسخة القابلة للطباعة (HTML) لفتحها وحفظها كـ PDF دون اتصال.',
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير الملف حالياً. حاول مرة أخرى.',
      });
    } finally {
      setBusy(null);
      setProgressText('');
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تحميل خريطة الربط للقرآن الكريم ملف وورد أو PDF"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] flex items-center justify-center shrink-0">
              <GitBranch className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--ink-primary)] truncate">
                تحميل خريطة الربط (Word / PDF)
              </h2>
              <p className="text-[11px] text-[var(--ink-muted)] truncate">
                جميع السور (١١٤) والمقاطع وصفحات المصحف (٦٠٤) محلياً دون اتصال
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Scope Selector */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-[var(--ink-primary)]">اختر نطاق التحميل:</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setScope('full');
                  setIncludePages(true);
                  setIncludeQuranText(false);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl border text-right text-xs font-semibold transition-colors ${
                  scope === 'full'
                    ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                }`}
              >
                المصحف كاملاً (١١٤ سورة)
              </button>

              {hasSurah && (
                <button
                  type="button"
                  onClick={() => {
                    setScope('surah');
                    setIncludeQuranText(true);
                  }}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-right text-xs font-semibold transition-colors truncate ${
                    scope === 'surah'
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {surahName || `سورة ${toArabicDigits(surahNumber!)}`}
                </button>
              )}

              {hasPage && (
                <button
                  type="button"
                  onClick={() => {
                    setScope('page');
                    setIncludePages(true);
                    setIncludeQuranText(true);
                  }}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-right text-xs font-semibold transition-colors ${
                    scope === 'page'
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  صفحة {toArabicDigits(pageNumber!)}
                </button>
              )}

              {hasPassage && (
                <button
                  type="button"
                  onClick={() => {
                    setScope('passage');
                    setIncludeQuranText(true);
                  }}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-right text-xs font-semibold transition-colors ${
                    scope === 'passage'
                      ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  المقطع ({toArabicDigits(startAyah!)}–{toArabicDigits(endAyah!)})
                </button>
              )}
            </div>
          </div>

          {/* Content Checkboxes */}
          <div className="rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
            <p className="text-xs font-bold text-[var(--ink-primary)]">الأقسام المضمّنة في الملف:</p>

            <label className="flex items-start gap-2.5 text-xs text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeSegments}
                onChange={(e) => setIncludeSegments(e.target.checked)}
                className="mt-0.5 accent-[#1C5A3C]"
              />
              <span>المحاور الرئيسية ومقاطع الربط بين السور والآيات (مكتملة لـ ١١٤ سورة)</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeDetailedAyahs}
                onChange={(e) => setIncludeDetailedAyahs(e.target.checked)}
                className="mt-0.5 accent-[#1C5A3C]"
              />
              <span>ملاحظات الربط والتدبر التفصيلية للآيات المتوفرة</span>
            </label>

            {scope !== 'passage' && (
              <label className="flex items-start gap-2.5 text-xs text-[var(--ink-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePages}
                  onChange={(e) => setIncludePages(e.target.checked)}
                  className="mt-0.5 accent-[#1C5A3C]"
                />
                <span>
                  {scope === 'full'
                    ? 'خريطة ربط صفحات المصحف (٦٠٤ صفحات كاملة)'
                    : 'خريطة ربط الصفحات المرتبطة بالنطاق المحدد'}
                </span>
              </label>
            )}

            <label className="flex items-start gap-2.5 text-xs text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeQuranText}
                onChange={(e) => setIncludeQuranText(e.target.checked)}
                className="mt-0.5 accent-[#1C5A3C]"
              />
              <span>
                تضمين نص الآيات من مصحف المدينة (مصحح وموثق)
                {scope === 'full' && (
                  <span className="block text-[10px] text-[var(--ink-muted)]">
                    ملاحظة: تضمين جميع الـ ٦,٢٣٦ آية يجعل الملف أكبر ويحتاج بضع ثوانٍ إضافية للتجهيز.
                  </span>
                )}
              </span>
            </label>
          </div>

          <p className="text-[11px] text-[#9E5210] dark:text-[#F4C276] bg-[var(--bg-brass-soft)]/60 border border-[#B88E3B]/25 rounded-xl px-3 py-2 leading-relaxed">
            تنبيه: {AI_GENERATED_LABEL}
          </p>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runExport('word')}
              className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#2B579A] text-white hover:opacity-95 transition-opacity disabled:opacity-55 flex items-center justify-center gap-2.5 text-xs font-bold shadow-sm"
            >
              {busy === 'word' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>تحميل ملف وورد (.docx)</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runExport('pdf')}
              className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#0B4F4A] text-[#FBF4E1] hover:opacity-95 transition-opacity disabled:opacity-55 flex items-center justify-center gap-2.5 text-xs font-bold shadow-sm"
            >
              {busy === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>تصدير / حفظ PDF</span>
            </button>
          </div>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runExport('html')}
            className="w-full min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {busy === 'html' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>تنزيل نسخة HTML قابلة للطباعة وحفظها كـ PDF من المتصفح</span>
          </button>

          {progressText && (
            <p className="text-[11px] text-[var(--ink-muted)] text-center flex items-center justify-center gap-1.5">
              <Download className="w-3.5 h-3.5 animate-bounce" />
              <span>{progressText}</span>
            </p>
          )}

          {feedback && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                feedback.kind === 'ok'
                  ? 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                  : 'bg-[var(--status-err-bg)] text-[var(--status-err)]'
              }`}
            >
              {feedback.kind === 'ok' && <Check className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

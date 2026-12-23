import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mic,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import type { SurahSummary } from '../types/quran';
import { compareArabicWords, tokenizeArabicWords } from '../lib/arabic';
import { pickExamQuestion, type ExamQuestion, type ExamScope } from '../lib/quranLocator';
import { useTasmiSettings } from '../lib/tasmiSettings';
import { toArabicDigits } from '../lib/tajweed';
import { useQuranAudio } from '../contexts/QuranAudioContext';
import { MicClarityMeter } from './MicClarityMeter';

interface SpeechRecognitionAlt {
  transcript: string;
}
interface SpeechRecognitionRes {
  isFinal: boolean;
  length: number;
  [idx: number]: SpeechRecognitionAlt;
}
interface SpeechRecognitionEv {
  results: { length: number; [idx: number]: SpeechRecognitionRes };
}
interface SpeechRecognitionObj {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEv) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechCtor = new () => SpeechRecognitionObj;

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface TasmiExamPanelProps {
  currentSurahNumber: number;
  allSurahs: SurahSummary[];
  onJumpToPage?: (page: number) => void;
}

export function TasmiExamPanel({
  currentSurahNumber,
  allSurahs,
  onJumpToPage,
}: TasmiExamPanelProps) {
  const { tasmiLevel } = useTasmiSettings();
  const { playQueue } = useQuranAudio();

  const [scope, setScope] = useState<ExamScope>('juz');
  const [scopeId, setScopeId] = useState<number>(30);
  const [loading, setLoading] = useState(false);
  const [question, setQuestion] = useState<ExamQuestion | null>(null);
  const [spokenText, setSpokenText] = useState('');
  const [revealAll, setRevealAll] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [micError, setMicError] = useState('');

  const recRef = useRef<SpeechRecognitionObj | null>(null);
  const keepRef = useRef(false);
  const committedRef = useRef('');

  const stopListening = useCallback(() => {
    keepRef.current = false;
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recRef.current = null;
    }
    setIsListening(false);
  }, []);

  const loadNewQuestion = useCallback(
    async (nextScope: ExamScope = scope, nextId: number = scopeId) => {
      stopListening();
      setLoading(true);
      setSpokenText('');
      committedRef.current = '';
      setRevealAll(false);
      setMicError('');
      try {
        const q = await pickExamQuestion(nextScope, nextId);
        setQuestion(q);
      } finally {
        setLoading(false);
      }
    },
    [scope, scopeId, stopListening]
  );

  useEffect(() => {
    void loadNewQuestion('juz', 30);
    return () => stopListening();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startListening() {
    setMicError('');
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setMicError('متصفحك لا يدعم التعرّف الصوتي المباشر؛ يمكنك كتابة الإكمال في الحقل أدناه.');
      return;
    }
    keepRef.current = true;

    const boot = () => {
      if (!keepRef.current) return;
      const rec = new Ctor();
      rec.lang = 'ar-SA';
      rec.continuous = true;
      rec.interimResults = true;
      let sessionFinal = '';

      rec.onresult = (ev) => {
        const finals: string[] = [];
        const interims: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const txt = item?.[0]?.transcript?.trim() || '';
          if (!txt) continue;
          if (item.isFinal) finals.push(txt);
          else interims.push(txt);
        }
        sessionFinal = finals.join(' ');
        const full = [committedRef.current, sessionFinal, interims.join(' ')]
          .filter(Boolean)
          .join(' ')
          .trim();
        setSpokenText(full);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicError('يرجى السماح بالوصول إلى الميكروفون لبدء الاختبار الصوتي.');
          stopListening();
        }
      };

      rec.onend = () => {
        if (sessionFinal) {
          committedRef.current = [committedRef.current, sessionFinal].filter(Boolean).join(' ');
        }
        if (keepRef.current) {
          window.setTimeout(boot, 160);
        } else {
          setIsListening(false);
        }
      };

      recRef.current = rec;
      try {
        rec.start();
        setIsListening(true);
      } catch {
        setMicError('تعذر تشغيل الميكروفون.');
        stopListening();
      }
    };

    boot();
  }

  function handlePlaySheikh() {
    if (!question) return;
    playQueue(
      question.ayahs.map((a) => ({
        surahNumber: a.surah,
        ayahNumber: a.ayah,
        surahName: a.surahName,
        reciterId: 'alafasy',
        pageNumber: a.page,
        surahTotalAyahs: allSurahs.find((s) => s.number === a.surah)?.numberOfAyahs,
      })),
      0,
      { reciterId: 'alafasy', continueInSurah: false }
    );
  }

  const evaluation = useMemo(() => {
    if (!question) return null;
    const expectedWords = question.fullAyahText.trim().split(/\s+/).filter(Boolean);
    const spokenTokens = tokenizeArabicWords(spokenText);

    let correctCount = 0;
    let wrongCount = 0;

    const wordResults = expectedWords.map((expected, idx) => {
      const spoken = spokenTokens[idx];
      if (!spoken) {
        return { expected, status: 'pending' as const };
      }
      const cmp = compareArabicWords(expected, spoken, tasmiLevel);
      if (cmp.matched) {
        correctCount += 1;
        return { expected, spoken, status: 'correct' as const };
      }
      wrongCount += 1;
      return { expected, spoken, status: 'wrong' as const };
    });

    const attempted = correctCount + wrongCount;
    const accuracy = attempted > 0 ? Math.round((correctCount / attempted) * 100) : 0;
    const completed = expectedWords.length > 0 && attempted >= expectedWords.length;

    return { expectedWords, wordResults, correctCount, wrongCount, attempted, accuracy, completed };
  }, [question, spokenText, tasmiLevel]);

  return (
    <div dir="rtl" className="space-y-5 animate-fade-in">
      {/* Scope Picker Card */}
      <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--ink-primary)]">
              اختبار الحفظ (أكمل الآيات)
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              اختر نطاق الاختبار: ربع، جزء، سورة، أو القرآن الكريم كاملاً، ثم أكمل النطق لتظهر الآيات تباعاً.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadNewQuestion(scope, scopeId)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#1C5A3C] text-white text-xs font-bold hover:bg-[#15452E] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>سؤال آخر</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'rub', label: 'ربع' },
              { id: 'juz', label: 'جزء' },
              { id: 'surah', label: 'سورة' },
              { id: 'all', label: 'القرآن كاملاً' },
            ] as Array<{ id: ExamScope; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setScope(opt.id);
                const defaultId =
                  opt.id === 'rub' ? 1 : opt.id === 'juz' ? 30 : opt.id === 'surah' ? currentSurahNumber : 0;
                setScopeId(defaultId);
                void loadNewQuestion(opt.id, defaultId);
              }}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold border transition-colors ${
                scope === opt.id
                  ? 'bg-[#1C5A3C] text-white border-[#1C5A3C]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-hairline)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {scope === 'rub' && (
            <select
              aria-label="اختر الربع"
              value={scopeId}
              onChange={(e) => {
                const n = Number(e.target.value);
                setScopeId(n);
                void loadNewQuestion('rub', n);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-semibold"
            >
              {Array.from({ length: 240 }, (_, i) => i + 1).map((r) => (
                <option key={r} value={r}>
                  الربع {toArabicDigits(r)} (الحزب {toArabicDigits(Math.ceil(r / 4))})
                </option>
              ))}
            </select>
          )}

          {scope === 'juz' && (
            <select
              aria-label="اختر الجزء"
              value={scopeId}
              onChange={(e) => {
                const n = Number(e.target.value);
                setScopeId(n);
                void loadNewQuestion('juz', n);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-semibold"
            >
              {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
                <option key={j} value={j}>
                  الجزء {toArabicDigits(j)}
                </option>
              ))}
            </select>
          )}

          {scope === 'surah' && (
            <select
              aria-label="اختر السورة"
              value={scopeId}
              onChange={(e) => {
                const n = Number(e.target.value);
                setScopeId(n);
                void loadNewQuestion('surah', n);
              }}
              className="min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-semibold"
            >
              {allSurahs.map((s) => (
                <option key={s.number} value={s.number}>
                  {toArabicDigits(s.number)}. {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Prompt & Live Answer Board */}
      <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-5">
        {loading || !question ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[var(--ink-muted)]">
            <Loader2 className="w-6 h-6 animate-spin text-[#1C5A3C]" />
            <span>جارٍ اختيار سؤال الاختبار...</span>
          </div>
        ) : (
          <>
            <div className="rounded-xl bg-[var(--bg-accent-soft)] border border-[#1C5A3C]/25 p-4 text-center space-y-2">
              <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                أكمل من قول الله تعالى ({question.scopeLabel})
              </p>
              <p className="font-quran text-2xl sm:text-3xl leading-loose text-[var(--ink-primary)]">
                ﴿{question.promptWords} ...﴾
              </p>
              <p className="text-[11px] text-[var(--ink-muted)]">
                {revealAll || evaluation?.completed
                  ? `${question.surahName} — بداية من الآية ${toArabicDigits(question.ayah)} (ص ${toArabicDigits(question.page)})`
                  : 'انطق الآيات أو اكتبها لإظهارها والتصحيح المباشر'}
              </p>
            </div>

            {/* Revealed Word-by-Word Grid */}
            <div className="min-h-[110px] rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] p-4 flex flex-wrap gap-2 items-center leading-loose">
              {evaluation?.wordResults.map((w, idx) => {
                const isHidden = w.status === 'pending' && !revealAll;
                return (
                  <span
                    key={`${question.surah}:${question.ayah}-${idx}`}
                    className={`font-quran text-xl sm:text-2xl px-2 py-0.5 rounded-lg transition-colors ${
                      w.status === 'correct'
                        ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                        : w.status === 'wrong'
                        ? 'bg-[var(--status-err-bg)] text-[var(--status-err)] underline decoration-2 underline-offset-4'
                        : isHidden
                        ? 'bg-[var(--border-hairline)]/65 text-transparent select-none'
                        : 'text-[var(--ink-primary)] opacity-85'
                    }`}
                  >
                    {w.expected}
                  </span>
                );
              })}
            </div>

            {/* Controls & Live Clarity Meter */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {!isListening ? (
                  <button
                    type="button"
                    onClick={startListening}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[#1C5A3C] text-white text-xs sm:text-sm font-bold hover:bg-[#15452E] shadow-sm"
                  >
                    <Mic className="w-4 h-4" />
                    <span>ابدأ النطق</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopListening}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-[#A62E2E] text-white text-xs sm:text-sm font-bold hover:opacity-90 shadow-sm"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span>إيقاف</span>
                  </button>
                )}
                <MicClarityMeter active={isListening} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePlaySheikh}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[var(--bg-brass-soft)] text-[#9C762F] dark:text-[#E8C57B] text-xs font-bold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>استمع للشيخ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRevealAll((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-secondary)] text-xs font-semibold"
                >
                  {revealAll ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  <span>{revealAll ? 'إخفاء الآيات' : 'كشف الآيات'}</span>
                </button>
                {onJumpToPage && (revealAll || evaluation?.completed) && (
                  <button
                    type="button"
                    onClick={() => onJumpToPage(question.page)}
                    className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold"
                  >
                    <span>افتح ص {toArabicDigits(question.page)}</span>
                  </button>
                )}
              </div>
            </div>

            {micError && (
              <p className="text-xs text-[#A62E2E] dark:text-[#F88A8A] font-medium">{micError}</p>
            )}

            {/* Typed fallback / live transcript */}
            <textarea
              dir="rtl"
              rows={2}
              value={spokenText}
              onChange={(e) => setSpokenText(e.target.value)}
              placeholder="أو اكتب تكملة الآيات هنا ليظهر التصحيح كلمة بكلمة..."
              className="w-full p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-quran text-xl leading-relaxed focus:outline-none focus:border-[#1C5A3C]"
            />

            {/* Live Score Bar */}
            {evaluation && evaluation.attempted > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
                <div className="flex items-center gap-4">
                  <span>
                    صحيح: <strong className="font-mono-num text-[var(--status-ok)]">{evaluation.correctCount}</strong>
                  </span>
                  <span>
                    أخطاء: <strong className="font-mono-num text-[var(--status-err)]">{evaluation.wrongCount}</strong>
                  </span>
                  <span>
                    الدقة: <strong className="font-mono-num text-[var(--ink-primary)]">{evaluation.accuracy}%</strong>
                  </span>
                </div>
                {evaluation.completed && (
                  <span className="inline-flex items-center gap-1 font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>أتممت الإجابة!</span>
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

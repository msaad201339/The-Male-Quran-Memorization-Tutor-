import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  HelpCircle,
  ListChecks,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  RotateCcw,
  SkipForward,
  Square,
  Type,
  Volume2,
  Waves,
} from 'lucide-react';
import type {
  LearnerAudience,
  RecitationRecord,
  SurahDetail,
  SurahSummary,
  TasmiEvaluationResult,
} from '../types/quran';
import type { QcfPageData, QcfWord } from '../types/qcf';
import type { MushafCustomization } from '../types/mushafReader';
import { SURAH_START_PAGES } from '../data/mushafMetadata';
import { tokenizeArabicWords } from '../lib/arabic';
import {
  createInitialMatchState,
  evaluateTypedTextLive,
  extractRecitableWords,
  getQcfWordKey,
  processTranscriptTokens,
  type LiveMatchState,
} from '../lib/liveMatcher';
import { toArabicDigits } from '../lib/tajweed';
import {
  AI_GENERATED_LABEL,
  sanitizeFriendlyError,
  TASMI_DISCLAIMER_LABEL,
} from '../lib/aiCache';
import { QcfMadinahPage } from './QcfMadinahPage';
import { TasmiLevelSelector } from './TasmiLevelSelector';
import { MicClarityMeter } from './MicClarityMeter';
import { TasmiExamPanel } from './TasmiExamPanel';
import { locateRecitedAyah } from '../lib/quranLocator';
import { useQuranAudio } from '../contexts/QuranAudioContext';
import { getTasmiLevelMeta, getTasmiPaceMeta, useTasmiSettings } from '../lib/tasmiSettings';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface TasmiViewProps {
  surah: SurahDetail;
  allSurahs?: SurahSummary[];
  initialStartAyah?: number;
  initialEndAyah?: number;
  initialPageNumber?: number;
  audience: LearnerAudience;
  onChangeAudience: (a: LearnerAudience) => void;
  recentRecitations: RecitationRecord[];
  onEvaluationSaved: (result: TasmiEvaluationResult, ayahRange: string) => void;
  onOpenSurahPicker: () => void;
  darkMode?: boolean;
  mushafCustom?: MushafCustomization;
}

type TasmiInputMode = 'live' | 'exam' | 'text' | 'audio';

export function TasmiView({
  surah,
  allSurahs = [],
  initialStartAyah = 1,
  initialEndAyah,
  initialPageNumber,
  audience,
  onChangeAudience,
  recentRecitations,
  onEvaluationSaved,
  onOpenSurahPicker,
  darkMode = false,
  mushafCustom,
}: TasmiViewProps) {
  const resolveDefaultPage = (s: SurahDetail) =>
    initialPageNumber || s.startPage || SURAH_START_PAGES[s.number] || 1;

  const [inputMode, setInputMode] = useState<TasmiInputMode>('live');
  const [pageNumber, setPageNumber] = useState<number>(() => resolveDefaultPage(surah));
  const [qcfPage, setQcfPage] = useState<QcfPageData | null>(null);
  const [strictBlankOnly, setStrictBlankOnly] = useState(true);
  const [peekAll, setPeekAll] = useState(false);
  const [tasmiFullscreen, setTasmiFullscreen] = useState(false);
  const [tasmiChromeVisible, setTasmiChromeVisible] = useState(true);
  const { playQueue: playGlobalAudioQueue } = useQuranAudio();
  const [autoLocateMode, setAutoLocateMode] = useState(false);
  const [autoLocateStatus, setAutoLocateStatus] = useState('');
  const autoLocateModeRef = useRef(false);
  const locatingRef = useRef(false);
  const autoFlippingPageRef = useRef(false);
  autoLocateModeRef.current = autoLocateMode;
  const { tasmiLevel, setTasmiLevel, tasmiPace, setTasmiPace } = useTasmiSettings();
  const tasmiLevelRef = useRef(tasmiLevel);
  const tasmiPaceRef = useRef(tasmiPace);
  tasmiLevelRef.current = tasmiLevel;
  tasmiPaceRef.current = tasmiPace;
  const tasmiHideTimerRef = useRef<number | null>(null);

  const revealTasmiChrome = useCallback(() => {
    setTasmiChromeVisible(true);
    if (tasmiHideTimerRef.current) window.clearTimeout(tasmiHideTimerRef.current);
    tasmiHideTimerRef.current = window.setTimeout(() => {
      setTasmiChromeVisible(false);
    }, 3000);
  }, []);

  useEffect(() => {
    if (!tasmiFullscreen) return;
    tasmiHideTimerRef.current = window.setTimeout(() => {
      setTasmiChromeVisible(false);
    }, 2200);
    return () => {
      if (tasmiHideTimerRef.current) window.clearTimeout(tasmiHideTimerRef.current);
    };
  }, [tasmiFullscreen]);

  // Live voice recognition state
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [matchState, setMatchState] = useState<LiveMatchState>(() => createInitialMatchState());
  const [sessionSeconds, setSessionSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const committedTokensRef = useRef<string[]>([]);
  const finalMatchRef = useRef<LiveMatchState>(createInitialMatchState());
  const pageWordsRef = useRef<QcfWord[]>([]);
  const sessionTimerRef = useRef<number | null>(null);
  const autoEvaluatedRef = useRef(false);

  // Audio recording fallback state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string>('audio/webm');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioTimerRef = useRef<number | null>(null);

  // Typed text live recall state
  const [typedText, setTypedText] = useState('');

  // Shared evaluation report state
  const [evaluating, setEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastRetryAction, setLastRetryAction] = useState<{ type: 'text'; text: string } | { type: 'audio' } | null>(null);
  const [result, setResult] = useState<TasmiEvaluationResult | null>(null);

  const pageWords = useMemo(() => extractRecitableWords(qcfPage), [qcfPage]);
  const allowBismillahSkip = useMemo(() => {
    if (!qcfPage) return true;
    // Do NOT skip Bismillah if the page contains Surah Al-Fatihah 1:1
    return !qcfPage.surah_numbers.includes(1);
  }, [qcfPage]);

  useEffect(() => {
    pageWordsRef.current = pageWords;
  }, [pageWords]);

  const pageExpectedText = useMemo(
    () => pageWords.map((w) => w.text_uthmani).join(' '),
    [pageWords]
  );

  const pageAyahRangeLabel = useMemo(() => {
    if (!qcfPage || pageWords.length === 0) {
      return `ص ${toArabicDigits(pageNumber)}`;
    }
    const first = pageWords[0];
    const last = pageWords[pageWords.length - 1];
    if (first.surah_number === last.surah_number) {
      return `ص ${toArabicDigits(pageNumber)} · الآيات ${toArabicDigits(first.ayah_number)}–${toArabicDigits(last.ayah_number)}`;
    }
    return `صفحة ${toArabicDigits(pageNumber)}`;
  }, [qcfPage, pageWords, pageNumber]);

  const stopLiveListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    if (sessionTimerRef.current) {
      window.clearInterval(sessionTimerRef.current);
      sessionTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop race
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  const resetLiveSession = useCallback(() => {
    stopLiveListening();
    committedTokensRef.current = [];
    const fresh = createInitialMatchState();
    finalMatchRef.current = fresh;
    autoEvaluatedRef.current = false;
    setMatchState(fresh);
    setTypedText('');
    setSessionSeconds(0);
    setInterimText('');
    setErrorMsg('');
    setResult(null);
    setPeekAll(false);
  }, [stopLiveListening]);

  // Reset when Surah or initial page changes
  useEffect(() => {
    const nextPage = resolveDefaultPage(surah);
    setPageNumber(nextPage);
    resetLiveSession();
    clearAudioRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surah.number, initialPageNumber, initialStartAyah, initialEndAyah]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopLiveListening();
      if (audioTimerRef.current) window.clearInterval(audioTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl, stopLiveListening]);

  // Re-evaluate typed text live against the blank QCF V2 page
  useEffect(() => {
    if (inputMode !== 'text' || pageWords.length === 0) return;
    const next = evaluateTypedTextLive(
      pageWords,
      typedText,
      allowBismillahSkip,
      tasmiLevel,
      tasmiPace
    );
    setMatchState(next);
  }, [typedText, inputMode, pageWords, allowBismillahSkip, tasmiLevel, tasmiPace]);

  // Auto-flip to the next page during live voice Tasmi (or evaluate when reaching page 604)
  useEffect(() => {
    if (
      inputMode === 'live' &&
      isListening &&
      matchState.finished &&
      pageWords.length > 0 &&
      !autoLocateMode
    ) {
      if (pageNumber < 604 && !autoFlippingPageRef.current) {
        autoFlippingPageRef.current = true;
        setAutoLocateStatus(`أحسنت! جارٍ تقليب الصفحة إلى ص ${toArabicDigits(pageNumber + 1)}...`);
        const t = window.setTimeout(() => {
          committedTokensRef.current = [];
          const fresh = createInitialMatchState();
          finalMatchRef.current = fresh;
          autoEvaluatedRef.current = false;
          setMatchState(fresh);
          setInterimText('');
          setPageNumber((p) => Math.min(604, p + 1));
          autoFlippingPageRef.current = false;
          window.setTimeout(() => setAutoLocateStatus(''), 2400);
        }, 700);
        return () => window.clearTimeout(t);
      }
      if (pageNumber >= 604 && !autoEvaluatedRef.current) {
        autoEvaluatedRef.current = true;
        stopLiveListening();
        void submitAutoEvaluation(matchState.spokenTokensHistory.join(' '));
      }
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchState.finished, isListening, inputMode, pageWords.length, pageNumber, autoLocateMode]);

  function playSheikhForVerse(verseKey?: string) {
    if (!verseKey) return;
    const [sStr, aStr] = verseKey.split(':');
    const sNum = Number(sStr);
    const aNum = Number(aStr);
    if (!Number.isInteger(sNum) || !Number.isInteger(aNum) || sNum < 1 || aNum < 1) return;
    const sName =
      allSurahs.find((s) => s.number === sNum)?.name ||
      (sNum === surah.number ? surah.name : `سورة ${toArabicDigits(sNum)}`);
    playGlobalAudioQueue(
      [
        {
          surahNumber: sNum,
          ayahNumber: aNum,
          surahName: sName,
          reciterId: 'alafasy',
          pageNumber,
          surahTotalAyahs: allSurahs.find((s) => s.number === sNum)?.numberOfAyahs,
        },
      ],
      0,
      { reciterId: 'alafasy', continueInSurah: false }
    );
  }

  const handlePageLoaded = useCallback((loaded: QcfPageData) => {
    setQcfPage((prev) => (prev?.page_number === loaded.page_number ? prev : loaded));
  }, []);

  function handleChangePage(nextPage: number) {
    if (nextPage === pageNumber) return;
    setPageNumber(nextPage);
    setQcfPage(null);
    resetLiveSession();
  }

  function startLiveRecognition() {
    setErrorMsg('');
    setResult(null);
    setPeekAll(false);

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg(
        'متصفحك الحالي لا يدعم التعرّف الصوتي المباشر كلمة بكلمة. يمكنك استخدام التسجيل الصوتي الكامل أو التسميع الكتابي الحي.'
      );
      return;
    }

    if (pageWordsRef.current.length === 0) {
      setErrorMsg('انتظر لحظة حتى تكتمل بيانات الصفحة ثم ابدأ التسميع.');
      return;
    }

    shouldKeepListeningRef.current = true;
    autoEvaluatedRef.current = false;

    const bootRecognizer = () => {
      if (!shouldKeepListeningRef.current) return;
      const rec = new Ctor();
      rec.lang = 'ar-SA';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let sessionFinalTokens: string[] = [];

      rec.onresult = (ev) => {
        const finalParts: string[] = [];
        const interimParts: string[] = [];

        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item?.[0]?.transcript?.trim() || '';
          if (!text) continue;
          if (item.isFinal) finalParts.push(text);
          else interimParts.push(text);
        }

        const newFinalTokens = tokenizeArabicWords(finalParts.join(' '));
        sessionFinalTokens = newFinalTokens;
        const interimTokens = tokenizeArabicWords(interimParts.join(' '));

        const combinedFinalTokens = [...committedTokensRef.current, ...newFinalTokens];

        // Free-Recitation Auto-Locate: find recited ayah across entire Quran and jump right to its page
        if (autoLocateModeRef.current) {
          const probe = [...combinedFinalTokens, ...interimTokens].join(' ').trim();
          setInterimText(probe);
          if (!locatingRef.current && tokenizeArabicWords(probe).length >= 2) {
            locatingRef.current = true;
            setAutoLocateStatus('جارٍ تحديد الموضع من القرآن الكريم...');
            void locateRecitedAyah(probe)
              .then((found) => {
                if (!found || !autoLocateModeRef.current) {
                  setAutoLocateStatus('واصل القراءة بوضوح لتحديد الآية...');
                  return;
                }
                autoLocateModeRef.current = false;
                setAutoLocateMode(false);
                setAutoLocateStatus(`تم الفتح على ${found.surahName} — آية ${toArabicDigits(found.ayah)} (ص ${toArabicDigits(found.page)})`);
                committedTokensRef.current = [];
                finalMatchRef.current = createInitialMatchState();
                setMatchState(createInitialMatchState());
                if (found.page !== pageNumber) setPageNumber(found.page);
                window.setTimeout(() => setAutoLocateStatus(''), 4000);
              })
              .finally(() => {
                locatingRef.current = false;
              });
          }
          return;
        }

        // Commit finalized tokens with automatic wrong-word checking
        if (combinedFinalTokens.length > finalMatchRef.current.lastProcessedTokenCount) {
          finalMatchRef.current = processTranscriptTokens(
            finalMatchRef.current,
            pageWordsRef.current,
            combinedFinalTokens,
            {
              allowBismillahSkip,
              isFinalChunk: true,
              level: tasmiLevelRef.current,
              pace: tasmiPaceRef.current,
            }
          );
        }

        // Preview interim tokens immediately so each word pops onto the blank page right as you pronounce it
        let displayState = finalMatchRef.current;
        if (interimTokens.length > 0) {
          const previewTokens = [...combinedFinalTokens, ...interimTokens];
          displayState = processTranscriptTokens(
            finalMatchRef.current,
            pageWordsRef.current,
            previewTokens,
            {
              allowBismillahSkip,
              isFinalChunk: false,
              level: tasmiLevelRef.current,
              pace: tasmiPaceRef.current,
            }
          );
        }

        setInterimText(interimParts.join(' '));
        setMatchState(displayState);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          shouldKeepListeningRef.current = false;
          setIsListening(false);
          setErrorMsg(
            'يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لبدء الإظهار المباشر كلمة بكلمة.'
          );
        } else if (ev.error === 'no-speech') {
          // Keep waiting quietly
        } else if (ev.error !== 'aborted') {
          setErrorMsg('تعثر التقاط الصوت مؤقتاً. تأكد من هدوء المكان ثم تابع القراءة.');
        }
      };

      rec.onend = () => {
        // Persist finalized tokens from this recognizer segment before auto-restarting
        if (sessionFinalTokens.length > 0) {
          committedTokensRef.current = [...committedTokensRef.current, ...sessionFinalTokens];
        }
        if (shouldKeepListeningRef.current && !finalMatchRef.current.finished) {
          try {
            const delay = getTasmiPaceMeta(tasmiPaceRef.current).restartDelayMs;
            window.setTimeout(bootRecognizer, delay);
          } catch {
            setIsListening(false);
          }
        } else {
          setIsListening(false);
          if (sessionTimerRef.current) {
            window.clearInterval(sessionTimerRef.current);
            sessionTimerRef.current = null;
          }
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        setIsListening(true);
      } catch {
        setErrorMsg('تعذر تشغيل الميكروفون حالياً. حاول مرة أخرى أو استخدم التسميع الكتابي الحي.');
        setIsListening(false);
      }
    };

    if (!sessionTimerRef.current) {
      sessionTimerRef.current = window.setInterval(() => {
        setSessionSeconds((s) => s + 1);
      }, 1000);
    }

    bootRecognizer();
  }

  function revealNextWordHint() {
    if (matchState.cursor >= pageWords.length) return;
    const word = pageWords[matchState.cursor];
    const key = getQcfWordKey(word);
    const nextState: LiveMatchState = {
      ...matchState,
      wordStates: { ...matchState.wordStates, [key]: 'hinted' },
      cursor: matchState.cursor + 1,
      lastFeedback: {
        status: 'hinted',
        expectedText: word.text_uthmani,
        verseKey: word.verse_key,
        timestamp: Date.now(),
      },
      finished: matchState.cursor + 1 >= pageWords.length,
    };
    finalMatchRef.current = nextState;
    setMatchState(nextState);
  }

  function skipCurrentWord() {
    if (matchState.cursor >= pageWords.length) return;
    const word = pageWords[matchState.cursor];
    const key = getQcfWordKey(word);
    const nextState: LiveMatchState = {
      ...matchState,
      wordStates: { ...matchState.wordStates, [key]: 'skipped' },
      skippedCount: matchState.skippedCount + 1,
      cursor: matchState.cursor + 1,
      lastFeedback: {
        status: 'skipped',
        expectedText: word.text_uthmani,
        verseKey: word.verse_key,
        timestamp: Date.now(),
      },
      finished: matchState.cursor + 1 >= pageWords.length,
    };
    finalMatchRef.current = nextState;
    setMatchState(nextState);
  }

  function clearAudioRecording() {
    setAudioBase64(null);
    setRecordingSeconds(0);
    if (audioPreviewUrl) {
      URL.revokeObjectURL(audioPreviewUrl);
      setAudioPreviewUrl(null);
    }
  }

  async function startAudioRecording() {
    setErrorMsg('');
    setResult(null);
    clearAudioRecording();

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('المتصفح لا يدعم التسجيل الصوتي مباشرة. يمكنك التبديل إلى التسميع الكتابي الحي.');
      setInputMode('text');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (audioTimerRef.current) {
          window.clearInterval(audioTimerRef.current);
          audioTimerRef.current = null;
        }
        const mime = recorder.mimeType || chosenType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        setAudioMimeType(mime);
        setAudioPreviewUrl(url);

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          setAudioBase64(base64);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      audioTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('تعذر الوصول إلى الميكروفون. تأكد من منح الإذن في المتصفح أو استخدم التسميع الكتابي.');
    }
  }

  function stopAudioRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }

  async function submitAutoEvaluation(spokenTranscript: string) {
    const cleanText = spokenTranscript.trim();
    if (!cleanText) {
      setErrorMsg('لم يتم التقاط أي كلمات للتصحيح بعد. ابدأ التسميع ثم أعد المحاولة.');
      return;
    }
    if (!pageExpectedText) {
      setErrorMsg('بيانات الصفحة غير جاهزة بعد.');
      return;
    }

    setEvaluating(true);
    setErrorMsg('');
    setLastRetryAction({ type: 'text', text: cleanText });
    setResult(null);

    try {
      const resp = await fetch('/api/tasmi/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName: surah.name,
          surahNumber: surah.number,
          ayahRange: pageAyahRangeLabel,
          expectedText: pageExpectedText,
          recitedText: cleanText,
          audience,
          tasmiLevel: tasmiLevelRef.current,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data?.result) {
        setErrorMsg(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      setLastRetryAction(null);
      setResult(data.result);
      onEvaluationSaved(data.result, pageAyahRangeLabel);
    } catch {
      setErrorMsg(sanitizeFriendlyError(0));
    } finally {
      setEvaluating(false);
    }
  }

  async function submitAudioEvaluation() {
    if (!audioBase64) {
      setErrorMsg('سجّل تلاوتك أولاً ثم اضغط على تصحيح التسميع.');
      return;
    }

    setEvaluating(true);
    setErrorMsg('');
    setLastRetryAction({ type: 'audio' });
    setResult(null);

    try {
      const resp = await fetch('/api/tasmi/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName: surah.name,
          surahNumber: surah.number,
          ayahRange: pageAyahRangeLabel,
          expectedText: pageExpectedText,
          audience,
          tasmiLevel: tasmiLevelRef.current,
          audioBase64,
          audioMimeType,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data?.result) {
        setErrorMsg(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      setLastRetryAction(null);
      setResult(data.result);
      onEvaluationSaved(data.result, pageAyahRangeLabel);
    } catch {
      setErrorMsg(sanitizeFriendlyError(0));
    } finally {
      setEvaluating(false);
    }
  }

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const totalWords = pageWords.length;
  const progressPct = totalWords > 0 ? Math.min(100, Math.round((matchState.cursor / totalWords) * 100)) : 0;
  const liveAccuracy =
    matchState.correctCount + matchState.wrongCount + matchState.skippedCount > 0
      ? Math.round(
          (matchState.correctCount /
            (matchState.correctCount + matchState.wrongCount + matchState.skippedCount)) *
            100
        )
      : 100;

  const currentVerseKey =
    matchState.cursor < pageWords.length ? pageWords[matchState.cursor].verse_key : undefined;

  const isKids = audience === 'kids';

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-8 space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
        <div className="space-y-1">
          <h1 className="text-2xl md:text-3xl font-bold text-[var(--ink-primary)]">
            التسميع الحي على صفحة المصحف
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            {isKids
              ? 'الصفحة فارغة إلا من علامات رؤوس الآيات؛ انطق الكلمة لتظهر أمامك فوراً مع التصحيح التلقائي.'
              : 'صفحة مصحف المدينة فارغة إلا من رؤوس الآيات — تظهر كل كلمة لحظة نطقها مع كشف الأخطاء وتصحيحها تلقائياً.'}
          </p>
          <p className="text-xs text-[var(--ink-muted)]">
            {TASMI_DISCLAIMER_LABEL}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSurahPicker}
            className="min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-accent-soft)]"
          >
            تغيير السورة ({surah.name})
          </button>

          <div
            role="group"
            aria-label="أسلوب التصحيح"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]"
          >
            <button
              type="button"
              onClick={() => onChangeAudience('adults')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                !isKids ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm' : 'text-[var(--ink-muted)]'
              }`}
            >
              الكبار
            </button>
            <button
              type="button"
              onClick={() => onChangeAudience('kids')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                isKids ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-sm' : 'text-[var(--ink-muted)]'
              }`}
            >
              الأطفال
            </button>
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="طريقة التسميع"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)] max-w-3xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={inputMode === 'live'}
          onClick={() => {
            if (isRecording) stopAudioRecording();
            setInputMode('live');
            setErrorMsg('');
          }}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
            inputMode === 'live'
              ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm font-semibold'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <Waves className="w-4 h-4 shrink-0" />
          <span>مباشر · كلمة كلمة</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={inputMode === 'exam'}
          onClick={() => {
            stopLiveListening();
            if (isRecording) stopAudioRecording();
            setInputMode('exam');
            setErrorMsg('');
          }}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
            inputMode === 'exam'
              ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm font-semibold'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <ListChecks className="w-4 h-4 shrink-0" />
          <span>الاختبار (أكمل)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={inputMode === 'text'}
          onClick={() => {
            stopLiveListening();
            if (isRecording) stopAudioRecording();
            setInputMode('text');
            setErrorMsg('');
          }}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
            inputMode === 'text'
              ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm font-semibold'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <Type className="w-4 h-4 shrink-0" />
          <span>كتابي حي</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={inputMode === 'audio'}
          onClick={() => {
            stopLiveListening();
            setInputMode('audio');
            setErrorMsg('');
          }}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
            inputMode === 'audio'
              ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm font-semibold'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <Mic className="w-4 h-4 shrink-0" />
          <span>تسجيل صوتي شامل</span>
        </button>
      </div>

      {/* Exam Mode Panel (ربع / جزء / سورة / القرآن كاملاً) */}
      {inputMode === 'exam' && (
        <TasmiExamPanel
          currentSurahNumber={surah.number}
          allSurahs={allSurahs}
          onJumpToPage={(p) => {
            setPageNumber(p);
            setInputMode('live');
          }}
        />
      )}

      {/* Main Split: Blank-Page QCF V2 Mushaf (Centerpiece) + Live Controls & Correction Panel */}
      <div className={inputMode === 'exam' ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
        {/* Live Blank Madinah Mushaf Page */}
        <section className="lg:col-span-7 flex flex-col items-center gap-3">
          <div className="w-full max-w-[660px] flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setTasmiFullscreen(true);
                setTasmiChromeVisible(true);
                void document.documentElement.requestFullscreen?.().catch(() => undefined);
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#1C5A3C] text-white text-xs font-semibold hover:bg-[#15482F] transition-colors shadow-sm"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>ملء الشاشة للتسميع</span>
            </button>
          </div>

          <div className="w-full max-w-[660px]">
            <QcfMadinahPage
              pageNumber={pageNumber}
              allSurahs={allSurahs}
              pageBg={darkMode ? '#0F1816' : mushafCustom?.pageBg || '#FBF4E1'}
              textColor={darkMode ? '#EEF3F0' : mushafCustom?.textColor || '#161D18'}
              highlightColor={mushafCustom?.highlightColor}
              bookmarkColor={mushafCustom?.bookmarkColor}
              darkMode={darkMode}
              activeAyahKey={isListening ? currentVerseKey : undefined}
              showNavBar
              onChangePage={handleChangePage}
              tasmiMode={!peekAll}
              strictBlankMarkersOnly={strictBlankOnly}
              wordStates={matchState.wordStates}
              onPageLoaded={handlePageLoaded}
            />
          </div>

          {/* Minimal Legend */}
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1C5A3C] dark:bg-[#E5C57B]" />
              <span>رأس الآية ظاهر دائماً</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--ink-primary)]" />
              <span>كلمة صحيحة</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#A62E2E] dark:bg-[#F88A8A]" />
              <span>خطأ / تبديل</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#9A5B13] dark:bg-[#F0BA68]" />
              <span>كلمة متجاوزة</span>
            </span>
          </div>
        </section>

        {/* Right Side: Live Mic Deck, Auto-Correction Status, History */}
        <aside className="lg:col-span-5 space-y-5">
          <div className="surface-card rounded-2xl p-5 md:p-6 space-y-5">
            {/* Progress & Accuracy Summary */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--ink-primary)]">
                  {pageAyahRangeLabel}
                </span>
                <span className="font-mono-num text-[var(--ink-muted)]">
                  {matchState.cursor} / {totalWords} كلمة ({progressPct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                <div
                  className="h-full bg-[#1C5A3C] dark:bg-[#57C792] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>
                  صحيح: <strong className="font-mono-num text-[var(--status-ok)]">{matchState.correctCount}</strong>
                </span>
                <span>
                  أخطاء: <strong className="font-mono-num text-[var(--status-err)]">{matchState.wrongCount}</strong>
                </span>
                <span>
                  متجاوزة: <strong className="font-mono-num text-[var(--status-warn)]">{matchState.skippedCount}</strong>
                </span>
                <span>
                  الدقة: <strong className="font-mono-num text-[var(--ink-primary)]">{liveAccuracy}%</strong>
                </span>
              </div>
            </div>

            {/* 3-Level Tasmi Strictness & Adaptive Reading Speed */}
            <div className="border-t border-[var(--border-hairline)] pt-4">
              <TasmiLevelSelector
                level={tasmiLevel}
                onChangeLevel={setTasmiLevel}
                pace={tasmiPace}
                onChangePace={setTasmiPace}
                detectedPace={matchState.detectedPace}
                showDescriptions
              />
            </div>

            {/* Blank Page Visibility Options */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
              <button
                type="button"
                onClick={() => setStrictBlankOnly((v) => !v)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                  strictBlankOnly
                    ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                }`}
              >
                {strictBlankOnly ? 'رؤوس الآيات فقط' : 'إظهار اسم السورة والبسملة'}
              </button>

              <button
                type="button"
                onClick={() => setPeekAll((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                {peekAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{peekAll ? 'إخفاء الصفحة' : 'مراجعة سريعة'}</span>
              </button>

              <button
                type="button"
                onClick={resetLiveSession}
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>تفريغ الصفحة</span>
              </button>
            </div>

            {/* Live Voice Control Deck */}
            {inputMode === 'live' && (
              <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
                <div className="flex flex-col items-center text-center gap-3">
                  <MicClarityMeter active={isListening} />

                  {autoLocateStatus && (
                    <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6] bg-[var(--bg-accent-soft)] rounded-lg px-3 py-1.5 w-full">
                      {autoLocateStatus}
                    </p>
                  )}

                  <p className="text-xs text-[var(--ink-secondary)]">
                    {isListening ? (
                      <>
                        جارٍ الاستماع <span className="font-mono-num font-semibold">({formatTimer(sessionSeconds)})</span> — اقرأ وستظهر كل كلمة في مكانها تلقائياً
                      </>
                    ) : matchState.finished ? (
                      'أتممت الصفحة كاملة ما شاء الله! جارٍ/تم عرض التصحيح التلقائي.'
                    ) : (
                      'اضغط للبدء، واقرأ بصوت واضح. يمكنك البدء بالاستعاذة والبسملة.'
                    )}
                  </p>

                  {!speechSupported && (
                    <div className="w-full p-3 rounded-xl bg-[var(--status-warn-bg)] text-[var(--status-warn)] text-xs">
                      المتصفح لا يدعم التعرّف الصوتي المباشر؛ يمكنك التبديل إلى{' '}
                      <button
                        type="button"
                        onClick={() => setInputMode('text')}
                        className="underline font-bold"
                      >
                        الكتابي الحي
                      </button>{' '}
                      أو{' '}
                      <button
                        type="button"
                        onClick={() => setInputMode('audio')}
                        className="underline font-bold"
                      >
                        التسجيل الصوتي الشامل
                      </button>
                      .
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                    {!isListening ? (
                      <button
                        type="button"
                        onClick={startLiveRecognition}
                        className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-full bg-[#1C5A3C] text-white text-sm font-medium hover:bg-[#15482F] transition-colors"
                      >
                        <Mic className="w-5 h-5" />
                        <span>{matchState.cursor > 0 ? 'متابعة التسميع' : 'ابدأ التسميع المباشر'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          stopLiveListening();
                          if (matchState.spokenTokensHistory.length > 0 && !evaluating) {
                            void submitAutoEvaluation(matchState.spokenTokensHistory.join(' '));
                          }
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-full bg-[var(--status-err)] text-white text-sm font-medium hover:opacity-90"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        <span>إنهاء وتصحيح تلقائي</span>
                      </button>
                    )}
                  </div>

                  {/* Quick Hint / Skip / Free Auto-Locate Controls */}
                  {!matchState.finished && totalWords > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => {
                          if (autoLocateMode) {
                            setAutoLocateMode(false);
                            setAutoLocateStatus('');
                          } else {
                            setAutoLocateMode(true);
                            setAutoLocateStatus('اقرأ أي آية وسيفتح التطبيق تلقائياً على موضعها...');
                            if (!isListening) startLiveRecognition();
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors ${
                          autoLocateMode
                            ? 'bg-[#B88E3B] text-white'
                            : 'bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                        }`}
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>{autoLocateMode ? 'إلغاء التحديد التلقائي' : 'تسميع حر (حدد الموضع)'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={revealNextWordHint}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-brass-soft)] text-[var(--accent-brass)] text-xs font-medium"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>تلميح</span>
                      </button>
                      <button
                        type="button"
                        onClick={skipCurrentWord}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-secondary)] text-xs font-medium"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                        <span>تخطّي</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Live Interim Transcript Preview */}
                {interimText && (
                  <div className="p-3 rounded-xl bg-[var(--bg-subtle)] text-xs text-[var(--ink-secondary)] text-center">
                    <span className="opacity-70">المسموع الآن: </span>
                    <span className="font-quran text-lg text-[var(--ink-primary)]">{interimText}</span>
                  </div>
                )}
              </div>
            )}

            {/* Typed Live Mode (also reveals word-by-word on the blank QCF page!) */}
            {inputMode === 'text' && (
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                <label htmlFor="tasmi-live-text" className="text-xs font-medium text-[var(--ink-secondary)] block">
                  اكتب من حفظك وستظهر كل كلمة في مكانها على الصفحة تلقائياً (دون الحاجة للتشكيل):
                </label>
                <textarea
                  id="tasmi-live-text"
                  rows={4}
                  dir="rtl"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder="ابدأ بكتابة أول كلمة من الصفحة..."
                  className="w-full p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-quran text-xl leading-loose text-[var(--ink-primary)] focus:outline-none focus:border-[#1C5A3C]"
                />
                <button
                  type="button"
                  disabled={evaluating || !typedText.trim()}
                  onClick={() => void submitAutoEvaluation(typedText)}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#1C5A3C] text-white text-sm font-medium disabled:opacity-50"
                >
                  {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>تصحيح التسميع الكامل</span>
                </button>
              </div>
            )}

            {/* Full Audio Recording Mode */}
            {inputMode === 'audio' && (
              <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4 flex flex-col items-center text-center">
                <p className="font-mono-num text-xl font-bold text-[var(--ink-primary)]">
                  {formatTimer(recordingSeconds)}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startAudioRecording}
                      className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[#1C5A3C] text-white text-sm font-medium"
                    >
                      <Mic className="w-4 h-4" />
                      <span>{audioBase64 ? 'إعادة التسجيل' : 'تسجيل تلاوة كاملة'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopAudioRecording}
                      className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[var(--status-err)] text-white text-sm font-medium"
                    >
                      <Square className="w-4 h-4 fill-current" />
                      <span>إيقاف التسجيل</span>
                    </button>
                  )}
                </div>
                {audioPreviewUrl && !isRecording && (
                  <audio controls src={audioPreviewUrl} className="w-full" />
                )}
                <button
                  type="button"
                  disabled={evaluating || isRecording || !audioBase64}
                  onClick={() => void submitAudioEvaluation()}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[var(--accent-emerald)] text-white text-sm font-medium disabled:opacity-50"
                >
                  {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>تصحيح التسجيل الصوتي</span>
                </button>
              </div>
            )}

            {/* Instant Auto-Correction Live Feedback Card */}
            {matchState.lastFeedback && (inputMode === 'live' || inputMode === 'text') && (
              <div
                className={`p-3.5 rounded-xl text-xs space-y-1 animate-fade-in ${
                  matchState.lastFeedback.status === 'correct'
                    ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                    : matchState.lastFeedback.status === 'wrong'
                    ? 'bg-[var(--status-err-bg)] text-[var(--status-err)]'
                    : matchState.lastFeedback.status === 'skipped'
                    ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn)]'
                    : 'bg-[var(--bg-brass-soft)] text-[var(--accent-brass)]'
                }`}
              >
                {matchState.lastFeedback.status === 'correct' && (
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-semibold">✓ أحسنت، كلمة صحيحة</span>
                    <span className="font-quran text-xl">{matchState.lastFeedback.expectedText}</span>
                  </p>
                )}
                {matchState.lastFeedback.status === 'wrong' && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        {matchState.lastFeedback.issueKind === 'tashkeel'
                          ? '≠ تنبيه تشكيل — راجع الحركة وأعد النطق:'
                          : '≠ تنبيه وتصحيح تلقائي — أعد نطق الكلمة:'}
                      </p>
                      <button
                        type="button"
                        onClick={() => playSheikhForVerse(matchState.lastFeedback?.verseKey)}
                        className="inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-lg bg-[#1C5A3C] text-white text-[11px] font-bold hover:bg-[#15452E]"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>استمع للشيخ</span>
                      </button>
                    </div>
                    <p className="flex items-center justify-between gap-2">
                      <span>
                        نطقت: <strong className="font-quran text-lg line-through">{matchState.lastFeedback.spokenText}</strong>
                      </span>
                      <span>
                        الصواب: <strong className="font-quran text-xl">{matchState.lastFeedback.expectedText}</strong>
                      </span>
                    </p>
                  </div>
                )}
                {matchState.lastFeedback.status === 'skipped' && (
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-semibold">− تم تجاوز كلمة:</span>
                    <span className="font-quran text-xl">{matchState.lastFeedback.expectedText}</span>
                  </p>
                )}
                {matchState.lastFeedback.status === 'hinted' && (
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-semibold">تلميح الكلمة:</span>
                    <span className="font-quran text-xl">{matchState.lastFeedback.expectedText}</span>
                  </p>
                )}
              </div>
            )}

            {evaluating && (
              <div className="p-3 rounded-xl bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-medium flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>جارٍ إعداد تقرير التصحيح التلقائي الكامل...</span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-[var(--status-err-bg)] text-[var(--status-err)] text-xs font-medium flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
                {lastRetryAction && !evaluating && (
                  <button
                    type="button"
                    onClick={() => {
                      if (lastRetryAction.type === 'audio') void submitAudioEvaluation();
                      else void submitAutoEvaluation(lastRetryAction.text);
                    }}
                    className="font-bold underline underline-offset-2 shrink-0"
                  >
                    إعادة المحاولة
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Recent Sessions */}
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">آخر جلسات التسميع</h2>
            {recentRecitations.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                لا توجد جلسات مسجلة بعد. ابدأ التسميع وستُحفظ نتائجك هنا تلقائياً مع جدول المراجعة.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {recentRecitations.slice(0, 5).map((rec) => (
                  <li key={rec.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                        {rec.surahName}
                      </p>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {rec.ayahRange} · {rec.overallRating}
                      </p>
                    </div>
                    <span
                      className={`font-mono-num text-sm font-bold shrink-0 ${
                        rec.accuracy >= 88
                          ? 'text-[var(--status-ok)]'
                          : rec.accuracy >= 65
                          ? 'text-[var(--status-warn)]'
                          : 'text-[var(--status-err)]'
                      }`}
                    >
                      {rec.accuracy}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Full Automatic Muhaffiz Correction Report */}
      {result && (
        <section className="surface-card rounded-2xl p-6 md:p-8 space-y-6 animate-fade-in">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
            <div className="space-y-1">
              <p className="text-xs text-[var(--ink-muted)]">
                تقرير التصحيح التلقائي · مستوى{' '}
                <strong className="text-[#1C5A3C] dark:text-[#7FD1A6]">
                  {getTasmiLevelMeta(result.tasmiLevel || tasmiLevel).label}
                </strong>
              </p>
              <h2 className="text-2xl font-bold text-[var(--ink-primary)]">{result.overallRating}</h2>
              <p className="text-sm text-[var(--ink-secondary)]">{result.teacherPraise}</p>
            </div>
            <div className="text-left">
              <p className="text-xs text-[var(--ink-muted)]">نسبة الدقة</p>
              <p className="text-4xl font-bold font-mono-num text-[var(--accent-emerald)]">
                {result.accuracy}%
              </p>
              <p className="text-xs text-[var(--ink-secondary)] font-mono-num">
                {result.correctCount} / {result.totalExpectedWords} كلمة صحيحة
                {(result.diacriticIssuesCount ?? 0) > 0
                  ? ` · ${result.diacriticIssuesCount} تشكيل`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 p-4 rounded-xl bg-[var(--bg-subtle)] leading-loose">
            {result.alignedWords.map((w, idx) => {
              if (w.status === 'correct') {
                return (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--status-ok-bg)] text-[var(--status-ok)]"
                  >
                    <span className="text-[11px] font-bold">✓</span>
                    <span className="font-quran text-xl">{w.expected}</span>
                  </span>
                );
              }
              if (w.status === 'substituted') {
                return (
                  <span
                    key={idx}
                    className="inline-flex flex-col items-center px-2.5 py-1 rounded-lg bg-[var(--status-warn-bg)] text-[var(--status-warn)]"
                  >
                    <span className="font-quran text-xl">≠ {w.expected}</span>
                    <span className="text-[11px] line-through opacity-80">{w.spoken}</span>
                    {w.issueKind === 'tashkeel' && (
                      <span className="text-[9px] font-bold opacity-90">تشكيل</span>
                    )}
                  </span>
                );
              }
              if (w.status === 'missing') {
                return (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--status-err-bg)] text-[var(--status-err)]"
                  >
                    <span className="text-[11px] font-bold">−</span>
                    <span className="font-quran text-xl">{w.expected}</span>
                  </span>
                );
              }
              return (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]"
                >
                  <span className="text-[11px] font-bold">+</span>
                  <span className="font-quran text-lg line-through">{w.spoken}</span>
                </span>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                {AI_GENERATED_LABEL} · {TASMI_DISCLAIMER_LABEL}
              </p>
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">ملخص المعلّم</h3>
              <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
                {result.summaryFeedback}
              </p>
              {result.mistakesExplanation.length > 0 && (
                <ul className="space-y-2 pt-2">
                  {result.mistakesExplanation.map((m, i) => (
                    <li key={i} className="p-3 rounded-xl bg-[var(--bg-subtle)] text-xs space-y-1">
                      <p className="font-semibold text-[var(--ink-primary)]">
                        {m.errorType}: {m.expectedWord} ← {m.spokenWord || 'محذوفة'}
                      </p>
                      <p className="text-[var(--ink-secondary)]">{m.tip}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-4">
              {result.tajweedTips.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-[var(--ink-primary)]">توجيهات التجويد</h3>
                  <ul className="space-y-1.5 text-sm text-[var(--ink-secondary)] list-disc list-inside">
                    {result.tajweedTips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-4 rounded-xl bg-[var(--bg-accent-soft)] space-y-1">
                <p className="text-xs font-semibold text-[var(--accent-emerald)]">
                  خطوتك القادمة لتثبيت الحفظ
                </p>
                <p className="text-sm text-[var(--ink-primary)] leading-relaxed">
                  {result.nextStepAdvice}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Fullscreen Blank-Page Tasmi Overlay with Auto-Hiding Taskbar */}
      {tasmiFullscreen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[70] h-[100dvh] w-screen flex flex-col overflow-hidden"
          style={{ backgroundColor: darkMode ? '#070E0C' : mushafCustom?.marginBg || '#EFE5C8' }}
          onMouseMove={(e) => {
            if (e.clientY <= 64) revealTasmiChrome();
          }}
        >
          {!tasmiChromeVisible && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                revealTasmiChrome();
              }}
              aria-label="إظهار شريط الأدوات"
              className="fixed top-0 inset-x-0 h-8 z-30 flex items-start justify-center pt-1.5 bg-transparent focus:outline-none"
            >
              <span className="w-10 h-1 rounded-full bg-[#B88E3B]/45" />
            </button>
          )}

          <header
            className={`fixed top-0 inset-x-0 z-30 flex items-center justify-between gap-2 px-3 py-2 bg-[var(--bg-surface)]/92 backdrop-blur-md border-b border-[var(--border-hairline)] transition-[transform,opacity] duration-250 ${
              tasmiChromeVisible
                ? 'translate-y-0 opacity-100'
                : '-translate-y-full opacity-0 pointer-events-none'
            }`}
          >
            <div className="min-w-0 text-xs">
              <p className="font-bold text-[var(--ink-primary)] truncate">
                {surah.name} · صفحة {toArabicDigits(pageNumber)}
              </p>
              <p className="text-[11px] font-mono-num text-[var(--ink-muted)]">
                {matchState.cursor}/{totalWords} كلمة · {progressPct}% · دقة {liveAccuracy}%
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTasmiFullscreen(false);
                if (document.fullscreenElement) {
                  void document.exitFullscreen?.().catch(() => undefined);
                }
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--ink-primary)] hover:opacity-90"
            >
              <Minimize2 className="w-4 h-4" />
              <span>إنهاء ملء الشاشة</span>
            </button>
          </header>

          <main
            onClick={() => {
              if (tasmiChromeVisible) setTasmiChromeVisible(false);
              else revealTasmiChrome();
            }}
            className="flex-1 min-h-0 h-full w-full overflow-auto flex items-start justify-center px-0.5 sm:px-2 pt-0.5 pb-16"
          >
            <div className="w-full max-w-[920px] mx-auto my-0">
              <QcfMadinahPage
                pageNumber={pageNumber}
                allSurahs={allSurahs}
                pageBg={darkMode ? '#0F1816' : mushafCustom?.pageBg || '#FBF4E1'}
                textColor={darkMode ? '#EEF3F0' : mushafCustom?.textColor || '#161D18'}
                highlightColor={mushafCustom?.highlightColor}
                bookmarkColor={mushafCustom?.bookmarkColor}
                darkMode={darkMode}
                activeAyahKey={isListening ? currentVerseKey : undefined}
                tasmiMode={!peekAll}
                strictBlankMarkersOnly={strictBlankOnly}
                wordStates={matchState.wordStates}
                onPageLoaded={handlePageLoaded}
              />
            </div>
          </main>

          <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl">
            {!isListening ? (
              <button
                type="button"
                onClick={startLiveRecognition}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#1C5A3C] text-white text-xs font-bold"
              >
                <Mic className="w-4 h-4" />
                <span>{matchState.cursor > 0 ? 'متابعة' : 'بدء التسميع'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopLiveListening();
                  if (matchState.spokenTokensHistory.length > 0 && !evaluating) {
                    void submitAutoEvaluation(matchState.spokenTokensHistory.join(' '));
                  }
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[var(--status-err)] text-white text-xs font-bold"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>إيقاف</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPeekAll((v) => !v)}
              aria-label={peekAll ? 'إخفاء' : 'كشف'}
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center"
            >
              {peekAll ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={resetLiveSession}
              aria-label="إعادة التسميع"
              className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

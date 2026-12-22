import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  BookMarked,
  BookOpenText,
  Check,
  ChevronDown,
  Copy,
  Download,
  GitBranch,
  Layers,
  Loader2,
  Share2,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import type {
  AIExplanationResult,
  LearnerAudience,
  MadinahPageData,
} from '../types/quran';
import {
  getCachedMutashabihatPage,
  getMutashabihatColor,
  loadMutashabihatPage,
  type MutashabihatPageData,
} from '../lib/mutashabihat';
import { toArabicDigits } from '../lib/tajweed';
import {
  AI_GENERATED_LABEL,
  buildExplainClientKey,
  EXPLAIN_PROMPT_VERSION,
  getCachedEntry,
  getCachedEntrySync,
  sanitizeFriendlyError,
  setCachedEntry,
} from '../lib/aiCache';

import {
  loadTafsirAyah,
  TAFSIR_MISSING_TEXT,
  type TafsirAyahPayload,
  type TafsirSlug,
} from '../lib/tafsirStore';
import { sanitizeTafsirHtml, tafsirHtmlToPlainText } from '../lib/sanitizeTafsir';
import { copyVerifiedAyah } from '../lib/localQuran';
import { extractGharibFromAyah } from '../data/gharibWords';
import {
  getLocalExplanationSync,
  getOriginBadgeText,
  loadKhareetatAlrabt,
  type LocalExplanationBundle,
} from '../lib/khareetatAlrabt';
import { ShareAyahModal } from './ShareAyahModal';
import { RabtaExportModal } from './RabtaExportModal';
import type { ShareExplanationPayload } from '../lib/shareAyah';

export type AyahSheetTab =
  | 'tafsir'
  | 'meaning_story'
  | 'words'
  | 'tajweed'
  | 'link'
  | 'mutashabihat';
type LinkScope = 'ayah' | 'passage' | 'page' | 'surah';

const SELECTED_TAFSIR_STORAGE_KEY = 'rattil_selected_tafsir_slug_v1';

const TAFSIR_OPTIONS: {
  slug: TafsirSlug;
  label: string;
  bookTitle: string;
  author: string;
  defaultSource: string;
}[] = [
  {
    slug: 'ar-tafsir-muyassar',
    label: 'التفسير الميسّر',
    bookTitle: 'التفسير الميسّر',
    author: 'مجمع الملك فهد لطباعة المصحف الشريف',
    defaultSource: 'AlQuran Cloud / Quran.com API v4',
  },
  {
    slug: 'ar-tafseer-al-saddi',
    label: 'تفسير السعدي',
    bookTitle: 'تيسير الكريم الرحمن في تفسير كلام المنان',
    author: 'الشيخ عبد الرحمن بن ناصر السعدي',
    defaultSource: 'Quran.com API v4',
  },
  {
    slug: 'ar-tafsir-al-tabari',
    label: 'تفسير الطبري',
    bookTitle: 'جامع البيان عن تأويل آي القرآن (تفسير الطبري)',
    author: 'الإمام أبو جعفر محمد بن جرير الطبري',
    defaultSource: 'Quran.com API v4',
  },
  {
    slug: 'ar-tafseer-al-qurtubi',
    label: 'تفسير القرطبي',
    bookTitle: 'الجامع لأحكام القرآن (تفسير القرطبي)',
    author: 'الإمام أبو عبد الله محمد بن أحمد القرطبي',
    defaultSource: 'Quran.com API v4',
  },
];

interface AyahActionSheetProps {
  open: boolean;
  tab: AyahSheetTab;
  onChangeTab: (tab: AyahSheetTab) => void;
  onClose: () => void;
  surahNumber: number;
  surahName: string;
  surahTotalAyahs: number;
  ayahNumber: number;
  ayahText: string;
  pageNumber: number;
  audience: LearnerAudience;
  darkMode: boolean;
  onJumpToPage: (pageNumber: number, highlightAyah?: { surahNumber: number; numberInSurah: number }) => void;
  onOpenMutashabihatEdition: () => void;
}

const pageTafsirCache = new Map<number, MadinahPageData>();

const LINK_SCOPES: { id: LinkScope; label: string }[] = [
  { id: 'ayah', label: 'الآية' },
  { id: 'passage', label: 'مقطع' },
  { id: 'page', label: 'الصفحة' },
  { id: 'surah', label: 'السورة كاملة' },
];

export function AyahActionSheet({
  open,
  tab,
  onChangeTab,
  onClose,
  surahNumber,
  surahName,
  surahTotalAyahs,
  ayahNumber,
  ayahText,
  pageNumber,
  audience,
  darkMode,
  onJumpToPage,
  onOpenMutashabihatEdition,
}: AyahActionSheetProps) {
  const [pageInfo, setPageInfo] = useState<MadinahPageData | null>(
    () => pageTafsirCache.get(pageNumber) ?? null
  );
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirError, setTafsirError] = useState('');

  const [aiResult, setAiResult] = useState<AIExplanationResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const [linkScope, setLinkScope] = useState<LinkScope>('ayah');
  const [passageStart, setPassageStart] = useState<number>(ayahNumber);
  const [passageEnd, setPassageEnd] = useState<number>(
    Math.min(Math.max(1, surahTotalAyahs), ayahNumber + 4)
  );
  const [linkResult, setLinkResult] = useState<AIExplanationResult | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState('');

  const [mutData, setMutData] = useState<MutashabihatPageData | null>(() =>
    getCachedMutashabihatPage(pageNumber)
  );
  const [mutLoading, setMutLoading] = useState(false);
  const [mutError, setMutError] = useState('');

  const [selectedTafsirSlug, setSelectedTafsirSlug] = useState<TafsirSlug>(() => {
    try {
      const saved = localStorage.getItem(SELECTED_TAFSIR_STORAGE_KEY) as TafsirSlug | null;
      if (saved && TAFSIR_OPTIONS.some((o) => o.slug === saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return 'ar-tafsir-muyassar';
  });
  const [tafsirDataBySlug, setTafsirDataBySlug] = useState<Partial<Record<TafsirSlug, TafsirAyahPayload>>>({});
  const [authenticLoading, setAuthenticLoading] = useState(false);
  const [authenticError, setAuthenticError] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const [copiedNow, setCopiedNow] = useState(false);
  const [localMapReady, setLocalMapReady] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [rabtaExportOpen, setRabtaExportOpen] = useState(false);

  const handleChangeTafsirSlug = (slug: TafsirSlug) => {
    setSelectedTafsirSlug(slug);
    try {
      localStorage.setItem(SELECTED_TAFSIR_STORAGE_KEY, slug);
    } catch {
      // ignore storage errors
    }
  };

  const maxAyahs = Math.max(1, surahTotalAyahs);

  // Lazy-load prebuilt 114-surah / 604-page local Khareetat Alrabt dataset
  useEffect(() => {
    if (!open || localMapReady) return;
    let cancelled = false;
    void loadKhareetatAlrabt().then((ds) => {
      if (!cancelled && ds) setLocalMapReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, localMapReady]);

  // Sync passage bounds when active ayah changes
  useEffect(() => {
    const start = Math.max(1, Math.min(maxAyahs, ayahNumber));
    setPassageStart(start);
    setPassageEnd(Math.min(maxAyahs, start + 4));
  }, [surahNumber, ayahNumber, maxAyahs]);

  // Load authoritative Tafsir Muyassar for this page (IndexedDB-backed)
  useEffect(() => {
    if (!open || tab !== 'tafsir') return;
    const pageCacheKey = `page_tafsir:v1:${pageNumber}`;
    const memCached = pageTafsirCache.get(pageNumber);
    if (memCached) {
      setPageInfo(memCached);
      setTafsirError('');
      return;
    }
    let cancelled = false;
    setTafsirLoading(true);
    setTafsirError('');

    void getCachedEntry<MadinahPageData>(pageCacheKey, 'v1').then((idbCached) => {
      if (cancelled) return;
      if (idbCached) {
        pageTafsirCache.set(pageNumber, idbCached);
        setPageInfo(idbCached);
        setTafsirLoading(false);
        return;
      }
      fetch(`/api/quran/page/${pageNumber}`)
        .then((r) => r.json())
        .then((json: { page?: MadinahPageData; error?: string }) => {
          if (cancelled) return;
          if (!json?.page) throw new Error(json?.error || 'تعذر تحميل التفسير.');
          pageTafsirCache.set(pageNumber, json.page);
          void setCachedEntry(pageCacheKey, json.page, { source: 'generated', promptVersion: 'v1' });
          setPageInfo(json.page);
        })
        .catch((err) => {
          if (cancelled) return;
          setTafsirError(err instanceof Error ? err.message : 'تعذر تحميل التفسير.');
        })
        .finally(() => {
          if (!cancelled) setTafsirLoading(false);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [open, tab, pageNumber]);

  // Determine active authentic tafsir slug for the open tab
  const activeAuthenticSlug: TafsirSlug | null = tab === 'tafsir' ? selectedTafsirSlug : null;

  // Load authentic tafsir (IndexedDB offline store FIRST, then cached server proxy)
  useEffect(() => {
    if (!open || !activeAuthenticSlug) return;
    let cancelled = false;
    setAuthenticLoading(true);
    setAuthenticError('');

    void loadTafsirAyah(activeAuthenticSlug, surahNumber, ayahNumber)
      .then((payload) => {
        if (cancelled) return;
        setTafsirDataBySlug((prev) => ({
          ...prev,
          [activeAuthenticSlug]: payload,
        }));
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthenticError(
          err instanceof Error ? err.message : 'تعذر جلب التفسير من هذا المصدر حالياً.'
        );
      })
      .finally(() => {
        if (!cancelled) setAuthenticLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeAuthenticSlug, surahNumber, ayahNumber]);

  // Load cached AI explanation from IndexedDB if present for this ayah
  const tafsirAiKey = buildExplainClientKey({
    mode: 'modern',
    scope: 'ayah',
    surahNumber,
    startAyah: ayahNumber,
    endAyah: ayahNumber,
    audience,
  });
  useEffect(() => {
    let cancelled = false;
    setAiError('');
    const sync = getCachedEntrySync<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
    if (sync) {
      setAiResult(sync);
      return;
    }
    setAiResult(null);
    void getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) setAiResult(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [tafsirAiKey]);

  const effectiveStart = Math.max(1, Math.min(maxAyahs, passageStart));
  const effectiveEnd = Math.max(effectiveStart, Math.min(maxAyahs, passageEnd));

  const linkCacheKey = buildExplainClientKey({
    mode: 'mindmap',
    scope: linkScope,
    surahNumber,
    startAyah: linkScope === 'surah' ? 1 : linkScope === 'passage' ? effectiveStart : ayahNumber,
    endAyah:
      linkScope === 'surah'
        ? maxAyahs
        : linkScope === 'passage'
          ? effectiveEnd
          : ayahNumber,
    pageNumber: linkScope === 'page' ? pageNumber : undefined,
    audience,
  });

  useEffect(() => {
    let cancelled = false;
    setLinkError('');
    const sync = getCachedEntrySync<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
    if (sync) {
      setLinkResult(sync);
      return;
    }
    setLinkResult(null);
    void getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION).then((cached) => {
      if (!cancelled && cached) setLinkResult(cached);
    });
    return () => {
      cancelled = true;
    };
  }, [linkCacheKey]);

  // Load authoritative Mutashabihat for this page
  useEffect(() => {
    if (!open || tab !== 'mutashabihat') return;
    const cached = getCachedMutashabihatPage(pageNumber);
    if (cached) {
      setMutData(cached);
      setMutError('');
      setMutLoading(false);
      return;
    }
    let cancelled = false;
    setMutLoading(true);
    setMutError('');
    void loadMutashabihatPage(pageNumber)
      .then((res) => {
        if (cancelled) return;
        setMutData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setMutError(err instanceof Error ? err.message : 'تعذر تحميل المتشابهات.');
      })
      .finally(() => {
        if (!cancelled) setMutLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, pageNumber]);

  const matchedAyahTafsir = useMemo(() => {
    const found = pageInfo?.ayahs.find(
      (a) => a.surahNumber === surahNumber && a.numberInSurah === ayahNumber
    );
    return found?.tafsir || '';
  }, [pageInfo, surahNumber, ayahNumber]);

  const resolvedAyahText = useMemo(() => {
    if (ayahText?.trim()) return ayahText.trim();
    const found = pageInfo?.ayahs.find(
      (a) => a.surahNumber === surahNumber && a.numberInSurah === ayahNumber
    );
    return found?.text || '';
  }, [ayahText, pageInfo, surahNumber, ayahNumber]);

  const ayahMutMatches = useMemo(() => {
    if (!mutData) return [];
    const key = `${surahNumber}:${ayahNumber}`;
    return mutData.matches.filter((m) => m.verseKey === key);
  }, [mutData, surahNumber, ayahNumber]);

  const localLinkBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: 'mindmap',
      scope: linkScope,
      surahNumber,
      surahName,
      ayahNumber,
      pageNumber,
      startAyah: linkScope === 'passage' ? effectiveStart : undefined,
      endAyah: linkScope === 'passage' ? effectiveEnd : undefined,
    });
  }, [localMapReady, linkScope, surahNumber, surahName, ayahNumber, pageNumber, effectiveStart, effectiveEnd]);

  const localModernBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: 'modern',
      scope: 'ayah',
      surahNumber,
      surahName,
      ayahNumber,
    });
  }, [localMapReady, surahNumber, surahName, ayahNumber]);

  const localStoryBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: 'story',
      scope: 'ayah',
      surahNumber,
      surahName,
      ayahNumber,
    });
  }, [localMapReady, surahNumber, surahName, ayahNumber]);

  const localWordsBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: 'words',
      scope: 'ayah',
      surahNumber,
      surahName,
      ayahNumber,
    });
  }, [localMapReady, surahNumber, surahName, ayahNumber]);

  const localTajweedBundle: LocalExplanationBundle | null = useMemo(() => {
    if (!localMapReady) return null;
    return getLocalExplanationSync({
      mode: 'tajweed',
      scope: 'ayah',
      surahNumber,
      surahName,
      ayahNumber,
    });
  }, [localMapReady, surahNumber, surahName, ayahNumber]);

  const ayahGharibHits = useMemo(() => extractGharibFromAyah(resolvedAyahText), [resolvedAyahText]);

  const displayedLinkResult = linkResult || localLinkBundle?.explanation || null;
  const showingLocalLink = !linkResult && Boolean(localLinkBundle);

  const currentShareExplanation: ShareExplanationPayload | null = useMemo(() => {
    if (tab === 'tafsir') {
      const opt = TAFSIR_OPTIONS.find((o) => o.slug === selectedTafsirSlug) || TAFSIR_OPTIONS[0];
      const payload = tafsirDataBySlug[selectedTafsirSlug];
      if (payload?.available && payload.text && payload.text !== TAFSIR_MISSING_TEXT) {
        const plain = tafsirHtmlToPlainText(payload.text);
        if (plain) {
          return {
            label: opt.label,
            body: plain,
            source: [payload.bookName || opt.bookTitle, payload.author || opt.author]
              .filter(Boolean)
              .join(' — '),
            isGenerated: false,
          };
        }
      }
      if (selectedTafsirSlug === 'ar-tafsir-muyassar' && matchedAyahTafsir) {
        const plain = tafsirHtmlToPlainText(matchedAyahTafsir);
        if (plain) {
          return {
            label: 'التفسير الميسّر',
            body: plain,
            source: opt.author,
            isGenerated: false,
          };
        }
      }
      if (aiResult?.simpleMeaning) {
        return {
          label: 'توضيح ميسّر',
          body: [aiResult.simpleMeaning, aiResult.modernApplication].filter(Boolean).join('\n\n'),
          source: 'شرح ذكي',
          isGenerated: true,
        };
      }
      return null;
    }

    if (tab === 'meaning_story') {
      const m = localModernBundle?.explanation;
      const st = localStoryBundle?.explanation;
      const parts = [
        m?.simpleMeaning,
        m?.modernApplication ? `التطبيق العملي: ${m.modernApplication}` : '',
        m?.reflectionQuestion ? `تأمل: ${m.reflectionQuestion}` : '',
        st?.storyOrContext ? `السياق والقصة:\n${st.storyOrContext}` : '',
      ].filter(Boolean);
      if (parts.length === 0) return null;
      const refs = [
        ...(localModernBundle?.refs || []),
        ...(localStoryBundle?.refs || []),
      ];
      return {
        label: 'المعنى والقصة',
        body: parts.join('\n\n'),
        source: refs.length > 0 ? `المراجع: ${Array.from(new Set(refs)).join(' · ')}` : undefined,
        isGenerated: true,
      };
    }

    if (tab === 'words') {
      const lines: string[] = [];
      for (const g of ayahGharibHits) {
        lines.push(`• ${g.word}: ${g.meaning}`);
      }
      for (const w of localWordsBundle?.explanation.wordMeanings || []) {
        if (!ayahGharibHits.some((g) => g.word === w.word)) {
          lines.push(`• ${w.word}: ${w.meaning}`);
        }
      }
      if (lines.length === 0) return null;
      return {
        label: 'المفردات والغريب',
        body: lines.slice(0, 14).join('\n'),
        source: localWordsBundle?.refs.length
          ? `المراجع: ${localWordsBundle.refs.join(' · ')}`
          : undefined,
        isGenerated: true,
      };
    }

    if (tab === 'tajweed') {
      const list = localTajweedBundle?.explanation.tajweedHighlights || [];
      if (list.length === 0) return null;
      return {
        label: 'أحكام التجويد',
        body: list.map((t) => `• ${t.rule} (${t.example}): ${t.howToRead}`).join('\n'),
        isGenerated: true,
      };
    }

    if (tab === 'link' && displayedLinkResult) {
      const parts: string[] = [];
      if (displayedLinkResult.memoryAnchor) {
        parts.push(`الخيط الرابط: ${displayedLinkResult.memoryAnchor}`);
      }
      if (displayedLinkResult.linkMapSteps?.length) {
        for (const step of displayedLinkResult.linkMapSteps) {
          parts.push(
            `• ${step.label}${step.range ? ` (${step.range})` : ''}: ${step.theme}${
              step.connection ? ` — الرابط: ${step.connection}` : ''
            }`
          );
        }
      }
      if (parts.length === 0) return null;
      return {
        label: 'خريطة الربط',
        body: parts.join('\n\n'),
        source: showingLocalLink && localLinkBundle?.refs.length
          ? `المراجع: ${localLinkBundle.refs.join(' · ')}`
          : undefined,
        isGenerated: true,
      };
    }

    if (tab === 'mutashabihat' && ayahMutMatches.length > 0) {
      const lines = ayahMutMatches.map(
        (m) =>
          `• «${m.phraseText}» (${toArabicDigits(m.totalOccurrences)} مواضع): ${m.occurrences
            .map((o) => `${o.surahName} آية ${toArabicDigits(o.ayahNumber)}`)
            .join('، ')}`
      );
      return {
        label: 'المتشابهات اللفظية',
        body: lines.join('\n'),
        source: 'فهرس المتشابهات اللفظية في القرآن الكريم',
        isGenerated: false,
      };
    }

    return null;
  }, [
    tab,
    selectedTafsirSlug,
    tafsirDataBySlug,
    matchedAyahTafsir,
    aiResult,
    localModernBundle,
    localStoryBundle,
    localWordsBundle,
    localTajweedBundle,
    ayahGharibHits,
    displayedLinkResult,
    showingLocalLink,
    localLinkBundle,
    ayahMutMatches,
  ]);

  async function requestDeepTafsir() {
    if (!resolvedAyahText && !surahNumber) return;
    setAiLoading(true);
    setAiError('');
    try {
      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName,
          surahNumber,
          ayahNumber,
          ayahText: resolvedAyahText || `${surahName} آية ${ayahNumber}`,
          audience,
          mode: 'modern',
        }),
      });
      const data = (await resp.json()) as {
        explanation?: AIExplanationResult;
        source?: 'cache' | 'generated';
        error?: string;
      };
      if (!resp.ok || !data?.explanation) {
        const fallbackCached = await getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
        if (fallbackCached) {
          setAiResult(fallbackCached);
          return;
        }
        setAiError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(tafsirAiKey, data.explanation, {
        source: data.source || 'generated',
        promptVersion: EXPLAIN_PROMPT_VERSION,
      });
      setAiResult(data.explanation);
    } catch {
      const fallbackCached = await getCachedEntry<AIExplanationResult>(tafsirAiKey, EXPLAIN_PROMPT_VERSION);
      if (fallbackCached) {
        setAiResult(fallbackCached);
      } else {
        setAiError(sanitizeFriendlyError(0));
      }
    } finally {
      setAiLoading(false);
    }
  }

  async function requestLinkMap() {
    setLinkLoading(true);
    setLinkError('');
    try {
      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surahName,
          surahNumber,
          ayahNumber,
          audience,
          mode: 'mindmap',
          scope: linkScope,
          pageNumber: linkScope === 'page' ? pageNumber : undefined,
          startAyah: linkScope === 'passage' ? effectiveStart : undefined,
          endAyah: linkScope === 'passage' ? effectiveEnd : undefined,
        }),
      });
      const data = (await resp.json()) as {
        explanation?: AIExplanationResult;
        source?: 'cache' | 'generated';
        error?: string;
      };
      if (!resp.ok || !data?.explanation) {
        const fallbackCached = await getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
        if (fallbackCached) {
          setLinkResult(fallbackCached);
          return;
        }
        setLinkError(sanitizeFriendlyError(resp.status, data?.error));
        return;
      }
      await setCachedEntry(linkCacheKey, data.explanation, {
        source: data.source || 'generated',
        promptVersion: EXPLAIN_PROMPT_VERSION,
      });
      setLinkResult(data.explanation);
    } catch {
      const fallbackCached = await getCachedEntry<AIExplanationResult>(linkCacheKey, EXPLAIN_PROMPT_VERSION);
      if (fallbackCached) {
        setLinkResult(fallbackCached);
      } else {
        setLinkError(sanitizeFriendlyError(0));
      }
    } finally {
      setLinkLoading(false);
    }
  }

  if (!open) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[75] flex items-end justify-center bg-black/40 backdrop-blur-[2px] animate-fade-in"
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
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-t-3xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border-t border-x border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 pt-3.5 pb-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--ink-primary)] truncate">
              {surahName} · الآية {toArabicDigits(ayahNumber)}
            </h2>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {copyFeedback || `صفحة ${toArabicDigits(pageNumber)}`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                void copyVerifiedAyah(surahNumber, ayahNumber)
                  .then(() => {
                    setCopiedNow(true);
                    setCopyFeedback('تم نسخ الآية');
                    setTimeout(() => {
                      setCopiedNow(false);
                      setCopyFeedback('');
                    }, 2200);
                  })
                  .catch(() => {
                    setCopyFeedback('تعذر النسخ حالياً');
                    setTimeout(() => setCopyFeedback(''), 2200);
                  });
              }}
              aria-label="نسخ الآية"
              title="نسخ الآية"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              {copiedNow ? (
                <Check className="w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShareModalOpen(true)}
              aria-label="مشاركة الآية"
              title="مشاركة الآية"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs: التفسير / المعنى والقصة / المفردات / التجويد / ربط / متشابه */}
        <div className="px-3.5 sm:px-5 py-2 border-b border-[var(--border-hairline)] shrink-0">
          <div className="grid grid-cols-3 sm:flex sm:items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {(
              [
                { id: 'tafsir', label: 'التفسير', icon: BookOpenText },
                { id: 'meaning_story', label: 'المعنى والقصة', icon: BookMarked },
                { id: 'words', label: 'المفردات', icon: Type },
                { id: 'tajweed', label: 'التجويد', icon: AudioLines },
                { id: 'link', label: 'ربط', icon: GitBranch },
                { id: 'mutashabihat', label: 'متشابه', icon: Layers },
              ] as { id: AyahSheetTab; label: string; icon: typeof BookOpenText }[]
            ).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeTab(t.id);
                  }}
                  className={`flex-1 whitespace-nowrap inline-flex items-center justify-center gap-1 min-h-[38px] px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors touch-manipulation ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[#1C5A3C] dark:text-[#7FD1A6] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4 text-sm">
          {resolvedAyahText && (
            <p className="font-quran text-xl leading-[2] text-center p-3 rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] text-[var(--ink-primary)]">
              {resolvedAyahText}
            </p>
          )}

          {/* TAB 1: UNIFIED AUTHENTIC TAFSIR DROPDOWN (الميسّر / السعدي / الطبري / القرطبي) */}
          {tab === 'tafsir' && (() => {
            const selectedMeta =
              TAFSIR_OPTIONS.find((o) => o.slug === selectedTafsirSlug) || TAFSIR_OPTIONS[0];
            const activePayload = tafsirDataBySlug[selectedTafsirSlug];
            const isMatchingAyah =
              activePayload &&
              activePayload.surah === surahNumber &&
              activePayload.ayah === ayahNumber;
            const rawText = isMatchingAyah
              ? activePayload.text
              : selectedTafsirSlug === 'ar-tafsir-muyassar'
                ? matchedAyahTafsir
                : '';
            const isLoading = authenticLoading && !isMatchingAyah && !rawText;
            const hasText = Boolean(rawText && rawText.trim());

            return (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="ayah-tafsir-select"
                    className="text-xs font-semibold text-[var(--ink-secondary)] shrink-0"
                  >
                    اختر التفسير:
                  </label>
                  <div className="relative flex-1 min-w-0">
                    <select
                      id="ayah-tafsir-select"
                      value={selectedTafsirSlug}
                      onChange={(e) => handleChangeTafsirSlug(e.target.value as TafsirSlug)}
                      className="w-full appearance-none min-h-[40px] pr-3 pl-9 rounded-xl border border-[#1C5A3C]/40 bg-[var(--bg-surface)] text-xs sm:text-sm font-semibold text-[var(--ink-primary)] focus:outline-none focus:border-[#1C5A3C] cursor-pointer"
                    >
                      {TAFSIR_OPTIONS.map((opt) => (
                        <option key={opt.slug} value={opt.slug}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1C5A3C] dark:text-[#7FD1A6]"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--bg-subtle)]/60 p-3.5 border border-[var(--border-hairline)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                      {isMatchingAyah && activePayload.bookName
                        ? activePayload.bookName
                        : selectedMeta.bookTitle}
                    </p>
                    {isMatchingAyah && activePayload.fromOfflineStore && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]">
                        متاح بدون اتصال
                      </span>
                    )}
                  </div>

                  {isLoading ||
                  (selectedTafsirSlug === 'ar-tafsir-muyassar' && tafsirLoading && !hasText) ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-3">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>جارٍ جلب نص التفسير المعتمد...</span>
                    </div>
                  ) : !hasText &&
                    (authenticError ||
                      (selectedTafsirSlug === 'ar-tafsir-muyassar' && tafsirError)) ? (
                    <p className="text-xs text-[var(--status-err)]">
                      {authenticError || tafsirError}
                    </p>
                  ) : !hasText ? (
                    <p className="text-xs text-[var(--ink-muted)]">{TAFSIR_MISSING_TEXT}</p>
                  ) : (
                    <div
                      className="text-xs sm:text-sm leading-[1.95] text-[var(--ink-secondary)] space-y-2.5 [&_p]:mb-2.5 [&_p:last-child]:mb-0 [&_.arabic]:font-quran [&_.arabic]:text-base [&_.arabic]:text-[var(--ink-primary)]"
                      dangerouslySetInnerHTML={{ __html: sanitizeTafsirHtml(rawText) }}
                    />
                  )}

                  <footer className="pt-2.5 border-t border-[var(--border-hairline)] text-[11px] text-[var(--ink-muted)] space-y-0.5">
                    <p>
                      <span className="font-semibold text-[var(--ink-secondary)]">الكتاب:</span>{' '}
                      {isMatchingAyah && activePayload.bookName
                        ? activePayload.bookName
                        : selectedMeta.bookTitle}
                    </p>
                    <p>
                      <span className="font-semibold text-[var(--ink-secondary)]">المؤلف:</span>{' '}
                      {isMatchingAyah && activePayload.author
                        ? activePayload.author
                        : selectedMeta.author}
                    </p>
                    <p>
                      <span className="font-semibold text-[var(--ink-secondary)]">المصدر:</span>{' '}
                      <span dir="ltr">
                        {isMatchingAyah && activePayload.source
                          ? activePayload.source
                          : selectedMeta.defaultSource}
                      </span>
                    </p>
                  </footer>
                </div>
              </div>
            );
          })()}

          {/* TAB 2: MEANING & STORY (المعنى والقصة) */}
          {tab === 'meaning_story' && (
            <div className="space-y-3.5 text-xs sm:text-sm">
              {(aiResult || localModernBundle || localStoryBundle) && (
                <div className="space-y-1.5 rounded-lg bg-[var(--bg-subtle)]/80 border border-[var(--border-hairline)] px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                  <p className="font-medium">{AI_GENERATED_LABEL}</p>
                  {!aiResult && (localModernBundle || localStoryBundle) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                        جاهز محليًا ·{' '}
                        {getOriginBadgeText(
                          (localModernBundle || localStoryBundle)!.origin
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Meaning & Practical Application */}
              <div className="rounded-xl bg-[var(--bg-subtle)]/60 p-3.5 border border-[var(--border-hairline)] space-y-3">
                <div>
                  <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6] mb-1">
                    المعنى المبسط
                  </p>
                  <p className="text-[var(--ink-secondary)] leading-relaxed">
                    {aiResult?.simpleMeaning ||
                      localModernBundle?.explanation.simpleMeaning ||
                      matchedAyahTafsir ||
                      'اضغط على الزر بالأسفل للحصول على شرح تدبري مبسط.'}
                  </p>
                </div>

                {(aiResult?.modernApplication ||
                  localModernBundle?.explanation.modernApplication) && (
                  <div className="pt-2.5 border-t border-[var(--border-hairline)]">
                    <p className="text-xs font-bold text-[var(--ink-primary)] mb-1">
                      التطبيق العملي اليوم
                    </p>
                    <p className="text-[var(--ink-secondary)] leading-relaxed">
                      {aiResult?.modernApplication ||
                        localModernBundle?.explanation.modernApplication}
                    </p>
                  </div>
                )}

                {(aiResult?.reflectionQuestion ||
                  localModernBundle?.explanation.reflectionQuestion) && (
                  <div className="rounded-xl bg-[var(--bg-brass-soft)] p-3 text-xs text-[var(--ink-primary)]">
                    <span className="font-semibold block mb-1">فائدة وتأمل:</span>
                    {aiResult?.reflectionQuestion ||
                      localModernBundle?.explanation.reflectionQuestion}
                  </div>
                )}
              </div>

              {/* Story & Context */}
              {(aiResult?.storyOrContext || localStoryBundle?.explanation.storyOrContext) && (
                <div className="rounded-xl bg-[var(--bg-subtle)]/60 p-3.5 border border-[var(--border-hairline)] space-y-2.5">
                  <p className="text-xs font-bold text-[#1C5A3C] dark:text-[#7FD1A6]">
                    القصة والسياق
                  </p>
                  <p className="text-[var(--ink-secondary)] leading-relaxed whitespace-pre-line">
                    {aiResult?.storyOrContext || localStoryBundle?.explanation.storyOrContext}
                  </p>
                  {(aiResult?.memoryAnchor || localStoryBundle?.explanation.memoryAnchor) && (
                    <div className="rounded-xl bg-[var(--bg-accent-soft)] p-3 text-xs text-[var(--ink-primary)]">
                      <span className="font-semibold block mb-1">مرساة الذاكرة:</span>
                      {aiResult?.memoryAnchor || localStoryBundle?.explanation.memoryAnchor}
                    </div>
                  )}
                </div>
              )}

              {!aiResult &&
                (() => {
                  const refs = Array.from(
                    new Set([
                      ...(localModernBundle?.refs || []),
                      ...(localStoryBundle?.refs || []),
                    ])
                  );
                  if (refs.length === 0) return null;
                  return (
                    <p className="text-[11px] text-[var(--ink-muted)] px-1 leading-relaxed">
                      <span className="font-semibold text-[var(--ink-secondary)]">المراجع: </span>
                      {refs.join(' · ')}
                    </p>
                  );
                })()}

              {aiError && !aiResult && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{aiError}</p>
                  <button
                    type="button"
                    onClick={requestDeepTafsir}
                    disabled={aiLoading}
                    className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={requestDeepTafsir}
                disabled={aiLoading}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl border border-[#1C5A3C] text-[#1C5A3C] dark:text-[#7FD1A6] text-xs font-semibold hover:bg-[var(--bg-accent-soft)] disabled:opacity-60 transition-colors"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ إعداد التوضيح...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {aiResult || localModernBundle
                        ? 'توليد نسخة أخرى عبر الذكاء الاصطناعي'
                        : 'توضيح عميق وتطبيق معاصر'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 3: VOCABULARY (المفردات) */}
          {tab === 'words' && (
            <div className="space-y-3.5 text-xs sm:text-sm">
              {localWordsBundle && (
                <div className="space-y-1.5 rounded-lg bg-[var(--bg-subtle)]/80 border border-[var(--border-hairline)] px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                  <p className="font-medium">{AI_GENERATED_LABEL}</p>
                  <span className="inline-block px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                    جاهز محليًا · {getOriginBadgeText(localWordsBundle.origin)}
                  </span>
                </div>
              )}

              {ayahGharibHits.length > 0 && (
                <div className="rounded-xl border border-[#B46A1A]/30 bg-[var(--bg-brass-soft)]/70 p-3.5 space-y-2">
                  <p className="text-xs font-bold text-[#9E5210] dark:text-[#F4C276]">
                    غريب كلمات القرآن في هذه الآية
                  </p>
                  <ul className="divide-y divide-[#B46A1A]/15">
                    {ayahGharibHits.map((g) => (
                      <li key={g.word} className="py-1.5 flex items-baseline justify-between gap-3 text-xs">
                        <span className="font-quran text-lg text-[#9E5210] dark:text-[#F4C276] shrink-0">
                          {g.word}
                        </span>
                        <span className="text-[var(--ink-primary)] text-left">{g.meaning}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(localWordsBundle?.explanation.wordMeanings || []).length > 0 ? (
                <div className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-1 border border-[var(--border-hairline)]">
                  <ul className="divide-y divide-[var(--border-hairline)]">
                    {(localWordsBundle?.explanation.wordMeanings || []).map((w, i) => (
                      <li key={`${w.word}-${i}`} className="py-2.5 flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-quran text-xl text-[var(--ink-primary)]">
                            {w.word}
                          </span>
                          {w.visualCue && (
                            <span className="text-[11px] font-medium text-[var(--accent-brass)]">
                              {w.visualCue}
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                          {w.meaning}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                ayahGharibHits.length === 0 && (
                  <p className="text-xs text-[var(--ink-muted)] py-3 text-center">
                    لا توجد مفردات محلية مسجلة لهذه السورة حالياً.
                  </p>
                )
              )}

              {localWordsBundle && localWordsBundle.refs.length > 0 && (
                <p className="text-[11px] text-[var(--ink-muted)] px-1 leading-relaxed">
                  <span className="font-semibold text-[var(--ink-secondary)]">المراجع: </span>
                  {localWordsBundle.refs.join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* TAB 4: TAJWEED (التجويد) */}
          {tab === 'tajweed' && (
            <div className="space-y-3.5 text-xs sm:text-sm">
              {localTajweedBundle && (
                <div className="space-y-1.5 rounded-lg bg-[var(--bg-subtle)]/80 border border-[var(--border-hairline)] px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                  <p className="font-medium">{AI_GENERATED_LABEL}</p>
                  <span className="inline-block px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                    جاهز محليًا · {getOriginBadgeText(localTajweedBundle.origin)}
                  </span>
                </div>
              )}

              {(localTajweedBundle?.explanation.tajweedHighlights || []).length > 0 ? (
                <ul className="space-y-2.5">
                  {(localTajweedBundle?.explanation.tajweedHighlights || []).map((tj, i) => (
                    <li
                      key={`${tj.rule}-${i}`}
                      className="p-3.5 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-hairline)] space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[var(--ink-primary)]">{tj.rule}</span>
                        <span className="font-quran text-base text-[#1C5A3C] dark:text-[#7FD1A6]">
                          {tj.example}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                        {tj.howToRead}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--ink-muted)] py-3 text-center">
                  لا توجد ملاحظات تجويدية مسجلة لهذه السورة حالياً.
                </p>
              )}
            </div>
          )}

          {/* TAB 2: LINKING MAP (ربط) */}
          {tab === 'link' && (
            <div className="space-y-3.5 text-xs">
              <div className="space-y-2.5 p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <p className="font-semibold text-[var(--ink-primary)]">اختر نطاق الربط:</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {LINK_SCOPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setLinkScope(s.id)}
                      className={`min-h-[34px] rounded-lg border text-[11px] font-semibold transition-colors ${
                        linkScope === s.id
                          ? 'border-[#1C5A3C] bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {linkScope === 'passage' && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      <span>من آية</span>
                      <input
                        type="number"
                        min={1}
                        max={maxAyahs}
                        value={effectiveStart}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(maxAyahs, Number(e.target.value) || 1));
                          setPassageStart(v);
                          if (v > passageEnd) setPassageEnd(v);
                        }}
                        className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px]">
                      <span>إلى آية</span>
                      <input
                        type="number"
                        min={effectiveStart}
                        max={maxAyahs}
                        value={effectiveEnd}
                        onChange={(e) => {
                          const v = Math.max(
                            effectiveStart,
                            Math.min(maxAyahs, Number(e.target.value) || effectiveStart)
                          );
                          setPassageEnd(v);
                        }}
                        className="w-14 min-h-[32px] px-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-center"
                      />
                    </label>
                  </div>
                )}
              </div>

              {displayedLinkResult && (
                <div className="space-y-1.5 rounded-lg bg-[var(--bg-subtle)]/80 border border-[var(--border-hairline)] px-2.5 py-2 text-[11px] text-[var(--ink-muted)]">
                  <p className="font-medium">{AI_GENERATED_LABEL}</p>
                  {showingLocalLink && localLinkBundle && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] font-semibold">
                        جاهز محليًا · {getOriginBadgeText(localLinkBundle.origin)}
                      </span>
                      {linkScope === 'page' && !localLinkBundle.isDetailedPage && (
                        <span>مستخلص من محاور السورة</span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {displayedLinkResult?.memoryAnchor && (
                <div className="rounded-xl bg-[var(--bg-accent-soft)] p-3.5 text-[var(--ink-primary)] leading-relaxed">
                  <span className="font-bold block mb-1">الخيط الرابط:</span>
                  {displayedLinkResult.memoryAnchor}
                </div>
              )}

              {displayedLinkResult?.linkMapSteps && displayedLinkResult.linkMapSteps.length > 0 && (
                <ol className="relative space-y-2.5 pr-4 border-r-2 border-[var(--accent-emerald)]/35">
                  {displayedLinkResult.linkMapSteps.map((step, idx) => (
                    <li
                      key={`${step.label}-${idx}`}
                      className="relative rounded-xl bg-[var(--bg-subtle)] p-3 space-y-1.5 border border-[var(--border-hairline)]"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -right-[23px] top-3.5 w-3 h-3 rounded-full bg-[var(--accent-emerald)] ring-4 ring-[var(--bg-surface)]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink-primary)]">{step.label}</span>
                        {step.range && (
                          <span className="text-[11px] font-medium text-[var(--accent-emerald)] bg-[var(--bg-accent-soft)] px-2 py-0.5 rounded-md">
                            {step.range}
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--ink-secondary)] leading-relaxed">{step.theme}</p>
                      {step.anchorWords && (
                        <p className="text-[11px] text-[var(--ink-primary)]">
                          <span className="text-[var(--accent-brass)] font-semibold">المفتاح: </span>
                          <span className="font-quran text-base">{step.anchorWords}</span>
                        </p>
                      )}
                      {step.connection && (
                        <p className="text-[11px] text-[var(--ink-muted)] pt-1 border-t border-[var(--border-hairline)]">
                          <span className="font-semibold text-[var(--ink-secondary)]">الرابط بما يليه: </span>
                          {step.connection}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {showingLocalLink && localLinkBundle && localLinkBundle.refs.length > 0 && (
                <p className="text-[11px] text-[var(--ink-muted)] px-1 leading-relaxed">
                  <span className="font-semibold text-[var(--ink-secondary)]">المراجع: </span>
                  {localLinkBundle.refs.join(' · ')}
                </p>
              )}

              <button
                type="button"
                onClick={() => setRabtaExportOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-strong)] hover:bg-[var(--bg-accent-soft)] text-xs font-semibold text-[var(--ink-primary)] transition-colors"
              >
                <Download className="w-4 h-4 text-[#2B579A] dark:text-[#7FB2F0]" />
                <span>تحميل الربط (Word / PDF) للمصحف أو السورة أو المقطع</span>
              </button>

              {linkError && !displayedLinkResult && (
                <div className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 border border-[var(--border-hairline)]">
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{linkError}</p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={requestLinkMap}
                      disabled={linkLoading}
                      className="text-xs font-semibold text-[#1C5A3C] dark:text-[#7FD1A6] underline underline-offset-2"
                    >
                      إعادة المحاولة
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTab('tafsir')}
                      className="text-xs font-semibold text-[var(--ink-secondary)] underline underline-offset-2"
                    >
                      عرض التفسير المعتمد
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={requestLinkMap}
                disabled={linkLoading}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-xl border border-[#1C5A3C] text-[#1C5A3C] dark:text-[#7FD1A6] bg-transparent hover:bg-[var(--bg-accent-soft)] text-xs font-semibold disabled:opacity-60 transition-colors"
              >
                {linkLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ بناء خريطة الربط...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {displayedLinkResult
                        ? 'توليد نسخة أخرى عبر الذكاء الاصطناعي'
                        : linkScope === 'surah'
                          ? 'بناء خريطة ربط السورة كاملة'
                          : linkScope === 'page'
                            ? 'بناء خريطة ربط الصفحة'
                            : linkScope === 'passage'
                              ? 'بناء خريطة ربط المقطع'
                              : 'بناء خريطة ربط هذه الآية'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 3: MUTASHABIHAT (متشابه) */}
          {tab === 'mutashabihat' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[var(--ink-primary)]">
                  المتشابهات اللفظية في هذه الآية ({toArabicDigits(ayahMutMatches.length)})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onOpenMutashabihatEdition();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[var(--bg-accent-soft)] text-[#1C5A3C] dark:text-[#7FD1A6] text-[11px] font-semibold hover:opacity-90"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>تفعيل مصحف المتشابهات</span>
                </button>
              </div>

              {mutLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-[var(--ink-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جارٍ البحث في متشابهات القرآن الكريم...</span>
                </div>
              ) : mutError ? (
                <p className="text-[var(--status-err)]">{mutError}</p>
              ) : ayahMutMatches.length === 0 ? (
                <div className="rounded-xl bg-[var(--bg-subtle)] p-4 text-center text-[var(--ink-muted)]">
                  لا توجد عبارات متكررة (٣ كلمات فأكثر) في هذه الآية في موضع آخر من القرآن الكريم.
                </div>
              ) : (
                <div className="space-y-3">
                  {ayahMutMatches.map((m) => {
                    const c = getMutashabihatColor(m.colorIndex);
                    return (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[var(--border-hairline)] overflow-hidden"
                      >
                        <div
                          className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)]"
                          style={{ backgroundColor: darkMode ? c.darkBg : c.lightBg }}
                        >
                          <span
                            className="font-quran text-lg"
                            style={{ color: darkMode ? c.darkText : c.lightText }}
                          >
                            «{m.phraseText}»
                          </span>
                          <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                            {toArabicDigits(m.totalOccurrences)} مواضع
                          </span>
                        </div>
                        <ul className="divide-y divide-[var(--border-hairline)] px-2.5 py-1">
                          {m.occurrences.map((occ, idx) => (
                            <li key={`${occ.surahNumber}:${occ.ayahNumber}-${idx}`} className="py-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onJumpToPage(occ.page, {
                                    surahNumber: occ.surahNumber,
                                    numberInSurah: occ.ayahNumber,
                                  });
                                }}
                                className="w-full text-right rounded-lg px-2 py-1.5 hover:bg-[var(--bg-subtle)] transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-[var(--ink-primary)]">
                                    {occ.surahName} · آية {toArabicDigits(occ.ayahNumber)}
                                  </span>
                                  <span className="text-[11px] text-[var(--accent-emerald)] bg-[var(--bg-accent-soft)] px-2 py-0.5 rounded-md">
                                    صفحة {toArabicDigits(occ.page)}
                                  </span>
                                </div>
                                <p className="font-quran text-base text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                                  {occ.snippet}
                                </p>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ShareAyahModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        surahNumber={surahNumber}
        surahName={surahName}
        ayahNumber={ayahNumber}
        initialExplanation={currentShareExplanation}
      />

      <RabtaExportModal
        open={rabtaExportOpen}
        onClose={() => setRabtaExportOpen(false)}
        defaultScope={
          linkScope === 'page'
            ? 'page'
            : linkScope === 'passage'
              ? 'passage'
              : linkScope === 'surah'
                ? 'surah'
                : 'full'
        }
        surahNumber={surahNumber}
        surahName={surahName}
        pageNumber={pageNumber}
        startAyah={effectiveStart}
        endAyah={effectiveEnd}
      />
    </div>
  );
}

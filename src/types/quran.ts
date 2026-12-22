export type LearnerAudience = 'kids' | 'adults';

export type TasmiLevel = 'beginner' | 'intermediate' | 'pro';

export type TasmiPace = 'auto' | 'slow' | 'normal' | 'fast';

export type RecallMode = 'full' | 'cloze' | 'first-letter' | 'hidden';

export type ExplainMode = 'modern' | 'story' | 'words' | 'tajweed' | 'mindmap';

export type MindMapScope = 'surah' | 'page' | 'passage';

export interface MindMapStep {
  label: string;
  range: string;
  theme: string;
  connection: string;
  anchorWords: string;
}

export interface WordMeaning {
  word: string;
  meaning: string;
  visualCue?: string;
}

export interface TajweedHighlight {
  rule: string;
  example: string;
  howToRead: string;
  type: 'madd' | 'ghunnah' | 'qalqalah' | 'ikhfa' | 'general';
}

export interface AyahData {
  numberInSurah: number;
  text: string;
  tafsir?: string;
  kidsMeaning?: string;
  adultReflection?: string;
  words?: WordMeaning[];
  tajweedNotes?: TajweedHighlight[];
  memoryAnchor?: string;
}

export interface SurahSummary {
  number: number;
  name: string;
  englishName: string;
  revelationType: 'مكية' | 'مدنية';
  numberOfAyahs: number;
  juz: number;
  startPage?: number;
  theme?: string;
  isBundled?: boolean;
}

export interface MadinahAyahData {
  globalNumber: number;
  numberInSurah: number;
  surahNumber: number;
  surahName: string;
  revelationType: 'مكية' | 'مدنية';
  numberOfAyahs: number;
  juz: number;
  hizbQuarter: number;
  page: number;
  text: string;
  tafsir?: string;
  isSurahStart: boolean;
  bismillahBefore: boolean;
  sajda?: boolean;
}

export interface MadinahPageData {
  pageNumber: number;
  juz: number;
  hizbQuarter: number;
  primarySurahName: string;
  surahNames: string[];
  ayahs: MadinahAyahData[];
}

export interface SurahDetail extends SurahSummary {
  ayahs: AyahData[];
  overviewKids?: string;
  overviewAdults?: string;
  classicalTip?: string;
  modernTip?: string;
  structureSteps?: string[];
  bismillahBefore?: boolean;
}

export interface SurahProgress {
  surahNumber: number;
  surahName: string;
  memorizedAyahs: number;
  totalAyahs: number;
  status: 'new' | 'learning' | 'review' | 'mastered';
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastAccuracy: number;
  bestAccuracy: number;
  updatedAt?: string;
}

export type WordDiffStatus = 'correct' | 'substituted' | 'missing' | 'extra';

export interface AlignedWord {
  expected?: string;
  spoken?: string;
  status: WordDiffStatus;
  issueKind?: 'word' | 'tashkeel' | 'tajweed';
}

export interface MistakeExplanation {
  expectedWord: string;
  spokenWord: string;
  errorType: string;
  tip: string;
}

export interface TasmiEvaluationResult {
  transcript: string;
  accuracy: number;
  alignedWords: AlignedWord[];
  correctCount: number;
  totalExpectedWords: number;
  overallRating: string;
  sm2Quality: number;
  teacherPraise: string;
  summaryFeedback: string;
  mistakesExplanation: MistakeExplanation[];
  tajweedTips: string[];
  nextStepAdvice: string;
  inputMode: 'audio' | 'text';
  tasmiLevel?: TasmiLevel;
  diacriticIssuesCount?: number;
}

export interface RecitationRecord {
  id: string;
  surahNumber: number;
  surahName: string;
  ayahRange: string;
  accuracy: number;
  sm2Quality: number;
  overallRating: string;
  inputMode: 'audio' | 'text';
  transcriptExcerpt: string;
  teacherSummary: string;
  mistakesCount: number;
  audience: LearnerAudience;
  createdAt: string;
}

export interface BookmarkRecord {
  id: string;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  ayahText: string;
  personalNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface AIExplanationResult {
  title: string;
  simpleMeaning: string;
  storyOrContext: string;
  wordMeanings: WordMeaning[];
  tajweedHighlights: {
    rule: string;
    example: string;
    howToRead: string;
  }[];
  modernApplication: string;
  memoryAnchor: string;
  reflectionQuestion: string;
  linkMapSteps?: MindMapStep[];
}

export interface UserPreferences {
  displayName: string;
  audience: LearnerAudience;
  dailyGoalAyahs: number;
  streakDays: number;
  lastActiveDate: string; // YYYY-MM-DD
  totalMemorizedAyahs: number;
  totalRecitations: number;
  updatedAt?: string;
}

export type ThemeMode = 'auto' | 'light' | 'dark';

export type MushafEngine =
  | 'qcf-v2'
  | 'maknon-hd'
  | 'maknon-std'
  | 'interactive'
  | 'mutashabihat';

export type ReaderOrientation = 'portrait' | 'landscape';

export interface MushafCustomization {
  pageBg: string;
  textColor: string;
  marginBg: string;
  bookmarkColor: string;
  highlightColor: string;
  autoNightStartHour: number; // e.g. 19 (7 PM)
  autoNightEndHour: number; // e.g. 5 (5 AM)
  autoNightBySchedule: boolean;
  highlightTajweed: boolean;
  highlightGharib: boolean;
  highlightAllahName: boolean;
  highlightSajda: boolean;
}

export const DEFAULT_LIGHT_CUSTOMIZATION: MushafCustomization = {
  pageBg: '#FBF4E1',
  textColor: '#161D18',
  marginBg: '#EFE5C8',
  bookmarkColor: '#B88E3B',
  highlightColor: '#EFE2BA',
  autoNightStartHour: 19,
  autoNightEndHour: 5,
  autoNightBySchedule: false,
  highlightTajweed: true,
  highlightGharib: true,
  highlightAllahName: true,
  highlightSajda: true,
};

export interface PageBookmark {
  pageNumber: number;
  surahName: string;
  juz: number;
  createdAt: string;
}

export interface SearchMatch {
  globalNumber: number;
  surahNumber: number;
  surahName: string;
  numberInSurah: number;
  page: number;
  juz: number;
  uthmaniText: string;
  simpleText: string;
}

export interface CachedSearchResult {
  query: string;
  totalCount: number;
  matches: SearchMatch[];
  searchedAt: string;
}

export interface SurahInfoDetail {
  surahNumber: number;
  reasonForName: string;
  revelationContext: string;
  mainThemes: string[];
  virtueOrNote: string;
}

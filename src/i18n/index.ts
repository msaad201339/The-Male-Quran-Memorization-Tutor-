export type AppLocale = 'ar' | 'en' | 'fr';

export interface LocaleMeta {
  code: AppLocale;
  label: string;
  dir: 'rtl' | 'ltr';
  ready: boolean;
  progressNote?: string;
}

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  { code: 'ar', label: 'العربية', dir: 'rtl', ready: true },
  { code: 'en', label: 'English', dir: 'ltr', ready: false, progressNote: 'قيد استكمال الترجمة' },
  { code: 'fr', label: 'Français', dir: 'ltr', ready: false, progressNote: 'قيد استكمال الترجمة' },
];

export interface TranslationStrings {
  appName: string;
  fullscreenReader: string;
  indexesAndSearch: string;
  customizeColors: string;
  portrait: string;
  landscapeSpread: string;
  autoFlip: string;
  zoom: string;
  resetDefaults: string;
  pageBookmark: string;
  ayahBookmark: string;
  searchPlaceholder: string;
  surahInfo: string;
  mushafGuide: string;
  gharibWords: string;
}

const AR: TranslationStrings = {
  appName: 'المحفظ الذكي',
  fullscreenReader: 'ملء الشاشة',
  indexesAndSearch: 'الفهارس والبحث',
  customizeColors: 'تخصيص الألوان',
  portrait: 'طولي (صفحة)',
  landscapeSpread: 'عرضي (صفحتان)',
  autoFlip: 'تقليب تلقائي',
  zoom: 'تكبير',
  resetDefaults: 'إعادة الضبط للافتراضي',
  pageBookmark: 'علامة الصفحة',
  ayahBookmark: 'علامة الآية',
  searchPlaceholder: 'ابحث بكلمة أو آية أو جزء منها...',
  surahInfo: 'معلومات السورة',
  mushafGuide: 'دليل المصحف وإسناده',
  gharibWords: 'غريب كلمات القرآن',
};

// Scaffold dictionaries — automatically surface in the UI once marked ready: true
const PARTIAL_TRANSLATIONS: Partial<Record<AppLocale, Partial<TranslationStrings>>> = {
  en: {
    appName: 'Al-Muhaffiz Smart',
    fullscreenReader: 'Full Screen',
    indexesAndSearch: 'Indexes & Search',
    customizeColors: 'Customize Colors',
    portrait: 'Portrait (1 Page)',
    landscapeSpread: 'Landscape (2 Pages)',
    autoFlip: 'Auto Flip',
    zoom: 'Zoom',
    resetDefaults: 'Reset Defaults',
    pageBookmark: 'Page Bookmark',
    ayahBookmark: 'Ayah Bookmark',
    searchPlaceholder: 'Search by word, ayah, or fragment...',
    surahInfo: 'Surah Info',
    mushafGuide: 'Mushaf Guide & Isnad',
    gharibWords: 'Gharib Words',
  },
  fr: {
    appName: 'Al-Muhaffiz Intelligent',
    fullscreenReader: 'Plein écran',
    indexesAndSearch: 'Index et recherche',
    customizeColors: 'Personnaliser',
    portrait: 'Portrait (1 page)',
    landscapeSpread: 'Paysage (2 pages)',
    autoFlip: 'Défilement auto',
    zoom: 'Zoom',
    resetDefaults: 'Réinitialiser',
  },
};

export function getStrings(locale: AppLocale = 'ar'): TranslationStrings {
  if (locale === 'ar') return AR;
  return { ...AR, ...(PARTIAL_TRANSLATIONS[locale] || {}) };
}

export interface ReciterInfo {
  id: string;
  name: string;
  shortName: string;
  style: string;
  folder: string;
  bestFor?: 'kids' | 'adults' | 'both';
}

export const DEFAULT_RECITER_ID = 'husary_muallim';

export const RECITERS: ReciterInfo[] = [
  {
    id: 'husary_muallim',
    name: 'الشيخ محمود خليل الحصري (المصحف المعلم)',
    shortName: 'الحصري · المعلم',
    style: 'تلقين مع وقفات للحفظ',
    folder: 'Husary_Muallim_128kbps',
    bestFor: 'both',
  },
  {
    id: 'husary_murattal',
    name: 'الشيخ محمود خليل الحصري (مرتل)',
    shortName: 'الحصري · مرتل',
    style: 'مرتل متقن ومخارج واضحة',
    folder: 'Husary_128kbps',
    bestFor: 'both',
  },
  {
    id: 'husary_mujawwad',
    name: 'الشيخ محمود خليل الحصري (مجوّد)',
    shortName: 'الحصري · مجوّد',
    style: 'مجوّد متأنٍّ للتدبر',
    folder: 'Husary_128kbps_Mujawwad',
    bestFor: 'adults',
  },
  {
    id: 'minshawy_teacher',
    name: 'الشيخ محمد صديق المنشاوي (المعلم مع الأطفال)',
    shortName: 'المنشاوي · المعلم',
    style: 'ترديد الأطفال مثالي للصغار',
    folder: 'Minshawy_Teacher_128kbps',
    bestFor: 'kids',
  },
  {
    id: 'minshawy_murattal',
    name: 'الشيخ محمد صديق المنشاوي (مرتل)',
    shortName: 'المنشاوي · مرتل',
    style: 'خاشع وهادئ',
    folder: 'Minshawy_Murattal_128kbps',
    bestFor: 'both',
  },
  {
    id: 'abdulbasit_murattal',
    name: 'الشيخ عبد الباسط عبد الصمد (مرتل)',
    shortName: 'عبد الباسط · مرتل',
    style: 'مرتل رصين وواضح',
    folder: 'Abdul_Basit_Murattal_192kbps',
    bestFor: 'both',
  },
  {
    id: 'alafasy',
    name: 'الشيخ مشاري راشد العفاسي',
    shortName: 'مشاري العفاسي',
    style: 'مرتل عذب ومحبب',
    folder: 'Alafasy_128kbps',
    bestFor: 'both',
  },
  {
    id: 'maher',
    name: 'الشيخ ماهر المعيقلي',
    shortName: 'ماهر المعيقلي',
    style: 'مرتل سلس للحفظ',
    folder: 'MaherAlMuaiqly128kbps',
    bestFor: 'both',
  },
  {
    id: 'sudais',
    name: 'الشيخ عبد الرحمن السديس',
    shortName: 'عبد الرحمن السديس',
    style: 'تلاوة الحرم المكي',
    folder: 'Abdurrahmaan_As-Sudais_192kbps',
    bestFor: 'adults',
  },
  {
    id: 'shuraim',
    name: 'الشيخ سعود الشريم',
    shortName: 'سعود الشريم',
    style: 'إيقاع متوازن للمراجعة',
    folder: 'Saood_ash-Shuraym_128kbps',
    bestFor: 'adults',
  },
  {
    id: 'dosari',
    name: 'الشيخ ياسر الدوسري',
    shortName: 'ياسر الدوسري',
    style: 'مرتل خاشع ومؤثر',
    folder: 'Yasser_Ad-Dussary_128kbps',
    bestFor: 'adults',
  },
  {
    id: 'ghamadi',
    name: 'الشيخ سعد الغامدي',
    shortName: 'سعد الغامدي',
    style: 'هادئ وخفيف الحجم',
    folder: 'Ghamadi_40kbps',
    bestFor: 'both',
  },
  {
    id: 'ayyoub',
    name: 'الشيخ محمد أيوب',
    shortName: 'محمد أيوب',
    style: 'تلاوة حجازية متقنة',
    folder: 'Muhammad_Ayyoub_128kbps',
    bestFor: 'both',
  },
  {
    id: 'shaatree',
    name: 'الشيخ أبو بكر الشاطري',
    shortName: 'أبو بكر الشاطري',
    style: 'صوت نقي للمراجعة',
    folder: 'Abu_Bakr_Ash-Shaatree_128kbps',
    bestFor: 'both',
  },
];

export function getReciterById(id: string | undefined): ReciterInfo {
  return RECITERS.find((r) => r.id === id) || RECITERS[0];
}

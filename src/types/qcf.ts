export interface QcfWord {
  id: number;
  position: number;
  line_number: number;
  page_number: number;
  verse_key: string;
  surah_number: number;
  ayah_number: number;
  code_v2: string;
  code_v1?: string;
  text_uthmani: string;
  char_type_name: 'word' | 'end' | 'pause' | string;
}

export type QcfLineType = 'surah_header' | 'bismillah' | 'words' | 'empty';

export interface QcfPageLine {
  line_number: number;
  type: QcfLineType;
  surah_number?: number;
  surah_name?: string;
  words: QcfWord[];
}

export interface QcfPageData {
  page_number: number;
  juz_number: number;
  hizb_number: number;
  rub_el_hizb_number: number;
  surah_numbers: number[];
  is_opening_page: boolean;
  total_lines: number;
  /** When ayah 1 starts on line 2 and the surah header belongs on line 15 of the previous page */
  split_surah_top?: number;
  lines: QcfPageLine[];
}

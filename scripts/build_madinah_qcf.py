#!/usr/bin/env python3
"""
بناء قاعدة بيانات مهيكلة لمصحف المدينة النبوية (رواية حفص عن عاصم - 604 صفحات)
تجلب إحداثيات كل كلمة ورقم سطرها (1-15) ورمز QCF V2 الموثق مباشرة من Quran Foundation API v4.

الاستخدام:
    python3 scripts/build_madinah_qcf.py --output madinah_qcf_v2.json
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from typing import Dict, List

API_BASE = "https://api.quran.com/api/v4/verses/by_page"
WORD_FIELDS = "code_v2,code_v1,line_number,text_uthmani,position,page_number,char_type_name"


def fetch_page(page_number: int, retries: int = 3) -> dict:
    url = f"{API_BASE}/{page_number}?words=true&word_fields={WORD_FIELDS}&per_page=50"
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "AlMuhaffizSmart/1.0"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt == retries:
                raise RuntimeError(f"فشل جلب الصفحة {page_number}: {exc}") from exc
            time.sleep(0.8 * attempt)
    raise RuntimeError(f"فشل جلب الصفحة {page_number}")


def build_page_tree(page_number: int, raw: dict) -> dict:
    verses = raw.get("verses", [])
    line_words: Dict[int, List[dict]] = {}
    special_lines: Dict[int, dict] = {}
    surahs_on_page: List[int] = []

    for verse in verses:
        verse_key = verse.get("verse_key", "1:1")
        s_str, a_str = verse_key.split(":")
        surah_number = int(s_str)
        ayah_number = int(a_str)
        if surah_number not in surahs_on_page:
            surahs_on_page.append(surah_number)

        words = verse.get("words", [])
        if ayah_number == 1 and words:
            first_line = int(words[0].get("line_number", 1))
            if surah_number not in (1, 9):
                if first_line - 2 >= 1:
                    special_lines[first_line - 2] = {"type": "surah_header", "surah_number": surah_number}
                if first_line - 1 >= 1:
                    special_lines[first_line - 1] = {"type": "bismillah", "surah_number": surah_number}
            elif first_line - 1 >= 1:
                special_lines[first_line - 1] = {"type": "surah_header", "surah_number": surah_number}

        for w in words:
            ln = int(w.get("line_number", 1))
            line_words.setdefault(ln, []).append({
                "page_number": page_number,
                "line_number": ln,
                "position": int(w.get("position", 0)),
                "verse_key": verse_key,
                "code_v2": w.get("code_v2", ""),
                "code_v1": w.get("code_v1", ""),
                "text_uthmani": w.get("text_uthmani") or w.get("text", ""),
                "char_type_name": w.get("char_type_name", "word"),
            })

    max_line = 8 if page_number in (1, 2) else 15
    lines = []
    for ln in range(1, max_line + 1):
        words = line_words.get(ln, [])
        if ln in special_lines and not words:
            lines.append({"line_number": ln, **special_lines[ln], "words": []})
        elif words:
            lines.append({"line_number": ln, "type": "words", "words": words})
        else:
            lines.append({"line_number": ln, "type": "empty", "words": []})

    first_v = verses[0] if verses else {}
    return {
        "page_number": page_number,
        "juz_number": int(first_v.get("juz_number", 1)),
        "hizb_number": int(first_v.get("hizb_number", 1)),
        "rub_el_hizb_number": int(first_v.get("rub_el_hizb_number", 1)),
        "surah_numbers": surahs_on_page,
        "is_opening_page": page_number in (1, 2),
        "lines": lines,
    }


def main():
    parser = argparse.ArgumentParser(description="Build 604-page Madinah QCF V2 JSON database.")
    parser.add_argument("--start", type=int, default=1)
    parser.add_argument("--end", type=int, default=604)
    parser.add_argument("--output", type=str, default="madinah_qcf_v2.json")
    args = parser.parse_args()

    pages = []
    for p in range(args.start, args.end + 1):
        raw = fetch_page(p)
        pages.append(build_page_tree(p, raw))
        if p % 25 == 0 or p == args.end:
            print(f"تم جلب الصفحة {p}/{args.end}", flush=True)
        time.sleep(0.08)

    output = {
        "edition": "Madinah Mushaf - Hafs 'an 'Asim (King Fahd Complex QCF V2)",
        "total_pages": len(pages),
        "pages": pages,
    }
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)
    print(f"تم الحفظ بنجاح في: {args.output}")


if __name__ == "__main__":
    sys.exit(main())

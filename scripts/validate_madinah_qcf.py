#!/usr/bin/env python3
"""
سكربت تدقيق آلي لملف قاعدة بيانات مصحف المدينة (QCF V2 JSON) للتحقق من:
1. مجموع الصفحات يساوي 604 صفحات بالضبط.
2. كل صفحة من 3 إلى 604 لا تتجاوز 15 سطراً.
3. أول كلمة في كل صفحة هي بداية آية (أو بداية سورة) وآخر كلمة هي نهاية آية (char_type_name == 'end').

الاستخدام:
    python3 scripts/validate_madinah_qcf.py madinah_qcf_v2.json
"""

import json
import sys


def validate(path: str) -> int:
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)

    pages = data.get("pages", [])
    issues = []

    # 1. Total pages check
    if len(pages) != 604:
        issues.append(f"[عدد الصفحات] المتوقع 604 صفحة، والموجود {len(pages)} صفحة.")

    for page in pages:
        pnum = page.get("page_number")
        lines = page.get("lines", [])

        # 2. Max 15 lines check for pages 3..604
        if pnum and pnum >= 3:
            if len(lines) > 15:
                issues.append(f"[الصفحة {pnum}] عدد الأسطر ({len(lines)}) يتجاوز الحد الأقصى 15 سطراً.")

        # Gather all word tokens in reading order
        all_words = []
        for line in lines:
            if line.get("type") == "words":
                all_words.extend(line.get("words", []))

        if not all_words:
            issues.append(f"[الصفحة {pnum}] الصفحة خالية من الكلمات.")
            continue

        # 3a. First word check (position 1 of its ayah)
        first_w = all_words[0]
        if first_w.get("position") != 1:
            issues.append(
                f"[الصفحة {pnum}] أول كلمة ({first_w.get('verse_key')}, pos={first_w.get('position')}) ليست بداية آية."
            )

        # 3b. Last word check (must be char_type_name == 'end')
        last_w = all_words[-1]
        if last_w.get("char_type_name") != "end":
            issues.append(
                f"[الصفحة {pnum}] آخر كلمة ({last_w.get('verse_key')}, type={last_w.get('char_type_name')}) ليست نهاية آية."
            )

    print("=== تقرير تدقيق مصحف المدينة (QCF V2) ===")
    print(f"إجمالي الصفحات المفحوصة: {len(pages)}")
    if not issues:
        print("النتيجة: مطابق تماماً للأصل — لا توجد أي أخطاء أو مخالفات!")
        return 0

    print(f"تم رصد {len(issues)} ملاحظة:")
    for item in issues[:50]:
        print(" -", item)
    if len(issues) > 50:
        print(f" ... و {len(issues) - 50} ملاحظة أخرى.")
    return 1


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("الاستخدام: python3 scripts/validate_madinah_qcf.py <path-to-json>")
        sys.exit(2)
    sys.exit(validate(sys.argv[1]))

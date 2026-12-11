"""
Akara Work — กติกาล้วน (ไม่แตะฐานข้อมูล) · เทส test/work_test.py
  งานประจำ: แม่แบบ → รอบ (period) → วันครบกำหนด → วันที่งานโผล่ (ก่อนครบกำหนด lead วัน)
"""
from __future__ import annotations

import calendar
from datetime import date, timedelta

FREQS = ("monthly", "weekly", "quarterly", "yearly")


def _clamp(y, m, d):
    """วันที่ d ของเดือน (0 หรือเกินจำนวนวัน = วันสุดท้ายของเดือน)"""
    last = calendar.monthrange(y, m)[1]
    return date(y, m, last if not d or d > last else d)


def period_of(freq, d: date) -> str:
    if freq == "monthly":
        return f"{d.year}-{d.month:02d}"
    if freq == "quarterly":
        return f"{d.year}-Q{(d.month - 1) // 3 + 1}"
    if freq == "yearly":
        return f"{d.year}"
    if freq == "weekly":
        y, w, _ = d.isocalendar()
        return f"{y}-W{w:02d}"
    raise ValueError(freq)


def shift(freq, period: str, k: int) -> str:
    """รอบถัดไป/ก่อนหน้า k รอบ"""
    if freq == "monthly":
        y, m = map(int, period.split("-"))
        t = y * 12 + m - 1 + k
        return f"{t // 12}-{t % 12 + 1:02d}"
    if freq == "quarterly":
        y, q = period.split("-Q")
        t = int(y) * 4 + int(q) - 1 + k
        return f"{t // 4}-Q{t % 4 + 1}"
    if freq == "yearly":
        return str(int(period) + k)
    if freq == "weekly":
        y, w = period.split("-W")
        d = date.fromisocalendar(int(y), int(w), 1) + timedelta(weeks=k)
        return period_of("weekly", d)
    raise ValueError(freq)


def due_for(freq, period: str, day: int | None, month: int | None = None) -> date:
    """วันครบกำหนดของรอบ
       monthly: วันที่ day ของเดือน (0/ว่าง/เกิน = สิ้นเดือน)
       quarterly: เดือนที่ month (1–3) ของไตรมาส วันที่ day
       yearly: เดือน month วันที่ day
       weekly: day = วันในสัปดาห์ 1 (จันทร์) – 7 (อาทิตย์)"""
    if freq == "monthly":
        y, m = map(int, period.split("-"))
        return _clamp(y, m, day)
    if freq == "quarterly":
        y, q = period.split("-Q")
        return _clamp(int(y), (int(q) - 1) * 3 + min(max(int(month or 1), 1), 3), day)
    if freq == "yearly":
        return _clamp(int(period), min(max(int(month or 12), 1), 12), day)
    if freq == "weekly":
        y, w = period.split("-W")
        return date.fromisocalendar(int(y), int(w), min(max(int(day or 5), 1), 7))
    raise ValueError(freq)


def due_periods(freq, day, month, lead, today: date, since: date | None = None):
    """รอบที่ควรมีงานแล้ว ณ วันนี้: งานโผล่เมื่อ today ≥ ครบกำหนด − lead วัน
       ย้อนดูรอบก่อนหน้า 1 รอบด้วย (เผื่อไม่มีใครเปิดระบบช่วงนั้น) แต่ไม่ย้อนก่อนวันที่สร้างแม่แบบ"""
    lead = max(int(lead or 0), 0)
    cur = period_of(freq, today)
    out = []
    for k in (-1, 0, 1, 2):
        p = shift(freq, cur, k)
        due = due_for(freq, p, day, month)
        if today < due - timedelta(days=lead):
            continue
        if since and due < since:
            continue
        out.append((p, due))
    return out


def period_label(freq, period: str) -> str:
    TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]
    if freq == "monthly":
        y, m = map(int, period.split("-"))
        return f"{TH_M[m - 1]} {y + 543}"
    if freq == "quarterly":
        y, q = period.split("-Q")
        return f"ไตรมาส {q}/{int(y) + 543}"
    if freq == "yearly":
        return f"ปี {int(period) + 543}"
    y, w = period.split("-W")
    d = date.fromisocalendar(int(y), int(w), 1)
    return f"สัปดาห์ {d.day} {TH_M[d.month - 1]}"


def probation_day(join: date) -> date:
    """วันที่ 119 นับวันเข้างานเป็นวันที่ 1 (กติกาเดียวกับเบี้ยขยัน / PVD)"""
    return join + timedelta(days=118)


def add_month(d: date) -> date:
    y, m = (d.year + (d.month == 12), d.month % 12 + 1)
    return _clamp(y, m, d.day)

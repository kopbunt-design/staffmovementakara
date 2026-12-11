# เทสกติกาวันที่/รอบของ Akara Work (azure-app/work_core.py) — รัน: python3 -I test/work_test.py
import os, sys
from datetime import date
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "azure-app"))
import work_core as C

P = F = 0
def eq(a, b, m):
    global P, F
    if a == b: P += 1
    else: F += 1; print(f"FAIL {m}\n  got ={a!r}\n  want={b!r}")

d = date.fromisoformat
# รอบ
eq(C.period_of("monthly", d("2026-12-11")), "2026-12", "เดือน")
eq(C.period_of("weekly", d("2026-12-11")), "2026-W50", "สัปดาห์ ISO")
eq(C.period_of("quarterly", d("2026-12-11")), "2026-Q4", "ไตรมาส")
eq(C.shift("monthly", "2026-12", 1), "2027-01", "ข้ามปี")
eq(C.shift("monthly", "2026-01", -1), "2025-12", "ย้อนข้ามปี")
eq(C.shift("quarterly", "2026-Q4", 1), "2027-Q1", "ไตรมาสข้ามปี")
eq(C.shift("weekly", "2026-W53" if False else "2026-W52", 1), "2026-W53", "2026 มี 53 สัปดาห์")
eq(C.shift("weekly", "2026-W53", 1), "2027-W01", "สัปดาห์ข้ามปี")
# วันครบกำหนด
eq(C.due_for("monthly", "2026-02", 31), d("2026-02-28"), "วันที่ 31 ในเดือน ก.พ. = สิ้นเดือน")
eq(C.due_for("monthly", "2026-11", 0), d("2026-11-30"), "0 = สิ้นเดือน")
eq(C.due_for("monthly", "2026-12", 5), d("2026-12-05"), "วันที่ 5")
eq(C.due_for("yearly", "2026", 31, 12), d("2026-12-31"), "รายปี")
eq(C.due_for("quarterly", "2026-Q4", 15, 1), d("2026-10-15"), "เดือนแรกของไตรมาส")
eq(C.due_for("weekly", "2026-W50", 5), d("2026-12-11"), "ศุกร์")
# งานโผล่
eq(C.due_periods("monthly", 25, None, 5, d("2026-12-11")), [("2026-11", d("2026-11-25"))], "ก่อน 5 วัน: ธ.ค. ยังไม่โผล่ · พ.ย. (ย้อน 1 รอบ) โผล่")
eq(C.due_periods("monthly", 25, None, 5, d("2026-12-20")), [("2026-11", d("2026-11-25")), ("2026-12", d("2026-12-25"))], "ถึงรอบ ธ.ค.")
eq(C.due_periods("monthly", 25, None, 5, d("2026-12-20"), since=d("2026-12-11")), [("2026-12", d("2026-12-25"))], "ไม่ย้อนก่อนวันสร้างแม่แบบ")
eq(C.due_periods("monthly", 5, None, 10, d("2026-12-28"), since=d("2026-12-28")), [("2027-01", d("2027-01-05"))], "lead ข้ามเดือน")
eq(C.due_periods("yearly", 28, 2, 30, d("2027-01-30"), since=d("2026-12-01")), [("2027", d("2027-02-28"))], "รายปี lead 30")
# ทดลองงาน / +1 เดือน
eq(C.probation_day(d("2026-08-25")), d("2026-12-21"), "วันที่ 119")
eq(C.add_month(d("2026-01-31")), d("2026-02-28"), "31 ม.ค. + 1 เดือน")
eq(C.add_month(d("2026-12-15")), d("2027-01-15"), "ข้ามปี")
eq(C.period_label("monthly", "2026-12"), "ธ.ค. 2569", "ชื่อรอบ")
print(f"work_core: {P} passed, {F} failed")
sys.exit(1 if F else 0)

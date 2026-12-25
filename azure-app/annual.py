"""
Akara HR Self-Service (/connect) — พนักงานอัปเดตข้อมูลประจำปีเอง (user 2026-12-02)
เข้าด้วยรหัสพนักงาน + เลขบัตรประชาชน 5 ตัวท้าย (ไม่ต้องมีบัญชี Microsoft) → ได้ session token 2 ชม.

แบบฟอร์ม (กติกาฝั่งหน้าเว็บ js/annual-calc.js — ตรวจซ้ำที่นี่):
  benef_co   ผู้รับผลประโยชน์สวัสดิการบริษัท กรณีเสียชีวิต (AKR-OHR-FM-028) — เก็บที่นี่ HR รับเรื่อง/ส่งกลับ
  ly01       แบบแจ้งรายการเพื่อการหักลดหย่อน ล.ย.01 + ไฟล์หลักฐาน (blob container annual-files) — เก็บที่นี่
  pvd_apply / pvd_rate / pvd_benef  → เขียนเป็นคำขอ fund_form_submission (form_type pvd, invite_id NULL) ด้วย
             ให้ HR ทำต่อในหน้า Akara Fund #/forms เหมือนคำขอจาก fund.html (รับเรื่อง · ส่งกรรมการลงนาม · ปรับทะเบียน)
             สถานะในหน้านี้อ่านจากคำขอนั้น
ใครกดปุ่ม PVD ไหนได้ = pvdGate (เหมือน js/annual-calc.js) จากทะเบียน pvd_members:
  สมัคร: ไม่เคยเป็นสมาชิก/เคยแจ้งไม่สมัคร และพ้นทดลองงาน (วันที่ 119) · ลาออกจากกองทุนแล้วสมัครใหม่ไม่ได้ (user 2026-11-13)
  เปลี่ยนอัตรา/ผู้รับผลประโยชน์: สมาชิก (active / pending)
เลขที่ใช้ยืนยันตัว (5 ตัวท้าย) หาตามลำดับ: HR ตั้งให้ (af_ids) → tax_people.tax_id → pvd_members.id_card →
  emp_contracts.id_card → fund_form_invite.id_last5 · คนที่ไม่มีเลขเลย HR เห็นในหน้า "เข้าไม่ได้" แล้วตั้งให้
ปิดรับอัตโนมัติหลังวันครบกำหนด (settings.deadline, ค่าเริ่มต้น 20 ธ.ค. 2569 — user 2026-12-02) · HR ปิด/เปิดรายฟอร์มได้

ตาราง Azure-only (สร้างเองตอนใช้ครั้งแรก ไม่เปิด REST): af_sessions, af_attempt, af_submissions, af_files, af_ids,
af_settings, af_log · สิทธิ์: page.annual (← page.fundforms), data.annual.write (← data.fundforms.write)
ฟังก์ชันที่ไม่ต้อง login ขึ้นต้น af_my_ (LINK_RPC ใน web/js/supabase-config.js) — คืน None/ error = นับเป็นครั้งที่ผิด (guard)
จึงคืนผลธุรกิจ (ปิดรับ / PVD ไม่ผ่าน) เป็น {"blocked": "..."} ไม่ใช่ error
"""
from __future__ import annotations

import base64
import json
import re
import secrets
from datetime import datetime, timedelta, timezone

from hooks import HookError as E

FUNCS = {}
PUBLIC = {"af_my_info", "af_my_login", "af_my_get", "af_my_submit", "af_my_upload", "af_my_file_del", "af_my_logout"}
BUCKET = "annual-files"


def fn(f):
    FUNCS[f.__name__] = f
    return f


_DDL = {
    "af_sessions": """token NVARCHAR(80) NOT NULL PRIMARY KEY, emp_code NVARCHAR(40) NOT NULL, created_at DATETIMEOFFSET NOT NULL,
        expires_at DATETIMEOFFSET NOT NULL""",
    "af_attempt": "id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, emp_code NVARCHAR(40) NOT NULL, at DATETIMEOFFSET NOT NULL",
    "af_submissions": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, cycle INT NOT NULL, form NVARCHAR(20) NOT NULL,
        emp_code NVARCHAR(40) NOT NULL, emp_name NVARCHAR(200) NULL, department NVARCHAR(300) NULL, payload NVARCHAR(MAX) NULL,
        status NVARCHAR(20) NOT NULL, hr_note NVARCHAR(1000) NULL, fund_sub_id BIGINT NULL, submitted_at DATETIMEOFFSET NOT NULL,
        updated_at DATETIMEOFFSET NULL, updated_by_name NVARCHAR(200) NULL""",
    "af_files": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, emp_code NVARCHAR(40) NOT NULL, cycle INT NOT NULL,
        sub_id BIGINT NULL, item NVARCHAR(40) NOT NULL, name NVARCHAR(300) NULL, path NVARCHAR(400) NOT NULL,
        ctype NVARCHAR(100) NULL, size INT NULL, uploaded_at DATETIMEOFFSET NOT NULL""",
    "af_ids": """emp_code NVARCHAR(40) NOT NULL PRIMARY KEY, last5 NVARCHAR(10) NOT NULL, by_name NVARCHAR(200) NULL,
        at DATETIMEOFFSET NULL""",
    "af_settings": "k NVARCHAR(80) NOT NULL PRIMARY KEY, v NVARCHAR(MAX) NULL",
    # แฟ้มพนักงาน (user 2026-12-03): PDF ฟอร์มที่ HR รับเรื่องแล้ว (kind form, src af:<id> / fund:<id>, state = สถานะตอนเก็บ)
    # + ไฟล์ที่ HR แนบเอง (kind hr) · cat pvd / benef / tax / aia · ไฟล์อยู่ bucket annual-files ใต้ folder/<emp>/
    "af_folder": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, emp_code NVARCHAR(40) NOT NULL, cat NVARCHAR(10) NOT NULL,
        kind NVARCHAR(10) NOT NULL, src NVARCHAR(40) NULL, state NVARCHAR(40) NULL, title NVARCHAR(300) NULL, note NVARCHAR(500) NULL,
        cycle INT NULL, name NVARCHAR(300) NULL, path NVARCHAR(400) NOT NULL, ctype NVARCHAR(100) NULL, size INT NULL,
        by_name NVARCHAR(200) NULL, at DATETIMEOFFSET NOT NULL, doc_date DATE NULL, ver INT NULL""",
    "af_log": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, at DATETIMEOFFSET NOT NULL, by_name NVARCHAR(200) NULL,
        emp_code NVARCHAR(40) NULL, action NVARCHAR(40) NOT NULL, detail NVARCHAR(2000) NULL""",
}
PERMS = [("page.annual", "page", "HR Self-Service · อัปเดตข้อมูลประจำปี", "ดูคำขอที่พนักงานส่ง (ผู้รับผลประโยชน์ · ล.ย.01 · กองทุน) (/connect/hr.html)", "page.fundforms"),
         ("data.annual.write", "data", "จัดการ HR Self-Service", "รับเรื่อง/ส่งกลับคำขอ ตั้งค่าเปิด-ปิดรับ ตั้งเลขยืนยันตัวให้พนักงาน", "data.fundforms.write")]
FORMS = ["benef_co", "ly01", "pvd_apply", "pvd_rate", "pvd_benef"]
FORM_TH = {"benef_co": "ผู้รับผลประโยชน์สวัสดิการบริษัท", "ly01": "ล.ย.01", "pvd_apply": "สมัคร PVD",
           "pvd_rate": "เปลี่ยนอัตราสะสม PVD", "pvd_benef": "ผู้รับผลประโยชน์ PVD"}
PVD_REQ = {"pvd_apply": "apply", "pvd_benef": "beneficiary", "pvd_rate": "rate"}
POLICIES = ("PF1103", "PF4103", "PF6103", "PFM103", "PF2103")
# ล.ย.01 (เหมือน LY_ITEMS ใน js/annual-calc.js — user 2026-12-02): บุตร/บิดามารดาใส่รายคน + เลขบัตร · เบี้ยประกัน กองทุน ดอกเบี้ยบ้าน
# และบริจาค ใส่ได้หลายรายการพร้อมยอด (lines) · ไม่มีค่าฝากครรภ์ · กอช. ใช้ไม่ได้ (ผู้ประกันตน ม.33)
LY_LINES = {"life", "spouse_life", "health", "parent_health", "pension", "rmf", "thaiesg", "esgx_ltf", "home_loan",
            "donate_edu", "donate", "donate_party"}
LY_AMOUNT = {"solar", "social_ent", "art"}
LY_COUNT = {"disabled"}
LY_KEYS = LY_LINES | LY_AMOUNT | LY_COUNT | {"spouse", "children", "parents"}
LY_MAX = {"life": 100000, "spouse_life": 10000, "health": 25000, "parent_health": 15000, "pension": 200000,
          "rmf": 500000, "thaiesg": 300000, "esgx_ltf": 50000, "home_loan": 100000, "solar": 200000,
          "social_ent": 100000, "art": 100000, "donate_party": 10000}
ADDR_KEYS = ("building", "room", "floor", "village", "no", "moo", "soi", "yaek", "road", "sub", "dist", "prov", "zip")
PARENT_REL = {"f": "บิดา", "m": "มารดา", "sf": "บิดาคู่สมรส", "sm": "มารดาคู่สมรส"}
TYPES = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png"}
MAX_FILE = 10 * 1024 * 1024
AIA_OLD = "ผู้รับผลประโยชน์ประกันชีวิตกลุ่ม AIA กรุณาติดต่อฝ่ายทรัพยากรบุคคล"
DEFAULTS = {"cycle": 2570, "deadline": "2026-12-20", "closed": [], "ly_off": [], "extend": {}, "pvd_effective": "2027-01-01",
            "contact": "ฝ่ายทรัพยากรบุคคล",
            "aia_note": "หากท่านต้องการเปลี่ยนแปลงผู้รับผลประโยชน์ประกันชีวิตกลุ่ม AIA กรุณาติดต่อฝ่ายทรัพยากรบุคคล"}
_ready = False


def ensure(r):
    global _ready
    if _ready:
        return
    for t, body in _DDL.items():
        try:
            r.cur.execute(f"IF OBJECT_ID('dbo.{t}') IS NULL CREATE TABLE dbo.{t} ({body})")
        except Exception as e:
            if "already" not in str(e).lower():
                raise
    for ix, sql in (("ix_af_sub_emp", "CREATE INDEX ix_af_sub_emp ON dbo.af_submissions (emp_code, cycle, form)"),
                    ("ix_af_files_emp", "CREATE INDEX ix_af_files_emp ON dbo.af_files (emp_code, cycle)"),
                    ("ix_af_folder_emp", "CREATE INDEX ix_af_folder_emp ON dbo.af_folder (emp_code, cat)")):
        r.cur.execute(f"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '{ix}') {sql}")
    r.cur.execute("IF COL_LENGTH('dbo.af_folder', 'doc_date') IS NULL ALTER TABLE dbo.af_folder ADD doc_date DATE NULL")
    r.cur.execute("IF COL_LENGTH('dbo.af_folder', 'ver') IS NULL ALTER TABLE dbo.af_folder ADD ver INT NULL")
    # PVD: เก็บเฉพาะฉบับที่กรรมการลงนามแล้ว (user 2026-12-03) — ลบ PDF ที่เก็บไว้ตอนรับเรื่อง (ก่อนกติกานี้)
    old = r.rows(None, "SELECT id, path FROM dbo.af_folder WHERE kind = N'form' AND src LIKE N'fund:%' AND state <> N'approved'")
    if old:
        import storage
        for x in old:
            storage.remove(BUCKET, x["path"])
            r.cur.execute("DELETE FROM dbo.af_folder WHERE id = ?", x["id"])
    for key, cat, label, desc, grant in PERMS:
        if r.val("SELECT COUNT(*) FROM dbo.permissions WHERE [key] = ?", key):
            # ชื่อเดิม "People Connect" → "HR Self-Service" (user 2026-12-02) — แก้ชื่อสิทธิ์ที่สร้างไปแล้วให้ตรง
            r.cur.execute("UPDATE dbo.permissions SET label = ?, description = ? WHERE [key] = ? AND label LIKE N'%People Connect%'", label, desc, key)
            continue
        r.cur.execute("INSERT INTO dbo.permissions ([key], category, label, description, sort_order) VALUES (?, ?, ?, ?, ?)",
                      key, cat, label, desc, 28 if cat == "page" else 47)
        for (role,) in r.cur.execute("SELECT role_key FROM dbo.role_permissions WHERE perm_key = ?", grant).fetchall():
            r.cur.execute("INSERT INTO dbo.role_permissions (role_key, perm_key) VALUES (?, ?)", role, key)
    _ready = True


# ---------------------------------------------------------------- helpers
def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _bkk_today():
    return (datetime.now(timezone.utc) + timedelta(hours=7)).date().isoformat()


def _s(v, n=None):
    if v is None:
        return None
    v = re.sub(r"\s+", " ", str(v)).strip()
    return (v[:n] if n else v) or None


def _j(v):
    try:
        return json.loads(v) if isinstance(v, str) else v
    except Exception:
        return None


def _num(v):
    try:
        return float(str(v if v is not None else "").replace(",", "") or 0)
    except ValueError:
        return -1


def _me(r):
    return r.val("SELECT TOP 1 COALESCE(NULLIF(name, N''), email) FROM dbo.user_roles WHERE user_id = ?", r.uid) or ""


def _need(r, *perms):
    ensure(r)
    for p in perms:
        if not r.has_perm(p):
            raise E("ไม่มีสิทธิ์")


def _log(r, code, action, detail, who):
    r.cur.execute("INSERT INTO dbo.af_log (at, by_name, emp_code, action, detail) VALUES (?, ?, ?, ?, ?)",
                  _now(), who, code, action, (detail or "")[:2000])


def settings(r):
    out = dict(DEFAULTS)
    v = _j(r.val("SELECT v FROM dbo.af_settings WHERE k = 'main'"))
    if isinstance(v, dict):
        out.update({k: v[k] for k in DEFAULTS if k in v})
    if out.get("aia_note") == AIA_OLD:          # ข้อความเดิม → ข้อความใหม่ (user 2026-12-02 "หากท่านต้องการเปลี่ยนแปลง…")
        out["aia_note"] = DEFAULTS["aia_note"]
    return out


def _open(st, form):
    if form in (st.get("closed") or []):
        return False
    return not st.get("deadline") or _bkk_today() <= st["deadline"]


def _sent_back(r, code, cycle, form):
    """ฉบับล่าสุดของฟอร์มนี้ถูก HR ส่งกลับให้แก้ → ส่งใหม่ได้แม้เลยกำหนดส่ง (user 2026-12-21: HR ส่งกลับให้แก้ที่อยู่หลัง 20 ธ.ค. แล้วพนักงานกดส่งไม่ได้)
       ฟอร์มที่ HR ปิดรายฟอร์มยังปิดอยู่ · กองทุนดูสถานะจาก fund_form_submission"""
    x = r.rows(None, """SELECT TOP 1 s.status, f.status AS fstatus FROM dbo.af_submissions s
                        LEFT JOIN dbo.fund_form_submission f ON f.id = s.fund_sub_id
                        WHERE s.emp_code = ? AND s.cycle = ? AND s.form = ? AND s.status <> 'cancelled'
                        ORDER BY s.submitted_at DESC, s.id DESC""", code, cycle, form)
    return bool(x) and (x[0].get("fstatus") or x[0]["status"]) == "rejected"


def _ext(st, code):
    """เปิดรับรายคนหลังกำหนดส่ง (user 2026-12-21: บางคนเพิ่งอยากเข้า) → วันสุดท้ายของคนนั้น หรือ None"""
    x = (st.get("extend") or {}).get(code)
    return x["until"] if x and x.get("until") and _bkk_today() <= x["until"] else None


def _can_send(r, st, code, form):
    if _open(st, form):
        return True
    if form in (st.get("closed") or []):
        return False
    return bool(_ext(st, code)) or _sent_back(r, code, st["cycle"], form)


def valid_thai_id(p):
    if not p or not re.fullmatch(r"[0-9]{13}", p):
        return False
    s = sum(int(p[i]) * (13 - i) for i in range(12))
    return (11 - s % 11) % 10 == int(p[12])


def _has(r, table, col=None):
    return bool(r.val("SELECT COL_LENGTH(?, ?)", f"dbo.{table}", col) if col else r.val("SELECT OBJECT_ID(?)", f"dbo.{table}"))


def _ids(r, code):
    """(5 ตัวท้ายที่ใช้ยืนยันตัว, แหล่ง) — ไม่คืนเลขเต็ม"""
    v = r.val("SELECT last5 FROM dbo.af_ids WHERE emp_code = ?", code)
    if v:
        return v.upper(), "hr"
    for src, t, sql in (("tax", "tax_people", "SELECT TOP 1 tax_id FROM dbo.tax_people WHERE emp_code = ? AND LEN(tax_id) = 13"),
                        ("pvd", "pvd_members", "SELECT TOP 1 id_card FROM dbo.pvd_members WHERE emp_code = ? AND LEN(id_card) = 13"),
                        ("contract", "emp_contracts", "SELECT TOP 1 id_card FROM dbo.emp_contracts WHERE emp_code = ? AND LEN(id_card) = 13 ORDER BY created_at DESC")):
        v = r.val(sql, code) if _has(r, t) else None
        if v:
            return v[-5:], src
    v = r.val("""SELECT TOP 1 id_last5 FROM dbo.fund_form_invite WHERE UPPER(LTRIM(RTRIM(emp_code))) = ? AND id_last5 IS NOT NULL
                 ORDER BY created_at DESC""", code) if _has(r, "fund_form_invite") else None
    return (v, "invite") if v else (None, None)


def _emp(r, code):
    return r.row("employees", "UPPER(LTRIM(RTRIM(emp_code))) = ? AND status = N'Active'", code)


def _emp_any(r, code):
    return r.row("employees", "UPPER(LTRIM(RTRIM(emp_code))) = ?", code)


def _pvd(r, code):
    if not _has(r, "pvd_members"):
        return None
    nr = ", no_rejoin" if _has(r, "pvd_members", "no_rejoin") else ""
    m = r.rows(None, f"SELECT status, emp_rate, policy, member_date{nr} FROM dbo.pvd_members WHERE emp_code = ?", code)
    if not m:
        return None
    x = m[0]
    return {"status": x["status"], "emp_rate": float(x["emp_rate"]) if x.get("emp_rate") is not None else None,
            "policy": x.get("policy"), "member_date": str(x["member_date"])[:10] if x.get("member_date") else None,
            "no_rejoin": bool(x.get("no_rejoin"))}


def pvd_gate(form, pvd, join, today):
    """เหมือน pvdGate ใน js/annual-calc.js — คืนข้อความถ้าส่งไม่ได้"""
    st = (pvd or {}).get("status")
    barred = bool((pvd or {}).get("no_rejoin")) or st == "left"
    if form == "pvd_apply":
        if st == "active":
            return "ท่านเป็นสมาชิกกองทุนอยู่แล้ว"
        if st == "pending":
            return "ใบสมัครของท่านอยู่ระหว่างดำเนินการ"
        if barred:
            return "ท่านเคยลาออกจากกองทุนสำรองเลี้ยงชีพระหว่างเป็นพนักงาน สมัครใหม่ไม่ได้"
        if join:
            pe = (datetime.fromisoformat(str(join)[:10]) + timedelta(days=118)).date().isoformat()
            if today < pe:
                return "ยังไม่พ้นทดลองงาน — สมัครได้เมื่อพ้นทดลองงานแล้ว"
        return None
    if form in ("pvd_benef", "pvd_rate") and st not in ("active", "pending"):
        return "ท่านยังไม่ได้เป็นสมาชิกกองทุนสำรองเลี้ยงชีพ"
    return None


def benef_check(bs):
    bs = [b for b in (bs or []) if isinstance(b, dict) and ((b.get("name") or "").strip() or (b.get("relation") or "").strip() or _num(b.get("percent")))]
    if not 1 <= len(bs) <= 3:
        return None, "ผู้รับผลประโยชน์ 1–3 คน"
    out = []
    for b in bs:
        n, rel, pc = _s(b.get("name"), 200), _s(b.get("relation"), 60), _num(b.get("percent"))
        if not n or not rel or pc <= 0:
            return None, "กรอกชื่อ ความสัมพันธ์ และส่วนแบ่งให้ครบทุกคน"
        out.append({"name": n, "relation": rel, "percent": pc})
    if round(sum(b["percent"] for b in out), 2) != 100:
        return None, "ส่วนแบ่งรวมกันต้องเท่ากับ 100%"
    return out, None


def child_allow(children, year_ce):
    """เหมือน childAllow ใน js/annual-calc.js — คืนยอดลดหย่อนบุตรต่อคน (ตามลำดับที่ส่งมา)"""
    xs = sorted([(c.get("dob"), i) for i, c in enumerate(children) if re.fullmatch(r"\d{4}-\d\d-\d\d", c.get("dob") or "")])
    out = [0] * len(children)
    for k, (dob, i) in enumerate(xs):
        by = int(dob[:4])
        age = year_ce - by
        rate = 60000 if k > 0 and by >= 2018 else 30000
        if 0 <= age <= 20 or (20 < age <= 25 and children[i].get("study")):
            out[i] = rate
    return out


def _addr(a):
    return {k: _s(v, 120) for k, v in (a or {}).items() if k in ADDR_KEYS and _s(v, 120)} if isinstance(a, dict) else {}


def _addr_bad(a):
    return not all(a.get(k) for k in ("no", "sub", "dist", "prov")) or not re.fullmatch(r"\d{5}", a.get("zip") or "")


def _profile(r, e, code, subs):
    """ค่าที่กรอกให้ล่วงหน้า (user 2026-12-02: คำนำหน้า · เลขผู้เสียภาษี · ที่อยู่ "เด้งมาเลย" แก้ได้)
    ลำดับ: ล.ย.01 ที่พนักงานส่งเองล่าสุด → ทะเบียนภาษี (tax_people) → สัญญาจ้าง → employees (เบอร์โทร/เพศ)"""
    out = {"title": None, "tax_id": None, "addr": None, "addr_text": None, "zip": None, "cur_mode": None, "cur_addr": None,
           "phone": None, "src": None}
    for s in subs:
        if s["status"] == "cancelled":
            continue
        q = _j(s.get("payload")) or {}
        if s["form"] == "ly01" and not out["src"]:
            out.update({"tax_id": q.get("tax_id"), "addr": q.get("addr") or None, "cur_mode": q.get("cur_mode"),
                        "cur_addr": q.get("cur_addr"), "phone": q.get("phone"), "src": "ly01"})
        if q.get("title") and not out["title"]:
            out["title"] = q["title"]
    if _has(r, "tax_people"):
        t = r.rows(None, "SELECT TOP 1 title, tax_id, address, zip FROM dbo.tax_people WHERE emp_code = ?", code)
        if t:
            t = t[0]
            out["title"] = out["title"] or _s(t.get("title"), 30)
            out["tax_id"] = out["tax_id"] or (t["tax_id"] if valid_thai_id(t.get("tax_id")) else None)
            if not out["addr"] and _s(t.get("address")):
                out.update({"addr_text": _s(t["address"], 400), "zip": _s(t.get("zip"), 5), "src": out["src"] or "tax"})
    if _has(r, "emp_contracts") and (not out["title"] or not out["tax_id"] or not (out["addr"] or out["addr_text"])):
        c = r.rows(None, """SELECT TOP 1 title_th, address, id_card FROM dbo.emp_contracts WHERE UPPER(LTRIM(RTRIM(emp_code))) = ?
                            AND status <> N'cancelled' ORDER BY created_at DESC""", code) if _has(r, "emp_contracts", "emp_code") else []
        if c:
            c = c[0]
            out["title"] = out["title"] or _s(c.get("title_th"), 30)
            out["tax_id"] = out["tax_id"] or (c["id_card"] if valid_thai_id(c.get("id_card")) else None)
            if not (out["addr"] or out["addr_text"]) and _s(c.get("address")):
                out.update({"addr_text": _s(c["address"], 400), "src": out["src"] or "contract"})
    if not out["phone"]:
        ph = re.sub(r"\D", "", str(e.get("phone") or ""))
        out["phone"] = ph if re.fullmatch(r"0\d{8,9}", ph) else None
    if not out["title"] and (e.get("gender") or "").lower() == "male":
        out["title"] = "นาย"
    return out


def _sig(p):
    s = p.get("signature") or ""
    if not re.fullmatch(r"data:image/png;base64,[A-Za-z0-9+/=]+", s) or len(s) > 300_000:
        return None
    return s


# ---------------------------------------------------------------- session
def _session(r, token):
    ensure(r)
    t = _s(token, 80)
    if not t:
        return None
    s = r.rows(None, "SELECT emp_code FROM dbo.af_sessions WHERE token = ? AND expires_at > SYSDATETIMEOFFSET()", t)
    if not s:
        return None
    e = _emp(r, s[0]["emp_code"])
    return e


def _name(e):
    return " ".join(x for x in ((e.get("firstname_th") or "").strip(), (e.get("lastname_th") or "").strip()) if x)


def _dept(e):
    return " / ".join(x for x in ((e.get("division") or "").strip(), (e.get("department") or "").strip()) if x)


def _mask(tid):
    d = re.sub(r"\D", "", tid or "")
    return f"x-xxxx-xxxxx-{d[10:12]}-{d[12:]}" if len(d) == 13 else ""


def _my(r, e):
    code = e["emp_code"].strip().upper()
    st = settings(r)
    subs = r.rows(None, "SELECT * FROM dbo.af_submissions WHERE emp_code = ? AND cycle = ? ORDER BY submitted_at DESC, id DESC", code, st["cycle"])
    fund = {}
    ids = [s["fund_sub_id"] for s in subs if s.get("fund_sub_id")]
    if ids:
        for x in r.rows(None, f"SELECT id, status, hr_note FROM dbo.fund_form_submission WHERE id IN ({','.join('?' * len(ids))})", *ids):
            fund[x["id"]] = x
    files = r.rows(None, "SELECT id, sub_id, item, name, size, ctype FROM dbo.af_files WHERE emp_code = ? AND cycle = ?", code, st["cycle"])
    out = []
    for s in subs:
        f = fund.get(s.get("fund_sub_id")) or {}
        status = f.get("status") or s["status"]
        if s["status"] == "cancelled":
            status = "cancelled"
        p = _j(s.get("payload")) or {}
        if s["form"] == "ly01":
            p["tax_id_masked"] = _mask(p.get("tax_id", ""))
        out.append({"id": s["id"], "form": s["form"], "status": status, "hr_note": f.get("hr_note") if f else s.get("hr_note"),
                    "submitted_at": str(s["submitted_at"]), "payload": p,
                    "files": [x for x in files if x["sub_id"] == s["id"]]})
    return {"emp_code": code, "name": _name(e), "title": None, "first": (e.get("firstname_th") or "").strip(),
            "last": (e.get("lastname_th") or "").strip(), "department": _dept(e), "position": e.get("position"),
            "join_date": str(e["join_date"])[:10] if e.get("join_date") else None, "today": _bkk_today(),
            "pvd": _pvd(r, code), "subs": out, "pending_files": [x for x in files if not x["sub_id"]],
            "profile": _profile(r, e, code, subs),
            "settings": {**{k: st[k] for k in ("cycle", "deadline", "contact", "aia_note", "ly_off", "pvd_effective")},
                         **({"deadline": _ext(st, code)} if _ext(st, code) else {})},
            "open": {f: _can_send(r, st, code, f) for f in FORMS}}


# ---------------------------------------------------------------- public (employee)
@fn
def af_my_info(r):
    """ข้อมูลหน้าเข้าระบบ (ปี · กำหนดส่ง · เปิดรับไหม) — ไม่มีข้อมูลส่วนตัว"""
    ensure(r)
    st = settings(r)
    return {"cycle": st["cycle"], "deadline": st["deadline"], "today": _bkk_today(), "open": any(_open(st, f) for f in FORMS)}


@fn
def af_my_login(r, p_emp_code=None, p_last5=None):
    ensure(r)
    code, last5 = (_s(p_emp_code, 40) or "").upper(), (_s(p_last5, 10) or "").upper()
    if not code or not re.fullmatch(r"[0-9A-Z]{5}", last5):
        return None
    if r.val("SELECT COUNT(*) FROM dbo.af_attempt WHERE emp_code = ? AND at > DATEADD(minute, -30, SYSDATETIMEOFFSET())", code) >= 8:
        return {"locked": True}
    e = _emp(r, code)
    want = _ids(r, code)[0] if e else None
    if not e or not want or want.upper() != last5:
        r.cur.execute("INSERT INTO dbo.af_attempt (emp_code, at) VALUES (?, ?)", code, _now())
        r.cn.commit()
        return None
    tok = secrets.token_hex(24)
    r.cur.execute("DELETE FROM dbo.af_sessions WHERE expires_at < SYSDATETIMEOFFSET()")
    r.cur.execute("INSERT INTO dbo.af_sessions (token, emp_code, created_at, expires_at) VALUES (?, ?, ?, DATEADD(hour, 2, SYSDATETIMEOFFSET()))",
                  tok, code, _now())
    _log(r, code, "login", "เข้าระบบ", "พนักงาน")
    return {"token": tok, "me": _my(r, e)}


@fn
def af_my_get(r, p_token=None):
    e = _session(r, p_token)
    return {"me": _my(r, e)} if e else {"expired": True}


@fn
def af_my_logout(r, p_token=None):
    ensure(r)
    r.cur.execute("DELETE FROM dbo.af_sessions WHERE token = ?", _s(p_token, 80) or "")
    return {"ok": True}


@fn
def af_my_upload(r, p_token=None, p_item=None, p_name=None, p_type=None, p_data=None):
    e = _session(r, p_token)
    if not e:
        return {"expired": True}
    code, st = e["emp_code"].strip().upper(), settings(r)
    if not _can_send(r, st, code, "ly01"):
        return {"blocked": "ปิดรับแล้ว"}
    item = _s(p_item, 40)
    if item not in LY_KEYS:
        return {"blocked": "รายการไม่ถูกต้อง"}
    ext = TYPES.get((p_type or "").lower())
    if not ext:
        return {"blocked": "แนบได้เฉพาะ PDF, JPG, PNG"}
    try:
        data = base64.b64decode(p_data or "", validate=True)
    except Exception:
        return {"blocked": "ไฟล์เสีย ลองใหม่"}
    if not data or len(data) > MAX_FILE:
        return {"blocked": "ไฟล์ใหญ่เกิน 10 MB"}
    if r.val("SELECT COUNT(*) FROM dbo.af_files WHERE emp_code = ? AND cycle = ?", code, st["cycle"]) >= 60:
        return {"blocked": "แนบไฟล์ได้ไม่เกิน 60 ไฟล์ — ลบไฟล์ที่ไม่ใช้ออกก่อน"}
    import storage
    path = f"{st['cycle']}/{code}/{secrets.token_hex(12)}.{ext}"
    storage.put(BUCKET, path, data, p_type.lower(), False)
    name = _s(p_name, 300) or f"file.{ext}"
    fid = r.val("""INSERT INTO dbo.af_files (emp_code, cycle, sub_id, item, name, path, ctype, size, uploaded_at)
                   OUTPUT INSERTED.id VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)""", code, st["cycle"], item, name, path, p_type.lower(), len(data), _now())
    return {"id": fid, "item": item, "name": name, "size": len(data), "ctype": p_type.lower()}


@fn
def af_my_file_del(r, p_token=None, p_id=None):
    e = _session(r, p_token)
    if not e:
        return {"expired": True}
    code = e["emp_code"].strip().upper()
    f = r.rows(None, "SELECT id, sub_id, path FROM dbo.af_files WHERE id = ? AND emp_code = ?", p_id, code)
    if not f or f[0]["sub_id"]:            # ไฟล์ที่ส่งไปกับคำขอแล้วไม่ลบ (HR ต้องเห็นของเดิม) — แค่ไม่เลือกในฉบับใหม่
        return {"ok": True, "kept": True}
    import storage
    storage.remove(BUCKET, f[0]["path"])
    r.cur.execute("DELETE FROM dbo.af_files WHERE id = ?", p_id)
    return {"ok": True}


@fn
def af_my_submit(r, p_token=None, p_form=None, p_payload=None):
    e = _session(r, p_token)
    if not e:
        return {"expired": True}
    code, st, today = e["emp_code"].strip().upper(), settings(r), _bkk_today()
    form, p = p_form, p_payload if isinstance(p_payload, dict) else {}
    if form not in FORMS:
        return {"blocked": "แบบฟอร์มไม่ถูกต้อง"}
    if not _can_send(r, st, code, form):
        return {"blocked": f"ปิดรับแล้ว (กำหนดส่ง {st['deadline']}) — ติดต่อ{st['contact']}"}
    if p.get("consent") is not True:
        return {"blocked": "กรุณาติ๊กยืนยันก่อนส่ง"}
    sig = _sig(p)
    if not sig:
        return {"blocked": "กรุณาลงลายมือชื่อ"}
    r.lock(f"af:{code}")
    prev = r.rows(None, """SELECT * FROM dbo.af_submissions WHERE emp_code = ? AND cycle = ? AND form = ? AND status <> N'cancelled'
                           ORDER BY id DESC""", code, st["cycle"], form)
    data, fund_payload = {"signature": sig, "consent": True}, None
    if form == "benef_co":
        bs, err = benef_check(p.get("beneficiaries"))
        if err:
            return {"blocked": err}
        data.update({"title": _s(p.get("title"), 20), "beneficiaries": bs})
    elif form in PVD_REQ:
        err = pvd_gate(form, _pvd(r, code), e.get("join_date"), today)
        if err:
            return {"blocked": err}
        req = PVD_REQ[form]
        fund_payload = {"requests": [req], "consent": True, "signature": sig, "source": "people_connect"}
        if form in ("pvd_apply", "pvd_benef"):
            bs, err = benef_check(p.get("beneficiaries"))
            if err:
                return {"blocked": err}
            fund_payload["beneficiaries"] = bs
        if form in ("pvd_apply", "pvd_rate"):
            rate = _num(p.get("rate"))
            if rate != int(rate) or not 2 <= rate <= 15:
                return {"blocked": "อัตราเงินสะสม 2–15%"}
            cur = (_pvd(r, code) or {}).get("emp_rate")
            if form == "pvd_rate" and cur is not None and round(cur * 100) == int(rate):
                return {"blocked": f"อัตราเดิมของท่านคือ {int(rate)}% อยู่แล้ว"}
            fund_payload["rate"] = int(rate)
            if form == "pvd_rate" and st.get("pvd_effective"):     # วันที่มีผล (user 2026-12-02: 1 ม.ค. 2027) — พิมพ์ในแบบ FM-020
                fund_payload["effective"] = st["pvd_effective"]
        if form == "pvd_apply":
            if p.get("policy") not in POLICIES:
                return {"blocked": "กรุณาเลือกนโยบายการลงทุน"}
            fund_payload["policy"] = p["policy"]
        data.update({k: v for k, v in fund_payload.items() if k not in ("signature", "consent")})
        for x in prev:                          # ฉบับก่อนที่กรรมการกำลังพิจารณา/อนุมัติแล้ว → ต้องให้ HR จัดการ
            fs = r.val("SELECT status FROM dbo.fund_form_submission WHERE id = ?", x.get("fund_sub_id")) if x.get("fund_sub_id") else None
            if fs in ("pending_approval", "approved", "sent"):
                return {"blocked": f"คำขอเดิมของท่านอยู่ระหว่างคณะกรรมการกองทุน/อนุมัติแล้ว — ถ้าต้องการแก้ ติดต่อ{st['contact']}"}
    else:   # ly01
        tid = re.sub(r"\D", "", str(p.get("tax_id") or ""))
        if not tid and prev:                     # แก้ฉบับเดิม — เลขเดิม (หน้าเว็บเห็นแค่แบบปิดบัง)
            tid = re.sub(r"\D", "", (_j(prev[0].get("payload")) or {}).get("tax_id") or "")
        if not valid_thai_id(tid):
            return {"blocked": "เลขประจำตัวผู้เสียภาษีไม่ถูกต้อง"}
        want = _ids(r, code)[0]
        if want and want.isdigit() and tid[-5:] != want:
            return {"blocked": "เลขประจำตัวผู้เสียภาษีไม่ตรงกับเลข 5 ตัวท้ายที่ใช้เข้าระบบ"}
        phone = re.sub(r"\D", "", str(p.get("phone") or ""))
        if not re.fullmatch(r"0\d{8,9}", phone):
            return {"blocked": "กรุณาใส่เบอร์โทรศัพท์มือถือ (10 หลัก)"}
        addr, cur_mode = _addr(p.get("addr")), p.get("cur_mode")
        if _addr_bad(addr):
            return {"blocked": "ที่อยู่ตามทะเบียนบ้านไม่ครบ (เลขที่ ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)"}
        if cur_mode not in ("same", "other"):
            return {"blocked": "กรุณาระบุที่อยู่ปัจจุบัน"}
        cur = _addr(p.get("cur_addr")) if cur_mode == "other" else {}
        if cur_mode == "other" and _addr_bad(cur):
            return {"blocked": "ที่อยู่ปัจจุบันไม่ครบ (เลขที่ ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)"}
        if p.get("marital") not in ("single", "married", "widowed"):
            return {"blocked": "กรุณาเลือกสถานภาพ"}
        married_noinc = p.get("marital") == "married" and p.get("spouse_income") == "no"
        items, lines, raw, rl = {}, {}, p.get("items") or {}, p.get("lines") if isinstance(p.get("lines"), dict) else {}
        for k, v in raw.items():
            if k not in LY_KEYS or k in ("spouse", "children"):
                continue
            if k == "parents":
                out, seen = [], set()
                for x in (v or [])[:4]:
                    x = x if isinstance(x, dict) else {}
                    rel, nm, pid = x.get("rel"), _s(x.get("name"), 200), re.sub(r"\D", "", str(x.get("id") or ""))
                    if rel not in PARENT_REL or rel in seen:
                        return {"blocked": "บิดามารดา: ระบุให้ถูกต้องและไม่ซ้ำกัน"}
                    seen.add(rel)
                    if rel in ("sf", "sm") and not married_noinc:
                        return {"blocked": "บิดามารดาของคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้"}
                    if not nm or not valid_thai_id(pid):
                        return {"blocked": f"{PARENT_REL[rel]}: กรอกชื่อและเลขบัตรประชาชน 13 หลักให้ถูกต้อง"}
                    out.append({"rel": rel, "name": nm, "id": pid})
                if out:
                    items[k] = out
                continue
            if k in LY_LINES:
                rows = []
                for x in (rl.get(k) or [])[:20]:
                    x = x if isinstance(x, dict) else {}
                    nm, amt = _s(x.get("name"), 200), _num(x.get("amount"))
                    if not nm or amt <= 0:
                        return {"blocked": f"กรอกชื่อและจำนวนเงินให้ครบทุกรายการ ({k})"}
                    rows.append({"name": nm, "ref": _s(x.get("ref"), 60), "amount": round(amt, 2)})
                tot = round(sum(x["amount"] for x in rows), 2)
                if tot <= 0:
                    continue
                if k in LY_MAX and tot > LY_MAX[k]:
                    return {"blocked": f"ยอดรวมเกินวงเงิน ({k})"}
                items[k], lines[k] = tot, rows
                continue
            n = _num(v)
            if n < 0 or (k in LY_COUNT and (n != int(n) or n > 20)) or (k in LY_MAX and n > LY_MAX[k]):
                return {"blocked": f"จำนวนไม่ถูกต้อง ({k})"}
            if n > 0:
                items[k] = int(n) if k in LY_COUNT else round(n, 2)
        kids = []
        for x in (p.get("children") or [])[:20]:
            x = x if isinstance(x, dict) else {}
            nm, dob, cid = _s(x.get("name"), 200), _s(x.get("dob"), 10) or "", re.sub(r"\D", "", str(x.get("id") or ""))
            if not nm or not re.fullmatch(r"\d{4}-\d\d-\d\d", dob) or not valid_thai_id(cid):
                return {"blocked": "บุตร: กรอกชื่อ วันเกิด และเลขบัตรประชาชน 13 หลักให้ถูกต้องทุกคน"}
            kids.append({"name": nm, "dob": dob, "id": cid, "study": bool(x.get("study"))})
        if items.get("spouse_life") and not married_noinc:
            return {"blocked": "เบี้ยประกันชีวิตคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้"}
        if items.get("life", 0) + items.get("health", 0) > 100000:
            return {"blocked": "เบี้ยประกันชีวิต + สุขภาพตนเอง รวมไม่เกิน 100,000"}
        off = st.get("ly_off") or []
        claimed = [k for k in items if k not in off] + (["spouse"] if married_noinc and "spouse" not in off else []) \
            + (["children"] if sum(child_allow(kids, st["cycle"] - 543)) > 0 and "children" not in off else [])
        fmap = p.get("files") if isinstance(p.get("files"), dict) else {}
        fids = sorted({int(x) for k in claimed for x in (fmap.get(k) or []) if str(x).isdigit()})
        own = {x["id"]: x for x in r.rows(None, f"""SELECT id, item, sub_id FROM dbo.af_files WHERE emp_code = ? AND cycle = ?
                                                      AND id IN ({','.join('?' * len(fids)) or 'NULL'})""", code, st["cycle"], *fids)} if fids else {}
        # ไม่มีไฟล์ = ค้างเอกสาร ส่งยอดได้ แนบแล้วส่งใหม่ภายหลัง (user 2026-12-14) · ต้องตรงกับ lyMissing ใน js/annual-calc.js
        missing = [k for k in claimed if not [x for x in (fmap.get(k) or []) if str(x).isdigit() and int(x) in own]]
        data.update({"tax_year": st["cycle"], "tax_id": tid, "phone": phone, "addr": addr, "cur_mode": cur_mode, "cur_addr": cur,
                     "marital": p.get("marital"), "marriage": _s(p.get("marriage"), 30), "spouse_income": _s(p.get("spouse_income"), 5),
                     "spouse_name": _s(p.get("spouse_name"), 200), "children": kids, "children_total": str(len(kids)) if kids else "",
                     "items": items, "lines": lines, "missing_files": missing,
                     "files": {k: [x for x in (fmap.get(k) or []) if str(x).isdigit() and int(x) in own] for k in claimed}})
    # ส่งใหม่ = ฉบับล่าสุดมีผล · ฉบับเดิมกลายเป็นยกเลิก (คำขอ PVD เดิมที่ยังไม่ถึงกรรมการก็ยกเลิกด้วย)
    for x in prev:
        r.cur.execute("UPDATE dbo.af_submissions SET status = N'cancelled', updated_at = ?, updated_by_name = N'พนักงาน (ส่งฉบับใหม่)' WHERE id = ?",
                      _now(), x["id"])
        if x.get("fund_sub_id"):
            fo = r.row("fund_form_submission", "id = ?", x["fund_sub_id"], lock=True)
            if fo and fo["status"] not in ("cancelled", "pending_approval", "approved", "sent"):
                r.upd("fund_form_submission", fo, {"status": "cancelled", "hr_note": "พนักงานส่งฉบับใหม่ทาง HR Self-Service"})
    fund_id = None
    if fund_payload:
        fs = r.ins("fund_form_submission", {"form_type": "pvd", "emp_code": code, "emp_name": _name(e), "department": _dept(e),
                                            "payload": fund_payload, "invite_id": None})
        fund_id = fs["id"]
    sid = r.val("""INSERT INTO dbo.af_submissions (cycle, form, emp_code, emp_name, department, payload, status, fund_sub_id, submitted_at)
                   OUTPUT INSERTED.id VALUES (?, ?, ?, ?, ?, ?, N'submitted', ?, ?)""",
                st["cycle"], form, code, _name(e), _dept(e), json.dumps(data, ensure_ascii=False), fund_id, _now())
    if form == "ly01":
        ids = [i for v in data["files"].values() for i in v]
        if ids:
            r.cur.execute(f"UPDATE dbo.af_files SET sub_id = ? WHERE emp_code = ? AND id IN ({','.join('?' * len(ids))})", sid, code, *ids)
    _log(r, code, "submit", f"ส่ง {form} #{sid}" + (f" (คำขอกองทุน #{fund_id})" if fund_id else ""), "พนักงาน")
    # กระดิ่งระบบ HR (เห็นเฉพาะผู้มี page.annual — กรองที่ js/app.js) · ไม่มีข้อมูลในรายละเอียดนอกจากรหัส/ชื่อ
    r.notify(f"HR Self-Service: {FORM_TH.get(form, form)} {'ส่งใหม่' if prev else 'รอตรวจ'}", f"{code} {_name(e)}", None,
             f"/connect/hr.html#/list/{sid}")
    return {"id": sid, "fund_id": fund_id, "me": _my(r, e)}


# ---------------------------------------------------------------- HR
@fn
def af_boot(r):
    _need(r, "page.annual")
    st = settings(r)
    emps = r.rows(None, """SELECT emp_code, firstname_th, lastname_th, division, department, position, join_date, nationality
                           FROM dbo.employees WHERE status = N'Active' ORDER BY emp_code""")
    locked = {x["emp_code"] for x in r.rows(None, """SELECT emp_code FROM dbo.af_attempt WHERE at > DATEADD(minute, -30, SYSDATETIMEOFFSET())
                                                    GROUP BY emp_code HAVING COUNT(*) >= 8""")}
    people = []
    for x in emps:
        code = x["emp_code"].strip().upper()
        people.append({"code": code, "name": _name(x), "dept": _dept(x), "join": str(x["join_date"])[:10] if x.get("join_date") else None,
                       "nat": x.get("nationality"), "login": _ids(r, code)[1], "locked": code in locked})
    return {"settings": st, "people": people, "can_write": r.has_perm("data.annual.write"), "today": _bkk_today()}


@fn
def af_list(r, p_cycle=None):
    _need(r, "page.annual")
    cyc = int(p_cycle or settings(r)["cycle"])
    subs = r.rows(None, "SELECT * FROM dbo.af_submissions WHERE cycle = ? ORDER BY submitted_at DESC, id DESC", cyc)
    ids = [s["fund_sub_id"] for s in subs if s.get("fund_sub_id")]
    fund = {}
    for i in range(0, len(ids), 500):
        ch = ids[i:i + 500]
        for x in r.rows(None, f"SELECT id, status, hr_note FROM dbo.fund_form_submission WHERE id IN ({','.join('?' * len(ch))})", *ch):
            fund[x["id"]] = x
    nf = {x["sub_id"]: x["n"] for x in r.rows(None, "SELECT sub_id, COUNT(*) n FROM dbo.af_files WHERE cycle = ? AND sub_id IS NOT NULL GROUP BY sub_id", cyc)}
    out = []
    for s in subs:
        p = _j(s.get("payload")) or {}
        p.pop("signature", None)
        if p.get("hr_sign"):
            p["hr_sign"] = {k: v for k, v in p["hr_sign"].items() if k != "sig"}
        f = fund.get(s.get("fund_sub_id")) or {}
        out.append({"id": s["id"], "form": s["form"], "emp_code": s["emp_code"], "emp_name": s["emp_name"], "department": s["department"],
                    "status": "cancelled" if s["status"] == "cancelled" else (f.get("status") or s["status"]),
                    "hr_note": f.get("hr_note") if f else s.get("hr_note"), "fund_sub_id": s.get("fund_sub_id"),
                    "submitted_at": str(s["submitted_at"]), "updated_by_name": s.get("updated_by_name"), "payload": p, "files": nf.get(s["id"], 0)})
    return out


@fn
def af_get(r, p_id):
    _need(r, "page.annual")
    s = r.rows(None, "SELECT * FROM dbo.af_submissions WHERE id = ?", p_id)
    if not s:
        raise E("ไม่พบคำขอ")
    s = s[0]
    import storage
    files = r.rows(None, "SELECT id, item, name, size, ctype, path, uploaded_at FROM dbo.af_files WHERE sub_id = ? ORDER BY item, id", p_id)
    for f in files:
        f["url"] = storage.sign_url(r.cur, BUCKET, f.pop("path"), 3600)
        f["dl"] = None
    fund = r.rows(None, "SELECT id, status, hr_note FROM dbo.fund_form_submission WHERE id = ?", s["fund_sub_id"]) if s.get("fund_sub_id") else []
    _log(r, s["emp_code"], "hr_view", f"เปิดดู {s['form']} #{p_id}", _me(r))
    return {"id": s["id"], "form": s["form"], "cycle": s["cycle"], "emp_code": s["emp_code"], "emp_name": s["emp_name"],
            "department": s["department"], "status": s["status"], "hr_note": s.get("hr_note"), "submitted_at": str(s["submitted_at"]),
            "updated_by_name": s.get("updated_by_name"), "updated_at": str(s["updated_at"]) if s.get("updated_at") else None,
            "payload": _j(s.get("payload")) or {}, "files": files, "fund": fund[0] if fund else None}


@fn
def af_set_status(r, p_id, p_status, p_note=None):
    _need(r, "page.annual", "data.annual.write")
    s = r.rows(None, "SELECT * FROM dbo.af_submissions WITH (UPDLOCK) WHERE id = ?", p_id)
    if not s:
        raise E("ไม่พบคำขอ")
    s = s[0]
    if s.get("fund_sub_id"):
        raise E("คำขอกองทุนสำรองเลี้ยงชีพ — จัดการในหน้า Akara Fund › แบบฟอร์มกองทุน")
    if s["status"] == "cancelled":
        raise E("ฉบับนี้ถูกแทนด้วยฉบับใหม่แล้ว")
    if p_status not in ("submitted", "accepted", "rejected"):
        raise E("สถานะไม่ถูกต้อง")
    note = _s(p_note, 1000)
    if p_status == "rejected" and not note:
        raise E("กรุณาระบุเหตุผลที่ส่งกลับ — พนักงานจะเห็นข้อความนี้")
    who = _me(r)
    # FM-028: HR ที่กดรับลงนามในช่อง "พยาน / ผู้รับรอง" ด้วยลายเซ็นใน letter_signers (เก็บรูป ณ วันที่รับไว้ในฉบับนั้น)
    pay = _j(s.get("payload")) or {}
    if s["form"] == "benef_co" and (p_status == "accepted" or pay.get("hr_sign")):
        if p_status == "accepted":
            g = r.signer(r.uid) or {}
            if not g.get("signature_path"):
                raise E("ยังไม่มีลายเซ็นของคุณในระบบ — ตั้งลายเซ็นที่หน้า ตั้งค่าลายเซ็น ของระบบ HR ก่อน แล้วกดรับเรื่องอีกครั้ง")
            import storage
            data = storage.get("letter-assets", g["signature_path"])[0]
            mime = "image/jpeg" if data[:3] == b"\xff\xd8\xff" else "image/png"
            pay["hr_sign"] = {"uid": r.uid, "name": g.get("name_th") or g.get("name_en") or who,
                              "title": g.get("title_th") or g.get("title_en") or "",
                              "sig": f"data:{mime};base64," + base64.b64encode(data).decode(), "at": _bkk_today()}
        else:
            pay.pop("hr_sign", None)
        r.cur.execute("UPDATE dbo.af_submissions SET payload = ? WHERE id = ?", json.dumps(pay, ensure_ascii=False), p_id)
    r.cur.execute("UPDATE dbo.af_submissions SET status = ?, hr_note = ?, updated_at = ?, updated_by_name = ? WHERE id = ?",
                  p_status, note if p_status == "rejected" else None, _now(), who, p_id)
    _log(r, s["emp_code"], "status", f"{s['form']} #{p_id} → {p_status}" + (f": {note}" if note else ""), who)
    return {"ok": True}


@fn
def af_settings_save(r, p_settings):
    _need(r, "page.annual", "data.annual.write")
    v = p_settings if isinstance(p_settings, dict) else {}
    st = settings(r)
    if "cycle" in v:
        c = int(v["cycle"])
        if not 2560 <= c <= 2600:
            raise E("ปี พ.ศ. ไม่ถูกต้อง")
        st["cycle"] = c
    if "deadline" in v:
        d = _s(v["deadline"], 10)
        if d and not re.fullmatch(r"\d{4}-\d\d-\d\d", d):
            raise E("วันที่ไม่ถูกต้อง")
        st["deadline"] = d
    if "closed" in v:
        st["closed"] = [f for f in v["closed"] or [] if f in FORMS]
    if "ly_off" in v:
        st["ly_off"] = [k for k in v["ly_off"] or [] if k in LY_KEYS]
    if "pvd_effective" in v:
        d = _s(v["pvd_effective"], 10)
        if d and not re.fullmatch(r"\d{4}-\d\d-\d\d", d):
            raise E("วันที่มีผลไม่ถูกต้อง")
        st["pvd_effective"] = d
    for k in ("contact", "aia_note"):
        if k in v:
            st[k] = _s(v[k], 500) or DEFAULTS[k]
    j = json.dumps(st, ensure_ascii=False)
    r.cur.execute("""MERGE dbo.af_settings t USING (SELECT N'main' k) s ON t.k = s.k
                     WHEN MATCHED THEN UPDATE SET v = ? WHEN NOT MATCHED THEN INSERT (k, v) VALUES (N'main', ?);""", j, j)
    _log(r, None, "settings", j[:1500], _me(r))
    return st


@fn
def af_extend_set(r, p_emp_code, p_until=None, p_note=None):
    """เปิดรับรายคนหลังกำหนดส่ง — p_until ว่าง = ยกเลิก · ทุกเรื่องที่ยังเปิดรายฟอร์มอยู่"""
    _need(r, "page.annual", "data.annual.write")
    code = (_s(p_emp_code, 40) or "").upper()
    if not code or not _emp(r, code):
        raise E("ไม่พบพนักงาน")
    until = _s(p_until, 10)
    if until and (not re.fullmatch(r"\d{4}-\d\d-\d\d", until) or until < _bkk_today()):
        raise E("วันสุดท้ายต้องเป็นวันนี้หรือหลังจากนี้")
    st = settings(r)
    ext = dict(st.get("extend") or {})
    if until:
        ext[code] = {"until": until, "note": _s(p_note, 300), "by": _me(r), "at": _now()}
    else:
        ext.pop(code, None)
    st["extend"] = ext
    j = json.dumps(st, ensure_ascii=False)
    r.cur.execute("""MERGE dbo.af_settings t USING (SELECT N'main' k) s ON t.k = s.k
                     WHEN MATCHED THEN UPDATE SET v = ? WHEN NOT MATCHED THEN INSERT (k, v) VALUES (N'main', ?);""", j, j)
    _log(r, code, "extend", f"เปิดรับรายคนถึง {until}" + (f" · {_s(p_note, 300)}" if _s(p_note, 300) else "") if until else "ยกเลิกเปิดรับรายคน", _me(r))
    return ext


@fn
def af_id_set(r, p_emp_code, p_last5=None):
    _need(r, "page.annual", "data.annual.write")
    code, v = (_s(p_emp_code, 40) or "").upper(), (_s(p_last5, 10) or "").upper()
    who = _me(r)
    r.cur.execute("DELETE FROM dbo.af_attempt WHERE emp_code = ?", code)      # ตั้ง/ล้างเลขใหม่ = ปลดล็อกไปด้วย
    if not v:
        r.cur.execute("DELETE FROM dbo.af_ids WHERE emp_code = ?", code)
        _log(r, code, "id_clear", "ลบเลขยืนยันตัวที่ HR ตั้ง", who)
        return {"ok": True}
    if not re.fullmatch(r"[0-9A-Z]{5}", v):
        raise E("ใส่ 5 ตัวท้ายของเลขบัตรประชาชน (หรือหนังสือเดินทางสำหรับชาวต่างชาติ)")
    if not _emp(r, code):
        raise E("ไม่พบพนักงานที่ยังทำงานอยู่ รหัสนี้")
    r.cur.execute("""MERGE dbo.af_ids t USING (SELECT ? emp_code) s ON t.emp_code = s.emp_code
                     WHEN MATCHED THEN UPDATE SET last5 = ?, by_name = ?, at = ?
                     WHEN NOT MATCHED THEN INSERT (emp_code, last5, by_name, at) VALUES (?, ?, ?, ?);""",
                  code, v, who, _now(), code, v, who, _now())
    _log(r, code, "id_set", "HR ตั้งเลขยืนยันตัว", who)
    return {"ok": True}


@fn
def af_unlock(r, p_emp_code):
    """ปลดล็อกคนที่ใส่รหัสผิดเกิน 8 ครั้ง (ปกติปลดเองหลัง 30 นาที) — user 2026-12-03 (HR รีเซ็ตได้อย่างไร)"""
    _need(r, "page.annual", "data.annual.write")
    code = (_s(p_emp_code, 40) or "").upper()
    r.cur.execute("DELETE FROM dbo.af_attempt WHERE emp_code = ?", code)
    _log(r, code, "unlock", "HR ปลดล็อกการเข้าระบบ", _me(r))
    return {"ok": True}


@fn
def af_log_list(r, p_limit=300):
    _need(r, "page.annual")
    return r.rows(None, f"SELECT TOP {min(int(p_limit or 300), 1000)} at, by_name, emp_code, action, detail FROM dbo.af_log ORDER BY id DESC")


# ---------------------------------------------------------------- แฟ้มพนักงาน (หน้า /docs #/folders · user 2026-12-03)
# ฟอร์มที่ HR รับเรื่องแล้ว → PDF (สร้างในเบราว์เซอร์ของ HR ด้วย js/annual-folder.js แล้วส่งมาเก็บ) แยก 4 หมวดต่อพนักงาน
FOLDER_CATS = ("pvd", "benef", "tax", "aia", "profile", "contract", "memo", "warn", "paf", "other")    # profile ลงไป = เอกสารบุคคล (user 2026-12-03 · profile/contract 2026-12-25)
# หมวดลับ: หนังสือเตือน = วินัย (สิทธิ์เดียวกับสารบรรณหมวดวินัย) · PAF มีเงินเดือน → ต้องเห็นเงินเดือน
# สัญญาจ้างมีเงินเดือน → ต้องเห็นเงินเดือน (user 2026-12-25)
FOLDER_PERM = {"warn": "doc.cat.discipline", "paf": "field.salary.read", "contract": "field.salary.read"}
AF_CAT = {"benef_co": "benef", "ly01": "tax"}
FUND_FILED = ("approved", "sent")      # PVD เข้าแฟ้มเฉพาะฉบับสมบูรณ์ที่กรรมการลงนามแล้ว (user 2026-12-03)
FUND_WAIT = ("accepted", "received", "pending_approval")   # รับเรื่องแล้วแต่ยังไม่สมบูรณ์ → แสดงว่ารอกรรมการ ไม่ทำ PDF
FOLDER_TYPES = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png"}
# รุ่นของการวาด PDF — เพิ่มเลขเมื่อหน้าตาฟอร์มเปลี่ยน แล้ว PDF รุ่นเก่าจะขึ้น "ค้าง" ให้กดทำใหม่ (ทับฉบับเดิม ไม่เพิ่มไฟล์)
# 2 = ตัดลายเซ็นให้เหลือแค่หมึก · 3 = ลายเซ็นขนาดพอดี (ไม่ใหญ่เกิน) · 4 = ลายเซ็นเซ็นใหญ่/เล็ก/สั้น/ยาว หนักเท่ากัน (user 2026-12-04)
RENDER_V = 4


def _fview(r):
    if not (r.has_perm("page.annual") or r.has_perm("page.fundforms") or r.has_perm("data.fundforms.approve")):
        raise E("ไม่มีสิทธิ์ดูแฟ้มพนักงาน")


def _fwrite(r):
    if not (r.has_perm("data.annual.write") or r.has_perm("data.fundforms.write")):
        raise E("ไม่มีสิทธิ์แนบไฟล์ในแฟ้มพนักงาน")


def _cats(r):
    return [c for c in FOLDER_CATS if c not in FOLDER_PERM or r.has_perm(FOLDER_PERM[c])]


def _cat_ok(r, cat):
    if cat not in _cats(r):
        raise E("ไม่มีสิทธิ์หมวดนี้")


def _sources(r, code=None):
    """ฟอร์มที่รับเรื่องแล้ว (ควรมี PDF ในแฟ้ม): [{src, state, emp_code, cat, title, at, cycle}]"""
    w, a = ("AND emp_code = ?", [code]) if code else ("", [])
    out = []
    for x in r.rows(None, f"""SELECT id, form, emp_code, cycle, status, submitted_at, payload FROM dbo.af_submissions
                              WHERE status = N'accepted' AND form IN (N'benef_co', N'ly01') {w}""", *a):
        st = "accepted" + ("+sign" if x["form"] == "benef_co" and (_j(x.get("payload")) or {}).get("hr_sign") else "")
        out.append({"src": f"af:{x['id']}", "state": st, "emp_code": x["emp_code"].strip().upper(), "cat": AF_CAT[x["form"]],
                    "title": ("ผู้รับผลประโยชน์สวัสดิการบริษัท (AKR-OHR-FM-028)" if x["form"] == "benef_co" else f"ล.ย.01 ปีภาษี {x['cycle']}"),
                    "at": str(x["submitted_at"]), "cycle": x["cycle"]})
    for x in r.rows(None, f"""SELECT id, emp_code, status, submitted_at, payload FROM dbo.fund_form_submission
                              WHERE form_type = N'pvd' AND status IN (N'approved', N'sent') {w}""", *a):
        reqs = (_j(x.get("payload")) or {}).get("requests") or []
        names = {"apply": "สมัครสมาชิก", "rate": "เปลี่ยนอัตราสะสม", "beneficiary": "ผู้รับผลประโยชน์", "policy": "นโยบายการลงทุน"}
        out.append({"src": f"fund:{x['id']}", "state": "approved",
                    "emp_code": x["emp_code"].strip().upper(), "cat": "pvd",
                    "title": "กองทุนสำรองเลี้ยงชีพ (FM-020) · " + (" + ".join(names.get(q, q) for q in reqs) or "คำขอ"),
                    "at": str(x["submitted_at"]), "cycle": None})
    # สัญญาจ้างที่พนักงานลงนามออนไลน์ครบแล้ว + มีรหัสพนักงาน (econtract.py · user 2026-12-25)
    import econtract
    for x in econtract.signed_rows(r, code):
        sd = str(x.get("start_date") or "")[:10]
        out.append({"src": f"ec:{x['id']}", "state": "emp_signed", "emp_code": x["emp_code"].strip().upper(), "cat": "contract",
                    "title": f"สัญญาจ้างงาน · {x.get('position_th') or ''}" + (f" (เริ่ม {_thd(sd)})" if sd else ""),
                    "at": str(x["signed_at"]), "cycle": None})
    return out


def _thd(iso):
    m = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]
    y, mo, d = (int(v) for v in iso.split("-"))
    return f"{d} {m[mo - 1]} {y + 543}"


def _waiting(r, code):
    """คำขอ PVD ที่รับเรื่องแล้วแต่กรรมการยังไม่ลงนาม — แสดงเป็นแถบ ไม่มีไฟล์"""
    st = {"accepted": "รับเรื่องแล้ว · รอส่งกรรมการ", "received": "รับเอกสาร (กระดาษ) แล้ว · รอกรรมการลงนาม", "pending_approval": "รอกรรมการลงนาม"}
    out = []
    for x in r.rows(None, """SELECT id, status, submitted_at, payload FROM dbo.fund_form_submission
                             WHERE form_type = N'pvd' AND status IN (N'accepted', N'received', N'pending_approval') AND emp_code = ?
                             ORDER BY submitted_at DESC""", code):
        reqs = (_j(x.get("payload")) or {}).get("requests") or []
        names = {"apply": "สมัครสมาชิก", "rate": "เปลี่ยนอัตราสะสม", "beneficiary": "ผู้รับผลประโยชน์", "policy": "นโยบายการลงทุน"}
        out.append({"cat": "pvd", "id": x["id"], "title": " + ".join(names.get(q, q) for q in reqs) or "คำขอกองทุน",
                    "status": st.get(x["status"], x["status"]), "at": str(x["submitted_at"])})
    return out


def _missing(r, code=None):
    """ฟอร์มที่รับเรื่องแล้วแต่ยังไม่มี PDF ในแฟ้ม หรือ PDF ที่เก็บไว้เป็นสถานะเก่า (เช่น เก็บตอนรับเรื่อง แล้วกรรมการอนุมัติภายหลัง)"""
    w, a = ("AND emp_code = ?", [code]) if code else ("", [])
    have = {(x["src"], x["state"]) for x in r.rows(None, f"SELECT src, state FROM dbo.af_folder WHERE kind = N'form' AND ISNULL(ver, 1) >= ? {w}", RENDER_V, *a)}
    ok = set(_cats(r))
    return [x for x in _sources(r, code) if (x["src"], x["state"]) not in have and x["cat"] in ok]


@fn
def af_folders(r):
    """รายชื่อแฟ้ม: พนักงานที่ยังทำงาน + คนที่มีไฟล์ในแฟ้ม · จำนวนไฟล์ต่อหมวด + จำนวน PDF ที่ยังไม่ได้เก็บ"""
    _fview(r)
    ensure(r)
    cnt = {}
    ok = set(_cats(r))
    for x in r.rows(None, "SELECT emp_code, cat, COUNT(*) n, MAX(at) last FROM dbo.af_folder GROUP BY emp_code, cat"):
        if x["cat"] not in ok:
            continue
        c = cnt.setdefault(x["emp_code"].strip().upper(), {"n": {}, "last": None})
        c["n"][x["cat"]] = x["n"]
        c["last"] = max(filter(None, [c["last"], str(x["last"])]))
    for x in r.rows(None, """SELECT f.emp_code, COUNT(*) n FROM dbo.af_files f JOIN dbo.af_submissions s ON s.id = f.sub_id
                             WHERE (s.status = N'accepted' OR EXISTS (SELECT 1 FROM dbo.af_folder x WHERE x.kind = N'form' AND x.src = CONCAT(N'af:', s.id))) AND s.form = N'ly01' GROUP BY f.emp_code"""):
        c = cnt.setdefault(x["emp_code"].strip().upper(), {"n": {}, "last": None})
        c["n"]["tax"] = c["n"].get("tax", 0) + x["n"]
    miss = {}
    for x in _missing(r):
        miss[x["emp_code"]] = miss.get(x["emp_code"], 0) + 1
    emps = r.rows(None, """SELECT emp_code, firstname_th, lastname_th, department, position, status FROM dbo.employees
                           WHERE status = N'Active' OR emp_code IN (SELECT DISTINCT emp_code FROM dbo.af_folder) ORDER BY emp_code""")
    out = []
    for e in emps:
        code = e["emp_code"].strip().upper()
        c = cnt.get(code) or {"n": {}, "last": None}
        out.append({"code": code, "name": _name(e), "dept": e.get("department") or "", "position": e.get("position") or "",
                    "active": e.get("status") == "Active", "n": c["n"], "last": c["last"], "missing": miss.get(code, 0)})
    return {"people": out, "can_write": r.has_perm("data.annual.write") or r.has_perm("data.fundforms.write"),
            "missing_total": sum(miss.values()), "cats": sorted(ok, key=FOLDER_CATS.index)}


@fn
def af_folder_missing(r):
    """src ทุกรายการที่รับเรื่องแล้วแต่ยังไม่มี PDF ฉบับล่าสุดในแฟ้ม (ปุ่ม "เก็บ PDF ที่ค้าง")"""
    _fview(r)
    ensure(r)
    return [x["src"] for x in _missing(r)]


@fn
def af_folder_get(r, p_emp_code):
    _fview(r)
    ensure(r)
    import storage
    code = _s(p_emp_code, 40).upper()
    e = _emp_any(r, code) or {}
    items, ok = [], set(_cats(r))
    for x in r.rows(None, "SELECT * FROM dbo.af_folder WHERE emp_code = ? ORDER BY at DESC, id DESC", code):
        if x["cat"] not in ok:
            continue
        items.append({"doc_date": str(x["doc_date"])[:10] if x.get("doc_date") else None,"id": x["id"], "cat": x["cat"], "kind": x["kind"], "src": x.get("src"), "state": x.get("state"),
                      "title": x.get("title") or x.get("name"), "note": x.get("note"), "cycle": x.get("cycle"), "name": x.get("name"),
                      "ctype": x.get("ctype"), "size": x.get("size"), "by": x.get("by_name"), "at": str(x["at"]),
                      "url": storage.sign_url(r.cur, BUCKET, x["path"], 3600)})
    for x in r.rows(None, """SELECT f.id, f.item, f.name, f.ctype, f.size, f.path, f.uploaded_at, s.id sid, s.cycle
                             FROM dbo.af_files f JOIN dbo.af_submissions s ON s.id = f.sub_id
                             WHERE f.emp_code = ? AND (s.status = N'accepted' OR EXISTS (SELECT 1 FROM dbo.af_folder x WHERE x.kind = N'form' AND x.src = CONCAT(N'af:', s.id))) AND s.form = N'ly01' ORDER BY s.id DESC, f.item, f.id""", code):
        items.append({"id": f"emp{x['id']}", "cat": "tax", "kind": "emp", "src": f"af:{x['sid']}", "item": x["item"],
                      "title": x["name"], "cycle": x["cycle"], "name": x["name"], "ctype": x["ctype"], "size": x["size"],
                      "by": "พนักงานแนบ", "at": str(x["uploaded_at"]), "url": storage.sign_url(r.cur, BUCKET, x["path"], 3600)})
    _log(r, code, "folder_view", "เปิดแฟ้มพนักงาน", _me(r))
    return {"emp": {"code": code, "name": _name(e) if e else code, "dept": _dept(e) if e else "", "position": e.get("position") if e else "",
                    "join": str(e["join_date"])[:10] if e.get("join_date") else None},
            "items": items, "missing": _missing(r, code), "waiting": _waiting(r, code), "cycle": settings(r)["cycle"], "cats": sorted(ok, key=FOLDER_CATS.index),
            "can_write": r.has_perm("data.annual.write") or r.has_perm("data.fundforms.write")}


def _sig_data(path):
    if not path:
        return ""
    try:
        import storage
        d = storage.get("letter-assets", path)[0]
        return ("data:image/jpeg;base64," if d[:3] == b"\xff\xd8\xff" else "data:image/png;base64,") + base64.b64encode(d).decode()
    except Exception:
        return ""


@fn
def af_folder_src(r, p_src):
    """ข้อมูลสำหรับวาดฟอร์มเป็น PDF (ลายเซ็นกรรมการ/พยานส่งเป็น data URL — คนเปิดแฟ้มอาจไม่มีสิทธิ์อ่าน letter-assets)"""
    kind, _, sid = _s(p_src, 40).partition(":")
    if not (kind == "ec" and r.has_perm("data.empcontract.write")):    # คนทำสัญญาเก็บสัญญาที่ตัวเองดูแลเข้าแฟ้มได้
        _fview(r)
    if kind == "af":
        s = r.rows(None, "SELECT * FROM dbo.af_submissions WHERE id = ?", int(sid))
        if not s or s[0]["form"] not in AF_CAT:
            raise E("ไม่พบคำขอ")
        s = s[0]
        files = r.rows(None, "SELECT id, item, name, ctype, size FROM dbo.af_files WHERE sub_id = ? ORDER BY item, id", s["id"])
        return {"kind": "af", "form": s["form"], "sub": {"id": s["id"], "emp_code": s["emp_code"], "emp_name": s["emp_name"],
                "department": s["department"], "submitted_at": str(s["submitted_at"]), "payload": _j(s.get("payload")) or {}}, "files": files}
    if kind == "fund":
        s = r.row("fund_form_submission", "id = ?", int(sid))
        if not s or s.get("form_type") != "pvd":
            raise E("ไม่พบคำขอกองทุน")
        c, w = _j(s.get("committee")) or {}, _j(s.get("witness")) or {}
        sub = {k: (str(v) if k.endswith("_at") and v is not None else v) for k, v in s.items()
               if k in ("id", "form_type", "emp_code", "emp_name", "department", "status", "submitted_at", "approved_at", "witnessed_at")}
        sub.update({"payload": _j(s.get("payload")) or {}, "committee": c or None, "witness": w or None})
        return {"kind": "fund", "sub": sub, "committee_sig": _sig_data(c.get("signature_path")), "witness_sig": _sig_data(w.get("signature_path"))}
    if kind == "ec":
        if not r.has_perm("data.empcontract.write"):
            _cat_ok(r, "contract")
        import econtract
        c = r.row("emp_contracts", "id = ?", int(sid))
        e = econtract.emp_row(r, int(sid))
        if not c or not e or not e.get("signed_at"):
            raise E("พนักงานยังไม่ได้ลงนามสัญญานี้")
        return {"kind": "ec", "doc": econtract.doc_data(r, c, e, full_id=True)}
    raise E("แหล่งข้อมูลไม่ถูกต้อง")


def _put_file(r, code, cat, kind, data, ctype, name, title, note=None, src=None, state=None, cycle=None):
    import storage
    ext = FOLDER_TYPES[ctype]
    path = f"folder/{code}/{secrets.token_hex(12)}.{ext}"
    storage.put(BUCKET, path, data, ctype, False)
    return r.val("""INSERT INTO dbo.af_folder (emp_code, cat, kind, src, state, title, note, cycle, name, path, ctype, size, by_name, at)
                    OUTPUT INSERTED.id VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                 code, cat, kind, src, state, title, note, cycle, name, path, ctype, len(data), _me(r), _now())


def _b64(p_data, limit):
    try:
        data = base64.b64decode(p_data or "", validate=True)
    except Exception:
        raise E("ไฟล์เสีย ลองใหม่")
    if not data:
        raise E("ไฟล์ว่าง")
    if len(data) > limit:
        raise E(f"ไฟล์ใหญ่เกิน {limit // 1048576} MB")
    return data


@fn
def af_folder_put_form(r, p_src, p_data):
    """เก็บ PDF ของฟอร์มที่รับเรื่องแล้ว — ทุกฉบับ/ทุกสถานะเก็บไว้ (ฉบับก่อนหน้าไม่ลบ)
    กรรมการกองทุนที่กดอนุมัติก็เก็บได้ (เก็บได้เฉพาะฟอร์มที่รับเรื่องแล้ว และเนื้อหาวาดจากข้อมูลในระบบ)"""
    src = _s(p_src, 40)
    ec_maker = bool(src and src.startswith("ec:") and r.has_perm("data.empcontract.write"))
    if not (r.has_perm("data.fundforms.approve") or ec_maker):
        _fwrite(r)
    ensure(r)
    cur = next((x for x in _sources(r) if x["src"] == src), None) if src else None
    if not cur:
        raise E("ฟอร์มนี้ยังไม่ได้รับเรื่อง — เก็บเข้าแฟ้มไม่ได้")
    if not ec_maker:
        _cat_ok(r, cur["cat"])
    data = _b64(p_data, 25 * 1048576)
    if data[:4] != b"%PDF":
        raise E("ไม่ใช่ไฟล์ PDF")
    # เก็บทุกฉบับ (user 2026-12-03) — สถานะเดียวกันซ้ำ = แทนฉบับเดิมของสถานะนั้น · สถานะใหม่ (เช่น กรรมการอนุมัติ) = เพิ่มฉบับใหม่
    import storage
    for old in r.rows(None, "SELECT id, path FROM dbo.af_folder WHERE kind = N'form' AND src = ? AND state = ?", src, cur["state"]):
        storage.remove(BUCKET, old["path"])
        r.cur.execute("DELETE FROM dbo.af_folder WHERE id = ?", old["id"])
    fid = _put_file(r, cur["emp_code"], cur["cat"], "form", data, "application/pdf", f"{cur['title']}.pdf", cur["title"],
                    src=src, state=cur["state"], cycle=cur.get("cycle"))
    r.cur.execute("UPDATE dbo.af_folder SET ver = ? WHERE id = ?", RENDER_V, fid)
    _log(r, cur["emp_code"], "folder_form", f"เก็บ PDF {src} ({cur['state']}) เข้าแฟ้ม", _me(r))
    return {"id": fid}


@fn
def af_folder_upload(r, p_emp_code, p_cat, p_name, p_type, p_data, p_title=None, p_note=None, p_cycle=None, p_doc_date=None):
    """HR แนบไฟล์เข้าแฟ้มเอง (เช่น ใบ AIA ที่สแกน / พนักงานใช้เอกสารเดิม)"""
    _fwrite(r)
    ensure(r)
    code = _s(p_emp_code, 40).upper()
    if not _emp_any(r, code):
        raise E("ไม่พบพนักงาน")
    if p_cat not in FOLDER_CATS:
        raise E("หมวดไม่ถูกต้อง")
    _cat_ok(r, p_cat)
    dd = _s(p_doc_date, 10) or None
    if dd and not re.fullmatch(r"\d{4}-\d\d-\d\d", dd):
        raise E("วันที่เอกสารไม่ถูกต้อง")
    ctype = (p_type or "").lower()
    if ctype not in FOLDER_TYPES:
        raise E("แนบได้เฉพาะ PDF, JPG, PNG")
    data = _b64(p_data, 20 * 1048576)
    name = _s(p_name, 300) or f"file.{FOLDER_TYPES[ctype]}"
    cyc = int(p_cycle) if str(p_cycle or "").isdigit() and 2560 <= int(p_cycle) <= 2600 else None
    fid = _put_file(r, code, p_cat, "hr", data, ctype, name, _s(p_title, 300) or name, _s(p_note, 500) or None, cycle=cyc)
    if dd:
        r.cur.execute("UPDATE dbo.af_folder SET doc_date = ? WHERE id = ?", dd, fid)
    _log(r, code, "folder_upload", f"แนบ {p_cat}: {name}", _me(r))
    return {"id": fid}


@fn
def af_folder_del(r, p_id):
    """ลบได้เฉพาะไฟล์ที่ HR แนบเอง (PDF ฟอร์มที่รับเรื่องแล้วเป็นหลักฐาน ลบไม่ได้)"""
    _fwrite(r)
    x = r.rows(None, "SELECT * FROM dbo.af_folder WHERE id = ?", p_id)
    if not x:
        raise E("ไม่พบไฟล์")
    x = x[0]
    if x["kind"] != "hr":
        raise E("PDF ฟอร์มที่รับเรื่องแล้วลบไม่ได้")
    _cat_ok(r, x["cat"])
    import storage
    storage.remove(BUCKET, x["path"])
    r.cur.execute("DELETE FROM dbo.af_folder WHERE id = ?", p_id)
    _log(r, x["emp_code"], "folder_del", f"ลบไฟล์ {x['cat']}: {x.get('name')}", _me(r))
    return {"ok": True}

"""
Akara Work — ติดตามงานทีม Com&Ben (/work) · user 2026-12-11
  "ติดตามงาน + ป้องกันงานเราหลุด": งานประจำ (สร้างเองจากแม่แบบทุกรอบ) · งานแทรก · โปรเจกต์ · งานที่ระบบสร้างให้จากข้อมูลจริง
  กติกาวันที่/รอบอยู่ใน work_core.py (เทส test/work_test.py)

ตาราง Azure-only สร้างเองตอนใช้ครั้งแรก ไม่เปิดให้ REST (แก้ผ่านฟังก์ชัน work_* เท่านั้น · ทุกการแก้มีประวัติใน wk_log)
  wk_tasks      งาน 1 แถว — kind: adhoc / routine (template_id + period) / auto (auto_key) · project_id ถ้าอยู่ในโปรเจกต์
  wk_projects   โปรเจกต์
  wk_templates  แม่แบบงานประจำ (รายสัปดาห์/เดือน/ไตรมาส/ปี · วันครบกำหนด · โผล่ก่อนกี่วัน · เช็กลิสต์)
  wk_settings   ผู้รับผิดชอบเริ่มต้นของงานที่ระบบสร้าง (k=auto_owner)
  wk_log        ประวัติ + ความเห็น (action = comment)
สิทธิ์: page.work = ใช้ระบบ (เห็น/สร้าง/แก้งานของทีม)
ความลับ (user 2026-12-11: Gantida ห้ามเห็นเอกสารพวกนี้ คนอื่นตามสิทธิ์ที่ติ๊ก): งานหมวด salary ต้องมี field.salary.read ·
  discipline → doc.cat.discipline · health → doc.cat.health — กรองฝั่งเซิร์ฟเวอร์ทุกฟังก์ชัน ข้อความกระดิ่งของงานลับไม่บอกชื่องาน
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta, timezone

import work_core as C
from hooks import HookError as E

FUNCS = {}


def fn(f):
    FUNCS[f.__name__] = f
    return f


_DDL = {
    "wk_tasks": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, title NVARCHAR(300) NOT NULL, kind NVARCHAR(12) NOT NULL,
        project_id BIGINT NULL, assignee NVARCHAR(64) NULL, status NVARCHAR(12) NOT NULL, priority TINYINT NOT NULL,
        due DATE NULL, follow_up DATE NULL, waiting_on NVARCHAR(200) NULL, category NVARCHAR(12) NOT NULL,
        note NVARCHAR(MAX) NULL, checklist NVARCHAR(MAX) NULL, template_id BIGINT NULL, period NVARCHAR(10) NULL,
        auto_key NVARCHAR(200) NULL, link NVARCHAR(400) NULL, created_by NVARCHAR(64) NULL, created_at DATETIMEOFFSET NOT NULL,
        updated_at DATETIMEOFFSET NOT NULL, done_at DATETIMEOFFSET NULL, done_by NVARCHAR(64) NULL, ver INT NOT NULL""",
    "wk_projects": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, title NVARCHAR(300) NOT NULL, owner NVARCHAR(64) NULL,
        due DATE NULL, status NVARCHAR(12) NOT NULL, category NVARCHAR(12) NOT NULL, note NVARCHAR(MAX) NULL,
        created_by NVARCHAR(64) NULL, created_at DATETIMEOFFSET NOT NULL""",
    "wk_templates": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, title NVARCHAR(300) NOT NULL, assignee NVARCHAR(64) NULL,
        freq NVARCHAR(12) NOT NULL, day INT NULL, month INT NULL, lead INT NOT NULL, priority TINYINT NOT NULL,
        category NVARCHAR(12) NOT NULL, checklist NVARCHAR(MAX) NULL, note NVARCHAR(MAX) NULL, link NVARCHAR(400) NULL,
        active BIT NOT NULL, since DATE NOT NULL, created_by NVARCHAR(64) NULL, created_at DATETIMEOFFSET NOT NULL""",
    "wk_settings": "k NVARCHAR(60) NOT NULL PRIMARY KEY, v NVARCHAR(MAX) NULL",
    "wk_log": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, task_id BIGINT NULL, project_id BIGINT NULL, at DATETIMEOFFSET NOT NULL,
        by_uid NVARCHAR(64) NULL, by_name NVARCHAR(200) NULL, action NVARCHAR(20) NOT NULL, detail NVARCHAR(2000) NULL""",
}
PERMS = [("page.work", "page", "Akara Work · ติดตามงานทีม", "ใช้ระบบติดตามงาน (/work): เห็น สร้าง และแก้งานของทีม — งานหมวดเงินเดือน/วินัย/สุขภาพเห็นตามสิทธิ์หมวดนั้น")]
SEED_ROLES = ("hr", "officer")          # ทีม Com&Ben ตอนเริ่ม (Chalita = hr, Gantida = officer; admin เห็นทุกอย่างอยู่แล้ว) — user 2026-12-11
CATS = {"general": None, "salary": "field.salary.read", "discipline": "doc.cat.discipline", "health": "doc.cat.health"}
STATUS = ("todo", "doing", "waiting", "done", "cancelled")
OPEN = ("todo", "doing", "waiting")
ST_TH = {"todo": "ยังไม่เริ่ม", "doing": "กำลังทำ", "waiting": "รอคนอื่น", "done": "เสร็จ", "cancelled": "ยกเลิก"}
AUTO_SRC = {   # งานที่ระบบสร้างให้ (key prefix → คำอธิบาย) — ผู้รับผิดชอบเริ่มต้นตั้งได้ในหน้า ตั้งค่า
    "probation": "ทดลองงานครบ 119 วัน",
    "contract": "สัญญาจ้างเหมาใกล้หมด",
    "pvd": "คนพ้นทดลองงานยังไม่อยู่ในทะเบียน PVD",
    "tax50": "คนออกต้องได้ 50 ทวิ ภายใน 1 เดือน",
    "taxret": "50 ทวิ ถูกผู้ลงนามส่งคืน",
    "af": "HR Self-Service รอรับเรื่อง",
    "fund": "แบบฟอร์มกองทุนรอรับเรื่อง",
    "dil": "เบี้ยขยันเดือนก่อนยังไม่บันทึก",
    "payroll": "Payroll Register เดือนนี้ยังไม่บันทึก",
}
_ready = False


def ensure(r):
    global _ready
    if _ready:
        return
    for t, body in _DDL.items():
        try:
            r.cur.execute(f"IF OBJECT_ID('dbo.{t}') IS NULL CREATE TABLE dbo.{t} ({body})")
        except Exception as e:                       # อีก worker สร้างพร้อมกัน
            if "already" not in str(e).lower():
                raise
    for ix, sql in (("ix_wk_tasks_status", "CREATE INDEX ix_wk_tasks_status ON dbo.wk_tasks (status, assignee)"),
                    ("ux_wk_tasks_auto", "CREATE UNIQUE INDEX ux_wk_tasks_auto ON dbo.wk_tasks (auto_key) WHERE auto_key IS NOT NULL"),
                    ("ux_wk_tasks_tpl", "CREATE UNIQUE INDEX ux_wk_tasks_tpl ON dbo.wk_tasks (template_id, period) WHERE template_id IS NOT NULL"),
                    ("ix_wk_log_task", "CREATE INDEX ix_wk_log_task ON dbo.wk_log (task_id)")):
        r.cur.execute(f"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '{ix}') {sql}")
    for key, cat, label, desc in PERMS:
        if r.val("SELECT COUNT(*) FROM dbo.permissions WHERE [key] = ?", key):
            continue
        r.cur.execute("INSERT INTO dbo.permissions ([key], category, label, description, sort_order) VALUES (?, ?, ?, ?, ?)",
                      key, cat, label, desc, 29)
        for role in SEED_ROLES:
            if r.val("SELECT COUNT(*) FROM dbo.role_permissions WHERE role_key = ?", role):
                r.cur.execute("INSERT INTO dbo.role_permissions (role_key, perm_key) VALUES (?, ?)", role, key)
    _ready = True


# ---------------------------------------------------------------- เครื่องมือ
def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _today():
    return (datetime.now(timezone.utc) + timedelta(hours=7)).date()      # วันที่กรุงเทพ


def _me(r):
    return r.val("SELECT TOP 1 COALESCE(NULLIF(name, N''), email) FROM dbo.user_roles WHERE user_id = ?", r.uid) or ""


def _need(r):
    ensure(r)
    if not r.has_perm("page.work"):
        raise E("ไม่มีสิทธิ์ใช้ Akara Work")


def _s(v, n=None):
    if v is None:
        return None
    v = re.sub(r"[ \t]+", " ", str(v)).strip()
    return (v[:n] if n else v) or None


def _txt(v, n):
    """ข้อความหลายบรรทัด (หมายเหตุ) — เก็บบรรทัดไว้"""
    if v is None:
        return None
    v = "\n".join(x.rstrip() for x in str(v).replace("\r", "").split("\n")).strip()
    return v[:n] or None


def _d(v):
    v = _s(v)
    if not v:
        return None
    try:
        return date.fromisoformat(v[:10]).isoformat()
    except ValueError:
        raise E(f"วันที่ไม่ถูกต้อง: {v}")


def _j(v, default=None):
    if not v:
        return default
    try:
        return json.loads(v)
    except (TypeError, ValueError):
        return default


def _checklist(v):
    out = []
    for x in (v or [])[:60]:
        t = _s((x or {}).get("t"), 300)
        if t:
            out.append({"t": t, "done": bool(x.get("done"))})
    return json.dumps(out, ensure_ascii=False) if out else None


def _cats(r):
    return [c for c, p in CATS.items() if p is None or r.has_perm(p)]


def _cat(r, v):
    c = v if v in CATS else "general"
    if CATS[c] and not r.has_perm(CATS[c]):
        raise E("ไม่มีสิทธิ์งานหมวดนี้")
    return c


def _team(r):
    """คนที่ใช้ Akara Work ได้ (admin + role ที่มี page.work)"""
    return r.rows(None, """SELECT ur.user_id AS uid, COALESCE(NULLIF(ur.name, N''), ur.email) AS name, ur.email, ur.[role]
        FROM dbo.user_roles ur WHERE ur.[role] = N'admin'
          OR EXISTS (SELECT 1 FROM dbo.role_permissions rp WHERE rp.role_key = ur.[role] AND rp.perm_key = N'page.work')
        ORDER BY name""")


def _uname(r, uid):
    return r.val("SELECT TOP 1 COALESCE(NULLIF(name, N''), email) FROM dbo.user_roles WHERE user_id = ?", uid) if uid else None


def _member(r, uid):
    if not uid:
        return None
    if not any(t["uid"] == uid for t in _team(r)):
        raise E("ผู้รับผิดชอบต้องเป็นคนที่ใช้ Akara Work ได้")
    return uid


def _log(r, action, detail, task_id=None, project_id=None, by_uid=None, by_name=None):
    r.cur.execute("INSERT INTO dbo.wk_log (task_id, project_id, at, by_uid, by_name, action, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
                  task_id, project_id, _now(), by_uid if by_uid is not None else r.uid,
                  by_name if by_name is not None else _me(r), action, (detail or "")[:2000])


def _get_set(r, k, default=None):
    return _j(r.val("SELECT v FROM dbo.wk_settings WHERE k = ?", k), default)


def _put_set(r, k, v):
    s = json.dumps(v, ensure_ascii=False)
    if r.val("SELECT COUNT(*) FROM dbo.wk_settings WHERE k = ?", k):
        r.cur.execute("UPDATE dbo.wk_settings SET v = ? WHERE k = ?", s, k)
    else:
        r.cur.execute("INSERT INTO dbo.wk_settings (k, v) VALUES (?, ?)", k, s)


def _bell(r, t, text, uid_to):
    """กระดิ่ง (ตาราง notifications ใช้ร่วมทั้งระบบ — หน้า HR โชว์ลิงก์ /work/ เฉพาะคนที่มี page.work)
       งานลับไม่ใส่ชื่องาน เพราะทุกคนในทีมเห็นกระดิ่งเดียวกัน"""
    secret = t.get("category", "general") != "general"
    title = f"Akara Work: {text}" + ("" if secret else f" — {t['title'][:120]}")
    r.notify(title, f"ถึง {_uname(r, uid_to) or '-'}", None, f"/work/#/t/{t['id']}")


def _task(r, tid, lock=False):
    hint = " WITH (UPDLOCK, ROWLOCK)" if lock else ""
    x = r.rows(None, f"SELECT * FROM dbo.wk_tasks{hint} WHERE id = ?", int(tid))
    if not x:
        raise E("ไม่พบงาน")
    t = x[0]
    if t["category"] not in _cats(r):
        raise E("ไม่พบงาน")
    return t


def _ins_task(r, row):
    cols = list(row)
    sql = f"INSERT INTO dbo.wk_tasks ({', '.join(cols)}) OUTPUT INSERTED.id VALUES ({', '.join('?' * len(cols))})"
    return int(r.cur.execute(sql, *[row[c] for c in cols]).fetchone()[0])


# ---------------------------------------------------------------- งานประจำ + งานที่ระบบสร้าง (ทำทุกครั้งที่มีคนเปิด — ใครเปิดก่อนก็สร้างให้ทั้งทีม)
def _sync(r):
    r.lock("work_sync")
    today = _today()
    now = _now()
    # 1) งานประจำจากแม่แบบ
    for tp in r.rows(None, "SELECT * FROM dbo.wk_templates WHERE active = 1"):
        since = date.fromisoformat(tp["since"][:10])
        for period, due in C.due_periods(tp["freq"], tp["day"], tp["month"], tp["lead"], today, since):
            if r.val("SELECT COUNT(*) FROM dbo.wk_tasks WHERE template_id = ? AND period = ?", tp["id"], period):
                continue
            tid = _ins_task(r, {"title": f"{tp['title']} · {C.period_label(tp['freq'], period)}", "kind": "routine", "assignee": tp["assignee"],
                                "status": "todo", "priority": tp["priority"], "due": due.isoformat(), "category": tp["category"],
                                "note": tp["note"], "checklist": tp["checklist"], "template_id": tp["id"], "period": period, "link": tp["link"],
                                "created_by": None, "created_at": now, "updated_at": now, "ver": 1})
            _log(r, "create", f"สร้างจากงานประจำ ({C.period_label(tp['freq'], period)})", tid, by_uid="", by_name="ระบบ")
    # 2) งานที่ระบบสร้างจากข้อมูลจริง
    owners = _get_set(r, "auto_owner", {}) or {}
    for src, (items, alive) in _auto_sources(r, today).items():
        for it in items:
            key = it["key"]
            old = r.rows(None, "SELECT id, title, status FROM dbo.wk_tasks WHERE auto_key = ?", key)
            if old:
                o = old[0]
                if o["status"] in OPEN and o["title"] != it["title"]:      # จำนวนเปลี่ยน → อัปเดตชื่อ (ผู้รับผิดชอบ/วันส่งที่ทีมแก้ไว้ไม่แตะ)
                    r.cur.execute("UPDATE dbo.wk_tasks SET title = ?, note = ?, updated_at = updated_at WHERE id = ?", it["title"], it.get("note"), o["id"])
                continue
            tid = _ins_task(r, {"title": it["title"], "kind": "auto", "assignee": owners.get(src) or None, "status": "todo",
                                "priority": it.get("priority", 2), "due": it.get("due"), "category": it.get("category", "general"),
                                "note": it.get("note"), "auto_key": key, "link": it.get("link"), "created_by": None,
                                "created_at": now, "updated_at": now, "ver": 1})
            _log(r, "create", f"ระบบสร้าง: {AUTO_SRC[src]}", tid, by_uid="", by_name="ระบบ")
        # งานที่เงื่อนไขหมดแล้ว (เช่น บันทึกเบี้ยขยันแล้ว / ลงทะเบียน PVD แล้ว) → ระบบปิดให้
        for o in r.rows(None, "SELECT id, auto_key FROM dbo.wk_tasks WHERE auto_key LIKE ? AND status IN ('todo','doing','waiting')", f"{src}:%"):
            if o["auto_key"] not in alive:
                r.cur.execute("UPDATE dbo.wk_tasks SET status = 'done', done_at = ?, done_by = '', updated_at = ?, ver = ver + 1 WHERE id = ?", now, now, o["id"])
                _log(r, "status", "ระบบปิดให้ — ข้อมูลในระบบเรียบร้อยแล้ว", o["id"], by_uid="", by_name="ระบบ")


def _emp_name(e):
    return f"{e.get('firstname_th') or ''} {e.get('lastname_th') or ''}".strip() or e["emp_code"]


def _auto_sources(r, today):
    """แต่ละแหล่ง → (งานที่ควรมีตอนนี้, ชุด key ที่ยังไม่ควรปิด) — key ใน alive แต่ไม่ใน items = ไม่สร้างใหม่แต่ยังไม่ปิด"""
    t = today.isoformat()
    out = {}
    emps = r.rows(None, """SELECT emp_code, firstname_th, lastname_th, department, join_date, end_date, contract_type
                           FROM dbo.employees WHERE join_date IS NOT NULL""")
    active = [e for e in emps if not e["end_date"] or e["end_date"][:10] > t]
    # ทดลองงาน: โผล่ก่อนครบ 14 วัน (ถึงช้าสุด 7 วันหลังครบ) · ปิดเองเมื่อพนักงานออก
    items, alive = [], set()
    for e in active:
        d119 = C.probation_day(date.fromisoformat(e["join_date"][:10]))
        key = f"probation:{e['emp_code']}"
        if d119 >= today - timedelta(days=60):
            alive.add(key)
        if today - timedelta(days=7) <= d119 <= today + timedelta(days=14):
            items.append({"key": key, "title": f"ทดลองงานครบ 119 วัน: {_emp_name(e)} ({e['emp_code']})", "due": d119.isoformat(),
                          "note": f"{e.get('department') or ''} · เริ่มงาน {e['join_date'][:10]} · วันที่ 119 = {d119.isoformat()}", "link": "/"})
    out["probation"] = (items, alive)
    # สัญญาจ้างเหมาใกล้หมด (45 วัน) — key รวมวันสิ้นสุด: ต่อสัญญาแล้ว (วันเปลี่ยน) = งานเดิมปิด
    items, alive = [], set()
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'contract_workers'"):
        for w in r.rows(None, "SELECT worker_code, name_th, department, end_date FROM dbo.contract_workers WHERE is_active = 1 AND end_date IS NOT NULL"):
            end = date.fromisoformat(w["end_date"][:10])
            key = f"contract:{w['worker_code']}:{end.isoformat()}"
            if end >= today - timedelta(days=30):
                alive.add(key)
            if today - timedelta(days=7) <= end <= today + timedelta(days=45):
                items.append({"key": key, "title": f"สัญญาจ้างเหมาใกล้หมด: {w['name_th']} ({w['worker_code']}) สิ้นสุด {end.isoformat()}",
                              "due": max(end - timedelta(days=14), today).isoformat(), "note": f"{w.get('department') or ''} · ต่อสัญญาหรือแจ้งสิ้นสุด",
                              "link": "/contract/#/people"})
    out["contract"] = (items, alive)
    # PVD: พ้นทดลองงาน (วันที่ 119) แล้วยังไม่มีแถวในทะเบียน — กติกาเดียวกับ registerAlerts ใน js/pvd-calc.js · งานเดียวรวมทุกคน
    items, alive = [], set()
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'pvd_members'"):
        reg = {x["emp_code"] for x in r.rows(None, "SELECT emp_code FROM dbo.pvd_members")}
        el = [e for e in active if e["emp_code"] not in reg and re.fullmatch(r"(?i)permanent", (e.get("contract_type") or "Permanent").strip())
              and C.probation_day(date.fromisoformat(e["join_date"][:10])) <= today]
        if el:
            key = "pvd:pending"
            alive.add(key)
            items.append({"key": key, "title": f"PVD: {len(el)} คนพ้นทดลองงานแล้ว ยังไม่อยู่ในทะเบียน (สมัคร หรือบันทึก 'ไม่สมัคร')",
                          "note": "\n".join(f"{e['emp_code']} {_emp_name(e)}" for e in el[:60]), "link": "/fund/#/alerts"})
    out["pvd"] = (items, alive)
    # 50 ทวิ คนออก: ต้องได้ภายใน 1 เดือนหลังออก (leaverAlerts ใน js/tax-calc.js) · สร้างเฉพาะคนที่ออกไม่เกิน 45 วัน (ปีนี้ยังไม่มี 50 ทวิ จริงเลย)
    items, alive = [], set()
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'tax_certs'"):
        signed = {x["emp_code"] for x in r.rows(None, "SELECT emp_code FROM dbo.tax_certs WHERE status = 'signed' AND [year] = ?", today.year)}
        for e in emps:
            end = (e["end_date"] or "")[:10]
            if not end or end[:4] != str(today.year) or end > t or e["emp_code"] in signed:
                continue
            key = f"tax50:{e['emp_code']}:{today.year}"
            alive.add(key)
            if end >= (today - timedelta(days=45)).isoformat():
                items.append({"key": key, "title": f"50 ทวิ คนออก: {_emp_name(e)} ({e['emp_code']})", "category": "salary",
                              "due": C.add_month(date.fromisoformat(end)).isoformat(), "note": f"วันที่พ้นสภาพ {end} · ต้องได้ภายใน 1 เดือน", "link": "/tax/"})
        n = r.val("SELECT COUNT(*) FROM dbo.tax_certs WHERE status = 'draft' AND reason IS NOT NULL")   # ผู้ลงนามส่งคืน = กลับเป็น draft พร้อมเหตุผล (tax.py)
        if n:
            alive.add("taxret:open")
            items.append({"key": "taxret:open", "title": f"50 ทวิ ถูกส่งคืน {n} ใบ — แก้แล้วส่งลงนามใหม่", "category": "salary", "priority": 1, "link": "/tax/"})
    out["tax50"] = ([i for i in items if i["key"].startswith("tax50:")], {k for k in alive if k.startswith("tax50:")})
    out["taxret"] = ([i for i in items if i["key"].startswith("taxret:")], {k for k in alive if k.startswith("taxret:")})
    # คำขอรอรับเรื่อง (HR Self-Service: ผู้รับผลประโยชน์บริษัท / ล.ย.01 · แบบฟอร์มกองทุน รวม PVD จาก Self-Service)
    items, alive = [], set()
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'af_submissions'"):
        n = r.val("SELECT COUNT(*) FROM dbo.af_submissions WHERE status = 'submitted' AND form IN ('benef_co', 'ly01')")
        if n:
            alive.add("af:pending")
            items.append({"key": "af:pending", "title": f"HR Self-Service: {n} คำขอรอรับเรื่อง (ผู้รับผลประโยชน์ / ล.ย.01)", "link": "/connect/hr.html"})
    out["af"] = (items, alive)
    items, alive = [], set()
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'fund_form_submission'"):
        n = r.val("SELECT COUNT(*) FROM dbo.fund_form_submission WHERE status = 'submitted'")
        if n:
            alive.add("fund:pending")
            items.append({"key": "fund:pending", "title": f"แบบฟอร์มกองทุน: {n} รายการรอรับเรื่อง", "link": "/fund/#/forms"})
    out["fund"] = (items, alive)
    # เบี้ยขยัน: เวลาเดือนก่อนจ่ายพร้อมเงินเดือนเดือนนี้ → ยังไม่บันทึก = งาน (ครบกำหนดวันที่ 10)
    items, alive = [], set()
    prev = C.shift("monthly", C.period_of("monthly", today), -1)
    if r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'diligence_runs'") and not r.val("SELECT COUNT(*) FROM dbo.diligence_runs WHERE ym = ?", prev):
        key = f"dil:{prev}"
        alive.add(key)
        items.append({"key": key, "title": f"เบี้ยขยัน: ยังไม่บันทึกเวลา {C.period_label('monthly', prev)} (จ่ายพร้อมเงินเดือน {C.period_label('monthly', C.period_of('monthly', today))})",
                      "due": C.due_for("monthly", C.period_of("monthly", today), 10).isoformat(), "link": "/"})
    out["dil"] = (items, alive)
    # Payroll Register เดือนนี้: โผล่ตั้งแต่วันที่ 15 ครบกำหนดวันที่ 25
    items, alive = [], set()
    cur = C.period_of("monthly", today)
    if today.day >= 15 and r.val("SELECT COUNT(*) FROM sys.tables WHERE name = 'payroll_period'") \
            and not r.val("SELECT COUNT(*) FROM dbo.payroll_period WHERE month = ?", cur):
        key = f"payroll:{cur}"
        alive.add(key)
        items.append({"key": key, "title": f"Payroll Register {C.period_label('monthly', cur)} ยังไม่บันทึกในระบบ", "category": "salary",
                      "due": C.due_for("monthly", cur, 25).isoformat(), "link": "/"})
    out["payroll"] = (items, alive)
    return out


# ---------------------------------------------------------------- อ่าน
@fn
def work_data(r):
    """ทุกอย่างที่หน้า /work ใช้: ทีม งาน (เปิดอยู่ + ปิดใน 60 วัน) โปรเจกต์ แม่แบบ ตั้งค่า — สร้างงานประจำ/งานระบบให้ก่อน"""
    _need(r)
    _sync(r)
    r.cn.commit()
    cats = _cats(r)
    ph = ", ".join("?" * len(cats))
    since = (datetime.now(timezone.utc) - timedelta(days=60)).isoformat()
    tasks = r.rows(None, f"""SELECT t.*, (SELECT COUNT(*) FROM dbo.wk_log l WHERE l.task_id = t.id AND l.action = 'comment') AS n_comment
        FROM dbo.wk_tasks t WHERE t.category IN ({ph}) AND (t.status IN ('todo','doing','waiting') OR t.updated_at >= ?)""", *cats, since)
    for x in tasks:
        x["checklist"] = _j(x["checklist"], [])
    projects = r.rows(None, f"SELECT * FROM dbo.wk_projects WHERE category IN ({ph}) AND status <> 'deleted' ORDER BY id DESC", *cats)
    # โปรเจกต์: นับงานทั้งหมด (รวมงานที่ปิดนานแล้ว) เพื่อ % ความคืบหน้า
    cnt = {x["project_id"]: x for x in r.rows(None, f"""SELECT project_id, COUNT(*) AS n, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS n_done
        FROM dbo.wk_tasks WHERE project_id IS NOT NULL AND status <> 'cancelled' AND category IN ({ph}) GROUP BY project_id""", *cats)}
    for p in projects:
        c = cnt.get(p["id"]) or {}
        p["n"], p["n_done"] = c.get("n", 0), c.get("n_done", 0)
    tpls = r.rows(None, f"SELECT * FROM dbo.wk_templates WHERE category IN ({ph}) ORDER BY active DESC, title", *cats)
    for x in tpls:
        x["checklist"] = _j(x["checklist"], [])
    return {"me": r.uid, "today": _today().isoformat(), "team": _team(r), "cats": cats, "tasks": tasks, "projects": projects,
            "templates": tpls, "auto_src": AUTO_SRC, "auto_owner": _get_set(r, "auto_owner", {}) or {},
            "is_admin": r.ctx.role == "admin"}


@fn
def work_task_log(r, p_id):
    _need(r)
    t = _task(r, p_id)
    return r.rows(None, "SELECT id, at, by_uid, by_name, action, detail FROM dbo.wk_log WHERE task_id = ? ORDER BY id DESC", t["id"])


@fn
def work_project_log(r, p_id):
    _need(r)
    p = _project(r, p_id)
    return r.rows(None, """SELECT TOP 200 l.id, l.at, l.by_name, l.action, l.detail, t.title AS task_title FROM dbo.wk_log l
        LEFT JOIN dbo.wk_tasks t ON t.id = l.task_id WHERE l.project_id = ? OR t.project_id = ? ORDER BY l.id DESC""", p["id"], p["id"])


# ---------------------------------------------------------------- งาน
_FIELDS = ("title", "assignee", "status", "priority", "due", "follow_up", "waiting_on", "category", "note", "checklist", "project_id", "link")
_LABEL = {"title": "ชื่องาน", "assignee": "ผู้รับผิดชอบ", "status": "สถานะ", "priority": "ความสำคัญ", "due": "วันส่ง", "follow_up": "วันตามต่อ",
          "waiting_on": "รอใคร", "category": "หมวด", "note": "รายละเอียด", "checklist": "เช็กลิสต์", "project_id": "โปรเจกต์", "link": "ลิงก์"}


def _clean(r, p, old=None):
    """ตรวจ/แปลงค่าที่ส่งมา (เฉพาะคีย์ที่มี) → dict ของคอลัมน์"""
    v = {}
    if "title" in p:
        v["title"] = _s(p["title"], 300)
        if not v["title"]:
            raise E("ใส่ชื่องาน")
    if "assignee" in p:
        v["assignee"] = _member(r, _s(p["assignee"], 64))
    if "status" in p:
        if p["status"] not in STATUS:
            raise E("สถานะไม่ถูกต้อง")
        v["status"] = p["status"]
    if "priority" in p:
        v["priority"] = min(max(int(p["priority"] or 2), 1), 3)
    for k in ("due", "follow_up"):
        if k in p:
            v[k] = _d(p[k])
    if "waiting_on" in p:
        v["waiting_on"] = _s(p["waiting_on"], 200)
    if "category" in p:
        v["category"] = _cat(r, p["category"])
    if "note" in p:
        v["note"] = _txt(p["note"], 8000)
    if "checklist" in p:
        v["checklist"] = _checklist(p["checklist"])
    if "project_id" in p:
        v["project_id"] = int(p["project_id"]) if p["project_id"] else None
        if v["project_id"]:
            _project(r, v["project_id"])
    if "link" in p:
        lk = _s(p["link"], 400)
        if lk and not re.match(r"^(https?://|/)", lk):
            raise E("ลิงก์ต้องขึ้นต้นด้วย http(s):// หรือ /")
        v["link"] = lk
    st = v.get("status", (old or {}).get("status", "todo"))
    if st == "waiting":                                    # กันหลุด: รอคนอื่นต้องบอกว่ารอใคร + วันที่จะตามต่อ
        if not v.get("waiting_on", (old or {}).get("waiting_on")):
            raise E("งานที่รอคนอื่น ต้องใส่ว่ารอใคร/รออะไร")
        if not v.get("follow_up", (old or {}).get("follow_up")):
            raise E("งานที่รอคนอื่น ต้องใส่วันที่จะตามต่อ")
    return v


def _fmt(k, val, r):
    if val in (None, ""):
        return "-"
    if k == "assignee":
        return _uname(r, val) or val
    if k == "status":
        return ST_TH.get(val, val)
    if k == "priority":
        return {1: "ด่วน", 2: "ปกติ", 3: "ไม่ด่วน"}.get(int(val), val)
    if k == "checklist":
        return f"{len(_j(val, []))} ข้อ"
    if k == "note":
        return "แก้ไข"
    if k == "project_id":
        return r.val("SELECT title FROM dbo.wk_projects WHERE id = ?", val) or val
    return str(val)[:120]


@fn
def work_task_save(r, p_row):
    """สร้าง (ไม่มี id) หรือแก้เฉพาะช่องที่ส่งมา · p_row.ver ต้องตรง (กันเขียนทับกัน)"""
    _need(r)
    p = dict(p_row or {})
    now = _now()
    if not p.get("id"):
        v = _clean(r, {**{"status": "todo", "priority": 2, "category": "general", "assignee": r.uid}, **{k: p[k] for k in _FIELDS if k in p}})
        if "title" not in v:
            raise E("ใส่ชื่องาน")
        row = {**v, "kind": "project" if v.get("project_id") else "adhoc", "created_by": r.uid, "created_at": now, "updated_at": now, "ver": 1}
        if v["status"] == "done":
            row.update(done_at=now, done_by=r.uid)
        tid = _ins_task(r, row)
        _log(r, "create", "สร้างงาน" + (f" · มอบให้ {_uname(r, v.get('assignee'))}" if v.get("assignee") and v.get("assignee") != r.uid else ""), tid)
        if v.get("assignee") and v["assignee"] != r.uid:
            _bell(r, {**row, "id": tid}, f"งานใหม่จาก {_me(r)}", v["assignee"])
        return {"id": tid}
    old = _task(r, p["id"], lock=True)
    if p.get("ver") is not None and int(p["ver"]) != old["ver"]:
        raise E("งานนี้ถูกแก้โดยคนอื่นระหว่างนี้ — โหลดใหม่แล้วแก้อีกครั้ง")
    v = _clean(r, {k: p[k] for k in _FIELDS if k in p}, old)
    ch = {k: x for k, x in v.items() if (old.get(k) or None) != (x or None) and not (k in ("due", "follow_up") and (old.get(k) or "")[:10] == (x or ""))}
    if not ch:
        return {"id": old["id"], "ver": old["ver"]}
    if "status" in ch:
        if ch["status"] == "done":
            ch.update(done_at=now, done_by=r.uid)
        elif old["status"] == "done":
            ch.update(done_at=None, done_by=None)
    sets = ", ".join(f"{k} = ?" for k in ch)
    r.cur.execute(f"UPDATE dbo.wk_tasks SET {sets}, updated_at = ?, ver = ver + 1 WHERE id = ?", *ch.values(), now, old["id"])
    det = [f"{_LABEL[k]}: {_fmt(k, old.get(k), r)} → {_fmt(k, ch[k], r)}" for k in _FIELDS if k in ch]
    _log(r, "status" if list(ch) == ["status"] or set(ch) <= {"status", "done_at", "done_by"} else "edit", " · ".join(det), old["id"])
    if ch.get("assignee") and ch["assignee"] != r.uid:
        _bell(r, {**old, **ch}, f"{_me(r)} มอบงานให้", ch["assignee"])
    elif ch.get("status") == "done" and old.get("created_by") and old["created_by"] not in (r.uid, old.get("assignee")):
        _bell(r, {**old, **ch}, f"{_me(r)} ทำงานที่คุณสั่งเสร็จแล้ว", old["created_by"])
    return {"id": old["id"], "ver": old["ver"] + 1}


@fn
def work_task_delete(r, p_id):
    """ลบได้เฉพาะคนสร้าง/admin · งานประจำ/งานระบบ = ยกเลิก (ไม่งั้นระบบสร้างขึ้นมาใหม่)"""
    _need(r)
    t = _task(r, p_id, lock=True)
    if t["kind"] in ("routine", "auto"):
        if t["status"] != "cancelled":
            r.cur.execute("UPDATE dbo.wk_tasks SET status = 'cancelled', updated_at = ?, ver = ver + 1 WHERE id = ?", _now(), t["id"])
            _log(r, "status", "ยกเลิกงาน (งานประจำ/งานระบบ เก็บไว้กันสร้างซ้ำ)", t["id"])
        return {"ok": True, "cancelled": True}
    if t["created_by"] != r.uid and r.ctx.role != "admin":
        raise E("ลบได้เฉพาะคนที่สร้างงาน — ใช้สถานะ 'ยกเลิก' แทน")
    r.cur.execute("DELETE FROM dbo.wk_tasks WHERE id = ?", t["id"])
    _log(r, "delete", f"ลบงาน: {t['title']}", None, t["project_id"])
    return {"ok": True}


@fn
def work_comment(r, p_id, p_text):
    _need(r)
    t = _task(r, p_id)
    txt = _txt(p_text, 2000)
    if not txt:
        raise E("พิมพ์ความเห็นก่อน")
    _log(r, "comment", txt, t["id"])
    r.cur.execute("UPDATE dbo.wk_tasks SET updated_at = ? WHERE id = ?", _now(), t["id"])
    if t.get("assignee") and t["assignee"] != r.uid:
        _bell(r, t, f"{_me(r)} เขียนความเห็น", t["assignee"])
    return {"ok": True}


# ---------------------------------------------------------------- โปรเจกต์
def _project(r, pid):
    x = r.rows(None, "SELECT * FROM dbo.wk_projects WHERE id = ? AND status <> 'deleted'", int(pid))
    if not x or x[0]["category"] not in _cats(r):
        raise E("ไม่พบโปรเจกต์")
    return x[0]


@fn
def work_project_save(r, p_row):
    _need(r)
    p = p_row or {}
    title = _s(p.get("title"), 300)
    if not title:
        raise E("ใส่ชื่อโปรเจกต์")
    owner = _member(r, _s(p.get("owner"), 64)) if p.get("owner") else r.uid
    due, cat, note = _d(p.get("due")), _cat(r, p.get("category")), _txt(p.get("note"), 8000)
    st = p.get("status") or "active"
    if st not in ("active", "done", "cancelled"):
        raise E("สถานะไม่ถูกต้อง")
    if p.get("id"):
        o = _project(r, p["id"])
        r.cur.execute("UPDATE dbo.wk_projects SET title = ?, owner = ?, due = ?, category = ?, note = ?, status = ? WHERE id = ?",
                      title, owner, due, cat, note, st, o["id"])
        _log(r, "edit", f"แก้โปรเจกต์: {title}" + (f" · สถานะ {o['status']} → {st}" if st != o["status"] else ""), None, o["id"])
        return {"id": o["id"]}
    pid = int(r.cur.execute("""INSERT INTO dbo.wk_projects (title, owner, due, status, category, note, created_by, created_at)
        OUTPUT INSERTED.id VALUES (?, ?, ?, 'active', ?, ?, ?, ?)""", title, owner, due, cat, note, r.uid, _now()).fetchone()[0])
    _log(r, "create", f"สร้างโปรเจกต์: {title}", None, pid)
    return {"id": pid}


@fn
def work_project_delete(r, p_id):
    _need(r)
    o = _project(r, p_id)
    if r.val("SELECT COUNT(*) FROM dbo.wk_tasks WHERE project_id = ?", o["id"]):
        raise E("โปรเจกต์ยังมีงานอยู่ — ย้าย/ลบงานก่อน หรือเปลี่ยนสถานะเป็นยกเลิก")
    r.cur.execute("UPDATE dbo.wk_projects SET status = 'deleted' WHERE id = ?", o["id"])
    _log(r, "delete", f"ลบโปรเจกต์: {o['title']}", None, o["id"])
    return {"ok": True}


# ---------------------------------------------------------------- งานประจำ (แม่แบบ)
@fn
def work_template_save(r, p_row):
    _need(r)
    p = p_row or {}
    title = _s(p.get("title"), 260)
    if not title:
        raise E("ใส่ชื่องานประจำ")
    freq = p.get("freq")
    if freq not in C.FREQS:
        raise E("เลือกความถี่")
    day = int(p.get("day") or 0)
    month = int(p.get("month") or 0) or None
    if freq == "weekly" and not 1 <= day <= 7:
        raise E("เลือกวันในสัปดาห์")
    if freq != "weekly" and not 0 <= day <= 31:
        raise E("วันที่ไม่ถูกต้อง")
    if freq == "yearly" and not (month and 1 <= month <= 12):
        raise E("เลือกเดือน")
    lead = min(max(int(p.get("lead") or 0), 0), 90)
    row = {"title": title, "assignee": _member(r, _s(p.get("assignee"), 64)), "freq": freq, "day": day, "month": month, "lead": lead,
           "priority": min(max(int(p.get("priority") or 2), 1), 3), "category": _cat(r, p.get("category")),
           "checklist": _checklist(p.get("checklist")), "note": _txt(p.get("note"), 8000), "link": _s(p.get("link"), 400),
           "active": 1 if p.get("active", True) else 0}
    if p.get("id"):
        old = r.rows(None, "SELECT * FROM dbo.wk_templates WHERE id = ?", int(p["id"]))
        if not old or old[0]["category"] not in _cats(r):
            raise E("ไม่พบงานประจำ")
        r.cur.execute(f"UPDATE dbo.wk_templates SET {', '.join(f'{k} = ?' for k in row)} WHERE id = ?", *row.values(), int(p["id"]))
        _log(r, "template", f"แก้งานประจำ: {title}" + ("" if row["active"] else " (ปิดใช้)"))
        return {"id": int(p["id"])}
    row.update(since=_today().isoformat(), created_by=r.uid, created_at=_now())
    tid = int(r.cur.execute(f"INSERT INTO dbo.wk_templates ({', '.join(row)}) OUTPUT INSERTED.id VALUES ({', '.join('?' * len(row))})",
                            *row.values()).fetchone()[0])
    _log(r, "template", f"เพิ่มงานประจำ: {title}")
    return {"id": tid}


@fn
def work_template_delete(r, p_id):
    """ลบแม่แบบ — งานที่สร้างไปแล้วยังอยู่ (ตัดความเชื่อมโยงไม่ได้ เพราะใช้กันสร้างซ้ำ จึงปิดใช้แทนถ้ามีงานแล้ว)"""
    _need(r)
    old = r.rows(None, "SELECT * FROM dbo.wk_templates WHERE id = ?", int(p_id))
    if not old or old[0]["category"] not in _cats(r):
        raise E("ไม่พบงานประจำ")
    if r.val("SELECT COUNT(*) FROM dbo.wk_tasks WHERE template_id = ?", int(p_id)):
        r.cur.execute("UPDATE dbo.wk_templates SET active = 0 WHERE id = ?", int(p_id))
        _log(r, "template", f"ปิดใช้งานประจำ: {old[0]['title']}")
        return {"ok": True, "disabled": True}
    r.cur.execute("DELETE FROM dbo.wk_templates WHERE id = ?", int(p_id))
    _log(r, "template", f"ลบงานประจำ: {old[0]['title']}")
    return {"ok": True}


@fn
def work_auto_owner_save(r, p_owners):
    _need(r)
    v = {}
    for k, uid in (p_owners or {}).items():
        if k in AUTO_SRC and uid:
            v[k] = _member(r, _s(uid, 64))
    _put_set(r, "auto_owner", v)
    # งานระบบที่เปิดอยู่และยังไม่มีคนรับ → ให้คนที่ตั้งไว้
    for k, uid in v.items():
        for o in r.rows(None, "SELECT id FROM dbo.wk_tasks WHERE auto_key LIKE ? AND assignee IS NULL AND status IN ('todo','doing','waiting')", f"{k}:%"):
            r.cur.execute("UPDATE dbo.wk_tasks SET assignee = ?, ver = ver + 1 WHERE id = ?", uid, o["id"])
            _log(r, "edit", f"ผู้รับผิดชอบ: - → {_uname(r, uid)} (ตามที่ตั้งค่า)", o["id"])
    _log(r, "settings", "ตั้งผู้รับผิดชอบงานที่ระบบสร้าง")
    return {"ok": True}

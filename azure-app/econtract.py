"""
สัญญาจ้างงาน — พนักงานลงนามออนไลน์ + ดาวน์โหลดฉบับสมบูรณ์ด้วยรหัส 5 หลัก (user 2026-12-25)

ลำดับ (ผู้ใช้เลือก "พนักงานเซ็นหลังสุด" · "HR คัดลอกลิงก์ไปส่งเอง"):
  1. ผู้แทนบริษัท + พยานลงนามครบ (emp_contracts.status = signed — ขั้นเดิมใน rpc.py ไม่เปลี่ยน)
  2. HR กด "ลิงก์ให้พนักงานเซ็น" (ec_emp_link) → ส่งทาง LINE / SMS เอง · ลิงก์ใช้ได้ 14 วัน สร้างใหม่ได้ (ลิงก์เก่าใช้ไม่ได้ทันที)
  3. พนักงานเปิด econtract/emp.html?t= → ยืนยันตัวด้วยเลขบัตรประชาชน 5 ตัวท้าย → อ่านสัญญา → เซ็นบนจอ
     → ตั้งรหัส 5 หลัก (ec_emp_sign) · ลิงก์เซ็นใช้ได้ครั้งเดียว · HR ได้กระดิ่งแจ้ง
  4. HR กด "ลิงก์ดาวน์โหลด" (ec_emp_dl_link) ส่งให้พนักงาน → พนักงานใส่รหัส 5 หลัก → ได้ PDF ฉบับที่ลงนามครบทุกฝ่าย
     ลืมรหัส → HR กด "ล้างรหัส" (ec_emp_pin_reset) → เปิดลิงก์เดิมแล้วยืนยันเลขบัตร 5 ตัวท้าย ตั้งรหัสใหม่
ผิดเกิน 5 ครั้งใน 30 นาที (เลขบัตร / รหัส) = ล็อกสัญญานั้น 30 นาที · ลิงก์ผิด/ถูกแทน → นับใน guard (คืน {"error"})
ผลธุรกิจ (รหัสผิด เหลือกี่ครั้ง ถูกล็อก) คืนเป็น key อื่น ไม่ใช่ error — ไม่ให้ guard แบน IP บ้านพนักงานซ้ำซ้อน
เก็บรหัสเป็น PBKDF2-SHA256 + salt · ลายเซ็นพนักงานเป็น PNG data URL ในตาราง ec_emp (Azure-only, ไม่เปิด REST)
หลังพนักงานเซ็น + มีรหัสพนักงานในสัญญา → แฟ้มพนักงานหมวด "สัญญาจ้างงาน" (annual.py _sources src ec:<id>)
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta, timezone

from hooks import HookError as E

FUNCS = {}
PUBLIC = {"ec_emp_open", "ec_emp_sign", "ec_emp_download", "ec_emp_setpin",
          "ec_kd_pair", "ec_kd_list", "ec_kd_start", "ec_kd_beat", "ec_kd_release", "ec_kd_dl"}
LINK_DAYS = 14
MAX_TRIES, LOCK_MIN = 5, 30

_DDL = {
    "ec_emp": """contract_id BIGINT NOT NULL PRIMARY KEY, sign_token NVARCHAR(80) NULL, sign_exp DATETIMEOFFSET NULL,
        link_at DATETIMEOFFSET NULL, link_by NVARCHAR(200) NULL, opened_at DATETIMEOFFSET NULL, sig NVARCHAR(MAX) NULL,
        signed_at DATETIMEOFFSET NULL, pin_hash NVARCHAR(200) NULL, pin_at DATETIMEOFFSET NULL, dl_token NVARCHAR(80) NULL,
        dl_at DATETIMEOFFSET NULL, dl_by NVARCHAR(200) NULL, dl_count INT NULL, last_dl DATETIMEOFFSET NULL""",
    # แท็บเล็ตที่จับคู่แล้ว (ไม่ต้อง login บัญชี HR — user 2026-12-25) · เก็บแค่ hash ของ token
    "ec_kiosk_dev": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, name NVARCHAR(60) NOT NULL, token_hash NVARCHAR(100) NULL,
        pair_code NVARCHAR(10) NULL, pair_exp DATETIMEOFFSET NULL, created_at DATETIMEOFFSET NOT NULL, created_by NVARCHAR(200) NULL,
        paired_at DATETIMEOFFSET NULL, last_seen DATETIMEOFFSET NULL, revoked_at DATETIMEOFFSET NULL""",
    "ec_emp_try": "id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, contract_id BIGINT NOT NULL, at DATETIMEOFFSET NOT NULL",
    "ec_emp_log": """id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY, contract_id BIGINT NOT NULL, at DATETIMEOFFSET NOT NULL,
        action NVARCHAR(30) NOT NULL, who NVARCHAR(200) NULL, detail NVARCHAR(500) NULL""",
}
_ready = False


def fn(f):
    FUNCS[f.__name__] = f
    return f


def ensure(r):
    global _ready
    if _ready:
        return
    for t, body in _DDL.items():
        r.cur.execute(f"IF OBJECT_ID('dbo.{t}') IS NULL CREATE TABLE dbo.{t} ({body})")
    for ix, sql in (("ix_ec_emp_sign", "CREATE INDEX ix_ec_emp_sign ON dbo.ec_emp (sign_token)"),
                    ("ix_ec_emp_dl", "CREATE INDEX ix_ec_emp_dl ON dbo.ec_emp (dl_token)"),
                    ("ix_ec_emp_try", "CREATE INDEX ix_ec_emp_try ON dbo.ec_emp_try (contract_id, at)")):
        r.cur.execute(f"IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '{ix}') {sql}")
    # โหมดแท็บเล็ต 4 เครื่อง (user 2026-12-25): เครื่องที่กำลังให้คนนี้เซ็น — กันสองเครื่องเปิดคนเดียวกัน
    r.cur.execute("IF COL_LENGTH('dbo.ec_emp', 'kiosk_device') IS NULL ALTER TABLE dbo.ec_emp ADD kiosk_device NVARCHAR(60) NULL, kiosk_at DATETIMEOFFSET NULL")
    # แท็บเล็ตเห็นเฉพาะคนที่ HR ส่งเข้าเครื่องนั้น (user 2026-12-25: HR สรรหาที่ถือแท็บเล็ตไม่ควรเห็นคนอื่น) — id ใน ec_kiosk_dev
    # HR รับเรื่องหลังพนักงานเซ็น (user 2026-12-25): ออกจากแท็บเล็ตทันที + ลิงก์ดาวน์โหลด + เก็บเข้าแฟ้ม
    r.cur.execute("IF COL_LENGTH('dbo.ec_emp', 'accepted_at') IS NULL ALTER TABLE dbo.ec_emp ADD accepted_at DATETIMEOFFSET NULL, accepted_by NVARCHAR(200) NULL")
    r.cur.execute("IF COL_LENGTH('dbo.ec_emp', 'kiosk_for') IS NULL ALTER TABLE dbo.ec_emp ADD kiosk_for BIGINT NULL, kiosk_for_at DATETIMEOFFSET NULL, kiosk_for_by NVARCHAR(200) NULL")
    _ready = True


def _now():
    return datetime.now(timezone.utc)


def _p(v):
    """datetime → ISO text for SQL params (same as annual.py — pyodbc + DATETIMEOFFSET)"""
    return v.isoformat(timespec="seconds")


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else (str(v) if v else None)


def _dt(v):
    if v is None or isinstance(v, datetime):
        return v
    try:
        return datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except Exception:
        return None


def _me(r):
    return r.val("SELECT TOP 1 COALESCE(NULLIF(name, N''), email) FROM dbo.user_roles WHERE user_id = ?", r.uid) or ""


def _log(r, cid, action, who, detail=None):
    r.cur.execute("INSERT INTO dbo.ec_emp_log (contract_id, at, action, who, detail) VALUES (?, ?, ?, ?, ?)",
                  cid, _p(_now()), action, (who or "")[:200], (detail or "")[:500] or None)


def _hr(r):
    if not r.has_perm("data.empcontract.write"):
        raise E("ไม่มีสิทธิ์ทำสัญญาจ้าง")
    ensure(r)


def _emp(r, cid):
    return (r.rows(None, "SELECT * FROM dbo.ec_emp WHERE contract_id = ?", cid) or [None])[0]


def _contract(r, cid):
    c = r.row("emp_contracts", "id = ?", cid)
    if not c:
        raise E("ไม่พบสัญญา")
    return c


def _who(c):
    return f"{c.get('title_th') or ''}{c.get('name_th') or ''}"


# ---------------------------------------------------------------- รหัส 5 หลัก
def pin_problem(pin):
    """คืนข้อความถ้ารหัสใช้ไม่ได้ · กันรหัสเดาง่าย (เลขซ้ำ เรียงกัน)"""
    p = str(pin or "")
    if not re.fullmatch(r"\d{5}", p):
        return "รหัสต้องเป็นตัวเลข 5 หลัก"
    if len(set(p)) == 1:
        return "รหัสเป็นเลขเดียวกันทั้งหมด เดาง่ายเกินไป"
    d = [int(x) for x in p]
    if all(d[i + 1] - d[i] == 1 for i in range(4)) or all(d[i + 1] - d[i] == -1 for i in range(4)):
        return "รหัสเป็นเลขเรียงกัน เดาง่ายเกินไป"
    return None


def _hash(pin):
    salt = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, 120000)
    return f"pbkdf2${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"


def _check(pin, stored):
    try:
        _, s, h = stored.split("$")
        got = hashlib.pbkdf2_hmac("sha256", str(pin or "").encode(), base64.b64decode(s), 120000)
        return hmac.compare_digest(got, base64.b64decode(h))
    except Exception:
        return False


def _locked(r, cid):
    """นาทีที่ยังถูกล็อก (0 = ไม่ล็อก)"""
    since = _now() - timedelta(minutes=LOCK_MIN)
    rows = r.rows(None, "SELECT at FROM dbo.ec_emp_try WHERE contract_id = ? AND at > ? ORDER BY at", cid, _p(since))
    if len(rows) < MAX_TRIES:
        return 0
    first = _dt(rows[-MAX_TRIES]["at"])
    return max(1, int(((first + timedelta(minutes=LOCK_MIN)) - _now()).total_seconds() // 60) + 1)


def _fail(r, cid, what):
    r.cur.execute("INSERT INTO dbo.ec_emp_try (contract_id, at) VALUES (?, ?)", cid, _p(_now()))
    n = r.val("SELECT COUNT(*) FROM dbo.ec_emp_try WHERE contract_id = ? AND at > ?", cid, _p(_now() - timedelta(minutes=LOCK_MIN)))
    left = MAX_TRIES - n
    _log(r, cid, "wrong_" + what, "พนักงาน")
    if left <= 0:
        return {"locked": LOCK_MIN}
    return {"wrong": what, "left": left}


def _id_ok(c, last5):
    want = (c.get("id_last5") or (c.get("id_card") or "")[-5:] or "").strip()
    return bool(want) and re.sub(r"\D", "", str(last5 or "")) == want


# ---------------------------------------------------------------- ข้อมูลสำหรับวาดสัญญา (ไม่มีเลขบัตรเต็ม ยกเว้นฉบับดาวน์โหลดของเจ้าตัว)
def _sig_data(path):
    if not path:
        return ""
    try:
        import storage
        d = storage.get("letter-assets", path)[0]
        return ("data:image/jpeg;base64," if d[:3] == b"\xff\xd8\xff" else "data:image/png;base64,") + base64.b64encode(d).decode()
    except Exception:
        return ""


def _j(v):
    try:
        return json.loads(v) if isinstance(v, str) else (v or {})
    except Exception:
        return {}


KEEP = ("id", "location", "contract_date", "title_th", "name_th", "name_en", "id_last5", "birth_date", "address", "start_date",
        "position_th", "position_en", "job_level", "salary", "work_days", "work_hours", "break_time", "workplace", "probation_end",
        "no_probation", "status", "signed_at", "witnessed_at", "emp_code")


def doc_data(r, c, emp=None, full_id=False):
    """สัญญา + ลายเซ็นทุกฝ่าย (data URL) — ใช้ทั้งหน้าพนักงาน แฟ้มพนักงาน และหน้า HR"""
    out = {k: (_iso(c.get(k)) if k.endswith(("_at", "_date")) and c.get(k) is not None and not isinstance(c.get(k), str) else c.get(k))
           for k in KEEP}
    if out.get("salary") is not None:
        out["salary"] = float(out["salary"])
    if full_id and c.get("id_card"):
        out["id_card"] = c["id_card"]
    s, w = _j(c.get("signer")), _j(c.get("witness"))
    out["sig"] = {"signer": {"name": s.get("name_th"), "img": _sig_data(s.get("signature_path"))} if c.get("signed_at") else None,
                  "witness": {"name": w.get("name_th"), "img": _sig_data(w.get("signature_path"))} if c.get("witnessed_at") else None,
                  "employee": {"name": _who(c), "img": emp["sig"]} if emp and emp.get("signed_at") and emp.get("sig") else None}
    out["emp_signed_at"] = _iso(emp.get("signed_at")) if emp else None
    return out


def _state(c, e):
    if not e:
        return {"stage": "none"}
    exp = _dt(e.get("sign_exp"))
    st = "signed" if e.get("signed_at") else "opened" if e.get("opened_at") and e.get("sign_token") else "link" if e.get("sign_token") else "none"
    return {"stage": st, "link_exp": _iso(exp), "expired": bool(st in ("link", "opened") and exp and exp < _now()),
            "link_at": _iso(e.get("link_at")), "link_by": e.get("link_by"), "opened_at": _iso(e.get("opened_at")),
            "signed_at": _iso(e.get("signed_at")), "pin": bool(e.get("pin_hash")), "dl": bool(e.get("dl_token")),
            "dl_count": e.get("dl_count") or 0, "last_dl": _iso(e.get("last_dl")), "kiosk_for": e.get("kiosk_for"),
            "accepted_at": _iso(e.get("accepted_at")), "accepted_by": e.get("accepted_by")}


# ================================================================================ HR
@fn
def ec_emp_states(r):
    """สถานะการเซ็นของพนักงาน ทุกสัญญา (หน้ารายการ)"""
    if not (r.has_perm("data.empcontract.write") or r.has_perm("data.empcontract.sign")):
        return {}
    ensure(r)
    return {str(e["contract_id"]): _state(None, e) for e in r.rows(None, "SELECT * FROM dbo.ec_emp")}


@fn
def ec_emp_get(r, p_id):
    """สัญญาเดียว: สถานะ + ลายเซ็นพนักงาน (ไว้พิมพ์) + ประวัติ"""
    _hr(r)
    c, e = _contract(r, p_id), _emp(r, p_id)
    log = r.rows(None, "SELECT TOP 40 at, action, who, detail FROM dbo.ec_emp_log WHERE contract_id = ? ORDER BY at DESC, id DESC", p_id)
    return {"state": _state(c, e), "sig": e.get("sig") if e and e.get("signed_at") else None,
            "sign_token": e.get("sign_token") if e and not e.get("signed_at") else None, "dl_token": e.get("dl_token") if e else None,
            "locked": _locked(r, p_id), "log": [{**x, "at": _iso(x["at"])} for x in log], "filed": _filed(r, p_id)}


def _filed(r, cid):
    """PDF ฉบับลงนามครบอยู่ในแฟ้มพนักงานแล้วหรือยัง (annual.py af_folder)"""
    try:
        return bool(r.val("SELECT COUNT(*) FROM dbo.af_folder WHERE kind = N'form' AND src = ?", f"ec:{int(cid)}"))
    except Exception:
        return False


@fn
def ec_emp_link(r, p_id, p_rotate=False):
    """ลิงก์ให้พนักงานเซ็น — ต้องให้ผู้แทนบริษัท + พยานลงนามครบก่อน (พนักงานเซ็นหลังสุด)"""
    _hr(r)
    return _make_link(r, p_id, _me(r), p_rotate)


def _make_link(r, p_id, who, p_rotate=False):
    c = _contract(r, p_id)
    if c["status"] != "signed":
        raise E("ให้ผู้แทนบริษัทและพยานลงนามให้ครบก่อน แล้วค่อยส่งให้พนักงานเซ็น")
    if not (c.get("id_last5") or c.get("id_card")):
        raise E("สัญญานี้ไม่มีเลขบัตรประชาชน — พนักงานยืนยันตัวไม่ได้ ใส่เลขบัตรในสัญญาก่อน")
    e = _emp(r, p_id)
    if e and e.get("signed_at"):
        raise E("พนักงานลงนามแล้ว — ใช้ลิงก์ดาวน์โหลดแทน")
    exp = _dt(e.get("sign_exp")) if e else None
    if e and e.get("sign_token") and not p_rotate and exp and exp > _now():
        return {"token": e["sign_token"], "exp": _iso(exp), "new": False}
    tok, exp = secrets.token_urlsafe(36), _now() + timedelta(days=LINK_DAYS)
    if e:
        r.cur.execute("UPDATE dbo.ec_emp SET sign_token = ?, sign_exp = ?, link_at = ?, link_by = ?, opened_at = NULL WHERE contract_id = ?",
                      tok, _p(exp), _p(_now()), who, p_id)
    else:
        r.cur.execute("INSERT INTO dbo.ec_emp (contract_id, sign_token, sign_exp, link_at, link_by) VALUES (?, ?, ?, ?, ?)",
                      p_id, tok, _p(exp), _p(_now()), who)
    _log(r, p_id, "link_new" if not e or not e.get("sign_token") else "link_rotate", who)
    return {"token": tok, "exp": _iso(exp), "new": True}


@fn
def ec_emp_dl_link(r, p_id, p_rotate=False):
    _hr(r)
    return _make_dl(r, p_id, _me(r), p_rotate)


def _make_dl(r, p_id, who, p_rotate=False):
    e = _emp(r, p_id)
    if not e or not e.get("signed_at"):
        raise E("พนักงานยังไม่ได้ลงนาม")
    if e.get("dl_token") and not p_rotate:
        return {"token": e["dl_token"], "new": False}
    tok = secrets.token_urlsafe(36)
    r.cur.execute("UPDATE dbo.ec_emp SET dl_token = ?, dl_at = ?, dl_by = ? WHERE contract_id = ?", tok, _p(_now()), who, p_id)
    _log(r, p_id, "dl_rotate" if e.get("dl_token") else "dl_new", who)
    return {"token": tok, "new": True}


@fn
def ec_emp_pin_reset(r, p_id):
    """พนักงานลืมรหัส → ล้าง · เปิดลิงก์ดาวน์โหลดเดิมแล้วยืนยันเลขบัตร 5 ตัวท้าย ตั้งรหัสใหม่"""
    _hr(r)
    e = _emp(r, p_id)
    if not e or not e.get("signed_at"):
        raise E("พนักงานยังไม่ได้ลงนาม")
    r.cur.execute("UPDATE dbo.ec_emp SET pin_hash = NULL, pin_at = NULL WHERE contract_id = ?", p_id)
    r.cur.execute("DELETE FROM dbo.ec_emp_try WHERE contract_id = ?", p_id)
    _log(r, p_id, "pin_reset", _me(r))
    return {"ok": True}


@fn
def ec_emp_unlock(r, p_id):
    _hr(r)
    r.cur.execute("DELETE FROM dbo.ec_emp_try WHERE contract_id = ?", p_id)
    _log(r, p_id, "unlock", _me(r))
    return {"ok": True}


@fn
def ec_kiosk_list(r):
    """โหมดแท็บเล็ต (econtract/kiosk.html): สัญญาที่ผู้แทน+พยานลงนามครบ + สถานะพนักงาน · ไม่ส่งเงินเดือน/เลขบัตร"""
    _hr(r)
    return _kiosk_rows(r)


KIOSK_KEEP_H = 24   # หลังพนักงานเซ็น ยังอยู่ในคิวเครื่องนั้นอีก 24 ชม. (ไว้แสดง QR ซ้ำ) แล้วหายเอง


def _kiosk_rows(r, dev_id=None):
    """dev_id = คิวของแท็บเล็ตเครื่องนั้นเท่านั้น (HR ส่งเข้าเครื่อง) · None = ทุกสัญญา (HR ที่มีสิทธิ์)"""
    out, cut = [], _p(_now() - timedelta(hours=KIOSK_KEEP_H))
    where, args = "c.status = N'signed'", []
    if dev_id is not None:
        where += " AND e.kiosk_for = ? AND e.accepted_at IS NULL AND (e.signed_at IS NULL OR e.signed_at > ?)"
        args = [int(dev_id), cut]
    for x in r.rows(None, f"""SELECT c.id, c.title_th, c.name_th, c.position_th, c.start_date, c.location, c.emp_code,
                                    e.opened_at, e.signed_at, e.sign_token, e.dl_count, e.kiosk_device, e.kiosk_at
                             FROM dbo.emp_contracts c LEFT JOIN dbo.ec_emp e ON e.contract_id = c.id
                             WHERE {where} ORDER BY c.start_date DESC, c.id DESC""", *args):
        st = "signed" if x.get("signed_at") else "opened" if x.get("opened_at") and x.get("sign_token") else "link" if x.get("sign_token") else "none"
        out.append({"id": x["id"], "name": _who(x), "position": x.get("position_th"), "start_date": _iso(x.get("start_date")),
                    "location": x.get("location"), "emp_code": x.get("emp_code"), "stage": st,
                    "signed_at": _iso(x.get("signed_at")), "dl_count": int(x.get("dl_count") or 0),
                    "busy": _busy(x)})
    return out


KIOSK_HOLD_MIN = 3   # แท็บเล็ตส่งสัญญาณทุก 1 นาที · ไม่ได้ยินเกิน 3 นาที = ปล่อย (แบตหมด / ปิดหน้า)


def _busy(e):
    at = _dt(e.get("kiosk_at"))
    return e.get("kiosk_device") if e.get("kiosk_device") and not e.get("signed_at") and at and at > _now() - timedelta(minutes=KIOSK_HOLD_MIN) else None


@fn
def ec_kiosk_claim(r, p_id, p_device, p_force=False):
    """แท็บเล็ตจองคนที่กำลังเซ็น (เรียกตอนเริ่ม + ทุก 1 นาที) · เครื่องอื่นจองอยู่ → {busy: ชื่อเครื่อง} เว้นแต่ p_force"""
    _hr(r)
    return _claim(r, p_id, p_device, p_force, _me(r))


def _claim(r, p_id, p_device, p_force, who):
    dev = str(p_device or "").strip()[:60] or "แท็บเล็ต"
    e = _emp(r, p_id)
    if not e:
        raise E("ยังไม่มีลิงก์เซ็นของสัญญานี้")
    if e.get("signed_at"):
        return {"signed": True}
    b = _busy(e)
    if b and b != dev and not p_force:
        return {"busy": b}
    r.cur.execute("UPDATE dbo.ec_emp SET kiosk_device = ?, kiosk_at = ? WHERE contract_id = ?", dev, _p(_now()), p_id)
    if b != dev:
        _log(r, p_id, "kiosk", who, dev)
    return {"ok": True}


@fn
def ec_kiosk_release(r, p_id, p_device):
    _hr(r)
    r.cur.execute("UPDATE dbo.ec_emp SET kiosk_device = NULL, kiosk_at = NULL WHERE contract_id = ? AND kiosk_device = ?",
                  p_id, str(p_device or "").strip()[:60])
    return {"ok": True}


# ================================================================================ แท็บเล็ตแบบจับคู่ (ไม่ต้อง login)
#   HR สร้างรหัส 6 หลัก (ec_kiosk_pair_new, อายุ 10 นาที) → แท็บเล็ตใส่รหัส (ec_kd_pair) → ได้ token เก็บในเครื่อง
#   token ทำได้แค่: ดูคิว (ไม่มีเงินเดือน/เลขบัตร) · เปิดลิงก์เซ็นให้คนในคิว · จอง/ปล่อย · QR ดาวน์โหลดของคนที่เพิ่งเซ็น (≤ 24 ชม.)
#   พนักงานยังต้องใส่เลขบัตร 5 ตัวท้ายเอง · HR ยกเลิกเครื่องได้ (ec_kiosk_revoke) · เครื่องถูกยกเลิก → {revoked} ไม่ใช่ error (กัน guard แบน IP ไซต์)
PAIR_MIN = 10


def _th(t):
    return hashlib.sha256(str(t or "").encode()).hexdigest()


@fn
def ec_kiosk_devices(r):
    _hr(r)
    rows = r.rows(None, "SELECT id, name, created_at, created_by, paired_at, last_seen, revoked_at, pair_code, pair_exp FROM dbo.ec_kiosk_dev ORDER BY name, id")
    q = {}
    for x in _kiosk_assigned(r):
        q.setdefault(x["dev"], []).append(x)
    out = []
    for x in rows:
        if not x.get("paired_at") and not x.get("revoked_at") and (_dt(x.get("pair_exp")) or _now()) < _now():
            continue   # รหัสจับคู่หมดอายุโดยไม่มีใครใช้ — ไม่ต้องแสดง
        out.append({"id": x["id"], "name": x["name"], "created_by": x.get("created_by"), "paired_at": _iso(x.get("paired_at")),
                    "last_seen": _iso(x.get("last_seen")), "revoked": bool(x.get("revoked_at")),
                    "code": x.get("pair_code") if not x.get("paired_at") else None, "code_exp": _iso(x.get("pair_exp")) if not x.get("paired_at") else None,
                    "queue": q.get(x["id"], [])})
    return out


def _kiosk_assigned(r):
    cut = _p(_now() - timedelta(hours=KIOSK_KEEP_H))
    return [{"dev": x["kiosk_for"], "id": x["id"], "name": _who(x), "start_date": _iso(x.get("start_date")), "signed_at": _iso(x.get("signed_at"))}
            for x in r.rows(None, """SELECT c.id, c.title_th, c.name_th, c.start_date, e.kiosk_for, e.signed_at FROM dbo.ec_emp e
                                     JOIN dbo.emp_contracts c ON c.id = e.contract_id
                                     WHERE e.kiosk_for IS NOT NULL AND e.accepted_at IS NULL AND c.status = N'signed' AND (e.signed_at IS NULL OR e.signed_at > ?)
                                     ORDER BY c.start_date, c.id""", cut)]


@fn
def ec_emp_accept(r, p_id):
    """HR รับเรื่องสัญญาที่พนักงานเซ็นแล้ว: ออกจากแท็บเล็ตทันที + ลิงก์ดาวน์โหลด (ใช้ของเดิมถ้ามี) · หน้าเว็บคัดลอกข้อความ LINE + เก็บ PDF เข้าแฟ้ม"""
    _hr(r)
    e = _emp(r, p_id)
    if not e or not e.get("signed_at"):
        raise E("พนักงานยังไม่ได้ลงนาม")
    who = _me(r)
    if not e.get("accepted_at"):
        r.cur.execute("UPDATE dbo.ec_emp SET accepted_at = ?, accepted_by = ?, kiosk_device = NULL, kiosk_at = NULL WHERE contract_id = ?",
                      _p(_now()), who, int(p_id))
        _log(r, int(p_id), "accepted", who)
    d = _make_dl(r, int(p_id), who)
    return {"ok": True, "token": d["token"]}


@fn
def ec_kiosk_assign(r, p_id, p_dev=None):
    """HR ส่งสัญญาเข้าคิวแท็บเล็ตเครื่องหนึ่ง (p_dev = id) หรือเอาออก (p_dev = null) · หนึ่งสัญญาอยู่ได้เครื่องเดียว"""
    _hr(r)
    c = _contract(r, p_id)
    if p_dev:
        if c.get("status") != "signed":
            raise E("ให้ผู้แทนบริษัทและพยานลงนามให้ครบก่อน แล้วค่อยส่งเข้าแท็บเล็ต")
        d = (r.rows(None, "SELECT id, name FROM dbo.ec_kiosk_dev WHERE id = ? AND revoked_at IS NULL", int(p_dev)) or [None])[0]
        if not d:
            raise E("ไม่พบแท็บเล็ตเครื่องนี้ (อาจถูกยกเลิกแล้ว)")
    e = _emp(r, p_id)
    if e and e.get("signed_at") and p_dev:
        raise E("พนักงานลงนามแล้ว")
    if not e:
        if not p_dev:
            return {"ok": True}
        r.cur.execute("INSERT INTO dbo.ec_emp (contract_id) VALUES (?)", int(p_id))
    r.cur.execute("UPDATE dbo.ec_emp SET kiosk_for = ?, kiosk_for_at = ?, kiosk_for_by = ? WHERE contract_id = ?",
                  int(p_dev) if p_dev else None, _p(_now()), _me(r), int(p_id))
    _log(r, int(p_id), "kiosk_assign", _me(r), d["name"] if p_dev else "เอาออกจากแท็บเล็ต")
    return {"ok": True}


@fn
def ec_kiosk_pair_new(r, p_name):
    _hr(r)
    name = str(p_name or "").strip()[:60]
    if not name:
        raise E("ตั้งชื่อเครื่องก่อน เช่น แท็บเล็ต 1")
    code = f"{secrets.randbelow(10 ** 6):06d}"
    exp = _now() + timedelta(minutes=PAIR_MIN)
    did = r.val("""INSERT INTO dbo.ec_kiosk_dev (name, pair_code, pair_exp, created_at, created_by) OUTPUT INSERTED.id
                   VALUES (?, ?, ?, ?, ?)""", name, code, _p(exp), _p(_now()), _me(r))
    return {"id": did, "name": name, "code": code, "exp": _iso(exp)}


@fn
def ec_kiosk_revoke(r, p_id):
    _hr(r)
    r.cur.execute("UPDATE dbo.ec_kiosk_dev SET revoked_at = ?, token_hash = NULL, pair_code = NULL WHERE id = ?", _p(_now()), p_id)
    return {"ok": True}


def _device(r, tok):
    ensure(r)
    t = str(tok or "")
    if len(t) < 30:
        return None
    d = (r.rows(None, "SELECT id, name, last_seen FROM dbo.ec_kiosk_dev WHERE token_hash = ? AND revoked_at IS NULL", _th(t)) or [None])[0]
    if d and (not _dt(d.get("last_seen")) or _dt(d["last_seen"]) < _now() - timedelta(minutes=1)):
        r.cur.execute("UPDATE dbo.ec_kiosk_dev SET last_seen = ? WHERE id = ?", _p(_now()), d["id"])
    return d


REVOKED = {"revoked": "เครื่องนี้ยังไม่ได้จับคู่ หรือ HR ยกเลิกเครื่องแล้ว — ขอรหัสจับคู่ใหม่จาก HR"}


@fn
def ec_kd_pair(r, p_code):
    ensure(r)
    code = re.sub(r"\D", "", str(p_code or ""))
    d = (r.rows(None, """SELECT id, name, pair_exp FROM dbo.ec_kiosk_dev WHERE pair_code = ? AND paired_at IS NULL AND revoked_at IS NULL""", code) or [None])[0] if len(code) == 6 else None
    if not d or (_dt(d.get("pair_exp")) or _now()) < _now():
        return {"error": "รหัสจับคู่ไม่ถูกต้องหรือหมดอายุ — ขอรหัสใหม่จาก HR"}   # error = guard นับ (กันเดารหัส)
    tok = secrets.token_urlsafe(32)
    r.cur.execute("UPDATE dbo.ec_kiosk_dev SET token_hash = ?, pair_code = NULL, paired_at = ?, last_seen = ? WHERE id = ?",
                  _th(tok), _p(_now()), _p(_now()), d["id"])
    return {"token": tok, "name": d["name"]}


@fn
def ec_kd_list(r, p_dev):
    d = _device(r, p_dev)
    if not d:
        return REVOKED
    return {"name": d["name"], "list": _kiosk_rows(r, d["id"])}


def _mine(r, d, cid):
    """สัญญานี้อยู่ในคิวของเครื่องนี้ไหม (ไม่อยู่ = ทำอะไรไม่ได้ · ตอบเหมือนกันทุกกรณี ไม่บอกว่ามีสัญญานี้หรือไม่)"""
    e = _emp(r, int(cid))
    return e if e and e.get("kiosk_for") == d["id"] and not e.get("accepted_at") else None


NOT_MINE = {"refused": "คนนี้ไม่อยู่ในคิวของเครื่องนี้แล้ว — ให้ HR ส่งเข้าเครื่องจากหน้า แท็บเล็ต ใน Akara Contract"}


@fn
def ec_kd_start(r, p_dev, p_id, p_force=False):
    d = _device(r, p_dev)
    if not d:
        return REVOKED
    if not _mine(r, d, p_id):
        return NOT_MINE
    try:
        t = _make_link(r, int(p_id), f"แท็บเล็ต: {d['name']}")
    except E as ex:
        return {"refused": str(ex)}
    k = _claim(r, int(p_id), d["name"], p_force, f"แท็บเล็ต: {d['name']}")
    return {**k, "token": t["token"]} if k.get("ok") else k


@fn
def ec_kd_beat(r, p_dev, p_id):
    d = _device(r, p_dev)
    if not d:
        return REVOKED
    return _claim(r, int(p_id), d["name"], False, f"แท็บเล็ต: {d['name']}") if _mine(r, d, p_id) else {"ok": False}


@fn
def ec_kd_release(r, p_dev, p_id):
    d = _device(r, p_dev)
    if not d:
        return REVOKED
    r.cur.execute("UPDATE dbo.ec_emp SET kiosk_device = NULL, kiosk_at = NULL WHERE contract_id = ? AND kiosk_device = ?", int(p_id), d["name"])
    return {"ok": True}


@fn
def ec_kd_dl(r, p_dev, p_id):
    """QR ดาวน์โหลดบนแท็บเล็ต — เฉพาะคนที่เพิ่งเซ็นภายใน 24 ชม. (เครื่องหายก็สร้างลิงก์ของคนอื่นไม่ได้ · ลิงก์ยังต้องใช้รหัสของพนักงาน)"""
    d = _device(r, p_dev)
    if not d:
        return REVOKED
    e = _mine(r, d, p_id)
    if not e:
        return NOT_MINE
    if not e.get("signed_at") or _dt(e["signed_at"]) < _now() - timedelta(hours=KIOSK_KEEP_H):
        return {"refused": "แสดง QR ได้เฉพาะคนที่เพิ่งเซ็นภายใน 24 ชั่วโมง — HR ส่งลิงก์ทาง LINE แทนได้"}
    return _make_dl(r, int(p_id), f"แท็บเล็ต: {d['name']}")


# ================================================================================ พนักงาน (ไม่ต้อง login)
def _by_token(r, token):
    t = str(token or "")
    if len(t) < 40:
        return None, None, None
    ensure(r)
    e = (r.rows(None, "SELECT * FROM dbo.ec_emp WHERE sign_token = ? OR dl_token = ?", t, t) or [None])[0]
    if not e:
        return None, None, None
    mode = "sign" if e.get("sign_token") == t else "dl"
    c = r.row("emp_contracts", "id = ?", e["contract_id"])
    return e, c, mode


BAD_LINK = {"error": "ลิงก์ไม่ถูกต้อง หรือ HR ส่งลิงก์ใหม่แทนแล้ว — ขอลิงก์ล่าสุดจาก HR"}


def _base(c, e, mode):
    return {"mode": mode, "name": _who(c), "position": c.get("position_th"), "start_date": _iso(c.get("start_date")),
            "signed": bool(e.get("signed_at")), "signed_at": _iso(e.get("signed_at")), "pin": bool(e.get("pin_hash"))}


@fn
def ec_emp_open(r, p_token, p_last5=None):
    """เปิดลิงก์: ไม่ส่งเนื้อสัญญาจนกว่าจะยืนยันเลขบัตร 5 ตัวท้าย (ลิงก์เซ็น) — ลิงก์ดาวน์โหลดใช้ ec_emp_download"""
    e, c, mode = _by_token(r, p_token)
    if not e or not c:
        return BAD_LINK
    if c["status"] == "cancelled":
        return {"gone": "สัญญาฉบับนี้ถูกยกเลิกแล้ว — ติดต่อ HR"}
    out = _base(c, e, mode)
    if mode == "dl" or e.get("signed_at"):
        return out
    exp = _dt(e.get("sign_exp"))
    if exp and exp < _now():
        return {**out, "expired": True}
    if c["status"] != "signed":
        return {"gone": "สัญญานี้ยังไม่พร้อมให้ลงนาม — ติดต่อ HR"}
    if p_last5 is None:
        return out
    lk = _locked(r, c["id"])
    if lk:
        return {**out, "locked": lk}
    if not _id_ok(c, p_last5):
        return {**out, **_fail(r, c["id"], "id")}
    if not e.get("opened_at"):
        r.cur.execute("UPDATE dbo.ec_emp SET opened_at = ? WHERE contract_id = ?", _p(_now()), c["id"])
        _log(r, c["id"], "opened", "พนักงาน")
    return {**out, "doc": doc_data(r, c)}


@fn
def ec_emp_sign(r, p_token, p_last5, p_sig, p_pin):
    e, c, mode = _by_token(r, p_token)
    if not e or not c or mode != "sign":
        return BAD_LINK
    if e.get("signed_at"):
        return {"done": True, **_base(c, e, mode)}
    exp = _dt(e.get("sign_exp"))
    if exp and exp < _now():
        return {"expired": True}
    if c["status"] != "signed":
        return {"gone": "สัญญานี้ยังไม่พร้อมให้ลงนาม — ติดต่อ HR"}
    lk = _locked(r, c["id"])
    if lk:
        return {"locked": lk}
    if not _id_ok(c, p_last5):
        return _fail(r, c["id"], "id")
    bad = pin_problem(p_pin)
    if bad:
        return {"pin_bad": bad}
    if re.sub(r"\D", "", str(p_last5)) == str(p_pin):
        return {"pin_bad": "อย่าใช้เลขเดียวกับเลขบัตรประชาชน 5 ตัวท้าย"}
    sig = str(p_sig or "")
    if not sig.startswith("data:image/png;base64,"):
        return {"sig_bad": "ยังไม่ได้เซ็นชื่อ"}
    try:
        raw = base64.b64decode(sig.split(",", 1)[1], validate=True)
    except Exception:
        return {"sig_bad": "ลายเซ็นเสีย ลองเซ็นใหม่"}
    if raw[:8] != b"\x89PNG\r\n\x1a\n" or len(raw) > 600_000:
        return {"sig_bad": "ลายเซ็นเสีย ลองเซ็นใหม่"}
    now = _now()
    r.cur.execute("""UPDATE dbo.ec_emp SET sig = ?, signed_at = ?, pin_hash = ?, pin_at = ?, kiosk_device = NULL, kiosk_at = NULL
                     WHERE contract_id = ? AND signed_at IS NULL""", sig, _p(now), _hash(str(p_pin)), _p(now), c["id"])
    r.cur.execute("DELETE FROM dbo.ec_emp_try WHERE contract_id = ?", c["id"])
    _log(r, c["id"], "signed", "พนักงาน")
    r.notify("พนักงานลงนามสัญญาจ้างแล้ว", f"{_who(c)} · {c.get('position_th') or ''}", None, f"/?econtract={c['id']}")
    return {"done": True, "name": _who(c), "signed_at": _iso(now)}


def _download(r, c, e):
    r.cur.execute("UPDATE dbo.ec_emp SET dl_count = ISNULL(dl_count, 0) + 1, last_dl = ? WHERE contract_id = ?", _p(_now()), c["id"])
    r.cur.execute("DELETE FROM dbo.ec_emp_try WHERE contract_id = ?", c["id"])
    _log(r, c["id"], "download", "พนักงาน")
    return {"ok": True, "name": _who(c), "doc": doc_data(r, c, e, full_id=True)}


@fn
def ec_emp_download(r, p_token, p_pin):
    e, c, mode = _by_token(r, p_token)
    if not e or not c or mode != "dl":
        return BAD_LINK
    if c["status"] == "cancelled":
        return {"gone": "สัญญาฉบับนี้ถูกยกเลิกแล้ว — ติดต่อ HR"}
    if not e.get("pin_hash"):
        return {"setpin": True}
    lk = _locked(r, c["id"])
    if lk:
        return {"locked": lk}
    if not _check(p_pin, e["pin_hash"]):
        return _fail(r, c["id"], "pin")
    return _download(r, c, e)


@fn
def ec_emp_setpin(r, p_token, p_last5, p_pin):
    """ตั้งรหัสใหม่หลัง HR ล้างให้ (ลืมรหัส) — ยืนยันด้วยเลขบัตร 5 ตัวท้าย แล้วดาวน์โหลดต่อได้เลย"""
    e, c, mode = _by_token(r, p_token)
    if not e or not c or mode != "dl":
        return BAD_LINK
    if e.get("pin_hash"):
        return {"has_pin": True}
    lk = _locked(r, c["id"])
    if lk:
        return {"locked": lk}
    if not _id_ok(c, p_last5):
        return _fail(r, c["id"], "id")
    bad = pin_problem(p_pin) or ("อย่าใช้เลขเดียวกับเลขบัตรประชาชน 5 ตัวท้าย" if re.sub(r"\D", "", str(p_last5)) == str(p_pin) else None)
    if bad:
        return {"pin_bad": bad}
    r.cur.execute("UPDATE dbo.ec_emp SET pin_hash = ?, pin_at = ? WHERE contract_id = ?", _hash(str(p_pin)), _p(_now()), c["id"])
    _log(r, c["id"], "pin_set", "พนักงาน")
    return _download(r, c, {**e, "pin_hash": "x"})


def signed_rows(r, code=None):
    """สัญญาที่พนักงานลงนามแล้ว + HR รับเรื่องแล้ว + มีรหัสพนักงาน — สำหรับแฟ้มพนักงาน (annual.py)"""
    ensure(r)
    w, a = ("AND UPPER(LTRIM(RTRIM(c.emp_code))) = ?", [code]) if code else ("", [])
    return r.rows(None, f"""SELECT c.id, c.emp_code, c.position_th, c.start_date, e.signed_at FROM dbo.emp_contracts c
                           JOIN dbo.ec_emp e ON e.contract_id = c.id
                           WHERE e.signed_at IS NOT NULL AND e.accepted_at IS NOT NULL AND c.status = N'signed' AND NULLIF(LTRIM(RTRIM(c.emp_code)), N'') IS NOT NULL {w}""", *a)


def emp_row(r, cid):
    ensure(r)
    return _emp(r, cid)

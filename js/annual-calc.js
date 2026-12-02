// ===== AKARA People Connect (/connect) — อัปเดตข้อมูลประจำปี — กติกาที่ใช้ร่วมกันระหว่างหน้าพนักงาน หน้า HR และเทส =====
// user 2026-12-02 · pure (ไม่มี DOM/ไม่ import app.js) · เทส test/annual.test.js
// ฝั่ง server (azure-app/annual.py) ตรวจซ้ำอีกชั้น — แก้กติกาที่นี่ต้องแก้ที่นั่นด้วย (pvdGate / benefCheck / lyCheck)

export const FORMS = [      // ลำดับ/ชื่อตามแบบที่ user ร่างไว้ (2026-12-02) — สมัคร PVD เพิ่มเป็นข้อ 3
  { key: "benef_co", title: "ผู้รับผลประโยชน์สวัสดิการบริษัท", en: "Company welfare beneficiaries", doc: "AKR-OHR-FM-028" },
  { key: "ly01", title: "ค่าลดหย่อนภาษี (ล.ย.01)", en: "Tax deductions", doc: "ล.ย.01" },
  { key: "pvd_apply", title: "สมัครกองทุนสำรองเลี้ยงชีพ", en: "Join the provident fund", doc: "AKR-OHR-FM-020", pvd: true },
  { key: "pvd_rate", title: "อัตราเงินสะสมกองทุนสำรองเลี้ยงชีพ", en: "PVD contribution rate", doc: "AKR-OHR-FM-020", pvd: true },
  { key: "pvd_benef", title: "ผู้รับผลประโยชน์กองทุนสำรองเลี้ยงชีพ", en: "PVD beneficiaries", doc: "AKR-OHR-FM-020", pvd: true },
];
export const FORM_TITLE = Object.fromEntries(FORMS.map(f => [f.key, f.title]));
export const PVD_REQ = { pvd_apply: "apply", pvd_benef: "beneficiary", pvd_rate: "rate" };
export const STATUS_TH = { submitted: "ส่งแล้ว · รอ HR ตรวจ", accepted: "HR รับเรื่องแล้ว", received: "HR รับเอกสารตัวจริงแล้ว",
  pending_approval: "รอคณะกรรมการกองทุนลงนาม", approved: "อนุมัติแล้ว", sent: "ส่งบริษัทจัดการกองทุนแล้ว",
  rejected: "ส่งกลับให้แก้ไข", cancelled: "ยกเลิก · ใช้ฉบับใหม่แทน" };
export const RELATIONS = ["บิดา", "มารดา", "คู่สมรส", "บุตร", "พี่น้อง", "ญาติ"];

const iso = d => (d ? String(d).slice(0, 10) : "");
const addDays = (d, n) => new Date(Date.parse(iso(d) + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const probationEnd = join => (join ? addDays(join, 118) : "");          // วันที่ 119 นับวันเริ่มงานเป็นวันที่ 1

// ---------------------------------------------------------------- กองทุนสำรองเลี้ยงชีพ: ใครกดปุ่มไหนได้
// pvd = { status: active|pending|left|declined|null, no_rejoin, emp_rate } · join = วันเริ่มงาน · today = YYYY-MM-DD
// ลาออกจากกองทุนระหว่างเป็นพนักงาน = สมัครใหม่ไม่ได้ ต้องเข้ากองทุนสงเคราะห์ลูกจ้าง (user 2026-11-13)
// คืน { ok, level: ok|warn|block, title, msg } — block = ส่งไม่ได้ · warn = เตือนแล้วไปต่อได้
export function pvdGate(form, pvd, join, today) {
  const st = pvd?.status || null, rate = pvd?.emp_rate != null ? Math.round(Number(pvd.emp_rate) * 100) : null;
  const barred = !!pvd?.no_rejoin || st === "left";
  const ok = { ok: true, level: "ok", title: "", msg: "" };
  if (form === "pvd_apply") {
    if (st === "active") return { ok: false, level: "block", title: "ท่านเป็นสมาชิกกองทุนอยู่แล้ว",
      msg: `ไม่ต้องสมัครใหม่${rate ? ` · อัตราเงินสะสมปัจจุบัน ${rate}%` : ""} — ถ้าต้องการเปลี่ยนผู้รับผลประโยชน์หรืออัตราเงินสะสม ใช้ปุ่มเปลี่ยนแปลงแทน` };
    if (st === "pending") return { ok: false, level: "block", title: "ใบสมัครของท่านอยู่ระหว่างดำเนินการ",
      msg: "HR ได้รับใบสมัครแล้ว รอบริษัทจัดการกองทุนรับเป็นสมาชิก ไม่ต้องสมัครซ้ำ" };
    if (barred) return { ok: false, level: "block", title: "สมัครกองทุนสำรองเลี้ยงชีพไม่ได้",
      msg: "ท่านเคยลาออกจากกองทุนสำรองเลี้ยงชีพระหว่างเป็นพนักงาน ตามระเบียบสมัครใหม่ไม่ได้ — ท่านอยู่ในกองทุนสงเคราะห์ลูกจ้างแทน หากมีข้อสงสัยติดต่อ HR" };
    const pe = probationEnd(join);
    if (pe && today < pe) return { ok: false, level: "block", title: "ยังไม่พ้นทดลองงาน",
      msg: `สมัครได้ตั้งแต่พ้นทดลองงาน (วันที่ ${thDate(pe)}) เป็นต้นไป` };
    if (st === "declined") return { ok: true, level: "warn", title: "ท่านเคยแจ้งไม่สมัครไว้",
      msg: "ถ้าต้องการสมัครตอนนี้ กด “สมัคร” เพื่อกรอกใบสมัครได้เลย" };
    return ok;
  }
  if (form === "pvd_benef" || form === "pvd_rate") {
    if (st === "active") return ok;
    if (st === "pending") return { ok: true, level: "warn", title: "ใบสมัครของท่านยังรอบริษัทจัดการรับเป็นสมาชิก",
      msg: "แจ้งเปลี่ยนได้ แต่จะมีผลหลังเป็นสมาชิกแล้ว" };
    if (barred) return { ok: false, level: "block", title: "ท่านไม่ได้เป็นสมาชิกกองทุนสำรองเลี้ยงชีพ",
      msg: "ท่านลาออกจากกองทุนแล้ว จึงเปลี่ยนแปลงไม่ได้ — ผู้รับประโยชน์ของกองทุนสงเคราะห์ลูกจ้างแจ้งด้วยแบบ สกล.5 กับ HR" };
    return { ok: false, level: "block", title: "ท่านยังไม่ได้เป็นสมาชิกกองทุนสำรองเลี้ยงชีพ",
      msg: "ต้องสมัครเป็นสมาชิกก่อน — ใช้ปุ่ม “สมัครกองทุนสำรองเลี้ยงชีพ” (ผู้รับผลประโยชน์และอัตราเงินสะสมกรอกในใบสมัครได้เลย)" };
  }
  return ok;
}

// ---------------------------------------------------------------- ผู้รับผลประโยชน์ (ทั้งบริษัทและ PVD: 1–3 คน รวม 100%)
export function benefCheck(list, max = 3) {
  const bs = (list || []).filter(b => (b.name || "").trim() || (b.relation || "").trim() || +b.percent);
  if (!bs.length) return "กรุณาระบุผู้รับผลประโยชน์อย่างน้อย 1 คน";
  if (bs.length > max) return `ระบุได้ไม่เกิน ${max} คน`;
  for (const [i, b] of bs.entries()) {
    if (!(b.name || "").trim()) return `คนที่ ${i + 1}: กรุณากรอกชื่อ-นามสกุล`;
    if (!(b.relation || "").trim()) return `คนที่ ${i + 1}: กรุณาระบุความสัมพันธ์`;
    if (!(+b.percent > 0)) return `คนที่ ${i + 1}: กรุณาระบุส่วนแบ่ง (%)`;
  }
  const sum = Math.round(bs.reduce((s, b) => s + (+b.percent || 0), 0) * 100) / 100;
  if (sum !== 100) return `ส่วนแบ่งรวมกันต้องเท่ากับ 100% (ตอนนี้ ${sum}%)`;
  return "";
}

// ---------------------------------------------------------------- ล.ย.01
// รายการและวงเงินตามประกาศปีภาษี 2569 (สรุปจาก krungsri.com 24 พ.ย. 2569 และ thairath.co.th 27 พ.ย. 2569) —
// ปีถัดไปอาจเปลี่ยน: HR ปิดรายการที่ไม่ใช้แล้วได้ในหน้าตั้งค่า (af_settings ly_off) โดยไม่ต้องแก้โค้ด
// kind: amount (บาท) · count (คน) · auto (บริษัทมีข้อมูลแล้ว ไม่ต้องกรอก/แนบ)
// docs = เอกสารที่ต้องแนบ (แสดงในคู่มือและข้างช่องแนบ)
export const LY_GROUPS = [
  { key: "family", title: "ครอบครัว" },
  { key: "ins", title: "ประกัน" },
  { key: "save", title: "เงินออมและการลงทุน" },
  { key: "home", title: "ที่อยู่อาศัยและอื่น ๆ" },
  { key: "donate", title: "เงินบริจาค" },
];
export const LY_ITEMS = [
  { key: "spouse", g: "family", kind: "auto-spouse", label: "คู่สมรสไม่มีเงินได้", cap: "60,000 บาท",
    note: "ได้เมื่อจดทะเบียนสมรส และคู่สมรสไม่มีเงินได้ตลอดปีภาษี", docs: ["สำเนาทะเบียนสมรส", "สำเนาบัตรประชาชนคู่สมรส"] },
  { key: "child", g: "family", kind: "count", label: "บุตร (คนที่ 1 หรือเกิดก่อนปี 2561)", cap: "คนละ 30,000 บาท", per: 30000,
    note: "อายุไม่เกิน 20 ปี หรือไม่เกิน 25 ปีและยังเรียนอยู่ · ต่างฝ่ายต่างหักได้คนละครึ่งถ้าคู่สมรสมีเงินได้",
    docs: ["สำเนาสูติบัตรบุตร", "หนังสือรับรองการศึกษา (บุตรอายุ 20–25 ปี)"] },
  { key: "child2", g: "family", kind: "count", label: "บุตรคนที่ 2 เป็นต้นไป ที่เกิดตั้งแต่ปี 2561", cap: "คนละ 60,000 บาท", per: 60000,
    note: "", docs: ["สำเนาสูติบัตรบุตรทุกคน (เพื่อดูลำดับบุตร)"] },
  { key: "prenatal", g: "family", kind: "amount", label: "ค่าฝากครรภ์และคลอดบุตร", cap: "ไม่เกิน 60,000 บาท ต่อการตั้งครรภ์", max: 60000,
    note: "", docs: ["ใบเสร็จรับเงินจากสถานพยาบาล"] },
  { key: "parents", g: "family", kind: "parents", label: "อุปการะเลี้ยงดูบิดามารดา", cap: "คนละ 30,000 บาท (ไม่เกิน 4 คน)", per: 30000,
    note: "บิดามารดาอายุ 60 ปีขึ้นไป เงินได้ไม่เกิน 30,000 บาท/ปี · พี่น้องใช้สิทธิซ้ำคนเดียวกันไม่ได้",
    docs: ["หนังสือรับรองการหักลดหย่อนค่าอุปการะเลี้ยงดูบิดามารดา (ล.ย.03)", "สำเนาบัตรประชาชนบิดา/มารดา"] },
  { key: "disabled", g: "family", kind: "count", label: "อุปการะเลี้ยงดูคนพิการหรือทุพพลภาพ", cap: "คนละ 60,000 บาท", per: 60000,
    note: "ผู้พิการมีบัตรประจำตัวคนพิการ และเงินได้ไม่เกิน 30,000 บาท/ปี",
    docs: ["หนังสือรับรองการเป็นผู้อุปการะ (ล.ย.04)", "สำเนาบัตรประจำตัวคนพิการ"] },
  { key: "sso", g: "ins", kind: "auto", label: "เงินสมทบประกันสังคม", cap: "ไม่เกิน 10,500 บาท", note: "บริษัทหักให้อัตโนมัติจากเงินเดือน ไม่ต้องกรอก", docs: [] },
  { key: "life", g: "ins", kind: "amount", label: "เบี้ยประกันชีวิต / สะสมทรัพย์ (ของตนเอง)", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "กรมธรรม์คุ้มครอง 10 ปีขึ้นไป กับบริษัทประกันในไทย · รวมกับเบี้ยประกันสุขภาพตนเองไม่เกิน 100,000",
    docs: ["หนังสือรับรองการชำระเบี้ยประกัน หรือใบเสร็จค่าเบี้ยงวดล่าสุด", "หน้ากรมธรรม์ที่แสดงระยะเวลาคุ้มครอง"] },
  { key: "spouse_life", g: "ins", kind: "amount", label: "เบี้ยประกันชีวิตของคู่สมรสที่ไม่มีเงินได้", cap: "ไม่เกิน 10,000 บาท", max: 10000,
    note: "", docs: ["หนังสือรับรองการชำระเบี้ยประกันของคู่สมรส"] },
  { key: "health", g: "ins", kind: "amount", label: "เบี้ยประกันสุขภาพ (ของตนเอง)", cap: "ไม่เกิน 25,000 บาท", max: 25000,
    note: "รวมกับเบี้ยประกันชีวิตไม่เกิน 100,000", docs: ["หนังสือรับรองการชำระเบี้ยประกันสุขภาพ"] },
  { key: "parent_health", g: "ins", kind: "amount", label: "เบี้ยประกันสุขภาพบิดามารดา", cap: "ไม่เกิน 15,000 บาท", max: 15000,
    note: "บิดามารดามีเงินได้ไม่เกิน 30,000 บาท/ปี · พี่น้องจ่ายร่วมกันให้เฉลี่ยตามจำนวนคนที่จ่าย", docs: ["หนังสือรับรองการชำระเบี้ยประกันสุขภาพบิดามารดา"] },
  { key: "pension", g: "save", kind: "amount", label: "เบี้ยประกันชีวิตแบบบำนาญ", cap: "15% ของเงินได้ ไม่เกิน 200,000 บาท", max: 200000, ret: true,
    note: "นับรวมกลุ่มเงินออมเพื่อเกษียณไม่เกิน 500,000", docs: ["หนังสือรับรองการชำระเบี้ยประกันแบบบำนาญ"] },
  { key: "pvd", g: "save", kind: "auto", label: "เงินสะสมกองทุนสำรองเลี้ยงชีพ", cap: "15% ของค่าจ้าง", note: "บริษัทหักให้อัตโนมัติ ไม่ต้องกรอก", docs: [] },
  { key: "rmf", g: "save", kind: "amount", seller: true, label: "กองทุนรวมเพื่อการเลี้ยงชีพ (RMF)", cap: "30% ของเงินได้ ไม่เกิน 500,000 บาท", max: 500000, ret: true,
    note: "นับรวมกลุ่มเงินออมเพื่อเกษียณไม่เกิน 500,000", docs: ["หลักฐานการซื้อหน่วยลงทุน / หนังสือรับรองจาก บลจ."] },
  { key: "nsf", g: "save", kind: "amount", label: "กองทุนการออมแห่งชาติ (กอช.)", cap: "ไม่เกิน 30,000 บาท", max: 30000, ret: true,
    note: "", docs: ["หลักฐานการส่งเงินสะสม กอช."] },
  { key: "thaiesg", g: "save", kind: "amount", seller: true, label: "กองทุน Thai ESG / Thai ESGX (เงินลงทุนใหม่)", cap: "30% ของเงินได้ ไม่เกิน 300,000 บาท", max: 300000,
    note: "ถือครองอย่างน้อย 5 ปี · ตรวจประกาศสรรพากรว่าปีภาษีนี้ยังลดหย่อนได้", docs: ["หลักฐานการซื้อหน่วยลงทุน / หนังสือรับรองจาก บลจ."] },
  { key: "esgx_ltf", g: "save", kind: "amount", seller: true, label: "Thai ESGX จากการสับเปลี่ยน LTF", cap: "ไม่เกิน 50,000 บาท ต่อปี", max: 50000,
    note: "เฉพาะผู้ที่สับเปลี่ยน LTF ในปี 2568", docs: ["หนังสือรับรองการสับเปลี่ยนจาก บลจ."] },
  { key: "home_loan", g: "home", kind: "amount", label: "ดอกเบี้ยเงินกู้ซื้อ/สร้างที่อยู่อาศัย", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "", docs: ["หนังสือรับรองดอกเบี้ยจากธนาคาร หรือสัญญากู้ + ตารางผ่อนชำระ"] },
  { key: "solar", g: "home", kind: "amount", label: "ติดตั้งโซลาร์รูฟท็อปบนที่อยู่อาศัย", cap: "ไม่เกิน 200,000 บาท (ใช้สิทธิได้ครั้งเดียว)", max: 200000,
    note: "ระบบออนกริดไม่เกิน 10 kWp ติดตั้งและเชื่อมต่อระบบไฟฟ้าแล้ว", docs: ["ใบกำกับภาษีอิเล็กทรอนิกส์ (e-Tax Invoice)", "หลักฐานการเชื่อมต่อระบบไฟฟ้า"] },
  { key: "social_ent", g: "home", kind: "amount", label: "เงินลงทุนในวิสาหกิจเพื่อสังคม", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "", docs: ["หลักฐานการลงทุน"] },
  { key: "art", g: "home", kind: "amount", label: "ค่าซื้องานศิลปะ (ศิลปินที่ขึ้นทะเบียน)", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "", docs: ["ใบเสร็จ / ใบกำกับภาษีเต็มรูปที่ระบุชื่อและเลขผู้เสียภาษีของผู้ซื้อ"] },
  { key: "donate_edu", g: "donate", kind: "amount", label: "บริจาคเพื่อการศึกษา การกีฬา โรงพยาบาลรัฐ (หักได้ 2 เท่า)", cap: "ไม่เกิน 10% ของเงินได้หลังหักลดหย่อน",
    note: "ส่วนใหญ่ต้องผ่านระบบ e-Donation", docs: ["ใบอนุโมทนาบัตร / หลักฐาน e-Donation"] },
  { key: "donate", g: "donate", kind: "amount", spec: true, label: "เงินบริจาคทั่วไป", cap: "ไม่เกิน 10% ของเงินได้หลังหักลดหย่อน",
    note: "บริจาควัด/มูลนิธิ ต้องผ่าน e-Donation (แจ้งเลขบัตรประชาชนตอนบริจาค)", docs: ["ใบอนุโมทนาบัตร / หลักฐาน e-Donation"] },
  { key: "donate_party", g: "donate", kind: "amount", label: "บริจาคพรรคการเมือง", cap: "ไม่เกิน 10,000 บาท", max: 10000,
    note: "", docs: ["หลักฐานการบริจาค"] },
];
export const LY = Object.fromEntries(LY_ITEMS.map(i => [i.key, i]));
export const MARITAL = [["single", "โสด"], ["married", "สมรส"], ["widowed", "หม้าย"]];
export const MARRIAGE = [["all_year", "สมรสและอยู่ร่วมกันตลอดปีภาษี"], ["married_in_year", "สมรสระหว่างปีภาษี"],
  ["divorced_in_year", "หย่าระหว่างปีภาษี"], ["died_in_year", "คู่สมรสตายระหว่างปีภาษี"]];
export const PARENTS = [["f", "บิดา (ของผู้มีเงินได้)"], ["m", "มารดา (ของผู้มีเงินได้)"], ["sf", "บิดาของคู่สมรสที่ไม่มีเงินได้"], ["sm", "มารดาของคู่สมรสที่ไม่มีเงินได้"]];

const num = v => { const n = Number(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
// รายการที่พนักงานขอใช้สิทธิ์ (ต้องแนบไฟล์) — p = payload ของ ล.ย.01
export function lyClaimed(p, off = []) {
  const out = [];
  for (const it of LY_ITEMS) {
    if (off.includes(it.key)) continue;
    const v = p?.items?.[it.key];
    if (it.kind === "auto-spouse") { if (p?.marital === "married" && p?.spouse_income === "no") out.push(it.key); continue; }
    if (it.kind === "parents") { if ((v || []).length) out.push(it.key); continue; }
    if (it.kind === "count" || it.kind === "amount") { if (num(v) > 0) out.push(it.key); }
  }
  return out;
}
export function validThaiId(s) {
  if (!/^\d{13}$/.test(s || "")) return false;
  let sum = 0; for (let i = 0; i < 12; i++) sum += +s[i] * (13 - i);
  return (11 - sum % 11) % 10 === +s[12];
}
// ตรวจก่อนส่ง — files = { itemKey: [fileId…] } · คืนข้อความผิดข้อแรก หรือ ""
// keepTaxId = แก้ฉบับเดิมโดยไม่พิมพ์เลขใหม่ (server ใช้เลขเดิม)
export function lyCheck(p, files = {}, off = [], { keepTaxId = false } = {}) {
  if (!(keepTaxId && !p?.tax_id) && !validThaiId(String(p?.tax_id || "").replace(/\D/g, ""))) return "เลขประจำตัวผู้เสียภาษี (เลขบัตรประชาชน 13 หลัก) ไม่ถูกต้อง";
  if (!MARITAL.some(([k]) => k === p.marital)) return "กรุณาเลือกสถานภาพ";
  if (p.marital === "married" && !["yes", "no"].includes(p.spouse_income)) return "กรุณาระบุว่าคู่สมรสมีเงินได้หรือไม่";
  if (p.marital === "married" && !MARRIAGE.some(([k]) => k === p.marriage)) return "กรุณาเลือกสถานภาพการสมรส";
  for (const it of LY_ITEMS) {
    const v = p.items?.[it.key];
    if (it.kind === "amount" && v != null && v !== "" && (num(v) < 0 || !isFinite(Number(String(v).replace(/,/g, ""))))) return `${it.label}: จำนวนเงินไม่ถูกต้อง`;
    if (it.kind === "amount" && it.max && num(v) > it.max) return `${it.label}: เกินวงเงิน ${it.cap}`;
    if (it.kind === "count" && v != null && v !== "" && (!Number.isInteger(num(v)) || num(v) < 0 || num(v) > 20)) return `${it.label}: จำนวนคนไม่ถูกต้อง`;
    if (it.seller && num(v) > 0 && !(p.sellers?.[it.key] || "").trim()) return `${it.label}: กรุณาระบุชื่อผู้ขายหน่วยลงทุน (บลจ./ธนาคาร)`;
    if (it.spec && num(v) > 0 && !(p.donate_spec || "").trim()) return `${it.label}: กรุณาระบุว่าบริจาคให้ที่ไหน`;
  }
  if (num(p.items?.spouse_life) > 0 && !(p.marital === "married" && p.spouse_income === "no")) return "เบี้ยประกันชีวิตคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้";
  const sp = (p.items?.parents || []).filter(k => k === "sf" || k === "sm");
  if (sp.length && !(p.marital === "married" && p.spouse_income === "no")) return "บิดามารดาของคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้";
  if (num(p.items?.life) + num(p.items?.health) > 100000) return "เบี้ยประกันชีวิต + ประกันสุขภาพของตนเอง รวมกันไม่เกิน 100,000 บาท";
  for (const k of lyClaimed(p, off)) if (!(files[k] || []).length) return `${LY[k].label}: กรุณาแนบหลักฐาน`;
  return "";
}
// ยอดลดหย่อนโดยประมาณ (แสดงให้พนักงานดู — ไม่คิดเพดาน % ของเงินได้ เพราะหน้านี้ไม่มีเงินเดือน)
export function lyEstimate(p, off = []) {
  let t = 0;
  for (const k of lyClaimed(p, off)) {
    const it = LY[k], v = p.items?.[k];
    if (it.kind === "auto-spouse") t += 60000;
    else if (it.kind === "parents") t += (v || []).length * 30000;
    else if (it.kind === "count") t += num(v) * it.per;
    else if (k === "donate_edu") t += num(v) * 2;
    else t += it.max ? Math.min(num(v), it.max) : num(v);
  }
  return t;
}

// ---------------------------------------------------------------- อื่น ๆ
const TH_M = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
export function thDate(d) { const s = iso(d); if (!s) return ""; const [y, m, dd] = s.split("-").map(Number); return `${dd} ${TH_M[m - 1]} ${y + 543}`; }
// ปีภาษีที่แจ้ง: ต.ค.–ธ.ค. = ปีหน้า (รอบแจ้งประจำปีทำปลายปีเพื่อใช้ปีถัดไป) — HR กำหนดเองได้ในตั้งค่า
export const defaultTaxYear = today => { const [y, m] = iso(today).split("-").map(Number); return (m >= 10 ? y + 1 : y) + 543; };

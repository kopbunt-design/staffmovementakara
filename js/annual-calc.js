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
    // ไม่บอกวันที่ (user 2026-12-03: กลัวไม่ตรงกับที่ฝ่ายสรรหาแจ้งพนักงาน)
    if (pe && today < pe) return { ok: false, level: "block", title: "ยังไม่พ้นทดลองงาน",
      msg: "สมัครกองทุนสำรองเลี้ยงชีพได้เมื่อพ้นทดลองงานแล้ว — สอบถามเพิ่มเติมติดต่อฝ่ายทรัพยากรบุคคล" };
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
// kind: amount (บาท ช่องเดียว) · lines (หลายรายการ + ยอดแต่ละรายการ — user 2026-12-02 "บวกๆ") · children · parents (รายคน + เลขบัตร)
//       count (คน) · auto (บริษัทมีข้อมูลแล้ว) · na (แสดงแต่เลือกไม่ได้) · auto-spouse
// docs = เอกสารที่ต้องแนบ (แสดงในคู่มือและข้างช่องแนบ)
// เปลี่ยน 2026-12-02 (user): บุตรใส่รายคน (วันเกิด + เลขบัตร → ระบบนับลำดับ/สิทธิ์เอง) · บิดามารดาใส่ชื่อ + เลขบัตร ·
// เบี้ยประกัน / RMF / Thai ESG / ดอกเบี้ยบ้าน / บริจาค เพิ่มได้หลายรายการพร้อมยอด · ลบค่าฝากครรภ์ · กอช. เลือกไม่ได้
export const LY_GROUPS = [
  { key: "family", title: "ครอบครัว" },
  { key: "ins", title: "ประกัน" },
  { key: "save", title: "เงินออมและการลงทุน" },
  { key: "home", title: "ที่อยู่อาศัยและอื่น ๆ" },
  { key: "donate", title: "เงินบริจาค" },
];
// คอลัมน์ของรายการแบบ lines: [ชื่อช่อง, หัวข้อ, ตัวอย่าง] — ยอดเงินมีทุกแถวเสมอ (amount)
export const LINE_COLS = {
  ins: [["name", "บริษัทประกัน", "เช่น AIA, เมืองไทยประกันชีวิต"], ["ref", "เลขที่กรมธรรม์", "ถ้ามี"]],
  fund: [["name", "ชื่อกองทุน / บลจ. ที่ซื้อ", "เช่น KFRMF / บลจ.กรุงศรี"]],
  bank: [["name", "ธนาคาร / ผู้ให้กู้", "เช่น ธนาคารออมสิน"], ["ref", "เลขที่สัญญา", "ถ้ามี"]],
  donee: [["name", "ผู้รับบริจาค", "เช่น โรงพยาบาลพิจิตร"]],
};
export const LY_ITEMS = [
  { key: "spouse", g: "family", kind: "auto-spouse", label: "คู่สมรสไม่มีเงินได้", cap: "60,000 บาท",
    note: "ได้เมื่อจดทะเบียนสมรส และคู่สมรสไม่มีเงินได้ตลอดปีภาษี", docs: ["สำเนาทะเบียนสมรส", "สำเนาบัตรประชาชนคู่สมรส"] },
  { key: "children", g: "family", kind: "children", label: "บุตร", cap: "คนที่ 1 = 30,000 · คนที่ 2 ขึ้นไปที่เกิดตั้งแต่ปี 2561 = คนละ 60,000",
    note: "ใส่บุตรทุกคนเรียงตามจริง (รวมคนที่อายุเกินแล้ว) เพื่อนับลำดับ · ใช้สิทธิ์ได้เมื่ออายุไม่เกิน 20 ปี หรือไม่เกิน 25 ปีและยังเรียนอยู่ · ต่างฝ่ายต่างหักได้คนละครึ่งถ้าคู่สมรสมีเงินได้",
    docs: ["สำเนาสูติบัตรบุตรทุกคน (เพื่อดูลำดับบุตร)", "หนังสือรับรองการศึกษา (บุตรอายุ 20–25 ปี)"] },
  { key: "parents", g: "family", kind: "parents", label: "อุปการะเลี้ยงดูบิดามารดา", cap: "คนละ 30,000 บาท (ไม่เกิน 4 คน)", per: 30000,
    note: "บิดามารดาอายุ 60 ปีขึ้นไป เงินได้ไม่เกิน 30,000 บาท/ปี · พี่น้องใช้สิทธิซ้ำคนเดียวกันไม่ได้",
    docs: ["หนังสือรับรองการหักลดหย่อนค่าอุปการะเลี้ยงดูบิดามารดา (ล.ย.03)", "สำเนาบัตรประชาชนบิดา/มารดา"] },
  { key: "disabled", g: "family", kind: "count", label: "อุปการะเลี้ยงดูคนพิการหรือทุพพลภาพ", cap: "คนละ 60,000 บาท", per: 60000,
    note: "ผู้พิการมีบัตรประจำตัวคนพิการ และเงินได้ไม่เกิน 30,000 บาท/ปี",
    docs: ["หนังสือรับรองการเป็นผู้อุปการะ (ล.ย.04)", "สำเนาบัตรประจำตัวคนพิการ"] },
  { key: "sso", g: "ins", kind: "auto", label: "เงินสมทบประกันสังคม", cap: "ไม่เกิน 10,500 บาท", note: "บริษัทหักให้อัตโนมัติจากเงินเดือน ไม่ต้องกรอก", docs: [] },
  { key: "life", g: "ins", kind: "lines", cols: "ins", label: "เบี้ยประกันชีวิต / สะสมทรัพย์ (ของตนเอง)", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "กรมธรรม์คุ้มครอง 10 ปีขึ้นไป กับบริษัทประกันในไทย · รวมกับเบี้ยประกันสุขภาพตนเองไม่เกิน 100,000",
    docs: ["หนังสือรับรองการชำระเบี้ยประกัน หรือใบเสร็จค่าเบี้ยงวดล่าสุด", "หน้ากรมธรรม์ที่แสดงระยะเวลาคุ้มครอง"] },
  { key: "spouse_life", g: "ins", kind: "lines", cols: "ins", label: "เบี้ยประกันชีวิตของคู่สมรสที่ไม่มีเงินได้", cap: "ไม่เกิน 10,000 บาท", max: 10000,
    note: "", docs: ["หนังสือรับรองการชำระเบี้ยประกันของคู่สมรส"] },
  { key: "health", g: "ins", kind: "lines", cols: "ins", label: "เบี้ยประกันสุขภาพ (ของตนเอง)", cap: "ไม่เกิน 25,000 บาท", max: 25000,
    note: "รวมกับเบี้ยประกันชีวิตไม่เกิน 100,000", docs: ["หนังสือรับรองการชำระเบี้ยประกันสุขภาพ"] },
  { key: "parent_health", g: "ins", kind: "lines", cols: "ins", label: "เบี้ยประกันสุขภาพบิดามารดา", cap: "ไม่เกิน 15,000 บาท", max: 15000,
    note: "บิดามารดามีเงินได้ไม่เกิน 30,000 บาท/ปี · พี่น้องจ่ายร่วมกันให้เฉลี่ยตามจำนวนคนที่จ่าย", docs: ["หนังสือรับรองการชำระเบี้ยประกันสุขภาพบิดามารดา"] },
  { key: "pension", g: "save", kind: "lines", cols: "ins", label: "เบี้ยประกันชีวิตแบบบำนาญ", cap: "15% ของเงินได้ ไม่เกิน 200,000 บาท", max: 200000, ret: true,
    note: "นับรวมกลุ่มเงินออมเพื่อเกษียณไม่เกิน 500,000", docs: ["หนังสือรับรองการชำระเบี้ยประกันแบบบำนาญ"] },
  { key: "pvd", g: "save", kind: "auto", label: "เงินสะสมกองทุนสำรองเลี้ยงชีพ", cap: "15% ของค่าจ้าง", note: "บริษัทหักให้อัตโนมัติ ไม่ต้องกรอก", docs: [] },
  { key: "rmf", g: "save", kind: "lines", cols: "fund", label: "กองทุนรวมเพื่อการเลี้ยงชีพ (RMF)", cap: "30% ของเงินได้ ไม่เกิน 500,000 บาท", max: 500000, ret: true,
    note: "นับรวมกลุ่มเงินออมเพื่อเกษียณไม่เกิน 500,000", docs: ["หลักฐานการซื้อหน่วยลงทุน / หนังสือรับรองจาก บลจ."] },
  { key: "nsf", g: "save", kind: "na", label: "กองทุนการออมแห่งชาติ (กอช.)", cap: "ไม่เกิน 30,000 บาท",
    note: "พนักงานบริษัทเป็นผู้ประกันตนมาตรา 33 จึงเป็นสมาชิก กอช. ไม่ได้ — รายการนี้ใช้ไม่ได้", docs: [] },
  { key: "thaiesg", g: "save", kind: "lines", cols: "fund", label: "กองทุน Thai ESG / Thai ESGX (เงินลงทุนใหม่)", cap: "30% ของเงินได้ ไม่เกิน 300,000 บาท", max: 300000,
    note: "ถือครองอย่างน้อย 5 ปี · ตรวจประกาศสรรพากรว่าปีภาษีนี้ยังลดหย่อนได้", docs: ["หลักฐานการซื้อหน่วยลงทุน / หนังสือรับรองจาก บลจ."] },
  { key: "esgx_ltf", g: "save", kind: "lines", cols: "fund", label: "Thai ESGX จากการสับเปลี่ยน LTF", cap: "ไม่เกิน 50,000 บาท ต่อปี", max: 50000,
    note: "เฉพาะผู้ที่สับเปลี่ยน LTF ในปี 2568", docs: ["หนังสือรับรองการสับเปลี่ยนจาก บลจ."] },
  { key: "home_loan", g: "home", kind: "lines", cols: "bank", label: "ดอกเบี้ยเงินกู้ซื้อ/สร้างที่อยู่อาศัย", cap: "ไม่เกิน 100,000 บาท (ยอดดอกเบี้ยทั้งปี)", max: 100000,
    note: "ใส่ยอดดอกเบี้ยที่จ่ายทั้งปี (ไม่ใช่ยอดผ่อนเงินต้น) แยกตามธนาคาร", docs: ["หนังสือรับรองดอกเบี้ยจากธนาคาร หรือสัญญากู้ + ตารางผ่อนชำระ"] },
  { key: "solar", g: "home", kind: "amount", label: "ติดตั้งโซลาร์รูฟท็อปบนที่อยู่อาศัย", cap: "ไม่เกิน 200,000 บาท (ใช้สิทธิได้ครั้งเดียว)", max: 200000,
    note: "ระบบออนกริดไม่เกิน 10 kWp ติดตั้งและเชื่อมต่อระบบไฟฟ้าแล้ว", docs: ["ใบกำกับภาษีอิเล็กทรอนิกส์ (e-Tax Invoice)", "หลักฐานการเชื่อมต่อระบบไฟฟ้า"] },
  { key: "social_ent", g: "home", kind: "amount", label: "เงินลงทุนในวิสาหกิจเพื่อสังคม", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "", docs: ["หลักฐานการลงทุน"] },
  { key: "art", g: "home", kind: "amount", label: "ค่าซื้องานศิลปะ (ศิลปินที่ขึ้นทะเบียน)", cap: "ไม่เกิน 100,000 บาท", max: 100000,
    note: "", docs: ["ใบเสร็จ / ใบกำกับภาษีเต็มรูปที่ระบุชื่อและเลขผู้เสียภาษีของผู้ซื้อ"] },
  { key: "donate_edu", g: "donate", kind: "lines", cols: "donee", label: "บริจาคเพื่อการศึกษา การกีฬา โรงพยาบาลรัฐ (หักได้ 2 เท่า)", cap: "ไม่เกิน 10% ของเงินได้หลังหักลดหย่อน",
    note: "ส่วนใหญ่ต้องผ่านระบบ e-Donation", docs: ["ใบอนุโมทนาบัตร / หลักฐาน e-Donation"] },
  { key: "donate", g: "donate", kind: "lines", cols: "donee", label: "เงินบริจาคทั่วไป", cap: "ไม่เกิน 10% ของเงินได้หลังหักลดหย่อน",
    note: "บริจาควัด/มูลนิธิ ต้องผ่าน e-Donation (แจ้งเลขบัตรประชาชนตอนบริจาค)", docs: ["ใบอนุโมทนาบัตร / หลักฐาน e-Donation"] },
  { key: "donate_party", g: "donate", kind: "lines", cols: "donee", label: "บริจาคพรรคการเมือง", cap: "ไม่เกิน 10,000 บาท", max: 10000,
    note: "", docs: ["หลักฐานการบริจาค"] },
];
export const LY = Object.fromEntries(LY_ITEMS.map(i => [i.key, i]));
export const LY_INPUT = it => !["auto", "na"].includes(it.kind);          // รายการที่พนักงานกรอกได้ (HR ปิด/เปิดได้)
export const MARITAL = [["single", "โสด"], ["married", "สมรส"], ["widowed", "หม้าย"]];
export const MARRIAGE = [["all_year", "สมรสและอยู่ร่วมกันตลอดปีภาษี"], ["married_in_year", "สมรสระหว่างปีภาษี"],
  ["divorced_in_year", "หย่าระหว่างปีภาษี"], ["died_in_year", "คู่สมรสตายระหว่างปีภาษี"]];
export const PARENTS = [["f", "บิดา (ของผู้มีเงินได้)"], ["m", "มารดา (ของผู้มีเงินได้)"], ["sf", "บิดาของคู่สมรสที่ไม่มีเงินได้"], ["sm", "มารดาของคู่สมรสที่ไม่มีเงินได้"]];
export const PARENT_SHORT = { f: "บิดา", m: "มารดา", sf: "บิดาคู่สมรส", sm: "มารดาคู่สมรส" };
export const ADDR_KEYS = [["no", "เลขที่"], ["moo", "หมู่ที่"], ["village", "หมู่บ้าน"], ["building", "อาคาร"], ["room", "ห้องเลขที่"], ["floor", "ชั้นที่"],
  ["soi", "ตรอก/ซอย"], ["yaek", "แยก"], ["road", "ถนน"], ["sub", "ตำบล/แขวง"], ["dist", "อำเภอ/เขต"], ["prov", "จังหวัด"], ["zip", "รหัสไปรษณีย์"]];

const num = v => { const n = Number(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
const digits = v => String(v ?? "").replace(/\D/g, "");
const r2 = n => Math.round(n * 100) / 100;
const nameOk = s => String(s ?? "").trim().length >= 2;
export const lineTotal = rows => r2((rows || []).reduce((s, x) => s + num(x?.amount), 0));
export const lyYearCE = p => (+p?.tax_year || 2570) - 543;

// บุตร: เรียงตามวันเกิด (ใส่ทุกคน) → คนแรก 30,000 · คนที่ 2 ขึ้นไปที่เกิดตั้งแต่ปี 2561 (2018) คนละ 60,000 ·
// อายุ (ปีภาษี − ปีเกิด) ไม่เกิน 20 = ได้ · 21–25 ต้องยังเรียนอยู่ · เกิน 25 = ไม่ได้ (ยังนับลำดับ)
export function childAllow(children, yearCE) {
  const xs = (children || []).map((c, i) => ({ ...c, i })).filter(c => /^\d{4}-\d\d-\d\d$/.test(c.dob || ""))
    .sort((a, b) => (a.dob < b.dob ? -1 : a.dob > b.dob ? 1 : a.i - b.i));
  const out = (children || []).map(c => ({ order: null, age: null, amount: 0, why: c.dob ? "" : "ใส่วันเกิด" }));
  xs.forEach((c, k) => {
    const by = +c.dob.slice(0, 4), age = yearCE - by, o = out[c.i];
    o.order = k + 1; o.age = age;
    const rate = k > 0 && by >= 2018 ? 60000 : 30000;
    if (age < 0) o.why = "เกิดหลังปีภาษี";
    else if (age <= 20) o.amount = rate;
    else if (age <= 25 && c.study) o.amount = rate;
    else o.why = age <= 25 ? "อายุเกิน 20 ปี — ติ๊ก “ยังเรียนอยู่” ถ้ายังศึกษา" : "อายุเกิน 25 ปี (นับลำดับอย่างเดียว)";
  });
  return { rows: out, total: out.reduce((s, x) => s + x.amount, 0) };
}

// รายการที่พนักงานขอใช้สิทธิ์ (ต้องแนบไฟล์) — p = payload ของ ล.ย.01
export function lyClaimed(p, off = []) {
  const out = [];
  for (const it of LY_ITEMS) {
    if (off.includes(it.key)) continue;
    const v = p?.items?.[it.key];
    if (it.kind === "auto-spouse") { if (p?.marital === "married" && p?.spouse_income === "no") out.push(it.key); continue; }
    if (it.kind === "parents") { if ((v || []).length) out.push(it.key); continue; }
    if (it.kind === "children") { if (childAllow(p?.children, lyYearCE(p)).total > 0) out.push(it.key); continue; }
    if (it.kind === "count" || it.kind === "amount" || it.kind === "lines") { if (num(v) > 0) out.push(it.key); }
  }
  return out;
}
export function validThaiId(s) {
  if (!/^\d{13}$/.test(s || "")) return false;
  let sum = 0; for (let i = 0; i < 12; i++) sum += +s[i] * (13 - i);
  return (11 - sum % 11) % 10 === +s[12];
}
export const validPhone = s => /^0\d{8,9}$/.test(digits(s));
// ที่อยู่ครบพอใช้: เลขที่ · ตำบล · อำเภอ · จังหวัด · รหัสไปรษณีย์ 5 หลัก
export function addrMissing(a) {
  a = a || {};
  const miss = [["no", "เลขที่"], ["sub", "ตำบล/แขวง"], ["dist", "อำเภอ/เขต"], ["prov", "จังหวัด"]].filter(([k]) => !String(a[k] || "").trim()).map(([, l]) => l);
  if (!/^\d{5}$/.test(String(a.zip || "").trim())) miss.push("รหัสไปรษณีย์ 5 หลัก");
  return miss;
}
// ตรวจก่อนส่ง — files = { itemKey: [fileId…] } · คืนข้อความผิดข้อแรก หรือ ""
// keepTaxId = แก้ฉบับเดิมโดยไม่พิมพ์เลขใหม่ (server ใช้เลขเดิม)
export function lyCheck(p, files = {}, off = [], { keepTaxId = false, contact = true } = {}) {
  if (!(keepTaxId && !p?.tax_id) && !validThaiId(digits(p?.tax_id))) return "เลขประจำตัวผู้เสียภาษี (เลขบัตรประชาชน 13 หลัก) ไม่ถูกต้อง";
  if (contact) {
    if (!validPhone(p.phone)) return "กรุณาใส่เบอร์โทรศัพท์มือถือ (10 หลัก ขึ้นต้นด้วย 0)";
    const m1 = addrMissing(p.addr); if (m1.length) return `ที่อยู่ตามทะเบียนบ้าน: กรุณากรอก ${m1.join(" · ")}`;
    if (!["same", "other"].includes(p.cur_mode)) return "ที่อยู่ปัจจุบัน: เลือกว่าเหมือนทะเบียนบ้าน หรือที่อื่น";
    if (p.cur_mode === "other") { const m2 = addrMissing(p.cur_addr); if (m2.length) return `ที่อยู่ปัจจุบัน: กรุณากรอก ${m2.join(" · ")}`; }
  }
  if (!MARITAL.some(([k]) => k === p.marital)) return "กรุณาเลือกสถานภาพ";
  if (p.marital === "married" && !["yes", "no"].includes(p.spouse_income)) return "กรุณาระบุว่าคู่สมรสมีเงินได้หรือไม่";
  if (p.marital === "married" && !MARRIAGE.some(([k]) => k === p.marriage)) return "กรุณาเลือกสถานภาพการสมรส";
  const married0 = p.marital === "married" && p.spouse_income === "no";
  for (const it of LY_ITEMS) {
    if (off.includes(it.key)) continue;
    const v = p.items?.[it.key];
    if (it.kind === "na" && num(v) > 0) return `${it.label}: ${it.note}`;
    if (it.kind === "amount" && v != null && v !== "" && (num(v) < 0 || !isFinite(Number(String(v).replace(/,/g, ""))))) return `${it.label}: จำนวนเงินไม่ถูกต้อง`;
    if ((it.kind === "amount" || it.kind === "lines") && it.max && num(v) > it.max) return `${it.label}: รวมเกินวงเงิน ${it.cap}`;
    if (it.kind === "count" && v != null && v !== "" && (!Number.isInteger(num(v)) || num(v) < 0 || num(v) > 20)) return `${it.label}: จำนวนคนไม่ถูกต้อง`;
    if (it.kind === "lines" && num(v) > 0) {
      const rows = p.lines?.[it.key] || [];
      for (const [i, x] of rows.entries()) {
        if (!nameOk(x.name)) return `${it.label} รายการที่ ${i + 1}: กรุณากรอก${LINE_COLS[it.cols][0][1]}`;
        if (!(num(x.amount) > 0)) return `${it.label} รายการที่ ${i + 1}: กรุณากรอกจำนวนเงิน`;
      }
      if (lineTotal(rows) !== r2(num(v))) return `${it.label}: ยอดรวมไม่ตรงกับรายการ`;
    }
  }
  const ch = p.children || [];
  for (const [i, c] of ch.entries()) {
    if (!nameOk(c.name)) return `บุตรคนที่ ${i + 1}: กรุณากรอกชื่อ-นามสกุล`;
    if (!/^\d{4}-\d\d-\d\d$/.test(c.dob || "")) return `บุตรคนที่ ${i + 1}: กรุณาใส่วันเกิด`;
    if (!validThaiId(digits(c.id))) return `บุตรคนที่ ${i + 1}: เลขบัตรประชาชน 13 หลักไม่ถูกต้อง`;
  }
  if (ch.length > 20) return "บุตรใส่ได้ไม่เกิน 20 คน";
  const pa = p.items?.parents || [], seen = new Set();
  for (const [i, x] of pa.entries()) {
    const lab = PARENT_SHORT[x?.rel] || `คนที่ ${i + 1}`;
    if (!PARENT_SHORT[x?.rel]) return `บิดามารดา คนที่ ${i + 1}: เลือกว่าเป็นใคร`;
    if (seen.has(x.rel)) return `บิดามารดา: ${lab} ซ้ำกัน`; seen.add(x.rel);
    if ((x.rel === "sf" || x.rel === "sm") && !married0) return "บิดามารดาของคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้";
    if (!nameOk(x.name)) return `${lab}: กรุณากรอกชื่อ-นามสกุล`;
    if (!validThaiId(digits(x.id))) return `${lab}: เลขบัตรประชาชน 13 หลักไม่ถูกต้อง`;
  }
  if (num(p.items?.spouse_life) > 0 && !married0) return "เบี้ยประกันชีวิตคู่สมรสใช้ได้เฉพาะคู่สมรสที่ไม่มีเงินได้";
  if (num(p.items?.life) + num(p.items?.health) > 100000) return "เบี้ยประกันชีวิต + ประกันสุขภาพของตนเอง รวมกันไม่เกิน 100,000 บาท";
  return "";   // ไฟล์หลักฐานไม่บังคับแล้ว — ส่งยอดก่อน แนบทีหลังได้ (user 2026-12-14) → lyMissing
}
// รายการที่ใช้สิทธิ์แต่ยังไม่มีไฟล์ (= "ค้างเอกสาร") · server เก็บผลเดียวกันใน payload.missing_files
export function lyMissing(p, files = {}, off = []) { return lyClaimed(p, off).filter(k => !(files?.[k] || []).length); }
// ยอดลดหย่อนแต่ละรายการ / รวม โดยประมาณ (แสดงให้พนักงานดู — ไม่คิดเพดาน % ของเงินได้ เพราะหน้านี้ไม่มีเงินเดือน)
export function lyAmount(p, k) {
  const it = LY[k], v = p.items?.[k];
  if (it.kind === "auto-spouse") return 60000;
  if (it.kind === "parents") return (v || []).length * 30000;
  if (it.kind === "children") return childAllow(p.children, lyYearCE(p)).total;
  if (it.kind === "count") return num(v) * it.per;
  if (k === "donate_edu") return num(v) * 2;
  return it.max ? Math.min(num(v), it.max) : num(v);
}
export function lyEstimate(p, off = []) {
  return lyClaimed(p, off).reduce((t, k) => t + lyAmount(p, k), 0);
}

// ---------------------------------------------------------------- ที่อยู่: ข้อความบรรทัดเดียว (ทะเบียนภาษี / สัญญาจ้าง) → ช่องตามแบบ ล.ย.01
// "993/44 แสงจันทร์ฉาย หมู่ 4 ต.เขาทราย อ.ทับคล้อ จ.พิจิตร" · "39 ซอยรามคำแหง 118 แขวงสะพานสูง เขตสะพานสูง กรุงเทพมหานคร" ·
// "166 เขาเจ็ดลูก ทับคล้อ พิจิตร" (ไม่มีคำนำ: 3 คำท้าย = ตำบล อำเภอ จังหวัด) — เดาไม่ได้ก็ปล่อยให้พนักงานแก้
const MARK = [["moo", /^(?:หมู่ที่|หมู่|ม\.)$/], ["soi", /^(?:ซอย|ซ\.|ตรอก)$/], ["road", /^(?:ถนน|ถ\.)$/], ["sub", /^(?:ตำบล|ต\.|แขวง)$/],
  ["dist", /^(?:อำเภอ|อ\.|เขต)$/], ["prov", /^(?:จังหวัด|จ\.)$/], ["building", /^อาคาร$/], ["room", /^ห้อง(?:เลขที่)?$/], ["floor", /^ชั้น(?:ที่)?$/]];
const BKK = /^(?:กรุงเทพมหานคร|กรุงเทพฯ?|กทม\.?)$/;
export function splitAddr(text, zip = "") {
  let s = String(text || "").replace(/\s+/g, " ").trim();
  const out = {};
  const z = s.match(/\s(\d{5})$/); if (z) { out.zip = z[1]; s = s.slice(0, -6).trim(); }
  if (/^\d{5}$/.test(String(zip || "").trim())) out.zip = String(zip).trim();
  if (!s) return out;
  // แยกคำนำที่ติดกับคำ เช่น "ต.เขาทราย" "ซอยปริยานนท์" "แขวงท่าข้าม" → "ต. เขาทราย"
  s = s.replace(/(^|\s)(หมู่ที่|ม\.|ซ\.|ถ\.|ต\.|อ\.|จ\.)(?=\S)/g, "$1$2 ")
       .replace(/(^|\s)(ตำบล|อำเภอ|จังหวัด|แขวง|เขต|ถนน|ซอย|ตรอก|อาคาร)(?=[^\s่-๋])/g, "$1$2 ")
       .replace(/(^|\s)หมู่(?=\d)/g, "$1หมู่ ");
  const tok = s.split(" ");
  let key = "head"; const seg = { head: [] };
  for (const t of tok) {
    const m = MARK.find(([, re]) => re.test(t));
    if (m) { key = m[0]; seg[key] = seg[key] || []; if (seg[key].length) seg[key].push("|"); continue; }
    (seg[key] = seg[key] || []).push(t);
  }
  const words = k => (seg[k] || []).filter(w => w !== "|");
  const head = words("head");
  if (head.length && /\d/.test(head[0])) out.no = head.shift();
  const anyMark = Object.keys(seg).some(k => k !== "head");
  if (!anyMark && head.length >= 3) {                         // "166 เขาเจ็ดลูก ทับคล้อ พิจิตร"
    out.prov = head.pop(); out.dist = head.pop(); out.sub = head.pop();
  }
  if (head.length) out.village = head.join(" ");
  const take1 = k => { const w = words(k); if (!w.length) return []; out[k] = w[0]; return w.slice(1); };
  if (seg.moo) { const w = words("moo"); out.moo = (w[0] || "").replace(/\D/g, "") || w[0]; const rest = w.slice(1); if (rest.length) out.village = [out.village, ...rest].filter(Boolean).join(" "); }
  if (seg.soi) out.soi = (seg.soi || []).join(" ").replace(/\s*\|\s*/g, " ซ.");
  if (seg.road) out.road = words("road").join(" ");
  for (const k of ["building", "room", "floor"]) if (seg[k]) out[k] = words(k).join(" ");
  let left = [...take1("sub"), ...take1("dist")];
  if (seg.prov) out.prov = words("prov").join(" ");
  else { const b = left.findIndex(w => BKK.test(w)); if (b >= 0) { out.prov = "กรุงเทพมหานคร"; left.splice(b, 1); } else if (left.length) out.prov = left.pop(); }
  if (out.prov && BKK.test(out.prov)) out.prov = "กรุงเทพมหานคร";
  return out;
}
export const addrText = a => {
  a = a || {}; const L = { moo: "หมู่ ", soi: "ซ.", road: "ถ.", building: "อาคาร ", room: "ห้อง ", floor: "ชั้น " };
  const bkk = /กรุงเทพ/.test(a.prov || "");
  return [a.no, a.building && L.building + a.building, a.room && L.room + a.room, a.floor && L.floor + a.floor, a.village, a.moo && L.moo + a.moo,
    a.soi && L.soi + a.soi, a.yaek && "แยก " + a.yaek, a.road && L.road + a.road, a.sub && (bkk ? "แขวง" : "ต.") + a.sub, a.dist && (bkk ? "เขต" : "อ.") + a.dist,
    a.prov && (bkk ? a.prov : "จ." + a.prov), a.zip].filter(Boolean).join(" ");
};

// ---------------------------------------------------------------- อื่น ๆ
const TH_M = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
export function thDate(d) { const s = iso(d); if (!s) return ""; const [y, m, dd] = s.split("-").map(Number); return `${dd} ${TH_M[m - 1]} ${y + 543}`; }
// ปีภาษีที่แจ้ง: ต.ค.–ธ.ค. = ปีหน้า (รอบแจ้งประจำปีทำปลายปีเพื่อใช้ปีถัดไป) — HR กำหนดเองได้ในตั้งค่า
export const defaultTaxYear = today => { const [y, m] = iso(today).split("-").map(Number); return (m >= 10 ? y + 1 : y) + 543; };

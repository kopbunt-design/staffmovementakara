// เทส People Connect (อัปเดตข้อมูลประจำปี) — ดึงฟังก์ชันจริงจาก js/annual-calc.js
// รัน:  osascript -l JavaScript test/annual.test.js
ObjC.import('Foundation');
const read = p => $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null).js;
const ROOT = $.NSFileManager.defaultManager.currentDirectoryPath.js;
const M = new Function(read(`${ROOT}/js/annual-calc.js`).replace(/^export /gm, "") +
  "; return { pvdGate, benefCheck, lyCheck, lyClaimed, lyEstimate, validThaiId, probationEnd, defaultTaxYear, thDate, FORMS };")();
let P = 0, F = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) P++; else { F++; console.log("FAIL " + m + "\n  got =" + JSON.stringify(a) + "\n  want=" + JSON.stringify(b)); } };
const lv = (f, pvd, join = "2024-01-01", today = "2026-12-02") => M.pvdGate(f, pvd, join, today).level;

// ---- กองทุนสำรองเลี้ยงชีพ: ใครกดปุ่มไหนได้
eq(lv("pvd_apply", null), "ok", "ไม่เคยสมัคร → สมัครได้");
eq(lv("pvd_apply", { status: "declined" }), "warn", "เคยแจ้งไม่สมัคร → เตือนแล้วสมัครได้");
eq(lv("pvd_apply", { status: "active", emp_rate: 0.05 }), "block", "เป็นสมาชิกแล้ว → สมัครซ้ำไม่ได้");
eq(M.pvdGate("pvd_apply", { status: "active", emp_rate: 0.05 }, "2024-01-01", "2026-12-02").msg.includes("5%"), true, "บอกอัตราปัจจุบัน");
eq(lv("pvd_apply", { status: "pending" }), "block", "รอเป็นสมาชิก → ไม่ต้องสมัครซ้ำ");
eq(lv("pvd_apply", { status: "left" }), "block", "ลาออกจากกองทุนแล้ว → สมัครใหม่ไม่ได้");
eq(lv("pvd_apply", { status: "declined", no_rejoin: true }), "block", "HR ระบุห้ามสมัครใหม่");
eq(M.probationEnd("2026-11-02"), "2027-02-28", "พ้นทดลองงานวันที่ 119 (วันเริ่มงาน = วันที่ 1)");
eq(lv("pvd_apply", null, "2026-11-02", "2027-02-27"), "block", "ยังไม่พ้นทดลองงาน");
eq(lv("pvd_apply", null, "2026-11-02", "2027-02-28"), "ok", "วันที่ 119 สมัครได้");
eq(["active", "pending", "left", "declined", null].map(s => lv("pvd_rate", s ? { status: s } : null)), ["ok", "warn", "block", "block", "block"], "เปลี่ยนอัตรา: เฉพาะสมาชิก");
eq(["active", "pending", "left", null].map(s => lv("pvd_benef", s ? { status: s } : null)), ["ok", "warn", "block", "block"], "เปลี่ยนผู้รับผลประโยชน์: เฉพาะสมาชิก");

// ---- ผู้รับผลประโยชน์
const b = (name, relation, percent) => ({ name, relation, percent });
eq(M.benefCheck([b("ก ข", "บุตร", 100)]), "", "1 คน 100%");
eq(M.benefCheck([b("ก ข", "บุตร", 33.33), b("ค ง", "บุตร", 33.33), b("จ ฉ", "บุตร", 33.34)]), "", "แบ่ง 3 คน ทศนิยมรวม 100");
eq(M.benefCheck([b("ก ข", "บุตร", 60), b("ค ง", "บิดา", 30)]).includes("90"), true, "รวมไม่ถึง 100");
eq(M.benefCheck([b("ก ข", "", 100)]).includes("ความสัมพันธ์"), true, "ไม่มีความสัมพันธ์");
eq(M.benefCheck([b("", "", "")]), "กรุณาระบุผู้รับผลประโยชน์อย่างน้อย 1 คน", "ว่างทั้งหมด");
eq(M.benefCheck([1, 2, 3, 4].map(i => b("x" + i, "บุตร", 25))), "ระบุได้ไม่เกิน 3 คน", "เกิน 3 คน");

// ---- ล.ย.01
eq([M.validThaiId("1101700230708"), M.validThaiId("1101700230709"), M.validThaiId("123")], [true, false, false], "เลขบัตร mod 11");
const base = { tax_id: "1101700230708", marital: "single", items: {} };
eq(M.lyCheck(base), "", "โสด ไม่ใช้สิทธิ์อะไร = ส่งได้");
eq(M.lyCheck({ ...base, tax_id: "" }, {}, [], { keepTaxId: true }), "", "แก้ฉบับเดิม ไม่พิมพ์เลขใหม่");
eq(M.lyCheck({ ...base, tax_id: "1101700230709" }).includes("ไม่ถูกต้อง"), true, "เลขผิด");
eq(M.lyCheck({ ...base, items: { life: 20000 } }).includes("แนบหลักฐาน"), true, "ใช้สิทธิ์ต้องแนบไฟล์");
eq(M.lyCheck({ ...base, items: { life: 20000 } }, { life: [5] }), "", "แนบแล้วผ่าน");
eq(M.lyCheck({ ...base, items: { life: 90000, health: 20000 } }, { life: [1], health: [2] }).includes("100,000"), true, "ชีวิต+สุขภาพ เกิน 100,000");
eq(M.lyCheck({ ...base, items: { health: 30000 } }, { health: [1] }).includes("เกินวงเงิน"), true, "สุขภาพเกิน 25,000");
eq(M.lyCheck({ ...base, items: { rmf: 10000 } }, { rmf: [1] }).includes("ผู้ขาย"), true, "RMF ต้องระบุผู้ขาย");
eq(M.lyCheck({ ...base, items: { spouse_life: 5000 } }, { spouse_life: [1] }).includes("คู่สมรสที่ไม่มีเงินได้"), true, "ประกันคู่สมรสต้องสมรส+ไม่มีเงินได้");
eq(M.lyCheck({ ...base, marital: "married", spouse_income: "no", marriage: "all_year" }).includes("แนบหลักฐาน"), true, "คู่สมรสไม่มีเงินได้ = ต้องแนบทะเบียนสมรส");
eq(M.lyCheck({ ...base, marital: "married", spouse_income: "no", marriage: "all_year" }, {}, ["spouse"]), "", "HR ปิดรายการคู่สมรส → ไม่ต้องแนบ");
eq(M.lyCheck({ ...base, marital: "married" }).includes("คู่สมรสมีเงินได้"), true, "สมรสต้องตอบเรื่องเงินได้คู่สมรส");
eq(M.lyCheck({ ...base, items: { parents: ["sf"] } }, { parents: [1] }).includes("คู่สมรส"), true, "พ่อแม่คู่สมรสต้องคู่สมรสไม่มีเงินได้");
eq(M.lyCheck({ ...base, items: { child: "1.5" } }, { child: [1] }).includes("จำนวนคน"), true, "จำนวนบุตรต้องเป็นจำนวนเต็ม");
const p = { ...base, marital: "married", spouse_income: "no", marriage: "all_year",
  items: { child: 1, child2: 1, parents: ["f", "m", "sf"], life: 120000, donate_edu: 1000, health: "" } };
eq(M.lyClaimed(p), ["spouse", "child", "child2", "parents", "life", "donate_edu"], "รายการที่ใช้สิทธิ์");
eq(M.lyEstimate(p), 60000 + 30000 + 60000 + 90000 + 100000 + 2000, "ประมาณยอดลดหย่อน (ชีวิตตัดที่ 100,000 · บริจาคการศึกษา 2 เท่า)");

// ---- อื่น ๆ
eq([M.defaultTaxYear("2026-12-02"), M.defaultTaxYear("2026-09-30")], [2570, 2569], "ปีภาษีที่แจ้ง: ต.ค.–ธ.ค. = ปีหน้า");
eq(M.thDate("2026-12-20"), "20 ธันวาคม 2569", "วันที่ไทย");
eq(M.FORMS.map(f => f.key), ["benef_co", "ly01", "pvd_apply", "pvd_rate", "pvd_benef"], "ลำดับปุ่มตามแบบที่ user ร่าง");
console.log(F === 0 ? `ผ่านทั้งหมด ${P} เคส` : `ผ่าน ${P} · ตก ${F}`);

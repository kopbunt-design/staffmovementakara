// เทส People Connect (อัปเดตข้อมูลประจำปี) — ดึงฟังก์ชันจริงจาก js/annual-calc.js
// รัน:  osascript -l JavaScript test/annual.test.js
ObjC.import('Foundation');
const read = p => $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null).js;
const ROOT = $.NSFileManager.defaultManager.currentDirectoryPath.js;
const M = new Function(read(`${ROOT}/js/annual-calc.js`).replace(/^export /gm, "") +
  "; return { pvdGate, benefCheck, lyCheck, lyClaimed, lyMissing, lyEstimate, validThaiId, probationEnd, defaultTaxYear, thDate, FORMS, childAllow, splitAddr, addrText, addrMissing };")();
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
const ID = "1101700230708", ID2 = "3100100183453";
const ad = { no: "12", sub: "เขาเจ็ดลูก", dist: "ทับคล้อ", prov: "พิจิตร", zip: "66230" };
const base = { tax_id: ID, phone: "081-234-5678", addr: ad, cur_mode: "same", marital: "single", items: {}, tax_year: 2570 };
eq(M.lyCheck(base), "", "โสด ไม่ใช้สิทธิ์อะไร = ส่งได้");
eq(M.lyCheck({ ...base, tax_id: "" }, {}, [], { keepTaxId: true }), "", "แก้ฉบับเดิม ไม่พิมพ์เลขใหม่");
eq(M.lyCheck({ ...base, tax_id: "1101700230709" }).includes("ไม่ถูกต้อง"), true, "เลขผิด");
eq(M.lyCheck({ ...base, phone: "1234" }).includes("เบอร์โทร"), true, "ต้องมีเบอร์โทร");
eq(M.lyCheck({ ...base, addr: { ...ad, zip: "662" } }).includes("รหัสไปรษณีย์"), true, "ที่อยู่ทะเบียนบ้านต้องมีรหัสไปรษณีย์ 5 หลัก");
eq(M.lyCheck({ ...base, cur_mode: "" }).includes("ที่อยู่ปัจจุบัน"), true, "ต้องเลือกที่อยู่ปัจจุบัน");
eq(M.lyCheck({ ...base, cur_mode: "other", cur_addr: { no: "5" } }).includes("ที่อยู่ปัจจุบัน"), true, "ที่อยู่ปัจจุบันที่อื่นต้องกรอกครบ");
const L = (k, rows) => ({ items: { [k]: rows.reduce((s, x) => s + x.amount, 0) }, lines: { [k]: rows } });
eq(M.lyCheck({ ...base, ...L("life", [{ name: "AIA", amount: 20000 }]) }), "", "ไม่แนบไฟล์ก็ส่งได้ (ค้างเอกสาร)");
eq(M.lyMissing({ ...base, ...L("life", [{ name: "AIA", amount: 20000 }]) }).join(), "life", "ไม่แนบ = ค้างเอกสาร");
eq(M.lyMissing({ ...base, ...L("life", [{ name: "AIA", amount: 20000 }]) }, { life: [5] }).length, 0, "แนบแล้ว = ไม่ค้าง");
eq(M.lyCheck({ ...base, ...L("life", [{ name: "AIA", amount: 20000 }, { name: "เมืองไทย", amount: 15000 }]) }, { life: [5] }), "", "ประกันหลายกรมธรรม์ แนบแล้วผ่าน");
eq(M.lyCheck({ ...base, ...L("life", [{ name: "", amount: 20000 }]) }, { life: [5] }).includes("บริษัทประกัน"), true, "แต่ละรายการต้องมีชื่อบริษัท");
eq(M.lyCheck({ ...base, items: { life: 30000 }, lines: { life: [{ name: "AIA", amount: 20000 }] } }, { life: [5] }).includes("ไม่ตรง"), true, "ยอดรวมต้องตรงกับรายการ");
eq(M.lyCheck({ ...base, items: { life: 90000, health: 20000 }, lines: { life: [{ name: "AIA", amount: 90000 }], health: [{ name: "BLA", amount: 20000 }] } }, { life: [1], health: [2] }).includes("100,000"), true, "ชีวิต+สุขภาพ เกิน 100,000");
eq(M.lyCheck({ ...base, ...L("health", [{ name: "AIA", amount: 20000 }, { name: "BLA", amount: 10000 }]) }, { health: [1] }).includes("เกินวงเงิน"), true, "สุขภาพรวมหลายฉบับเกิน 25,000");
eq(M.lyCheck({ ...base, items: { nsf: 5000 } }).includes("มาตรา 33"), true, "กอช. ใช้ไม่ได้");
eq(M.lyCheck({ ...base, ...L("spouse_life", [{ name: "AIA", amount: 5000 }]) }, { spouse_life: [1] }).includes("คู่สมรสที่ไม่มีเงินได้"), true, "ประกันคู่สมรสต้องสมรส+ไม่มีเงินได้");
const mar0 = { ...base, marital: "married", spouse_income: "no", marriage: "all_year" };
eq(M.lyMissing(mar0).join(), "spouse", "คู่สมรสไม่มีเงินได้ ไม่แนบทะเบียนสมรส = ค้างเอกสาร");
eq(M.lyMissing(mar0, {}, ["spouse"]).length, 0, "HR ปิดรายการคู่สมรส → ไม่ต้องแนบ");
eq(M.lyCheck({ ...base, marital: "married" }).includes("คู่สมรสมีเงินได้"), true, "สมรสต้องตอบเรื่องเงินได้คู่สมรส");
const par = (rel, name = "สมชาย ใจดี", id = ID2) => ({ rel, name, id });
eq(M.lyCheck({ ...base, items: { parents: [par("sf")] } }, { parents: [1] }).includes("คู่สมรส"), true, "พ่อแม่คู่สมรสต้องคู่สมรสไม่มีเงินได้");
eq(M.lyCheck({ ...base, items: { parents: [par("f", "สมชาย ใจดี", "123")] } }, { parents: [1] }).includes("เลขบัตร"), true, "บิดามารดาต้องมีเลขบัตร");
eq(M.lyCheck({ ...base, items: { parents: [par("f"), par("f")] } }, { parents: [1] }).includes("ซ้ำ"), true, "บิดาซ้ำ");
eq(M.lyCheck({ ...base, items: { parents: [par("f"), par("m")] } }, { parents: [1] }), "", "บิดา+มารดา ครบ ผ่าน");
const kid = (dob, extra = {}) => ({ name: "ด.ช. ทดสอบ", dob, id: ID2, ...extra });
eq(M.lyCheck({ ...base, children: [kid("2015-05-01", { id: "999" })] }, { children: [1] }).includes("เลขบัตร"), true, "บุตรต้องมีเลขบัตร");
eq(M.lyCheck({ ...base, children: [kid("")] }, { children: [1] }).includes("วันเกิด"), true, "บุตรต้องมีวันเกิด");
const ca = c => M.childAllow(c, 2027).rows.map(x => x.amount);
eq(ca([kid("2016-01-01"), kid("2019-03-01"), kid("2021-07-01")]), [30000, 60000, 60000], "คนแรก 30,000 · คนที่ 2–3 เกิดหลัง 2561 = 60,000");
eq(ca([kid("2019-03-01"), kid("2015-01-01")]), [60000, 30000], "เรียงตามวันเกิด ไม่ใช่ลำดับที่กรอก");
eq(ca([kid("2016-01-01"), kid("2017-12-31")]), [30000, 30000], "คนที่ 2 เกิดก่อนปี 2561 = 30,000");
eq(ca([kid("2004-01-01"), kid("2005-01-01", { study: true }), kid("2018-01-01")]), [0, 30000, 60000], "อายุ 23 ไม่เรียน = 0 แต่นับลำดับ · เรียนอยู่ = ได้");
eq(ca([kid("2000-01-01", { study: true })]), [0], "อายุเกิน 25 ไม่ได้");
const p = { ...mar0, children: [kid("2016-01-01"), kid("2019-03-01")],
  items: { parents: [par("f"), par("m"), par("sf")], life: 120000, donate_edu: 1000, health: "" },
  lines: { life: [{ name: "AIA", amount: 120000 }], donate_edu: [{ name: "รพ.", amount: 1000 }] } };
eq(M.lyClaimed(p), ["spouse", "children", "parents", "life", "donate_edu"], "รายการที่ใช้สิทธิ์");
eq(M.lyEstimate(p), 60000 + 30000 + 60000 + 90000 + 100000 + 2000, "ประมาณยอดลดหย่อน (ชีวิตตัดที่ 100,000 · บริจาคการศึกษา 2 เท่า)");

// ---- ที่อยู่จากข้อความบรรทัดเดียว (รูปแบบจริงใน tax_people / emp_contracts)
const sa = (t, z) => M.splitAddr(t, z);
eq(sa("993/44 แสงจันทร์ฉาย หมู่ 4 ต.เขาทราย อ.ทับคล้อ จ.พิจิตร", "66230"), { zip: "66230", no: "993/44", village: "แสงจันทร์ฉาย", moo: "4", sub: "เขาทราย", dist: "ทับคล้อ", prov: "พิจิตร" }, "ต. อ. จ.");
eq(sa("39 ซอยรามคำแหง 118 แขวงสะพานสูง เขตสะพานสูง กรุงเทพมหานคร"), { no: "39", soi: "รามคำแหง 118", sub: "สะพานสูง", dist: "สะพานสูง", prov: "กรุงเทพมหานคร" }, "กรุงเทพ แขวง/เขต");
eq(sa("9/352 ซอยสุขาภิบาล 5 ซ. 28 แขวงท่าแร้ง เขตบางเขน กรุงเทพมหานคร").soi, "สุขาภิบาล 5 ซ.28", "ซอยซ้อน");
eq(sa("53 หมู่ 4 ตำบลประดาง อำเภอวังเจ้า จังหวัดตาก"), { no: "53", moo: "4", sub: "ประดาง", dist: "วังเจ้า", prov: "ตาก" }, "คำเต็ม ตำบล/อำเภอ/จังหวัด (สัญญาจ้าง)");
eq(sa("166 เขาเจ็ดลูก ทับคล้อ พิจิตร"), { no: "166", prov: "พิจิตร", dist: "ทับคล้อ", sub: "เขาเจ็ดลูก" }, "ไม่มีคำนำ = 3 คำท้าย");
eq(sa("28/16 ถนนรวมมิตร ต.ตะพานหิน อ.ตะพานหิน จ.พิจิตร").road, "รวมมิตร", "ถนน");
eq(sa("26 ต.บางมูลนาก อ.บางมูลนาก จ.พิจิตร 66120").zip, "66120", "รหัสไปรษณีย์ท้ายข้อความ");
eq(M.addrText({ no: "39", soi: "รามคำแหง 118", sub: "สะพานสูง", dist: "สะพานสูง", prov: "กรุงเทพมหานคร", zip: "10240" }), "39 ซ.รามคำแหง 118 แขวงสะพานสูง เขตสะพานสูง กรุงเทพมหานคร 10240", "ต่อที่อยู่กลับเป็นข้อความ");

// ---- อื่น ๆ
eq([M.defaultTaxYear("2026-12-02"), M.defaultTaxYear("2026-09-30")], [2570, 2569], "ปีภาษีที่แจ้ง: ต.ค.–ธ.ค. = ปีหน้า");
eq(M.thDate("2026-12-20"), "20 ธันวาคม 2569", "วันที่ไทย");
eq(M.FORMS.map(f => f.key), ["benef_co", "ly01", "pvd_apply", "pvd_rate", "pvd_benef"], "ลำดับปุ่มตามแบบที่ user ร่าง");
console.log(F === 0 ? `ผ่านทั้งหมด ${P} เคส` : `ผ่าน ${P} · ตก ${F}`);

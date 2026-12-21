// เทสต์ตรรกะคำนวณค่ากะ (ดึงฟังก์ชันจริงจาก js/shift-allowance.js มารัน)
// รัน: osascript -l JavaScript test/shift-allowance.test.js
ObjC.import('Foundation');
const read = p => $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null).js;
const ROOT = $.NSFileManager.defaultManager.currentDirectoryPath.js;
const SRC = read(`${ROOT}/js/shift-allowance.js`);

// ตัดส่วนที่ต้องใช้เบราว์เซอร์ (import / renderXxx / window.*) ออก แล้วโหลดเฉพาะตรรกะ
const logic = SRC
  .split("\nlet lastResult")[0]          // ทุกอย่างก่อนส่วน UI
  .split("\n").filter(l => !/^\s*import\s/.test(l)).join("\n")
  .replace(/^export /gm, "");
const M = new Function(`${logic}
  return { computeShiftAllowance, dayStatus, MATCH_TOL, num, FAMILY_MAP, PAYABLE, ELIGIBLE_LEVELS,
           parseKeyFile, applyKeyFile, toYM, findCol, classifyDiff, detectExtraCols,
           isSuspendRow, isSickRow, isUnpaidNote, levelAt, isVacRow };`)();

let P = 0, F = 0;
const eq = (a,b,m) => { if(JSON.stringify(a)===JSON.stringify(b)) P++; else { F++; console.log("FAIL "+m+"\n  got ="+JSON.stringify(a)+"\n  want="+JSON.stringify(b)); } };

// ---------- helper สร้างเดือนจำลอง ----------
// shifts = อาร์เรย์รหัสกะ 1 ตัว/วัน (null = วันหยุดประจำสัปดาห์)
function month(empId, y, m, shifts, extra = {}) {
  return shifts.map((sh, i) => ({
    Employee_ID: empId, Employee_Name: "ทดสอบ", Department: "Mining",
    Date: `${y}-${String(m).padStart(2,"0")}-${String(i+1).padStart(2,"0")}`,
    Shift: sh || "", Day_Type: sh ? "" : "H",
    Check_In: sh ? "08:00" : "", Check_Out: sh ? "17:00" : "",
    ...extra,
  }));
}
const empMap = new Map([
  ["E1", { emp_code:"E1", job_level:"O2" }],
  ["E2", { emp_code:"E2", job_level:"S2" }],                                   // ไม่ใช่ระดับ O
  ["E3", { emp_code:"E3", job_level:"S2", shift_allowance_override:true }],    // HR ให้พิเศษ
]);
const run = rows => M.computeShiftAllowance(rows, empMap);
const one = rows => run(rows).summary[0];

// ---------- เรตตามจำนวนตระกูลกะ ----------
// ก.ค. 31 วัน, ทำครบทุกวัน -> ได้เต็มอัตรา
const jul31 = n => Array.from({length:31}, (_,i) => n[i % n.length]);
eq(one(month("E1",2026,7, jul31(["D01","A01","N01"]))).monthlyRate, 1800, "ครบ 3 ตระกูล -> 1,800");
eq(one(month("E1",2026,7, jul31(["D01","A01"]))).monthlyRate,       1200, "2 ตระกูล -> 1,200");
eq(one(month("E1",2026,7, jul31(["D01"]))).monthlyRate,                0, "ตระกูลเดียว -> 0");

// ทำครบทุกวัน = ได้เต็มเดือนพอดี (pro-rate ต้องไม่ทำให้ขาด/เกิน)
// อัตรารายวัน = อัตราเดือน ÷ 30 คงที่ · ยอดรวมไม่เกินอัตราเดือน
eq(one(month("E1",2026,7, jul31(["D01","A01","N01"]))).total, 1800,
   "ก.ค. 31 วันจ่าย -> 60x31=1,860 แต่ติดเพดาน 1,800");
// ทำครบทุกวันของเดือน -> เต็มอัตราเสมอ ไม่ว่าเดือนนั้นจะมีกี่วัน (ผู้ใช้ยืนยัน 2026-08-18)
const feb = n => month("E1",2026,2, Array.from({length:n},(_,i)=>["D01","A01","N01"][i%3]));
eq(one(feb(28)).total, 1800, "ก.พ. 28 วันทำครบ -> เต็ม 1,800 เท่ากับเดือนอื่นที่ทำครบ");
eq(one(feb(28)).wholeMonth, true, "ติดธงว่าทำครบทั้งเดือน");
{
  // ก.พ. ทำไม่ครบ -> กลับไปคิด 60 x วันที่จ่าย
  const rows = feb(28); rows[0] = { ...rows[0], Deduct_Day:1 };
  eq([one(rows).payDays, one(rows).total, one(rows).wholeMonth], [27, 1740, false],
     "ก.พ. ขาด 1 วัน -> 60 x 27 = 1,620");
}
eq(one(feb(24)).total, 1440, "ไฟล์มีแค่ 24 วัน (ไม่ครบเดือน) -> 60 x 24 = 1,440");
eq(one(month("E1",2026,7, jul31(["D01","A01","N01"]))).wholeMonth, true, "ก.ค. 31 วันทำครบ -> เต็ม");
eq(one(month("E1",2026,7, jul31(["D01","A01","N01"]))).capped, true, "ก.ค. 31 วัน -> ติดเพดาน");
eq(one(feb(28)).capped, false, "ก.พ. 28 วัน -> เต็มแต่ไม่ได้ติดเพดาน");
{
  // เดือน 30 วัน ทำครบ -> เต็มเช่นกัน (ทั้งสองวิธีให้ผลเท่ากันพอดี)
  const jun = month("E1",2026,6, Array.from({length:30},(_,i)=>["D01","A01","N01"][i%3]));
  eq([one(jun).total, one(jun).wholeMonth], [1800, true], "มิ.ย. 30 วันทำครบ -> 1,800");
}
{
  // เคสจริง ก.ค. 2026 ที่เคยไม่ตรงเพราะตัวหาร — ตอนนี้ต้องตรงกับเฉลย
  const d19 = month("E1",2026,7, jul31(["D01","A01","N01"])).slice(0,19);
  eq(one(d19).total, 1140, "AKR26071372: จ่าย 19 วัน -> 60x19 = 1,140 ตรงกับเฉลย");
  eq(one(d19).wholeMonth, false,
     "เข้าใหม่กลางเดือนแล้วทำครบทุกวันที่จ้าง ต้องไม่นับเป็น 'ครบทั้งเดือน' (ไม่งั้นจะได้ 1,800 ผิดจากเฉลย)");
  const d30 = month("E1",2026,7, jul31(["D01","A01","N01"])).slice(0,30);
  eq(one(d30).total, 1800, "AKR23030950: จ่าย 30 วัน -> 60x30 = 1,800 ตรงกับเฉลย");
}

// ---------- สิทธิ์ตามระดับ ----------
eq(one(month("E2",2026,7, jul31(["D01","A01","N01"]))).total, 0, "ระดับ S2 ไม่ได้ค่ากะ");
const e3 = one(month("E3",2026,7, jul31(["D01","A01","N01"])));
eq([e3.total, e3.granted], [1800, true], "S2 + override ของ HR -> ได้ 1,800 และติดธง granted");
eq(one(month("E9",2026,7, jul31(["D01","A01","N01"]))).reason, "ไม่พบใน DB", "รหัสไม่มีใน DB -> แจ้งเตือน");

// ---------- วันที่จ่าย / ไม่จ่าย ----------
eq(M.dayStatus({ Deduct_Day:1, Check_In:"08:00" }), "ABSENT",        "หักวัน มาก่อนทุกเงื่อนไข");
eq(M.dayStatus({ Leave_Deduct:1, Check_In:"08:00" }), "UNPAID_LEAVE","ลาไม่รับค่าจ้าง มาก่อนการเข้างาน");
eq(M.dayStatus({ Day_Type:"H" }),  "WEEKLY_OFF_DAY", "H = วันหยุดประจำสัปดาห์ (จ่าย)");
eq(M.dayStatus({ Day_Type:"HD" }), "HOLIDAY",        "HD = วันหยุดนักขัตฤกษ์ (จ่าย)");
eq(M.dayStatus({ Leave_No_Deduct:1 }), "PAID_LEAVE", "ลาได้เงิน (จ่าย)");
eq(M.dayStatus({ Check_In:"08:00" }),  "WORKED",     "มีเวลาเข้างาน = ทำงาน");
eq(M.dayStatus({}), "CHECK_NOTE",                    "ไม่มีข้อมูลเลย -> ต้องตรวจ ไม่นับเป็นวันจ่าย");

// ขาดงาน 1 วันใน ก.ค. -> หายไป 1/31 ของอัตรา
const absent1 = month("E1",2026,7, jul31(["D01","A01","N01"]));
absent1[0] = { ...absent1[0], Deduct_Day:1 };
const a1 = one(absent1);
eq([a1.payDays, a1.total], [30, 1740], "ขาด 1 วัน -> 1,800 - 60 = 1,740 (เดือน 31 วันก็หัก)");
// ขาด 2 วัน -> 29 วัน ถึงจะเริ่มเห็นยอดลด (เพราะเดือน 31 วันมีวันเกินเพดานอยู่ 1 วัน)
const absent2 = month("E1",2026,7, jul31(["D01","A01","N01"]));
absent2[0] = { ...absent2[0], Deduct_Day:1 }; absent2[1] = { ...absent2[1], Deduct_Day:1 };
eq([one(absent2).payDays, one(absent2).total], [29, 1680], "ขาด 2 วัน -> 1,800 - 120 = 1,680");

// ---------- หักวันขาดด้วยฐาน 30 คงที่ (ผู้ใช้เลือก 2026-09-21) ----------
// เดิมคิดเป็น payDays x อัตรา/30 ตรง ๆ ทำให้เดือน 31 วันมีวันขาดวันแรกฟรี
// ตอนนี้หายอด "ถ้าไม่ขาดงาน" ก่อน แล้วหักวันขาดออก -> ขาด 1 วันหัก 60 เสมอทุกเดือน
{
  const absN = n => {
    const rows = month("E1",2026,7, jul31(["D01","A01","N01"]));
    for (let i=0;i<n;i++) rows[i] = { ...rows[i], Deduct_Day:1 };
    return one(rows);
  };
  eq(absN(0).total, 1800, "ก.ค. ไม่ขาด -> 1,800");
  eq(absN(1).total, 1740, "ขาด 1 -> หัก 60");
  eq(absN(3).total, 1620, "ขาด 3 -> หัก 180");
  // ขาดเยอะจนเหลือ 2 วัน = ได้เข้าแค่ 2 ตระกูลกะ อัตราเดือนตกจาก 1,800 เป็น 1,200
  // ฐานหักจึงเป็น 1,200/30 = 40 ไม่ใช่ 60 — กติกาจำนวนตระกูลกะมาก่อนการหักวันขาดเสมอ
  eq([absN(29).monthlyRate, absN(29).total], [1200, 40], "ขาด 29 -> 1,200 - 29x40 = 40");
  eq(absN(30).total, 0,   "ขาด 30 -> เหลือกะเดียว อัตราเป็น 0 อยู่แล้ว");
  eq(absN(31).total, 0,   "ขาดทั้งเดือน -> 0 ไม่ติดลบ");
  eq(absN(2).absentDays, 2, "รายงานจำนวนวันขาดออกมาด้วย");
  // เดือนสั้นกับเดือนยาวต้องหักเท่ากัน — นี่คือประเด็นทั้งหมดของการเปลี่ยนกติกา
  const febAbs1 = (() => {
    const rows = month("E1",2026,2, Array.from({length:28},(_,i)=>["D01","A01","N01"][i%3]));
    rows[0] = { ...rows[0], Deduct_Day:1 };
    return one(rows);
  })();
  eq(febAbs1.total, 1740, "ก.พ. ขาด 1 -> 1,740 เท่ากับ ก.ค. ขาด 1");
}

// ---------- สิ่งที่ต้องไม่เปลี่ยน — เฉลยจริง ก.ค. 2026 ----------
{
  // คนเข้าใหม่กลางเดือน: ถูกจ้าง 19 วัน ไม่ได้ขาดงาน -> ยังต้องได้ 1,140 ตามเฉลย
  const d19 = month("E1",2026,7, jul31(["D01","A01","N01"])).slice(0,19);
  eq([one(d19).absentDays, one(d19).total], [0, 1140], "จ้าง 19 วัน ไม่ขาด -> 1,140 (เฉลยจริง)");
  // ถูกจ้าง 30 วัน ไม่ได้ขาดงาน -> ยังต้องได้ 1,800 ตามเฉลย
  // ต่างจาก "จ้างครบ 31 วันแต่ขาด 1 วัน" ซึ่งได้ 1,740 — สองเคสนี้ต้องแยกกันให้ได้
  const d30 = month("E1",2026,7, jul31(["D01","A01","N01"])).slice(0,30);
  eq([one(d30).absentDays, one(d30).total], [0, 1800], "จ้าง 30 วัน ไม่ขาด -> 1,800 (เฉลยจริง)");
}

// ---------- วันที่ไม่จ่ายเพราะกติกากะ ต้องไม่ถูกนับเป็นวันขาด ----------
{
  // NOR สลับ N03 (<= 15 วัน) จ่ายเฉพาะวัน N03 — วัน NOR ไม่ใช่การขาดงาน ห้ามหักซ้ำ
  // 31 วัน เข้า N03 ทุก ๆ วันที่ 3 = 11 วัน (ไม่เกินเกณฑ์ 15 วัน)
  const rows = month("E1",2026,7, jul31(["N03","NOR","NOR"]));
  const r = one(rows);
  eq([r.absentDays, r.payDays], [0, 11], "วัน NOR ไม่ใช่วันขาดงาน");
  eq(r.total, 440, "11 วัน x (1,200/30) = 440 ตามเดิม ไม่ถูกหักเพิ่ม");
}


// วันหยุด/ลาได้เงิน ไม่ทำให้เสียตระกูลกะ (Pass 1 นับเฉพาะวันที่จ่ายได้)
eq(one(month("E1",2026,7, jul31([null,null,null]))).familyCount, 0, "หยุดทั้งเดือน -> ไม่มีตระกูลกะ -> 0");

// ---------- เทียบกับเฉลยในไฟล์ ----------
eq(run(month("E1",2026,7, jul31(["D01","A01","N01"]))).hasManual, false,
   "ไฟล์ไม่มีคอลัมน์ Shift_Allowance -> ไม่เข้าโหมดเทียบ");

// ใส่เฉลยรายวันให้ตรงกับที่ควรได้ (1800/31 ต่อวัน)
const withKey = month("E1",2026,7, jul31(["D01","A01","N01"]))
  .map(r => ({ ...r, Shift_Allowance: 1800/31 }));
const okRun = run(withKey);
eq(okRun.hasManual, true, "มีคอลัมน์ Shift_Allowance -> เข้าโหมดเทียบ");
eq(okRun.summary[0].manual, 1800, "รวมเฉลยรายวันได้ 1,800");
eq(Math.abs(okRun.summary[0].diff) <= M.MATCH_TOL, true, "ส่วนต่างอยู่ในเกณฑ์ = ถือว่าตรง");

// เฉลยผิดไป 500 บาท -> ต้องจับได้
const badKey = withKey.map((r,i) => i === 0 ? { ...r, Shift_Allowance: 1800/31 + 500 } : r);
eq(run(badKey).summary[0].diff, -500, "เฉลยเกินจริง 500 -> ส่วนต่าง -500");
eq(Math.abs(run(badKey).summary[0].diff) > M.MATCH_TOL, true, "ส่วนต่าง 500 -> ตีเป็นไม่ตรง");

// เฉลยเขียนเป็นข้อความมีลูกน้ำ ต้องอ่านเป็นตัวเลขได้
eq(M.num("1,234.50"), 1234.5, "อ่าน '1,234.50' เป็นตัวเลข");
eq(M.num(""), null,           "ช่องว่าง = ไม่มีเฉลย");
eq(M.num("N/A"), null,        "ข้อความที่ไม่ใช่ตัวเลข = ไม่มีเฉลย");
eq(M.num(0), 0,               "เลข 0 ถือว่ามีค่า (ไม่ใช่ว่าง)");

// เฉลยใส่มาแค่บางคน -> คนที่ไม่มีเฉลยต้องเป็น null ไม่ใช่ 0 (จะได้ไม่ถูกนับว่าไม่ตรง)
const mixed = [
  ...month("E1",2026,7, jul31(["D01","A01","N01"])).map(r=>({ ...r, Shift_Allowance: 1800/31 })),
  ...month("E3",2026,7, jul31(["D01","A01","N01"])),
];
const mixedSum = run(mixed).summary;
eq(mixedSum.find(r=>r.Employee_ID==="E3").manual, null, "คนที่ไม่มีเฉลย -> manual = null");
eq(mixedSum.find(r=>r.Employee_ID==="E3").diff,   null, "คนที่ไม่มีเฉลย -> ไม่คิดส่วนต่าง");

// ---------- ตระกูลกะครอบคลุมรหัสที่ใช้จริง ----------
["D01","D02","D03","NOR","F03","F04"].forEach(c => eq(M.FAMILY_MAP[c], "DAY", `${c} = กะเช้า`));
["A01","A02","A03"].forEach(c => eq(M.FAMILY_MAP[c], "AFT", `${c} = กะบ่าย`));
["N01","N02","N03","N05","N07"].forEach(c => eq(M.FAMILY_MAP[c], "NIT", `${c} = กะดึก`));
eq(one(month("E1",2026,7, jul31(["d01","a01","n01"]))).monthlyRate, 1800, "รหัสกะพิมพ์เล็ก ต้องอ่านได้");

// ---------- ไฟล์เฉลยแยก (ไฟล์สรุป 1 บรรทัด/คน) ----------
eq(M.toYM("2026-07"), "2026-07", "อ่าน '2026-07'");
eq(M.toYM("2026-07-15"), "2026-07", "อ่านวันที่เต็ม -> เดือน");
eq(M.toYM("7/2026"), "2026-07", "อ่าน '7/2026' (เดือน/ปี)");
eq(M.toYM("2026/7"), "2026-07", "อ่าน '2026/7' และเติม 0 หน้าเดือน");
eq(M.toYM("ไม่ใช่วันที่"), null, "ข้อความมั่ว -> null");

// เดาชื่อคอลัมน์: ตรงเป๊ะต้องมาก่อนการเดาแบบมีคำนั้นอยู่ข้างใน
eq(M.findCol(["Employee_Name","Employee_ID"], ["employeeid"]), "Employee_ID", "จับ Employee_ID ไม่ใช่ Employee_Name");
eq(M.findCol(["รหัสพนักงาน","ชื่อ"], ["employeeid","empcode","รหัสพนักงาน"]), "รหัสพนักงาน", "จับหัวคอลัมน์ภาษาไทยได้");
eq(M.findCol(["ชื่อ","แผนก"], ["employeeid"]), null, "ไม่มีคอลัมน์ที่ต้องการ -> null");

const calc = () => run([
  ...month("E1",2026,7, jul31(["D01","A01","N01"])),   // 1,800
  ...month("E3",2026,7, jul31(["D01","A01"])),         // 1,200 (override)
]).summary;

// แบบมีคอลัมน์เดือน + หัวคอลัมน์ภาษาไทย
{
  const s = calc();
  const k = M.parseKeyFile([
    { รหัสพนักงาน:"E1", เดือน:"2026-07", ยอดค่ากะ:1800 },
    { รหัสพนักงาน:"E3", เดือน:"2026-07", ยอดค่ากะ:"1,200.00" },
  ]);
  eq([k.empCol,k.amtCol,k.monCol], ["รหัสพนักงาน","ยอดค่ากะ","เดือน"], "เดาคอลัมน์ไฟล์เฉลยภาษาไทยถูก");
  eq(k.hasMonth, true, "มีคอลัมน์เดือน -> จับคู่ด้วยคน+เดือน");
  const res = M.applyKeyFile(s, k);
  eq([res.matched,res.missing,res.extra], [2,0,0], "จับคู่ครบ 2 รายการ");
  eq(s.map(r=>r.diff), [0,0], "ตรงกับเฉลยทั้งคู่");
}

// แบบไม่มีคอลัมน์เดือน -> จับคู่ด้วยรหัสอย่างเดียว
{
  const s = calc();
  const k = M.parseKeyFile([{ emp_code:"E1", total:1800 }, { emp_code:"E3", total:1000 }]);
  eq(k.hasMonth, false, "ไม่มีคอลัมน์เดือน");
  const res = M.applyKeyFile(s, k);
  eq(res.matched, 2, "ยังจับคู่ได้ด้วยรหัส");
  eq(s.find(r=>r.Employee_ID==="E3").diff, 200, "E3 เฉลย 1,000 แต่ระบบได้ 1,200 -> ต่าง +200");
}

// เฉลยมีคนที่ระบบไม่มี / ระบบมีคนที่เฉลยไม่มี -> ต้องรายงาน ไม่ใช่นับเป็นไม่ตรง
{
  const s = calc();
  const k = M.parseKeyFile([{ Employee_ID:"E1", Shift_Allowance:1800 }, { Employee_ID:"E9", Shift_Allowance:900 }]);
  const res = M.applyKeyFile(s, k);
  eq([res.matched,res.missing,res.extra], [1,1,1], "จับคู่ 1 · ระบบมีแต่เฉลยไม่มี 1 · เฉลยมีแต่ระบบไม่มี 1");
  eq(s.find(r=>r.Employee_ID==="E3").diff, null, "คนที่เฉลยไม่ครอบคลุม -> ไม่คิดส่วนต่าง");
}

// เฉลยแยกหลายบรรทัดต่อคน (เช่นแตกรายกะ) ต้องรวมยอดให้
{
  const s = calc();
  const k = M.parseKeyFile([
    { Employee_ID:"E1", เดือน:"2026-07", ค่ากะ:800 },
    { Employee_ID:"E1", เดือน:"2026-07", ค่ากะ:1000 },
  ]);
  M.applyKeyFile(s, k);
  eq(s.find(r=>r.Employee_ID==="E1").manual, 1800, "รวมหลายบรรทัดของคนเดียวกันเป็น 1,800");
}

// ไฟล์ที่หาคอลัมน์ไม่เจอ ต้องคืน error พร้อมรายชื่อคอลัมน์ (ไว้ขึ้นข้อความบอกผู้ใช้)
{
  const k = M.parseKeyFile([{ ชื่อ:"ก", แผนก:"ข" }]);
  eq(k.error, "หาคอลัมน์ไม่เจอ", "ไม่มีคอลัมน์ที่ต้องการ -> error");
  eq(k.cols, ["ชื่อ","แผนก"], "คืนรายชื่อคอลัมน์ที่พบมาด้วย");
}

// ---------- กฎกะเดี่ยว (บางกะทำกะเดียวทั้งเดือนก็ได้เงิน) ----------
{
  const r = one(month("E1",2026,7, jul31(["N03"])));
  eq([r.monthlyRate, r.total, r.solo, r.soloCode], [1200, 1200, true, "N03"],
     "N03 กะเดียวทั้งเดือน -> 1,200 และติดธง solo");
}
eq(one(month("E1",2026,7, jul31(["N01"]))).total, 0, "N01 กะเดียว -> 0 (ไม่ได้ตั้ง solo_rate)");
eq(one(month("E1",2026,7, jul31(["D01"]))).total, 0, "กะเช้าอย่างเดียว -> 0 (ยืนยันกับผู้ใช้แล้ว)");
{
  // N03 ปนกะอื่น = หมุนกะจริง ใช้กติกาปกติ ไม่ใช่กฎกะเดี่ยว
  const r = one(month("E1",2026,7, jul31(["N03","D01"])));
  eq([r.monthlyRate, r.solo], [1200, false], "N03 + เช้า = 2 ตระกูล -> 1,200 ตามกติกาปกติ");
  const r3 = one(month("E1",2026,7, jul31(["N03","D01","A01"])));
  eq([r3.monthlyRate, r3.solo], [1800, false], "N03 + เช้า + บ่าย = 3 ตระกูล -> 1,800");
}
{
  // N03 + N01 = ตระกูลเดียว (ดึก) แต่ไม่ได้ใช้ N03 กะเดียว -> ไม่เข้ากฎกะเดี่ยว
  const r = one(month("E1",2026,7, jul31(["N03","N01"])));
  eq([r.monthlyRate, r.solo], [0, false], "ดึก 2 รหัส = ตระกูลเดียว และไม่ใช่ N03 ล้วน -> 0");
}
// กะเดี่ยวต้องยังเช็คสิทธิ์ระดับตำแหน่งอยู่
eq(one(month("E2",2026,7, jul31(["N03"]))).total, 0, "N03 กะเดียว แต่ระดับ S2 -> ยังได้ 0");
// ตั้ง solo_rate กะอื่นจาก DB ได้ ไม่ต้องแก้โค้ด
{
  const r = M.computeShiftAllowance(month("E1",2026,7, jul31(["A02"])), empMap,
                                    M.FAMILY_MAP, { A02: 900 }).summary[0];
  eq([r.monthlyRate, r.soloCode], [900, "A02"], "ตั้ง solo_rate ให้กะอื่นได้จาก DB");
}

// ---------- ตัดวันนอกช่วงการจ้าง ----------
{
  // ออกวันที่ 18 ก.ค. (end_date = วันแรกที่พ้นสภาพ) -> ทำงานถึง 17 ก.ค. = 17 วัน
  const empOut = new Map([["E5", { emp_code:"E5", job_level:"O1", end_date:"2026-07-18" }]]);
  const r = M.computeShiftAllowance(month("E5",2026,7, jul31(["D01","A01","N01"])), empOut).summary[0];
  eq(r.payDays, 17, "นับแค่ 17 วัน (ถึงวันก่อน end_date)");
  eq(r.clippedDays, 14, "ตัดออก 14 วัน");
  eq(r.total, 1020, "AKR24021099: 60 x 17 = 1,020 ตรงกับเฉลย");
}
{
  // เข้าใหม่ 13 ก.ค. -> ทำงาน 13-31 = 19 วัน
  const empIn = new Map([["E6", { emp_code:"E6", job_level:"O1", join_date:"2026-07-13" }]]);
  const r = M.computeShiftAllowance(month("E6",2026,7, jul31(["D01","A01","N01"])), empIn).summary[0];
  eq([r.payDays, r.clippedDays, r.total], [19, 12, 1140], "เข้าใหม่กลางเดือน -> 60 x 19 = 1,140");
}
{
  // พ้นสภาพก่อนเดือนนี้ -> ไม่ได้เลย และต้องไม่พังตอนหารด้วย 0 วัน
  const empGone = new Map([["E7", { emp_code:"E7", job_level:"O1", end_date:"2026-07-01" }]]);
  const r = M.computeShiftAllowance(month("E7",2026,7, jul31(["D01","A01","N01"])), empGone);
  eq([r.summary[0].payDays, r.summary[0].total], [0, 0], "พ้นสภาพก่อนเดือน -> 0 ไม่ใช่ NaN");
  eq(r.clipped.length, 1, "รายงานว่ามีคนถูกตัดวัน");
  eq([r.clipped[0].empId, r.clipped[0].days], ["E7", 31], "บอกว่าใครถูกตัดกี่วัน");
}
{
  // ไม่มี join_date / end_date -> ต้องไม่ตัดอะไรเลย
  const r = run(month("E1",2026,7, jul31(["D01","A01","N01"])));
  eq(r.clipped.length, 0, "ไม่มีวันเข้า/ออกในระบบ -> ไม่ตัด");
  eq(r.summary[0].clippedDays, 0, "clippedDays = 0");
}
{
  // วันที่ถูกตัดต้องยังอยู่ในชีตรายวัน เพื่อให้ตรวจย้อนได้
  const empOut = new Map([["E5", { emp_code:"E5", job_level:"O1", end_date:"2026-07-18" }]]);
  const r = M.computeShiftAllowance(month("E5",2026,7, jul31(["D01"])), empOut);
  const out = r.detail.filter(d => d.day_status === "OUT_OF_PERIOD");
  eq(out.length, 14, "วันที่ถูกตัดยังบันทึกไว้ในรายวัน");
  eq(out[0].หมายเหตุ, "หลังพ้นสภาพ", "บอกเหตุผลที่ตัด");
}

// ---------- รหัสกะที่ไม่รู้จัก ----------
{
  const r = run(month("E1",2026,7, jul31(["D01","A01","N01"])));
  eq(r.unknownCodes, [], "รหัสที่รู้จักทั้งหมด -> ไม่มีอะไรให้เตือน");
}
{
  // N04 ยังไม่มีในระบบ -> นับได้แค่ 2 ตระกูล ยอดตกจาก 1,800 เหลือ 1,200
  const r = run(month("E1",2026,7, jul31(["D01","A01","N04"])));
  eq(r.summary[0].monthlyRate, 1200, "รหัสไม่รู้จักทำให้นับตระกูลขาด");
  eq(r.unknownCodes.length, 1, "เตือน 1 รหัส");
  eq([r.unknownCodes[0].code, r.unknownCodes[0].emps], ["N04", 1], "บอกรหัสและจำนวนคนที่ใช้");
  eq(r.unknownCodes[0].days, 10, "นับจำนวนวันที่เจอรหัสนั้น");
  eq(r.unknownCodes[0].payDays, 10, "นับเฉพาะวันจ่ายที่ได้รับผลกระทบด้วย");
}
{
  // พอใส่ N04 = ดึก เข้า famMap ยอดต้องกลับมาเต็ม และคำเตือนต้องหาย
  const rows = month("E1",2026,7, jul31(["D01","A01","N04"]));
  const fixed = M.computeShiftAllowance(rows, empMap, { ...M.FAMILY_MAP, N04:"NIT" });
  eq(fixed.summary[0].monthlyRate, 1800, "เพิ่มรหัสแล้วนับได้ 3 ตระกูล");
  eq(fixed.unknownCodes, [], "เพิ่มรหัสแล้วไม่เตือนอีก");
}
{
  // ช่องกะว่าง = วันหยุด ไม่ใช่รหัสไม่รู้จัก ต้องไม่เตือน
  const r = run(month("E1",2026,7, jul31([null,"A01","N01"])));
  eq(r.unknownCodes, [], "ช่องกะว่าง ไม่ใช่รหัสไม่รู้จัก");
}
{
  // เรียงรหัสที่กระทบวันจ่ายมากที่สุดขึ้นก่อน
  const rows = [
    ...month("E1",2026,7, Array.from({length:31},(_,i)=> i<20 ? "ZZ1" : "ZZ2")),
  ];
  const r = run(rows);
  eq(r.unknownCodes.map(u=>u.code), ["ZZ1","ZZ2"], "เรียงตามผลกระทบมาก -> น้อย");
}

// ---------- NOR สลับ N03: จ่ายเฉพาะวันที่เข้ากะจริง ----------
{
  // เดือน 31 วัน: N03 10 วัน + NOR 21 วัน -> 2 ตระกูล = 1,200 -> 40/วัน x 10 วัน N03
  const shifts = Array.from({length:31}, (_,i) => i < 10 ? "N03" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.monthlyRate, r.shiftOnly], [1200, true], "NOR+N03 -> อัตรา 1,200 และเข้าโหมดจ่ายเฉพาะวันเข้ากะ");
  eq([r.payDays, r.total], [10, 400], "จ่ายเฉพาะ 10 วันที่เข้า N03 = 40 x 10 = 400");
}
{
  // NOR + N01 (ไม่ใช่ N03) -> กติกาปกติ เฉลี่ยทั้งเดือน
  const shifts = Array.from({length:31}, (_,i) => i < 10 ? "N01" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnly, r.payDays, r.total], [false, 31, 1200], "NOR+N01 -> เฉลี่ยทั้งเดือนตามเดิม");
}
{
  // NOR + A01 -> กติกาปกติ
  const shifts = Array.from({length:31}, (_,i) => i < 10 ? "A01" : "NOR");
  eq(one(month("E1",2026,7, shifts)).shiftOnly, false, "NOR+A01 -> ไม่เข้าเกณฑ์นี้");
}
{
  // NOR + N03 + กะที่สาม -> ไม่ใช่คู่ NOR+N03 ล้วน ใช้กติกาปกติ
  const shifts = Array.from({length:31}, (_,i) => ["NOR","N03","A01"][i%3]);
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnly, r.monthlyRate], [false, 1800], "NOR+N03+บ่าย = 3 ตระกูล -> 1,800 เฉลี่ยทั้งเดือน");
}
{
  // วันหยุด/ลาได้เงิน ที่ไม่มีรหัสกะ ต้องไม่ทำให้หลุดออกจากเกณฑ์ NOR+N03
  const shifts = Array.from({length:31}, (_,i) => i < 8 ? "N03" : (i < 26 ? "NOR" : null));
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnly, r.payDays, r.total], [true, 8, 320], "วันหยุดไม่มีรหัสกะ -> ยังเข้าเกณฑ์ จ่าย 8 วัน");
}

// ---------- NOR สลับ F08 (กะดึกใหม่ · user 2026-10-16): กติกาเดียวกับ NOR+N03 ----------
{
  // เคสจริง: เข้า F08 ไม่ถึง 6 วัน แต่เดิมได้เต็ม 1,200 แบบ 2 กะ
  const shifts = Array.from({length:31}, (_,i) => i < 5 ? "F08" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.monthlyRate, r.shiftOnly, r.payDays, r.total], [1200, true, 5, 200], "NOR+F08 5 วัน -> จ่ายเฉพาะ 5 วัน F08 = 40 x 5 = 200 (ไม่ใช่เต็ม 1,200)");
}
{
  const shifts = Array.from({length:31}, (_,i) => i < 18 ? "F08" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnlyFull, r.total], [true, 1200], "NOR+F08 18 วัน (> 15) -> เต็ม 1,200 แบบ N03");
}
{
  const shifts = Array.from({length:31}, (_,i) => ["NOR","F08","A01"][i%3]);
  eq(one(month("E1",2026,7, shifts)).shiftOnly, false, "NOR+F08+บ่าย -> กติกาปกติ (3 ตระกูล)");
}

{
  // เคสจริง AKR24041143 ก.ย. 69: ทำ D01 + เข้า F08 ไม่กี่วัน (+ N01 ตั้งไว้ในวันหยุด) → จ่ายเฉพาะวัน F08
  const base = month("E1",2026,9, Array.from({length:30}, (_,i) => i < 4 ? "F08" : "D01"));
  const rows = base.map((r, i) => [6,13,20,27].includes(i) ? { ...r, Shift: "N01", Day_Type: "H", Check_In: "", Check_Out: "" } : r);
  const r = one(rows);
  eq([r.shiftOnly, r.payDays, r.total], [true, 4, 160], "D01 + F08 4 วัน → จ่ายเฉพาะ 4 วัน F08 = 40 x 4 = 160");
  const r2 = one(month("E1",2026,9, Array.from({length:30}, (_,i) => i < 3 ? "F08" : ["D01","D02","NOR"][i%3])));
  eq([r2.shiftOnly, r2.total], [true, 120], "F08 กับกะเช้าหลายรหัส (D01/D02/NOR) → ยังจ่ายเฉพาะวัน F08");
  eq(one(month("E1",2026,9, Array.from({length:30}, (_,i) => i < 3 ? "F08" : ["D01","A01"][i%2]))).shiftOnly, false, "F08 + กะบ่าย → กติกาปกติ (หมุนจริง)");
}

// ---------- รหัสกะที่ติดมากับวันหยุด (ไม่ได้มาทำงาน) ไม่นับเป็นตระกูลกะ (user 2026-10-16) ----------
// วันหยุดที่มีรหัสกะติดมา: Day_Type H · ไม่มีเวลาเข้า-ออก
const offWith = (rows, idx, code) => rows.map((r, i) => idx.includes(i) ? { ...r, Shift: code, Day_Type: "H", Check_In: "", Check_Out: "" } : r);
{
  // เคสจริง AKR24041143 ก.ย. 69: ทำ D01 ทั้งเดือน แต่วันหยุด 8 วันมี N01 ติดอยู่ → เดิมนับ ดึก+เช้า ได้ 1,200
  const rows = offWith(month("E1",2026,9, Array(30).fill("D01")), [5,6,12,13,19,20,26,27], "N01");
  const r = one(rows);
  eq([r.familyCount, r.total], [1, 0], "ทำงานจริงแค่ D01 (เช้า) · N01 ในวันหยุดไม่นับ → 1 ตระกูล = 0");
}
{
  // NOR สลับ N03 แต่วันหยุดมีรหัส N01 ติดมา → ยังเป็นคู่ NOR+N03 จ่ายเฉพาะวัน N03
  const base = month("E1",2026,7, Array.from({length:31}, (_,i) => i < 8 ? "N03" : "NOR"));
  const r = one(offWith(base, [29, 30], "N01"));
  eq([r.shiftOnly, r.payDays, r.total], [true, 8, 320], "รหัสในวันหยุดไม่ทำให้หลุดคู่ NOR+N03");
}

// ---------- N03 เกิน 15 วัน (รวมวันหยุด) -> จ่ายเต็มอัตรา ----------
{
  // N03 20 วัน + NOR 11 วัน -> 20 > 15 -> จ่ายเต็ม 1,200 ไม่ pro-rate
  const shifts = Array.from({length:31}, (_,i) => i < 20 ? "N03" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnlyFull, r.total], [true, 1200], "N03 20 วัน -> เต็ม 1,200");
  eq(r.shiftOnly, false, "เข้าโหมดเต็มแล้ว ไม่ใช่โหมดจ่ายเฉพาะวัน N03");
}
{
  // N03 10 วัน + วันหยุด 8 วัน = 18 > 15 -> เต็ม (คำว่า "รวมวันหยุด")
  const shifts = Array.from({length:31}, (_,i) => i < 10 ? "N03" : (i < 18 ? null : "NOR"));
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnlyFull, r.total], [true, 1200], "N03 10 + วันหยุด 8 = 18 -> เต็ม 1,200");
}
{
  // N03 10 วัน + วันหยุด 3 วัน = 13 ไม่เกิน 15 -> จ่ายเฉพาะวัน N03
  const shifts = Array.from({length:31}, (_,i) => i < 10 ? "N03" : (i < 13 ? null : "NOR"));
  const r = one(month("E1",2026,7, shifts));
  eq([r.shiftOnlyFull, r.shiftOnly], [false, true], "13 วัน -> ยังอยู่โหมดจ่ายเฉพาะวัน N03");
  eq([r.payDays, r.total], [10, 400], "จ่าย 40 x 10 = 400");
}
{
  // 15 วันพอดี = ยังไม่เกิน -> ยังไม่เต็ม (เกณฑ์คือ "มากกว่า 15")
  const shifts = Array.from({length:31}, (_,i) => i < 15 ? "N03" : "NOR");
  eq(one(month("E1",2026,7, shifts)).shiftOnlyFull, false, "15 วันพอดี -> ยังไม่ใช่เต็ม");
  const s16 = Array.from({length:31}, (_,i) => i < 16 ? "N03" : "NOR");
  eq(one(month("E1",2026,7, s16)).shiftOnlyFull, true, "16 วัน -> เต็ม");
}

// ---------- NOR + F01 = แบบ NOR + N03 (user 2026-10-20 · เดิมไม่จ่าย) ----------
{
  const shifts = Array.from({length:31}, (_,i) => i < 8 ? "F01" : "NOR");
  const r = one(month("E1",2026,7, shifts));
  eq([r.monthlyRate, r.shiftOnly, r.shiftPayCode], [1200, true, "F01"], "NOR + F01 -> เรต 1,200 จ่ายเฉพาะวัน F01");
  eq([r.payDays, r.absentDays, r.total], [8, 0, 320], "F01 8 วัน x 40 = 320 · วัน NOR ไม่ใช่วันขาด");
  eq(r.solo, false, "ไม่ใช่กฎกะเดี่ยว");
}
{
  // ตั้ง F01 เป็นตระกูลไหนก็ได้ผลเท่าเดิม
  const shifts = Array.from({length:31}, (_,i) => i < 8 ? "F01" : "NOR");
  const asNight = M.computeShiftAllowance(month("E1",2026,7, shifts), empMap,
                                          { ...M.FAMILY_MAP, F01:"NIT" }).summary[0];
  eq([asNight.monthlyRate, asNight.total], [1200, 320], "F01 เป็นกะดึกใน DB -> ยัง 320");
}
{
  const s16 = Array.from({length:31}, (_,i) => i < 16 ? "F01" : "NOR");
  const r = one(month("E1",2026,7, s16));
  eq([r.shiftOnlyFull, r.total], [true, 1200], "F01 16 วัน -> เต็ม 1,200");
  const s15 = Array.from({length:31}, (_,i) => i < 15 ? "F01" : "NOR");
  eq(one(month("E1",2026,7, s15)).total, 600, "15 วันพอดี -> 40 x 15 = 600");
}
{
  // F01 ปนกับกะอื่นด้วย = ไม่ใช่คู่ NOR+F01 ล้วน -> กลับไปใช้กติกาปกติ
  const shifts = Array.from({length:31}, (_,i) => ["NOR","F01","A01"][i%3]);
  const r = M.computeShiftAllowance(month("E1",2026,7, shifts), empMap,
                                    { ...M.FAMILY_MAP, F01:"DAY" }).summary[0];
  eq([r.shiftOnly, r.monthlyRate, r.total], [false, 1200, 1200], "NOR+F01+บ่าย -> ใช้กติกาปกติ (เช้า+บ่าย = 1,200)");
}
{
  // F01 อย่างเดียวทั้งเดือน = ไม่ใช่คู่ -> กติกาปกติ (กะเดียว = 0 อยู่ดี)
  const r = one(month("E1",2026,7, jul31(["F01"])));
  eq([r.shiftOnly, r.total], [false, 0], "F01 ล้วน ไม่ใช่คู่ NOR+F01");
}

// ---------- สาย Process: ได้วัน N03 ตามปกติ (user 2026-10-20 · เลิกข้อยกเว้นเดิม) ----------
{
  const procMap = new Map([["P1", { emp_code:"P1", job_level:"O2", section:"Process Plant" }]]);
  const shifts = Array.from({length:31}, (_,i) => ["D01","A01","N03"][i%3]);
  const rP = M.computeShiftAllowance(month("P1",2026,7, shifts), procMap).summary[0];
  eq([rP.monthlyRate, rP.payDays, rP.total], [1800, 31, 1800], "Process เข้า N03 ได้ครบเหมือนทุกคน");
}

// ---------- เกิน 15 วัน: วันหยุด/ลาที่ติดรหัสอื่น (NOR) ไม่นับ (user 2026-10-20 · AKR25011260) ----------
{
  // F01 ทำจริง 3 · วันหยุดติด F01 5 · วันหยุด/ลาติด NOR 14 → นับได้ 8 ไม่ใช่ 22
  const offWith2 = (rows, idx, code) => rows.map((r, i) => idx.includes(i) ? { ...r, Shift: code, Day_Type: "H", Check_In: "", Check_Out: "" } : r);
  let rows = month("E1",2026,9, Array.from({length:30}, (_,i) => [17,20,21].includes(i) ? "F01" : "NOR"));
  rows = offWith2(rows, [18,19,22,25,26], "F01");
  rows = offWith2(rows, [1,2,4,5,10,11,12,13,23,24,27,28,29,3], "NOR");
  const r = one(rows);
  eq([r.shiftOnly, r.shiftOnlyFull, r.payDays, r.total], [true, false, 8, 320], "F01 3 + หยุดติด F01 5 = 8 วัน → 320 ไม่ใช่เต็ม");
}

// ---------- กติกาเก่า (opts.legacy) ใช้คิดยอดตกเบิก ย้อนถึง time ก.ค. ----------
{
  const legacy = (rows, map = empMap) => M.computeShiftAllowance(rows, map, M.FAMILY_MAP, undefined, new Set(), { legacy:true }).summary[0];
  const f01 = Array.from({length:31}, (_,i) => i < 8 ? "F01" : "NOR");
  eq(legacy(month("E1",2026,7, f01)).total, 0, "กติกาเก่า NOR+F01 = 0");
  eq(one(month("E1",2026,7, f01)).total - legacy(month("E1",2026,7, f01)).total, 320, "ตกเบิก NOR+F01 8 วัน = 320");
  const procMap = new Map([["P1", { emp_code:"P1", job_level:"O2", section:"Process Plant" }]]);
  const sh = Array.from({length:31}, (_,i) => ["D01","A01","N03"][i%3]);
  eq(legacy(month("P1",2026,7, sh), procMap).total, 1260, "กติกาเก่า Process ไม่ได้วัน N03 (60 x 21)");
  eq(M.computeShiftAllowance(month("P1",2026,7, sh), procMap).summary[0].total, 1800, "กติกาใหม่ได้ครบ → ตกเบิก 540");
  const plain = Array.from({length:31}, (_,i) => ["D01","A01","N01"][i%3]);
  eq(legacy(month("E1",2026,7, plain)).total, one(month("E1",2026,7, plain)).total, "คนทั่วไป กติกาเก่า = ใหม่ (ไม่มีตกเบิก)");
  eq(one(month("E1",2026,7, f01)).codeDays.F01, 8, "นับวันต่อรหัสไว้บอกเหตุผล");
}

// ---------- ลาป่วยยาว: ต้องกดอนุมัติถึงจะจ่าย ----------
{
  const sickAll = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map(r=>({ ...r, Check_In:"", Leave_No_Deduct:1, "หมายเหตุ":"ลาป่วย" }));
  // ยังไม่อนุมัติ -> 0
  const r0 = run(sickAll);
  eq([r0.summary[0].total, r0.noWork[0].approved], [0, false], "ยังไม่อนุมัติ -> ฿0");
  // อนุมัติแล้ว -> จ่ายตามปกติ
  const r1 = M.computeShiftAllowance(sickAll, empMap, M.FAMILY_MAP, undefined, new Set(["E1||2026-07"]));
  eq([r1.summary[0].total, r1.summary[0].approvedNoWork], [1800, true],
     "อนุมัติแล้ว -> จ่าย 1,800 (อนุมัติทับทั้งกฎไม่มีวันทำงาน และกฎลาป่วยยาว)");
  eq(r1.noWork[0].approved, true, "ธงอนุมัติขึ้นในรายการให้เห็น");
  // อนุมัติคนละเดือน ไม่ควรมีผล
  const r2 = M.computeShiftAllowance(sickAll, empMap, M.FAMILY_MAP, undefined, new Set(["E1||2026-06"]));
  eq(r2.summary[0].total, 0, "อนุมัติคนละเดือน -> ไม่มีผล");
}

// ---------- ลาไม่รับค่าจ้าง / พักงาน / ลาป่วย ----------
// ลาไม่รับค่าจ้าง = ไม่จ่าย (ล็อกกติกานี้ไว้ ห้ามหลุด)
eq(M.PAYABLE.has("UNPAID_LEAVE"), false, "ลาไม่รับค่าจ้าง ไม่ใช่วันจ่าย");
eq(M.PAYABLE.has("SUSPENDED"),    false, "วันพักงาน ไม่ใช่วันจ่าย");
eq(M.PAYABLE.has("ABSENT"),       false, "ขาดงาน ไม่ใช่วันจ่าย");
{
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]));
  rows[0] = { ...rows[0], Leave_Deduct:1 };
  eq(one(rows).payDays, 30, "ลาไม่รับค่าจ้าง 1 วัน -> วันจ่ายลดเหลือ 30");
}

// เดาคอลัมน์ "พักงาน" / "ประเภทการลา" / "หมายเหตุ" ต้องไม่ไปทับคอลัมน์เดิมที่ระบบใช้อยู่
eq(M.detectExtraCols(["Employee_ID","Suspend","Leave_Type"]),
   { suspendCol:"Suspend", leaveTypeCol:"Leave_Type", noteCol:null }, "จับคอลัมน์อังกฤษได้");
eq(M.detectExtraCols(["พักงาน","ประเภทการลา"]),
   { suspendCol:"พักงาน", leaveTypeCol:"ประเภทการลา", noteCol:null }, "จับหัวคอลัมน์ไทยได้");
eq(M.detectExtraCols(["Leave_Deduct","Leave_No_Deduct","Check_In"]),
   { suspendCol:null, leaveTypeCol:null, noteCol:null }, "ไม่มีคอลัมน์เสริม -> ต้องไม่ไปหยิบ Leave_Deduct มาใช้ผิด");
eq(M.detectExtraCols(["Employee_ID","Note"]).noteCol,     "Note",     "จับช่องหมายเหตุอังกฤษ");
eq(M.detectExtraCols(["Employee_ID","หมายเหตุ"]).noteCol, "หมายเหตุ", "จับช่องหมายเหตุไทย");

// ---- จับพักงาน/ลาป่วยจากข้อความในช่องหมายเหตุ (ที่ไฟล์จริงใช้) ----
{
  const c = { noteCol:"หมายเหตุ" };
  eq(M.isSuspendRow({ "หมายเหตุ":"พักงาน 3 วัน" }, c), true,  "หมายเหตุมีคำว่าพักงาน -> พักงาน");
  eq(M.isSuspendRow({ "หมายเหตุ":"Suspended" }, c),    true,  "คำอังกฤษก็จับได้ ไม่สนตัวพิมพ์");
  eq(M.isSuspendRow({ "หมายเหตุ":"ลาพักร้อน" }, c),    false, "ลาพักร้อน ไม่ใช่พักงาน");
  eq(M.isSuspendRow({ "หมายเหตุ":"" }, c),             false, "หมายเหตุว่าง -> ไม่ใช่");
  eq(M.isSickRow({ "หมายเหตุ":"ลาป่วย" }, c),          true,  "หมายเหตุมีคำว่าป่วย -> ลาป่วย");
  eq(M.isSickRow({ "หมายเหตุ":"Sick Leave" }, c),      true,  "คำอังกฤษก็จับได้");
  eq(M.isSickRow({ "หมายเหตุ":"ลากิจ" }, c),           false, "ลากิจ ไม่ใช่ลาป่วย");
  eq(M.isSickRow({ "หมายเหตุ":"ลาป่วยครึ่งวัน" }, c),  true,  "ข้อความยาวกว่าคำ ก็ยังจับได้");
}
{
  // ไม่มีช่องหมายเหตุเลย -> ต้องไม่พัง และไม่ตีความอะไร
  eq(M.isSuspendRow({ Note:"พักงาน" }, {}), false, "ไม่ได้ระบุคอลัมน์ -> ไม่ตีความ");
}
{
  // เก็บข้อความที่จับได้ไว้ให้คนตรวจ
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map((r,i)=> i<2 ? { ...r, "หมายเหตุ":"พักงาน" }
              : i<5 ? { ...r, Check_In:"", Leave_No_Deduct:1, "หมายเหตุ":"ลาป่วย" } : { ...r, "หมายเหตุ":"" });
  const res = run(rows);
  eq(res.noteHits.suspend, [{text:"พักงาน", count:2}], "รายงานข้อความที่ตีความว่าพักงาน");
  eq(res.noteHits.sick,    [{text:"ลาป่วย", count:3}], "รายงานข้อความที่ตีความว่าลาป่วย");
  eq(res.summary[0].suspendDays, 2, "พักงาน 2 วัน");
}

// พักงาน = ไม่จ่ายวันนั้น แม้จะมีเวลาเข้างานติดมาด้วย
{
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"])).map((r,i)=>({ ...r, Suspend: i<3 ? "Y" : "" }));
  const r = one(rows);
  eq([r.suspendDays, r.payDays], [3, 28], "พักงาน 3 วัน -> ไม่นับเป็นวันจ่าย");
  eq(r.total, 1620, "พักงาน 3 วัน -> 1,800 - 180 = 1,620");
}

// ลาป่วยติดต่อกัน 3 วันขึ้นไป -> ไม่จ่ายวันลาในช่วงนั้น
const sickDay = r => ({ ...r, Check_In:"", Leave_No_Deduct:1, Leave_Type:"Sick Leave" });
{
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"])).map((r,i)=> i<4 ? sickDay(r) : r);
  const res = run(rows);
  eq(res.sickRuns.length, 1, "ลาป่วยติดกัน 4 วัน -> ขึ้นเตือน");
  eq([res.sickRuns[0].run, res.sickRuns[0].unpaidSickDays], [4, 4], "ตัด 4 วันนั้นออก");
  eq([res.summary[0].payDays, res.summary[0].total], [27, 1560], "ลาป่วยยาว 4 วัน -> 1,800 - 240 = 1,560");
}
{
  // ลาป่วยยาวบางส่วน + HR กดอนุมัติ -> จ่ายคืนวันลาให้
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"])).map((r,i)=> i<4 ? sickDay(r) : r);
  const ok = M.computeShiftAllowance(rows, empMap, M.FAMILY_MAP, undefined, new Set(["E1||2026-07"]));
  eq([ok.summary[0].payDays, ok.summary[0].total], [31, 1800], "อนุมัติแล้ว -> จ่ายวันลาป่วยด้วย");
  eq(ok.sickRuns[0].approved, true, "ธงอนุมัติขึ้นในรายการลาป่วย");
}
{
  // ติดกัน 2 วัน ยังไม่ถึงเกณฑ์ -> จ่ายตามปกติ
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"])).map((r,i)=> i<2 ? sickDay(r) : r);
  const res = run(rows);
  eq(res.sickRuns.length, 0, "ป่วย 2 วันติด -> ไม่เข้าเกณฑ์");
  eq(res.summary[0].payDays, 31, "ยังจ่ายครบ");
}
{
  // ลาป่วยกระจาย วันเว้นวัน -> ไม่ติดกัน จ่ายตามปกติ
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"])).map((r,i)=> i%5===0 ? sickDay(r) : r);
  const res = run(rows);
  eq([res.sickRuns.length, res.summary[0].payDays], [0, 31], "ลาป่วยวันเว้นวัน -> จ่ายครบ");
}
{
  // ⚠️ ลาข้ามวันหยุดประจำสัปดาห์: ป่วย-ป่วย-หยุด-ป่วย-ป่วย = ติดกัน 4 วัน ไม่ใช่ 2+2
  const shifts = Array.from({length:31}, (_,i) => i===2 ? null : "D01");
  const rows = month("E1",2026,7, shifts).map((r,i)=> (i<2 || i===3 || i===4) ? sickDay(r) : r)
    .map((r,i)=> i>=5 ? { ...r, Shift: ["D01","A01","N01"][i%3] } : r);
  const res = run(rows);
  eq(res.sickRuns[0].run, 4, "วันหยุดคั่นกลาง ไม่ตัดช่วง -> นับได้ 4 วันติด");
  eq(res.sickRuns[0].unpaidSickDays, 4, "ตัดวันลาทั้ง 4 วัน");
  eq(res.summary[0].payDays, 27, "31 - 4 = 27 (วันหยุดที่คั่นยังจ่าย)");
}
{
  // วันหยุดคั่น แต่มีป่วยแค่ข้างละ 1 = ติดกัน 2 วัน ยังไม่ถึงเกณฑ์
  const shifts = Array.from({length:31}, (_,i) => i===1 ? null : "D01");
  const rows = month("E1",2026,7, shifts).map((r,i)=> (i===0 || i===2) ? sickDay(r) : r)
    .map((r,i)=> i>=3 ? { ...r, Shift: ["D01","A01","N01"][i%3] } : r);
  const res = run(rows);
  eq(res.sickRuns.length, 0, "ป่วย-หยุด-ป่วย = 2 วัน ยังไม่เข้าเกณฑ์");
  eq(res.summary[0].payDays, 31, "จ่ายครบ");
}
{
  // วันทำงานปกติคั่นกลาง = ตัดช่วงจริง -> 2+2 ไม่เข้าเกณฑ์
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map((r,i)=> (i<2 || i===3 || i===4) ? sickDay(r) : r);
  eq(run(rows).sickRuns.length, 0, "วันทำงานคั่นกลาง -> ตัดช่วง เป็น 2+2");
}
{
  // ลาป่วยทั้งเดือน ไม่มีวันทำงานจริงเลย -> ไม่จ่าย
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map(r=>({ ...r, Check_In:"", Leave_No_Deduct:1, Leave_Type:"Sick Leave" }));
  const res = run(rows);
  eq([res.summary[0].workedDays, res.summary[0].total], [0, 0], "ลาป่วยทั้งเดือน -> ฿0");
  eq(res.noWork.length, 1, "รายงานว่าใครไม่มีวันทำงานเลย");
  eq(res.summary[0].noWorkedDay, true, "ติดธงไว้ให้เห็นในตาราง");
}
{
  // ไม่มีคอลัมน์ประเภทการลา -> แยกลาป่วยไม่ได้ ต้องไม่เดาเอง และไม่เตือนมั่ว
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map((r,i)=> i<5 ? { ...r, Check_In:"", Leave_No_Deduct:1 } : r);
  const res = run(rows);
  eq([res.sickRuns.length, res.summary[0].sickDays], [0, 0], "ไม่มีคอลัมน์ -> ไม่นับว่าป่วย");
  eq(res.summary[0].payDays, 31, "ลาได้เงินยังนับเป็นวันจ่ายเหมือนเดิม");
}

// ---------- หมายเหตุที่บอกเองว่าไม่ได้เงิน (เคสจริง ก.ค. 2026) ----------
{
  const c = { noteCol:"หมายเหตุ" };
  eq(M.isUnpaidNote({ "หมายเหตุ":"ลาป่วยไม่จ่ายเงินหักเงิน" }, c), true,
     "ลาป่วยแบบไม่จ่ายเงิน -> ไม่ได้เงิน");
  eq(M.isUnpaidNote({ "หมายเหตุ":"วันหยุดปกติ ลาป่วยไม่จ่ายเงินหักเงิน" }, c), true,
     "ขึ้นต้นด้วยวันหยุดปกติ ก็ยังจับได้");
  eq(M.isUnpaidNote({ "หมายเหตุ":"พักงานไม่รับค่าจ้าง" }, c), true, "ไม่รับค่าจ้าง -> ไม่ได้เงิน");
  eq(M.isUnpaidNote({ "หมายเหตุ":"ลาป่วย ปวดท้อง" }, c),     false, "ลาป่วยธรรมดา -> ยังได้เงิน");
  eq(M.isUnpaidNote({ "หมายเหตุ":"ลาป่วย ผ่าตัด" }, c),      false, "ลาป่วยผ่าตัด -> ยังได้เงิน");

  // หมายเหตุชนะชนิดการลา: ถึงจะติด Leave_No_Deduct (ลาได้เงิน) ก็ต้องไม่จ่าย
  eq(M.dayStatus({ Leave_No_Deduct:1, "หมายเหตุ":"ลาป่วยไม่จ่ายเงินหักเงิน" }, c), "UNPAID_LEAVE",
     "หมายเหตุบอกไม่จ่าย -> ชนะ Leave_No_Deduct");
  eq(M.dayStatus({ Leave_No_Deduct:1, "หมายเหตุ":"ลาป่วย ปวดท้อง" }, c), "PAID_LEAVE",
     "ลาป่วยปกติ -> ยังเป็นวันจ่าย");
  // พักงานยังมาก่อน
  eq(M.dayStatus({ "หมายเหตุ":"พักงานไม่รับค่าจ้าง" }, c), "SUSPENDED", "พักงานมาก่อนเสมอ");
}
{
  // 5 วันเป็นลาป่วยไม่จ่ายเงิน -> วันจ่ายลดจาก 31 เหลือ 26
  const rows = month("E1",2026,7, jul31(["D01","A01","N01"]))
    .map((r,i)=> i<5 ? { ...r, Check_In:"", Leave_No_Deduct:1, "หมายเหตุ":"ลาป่วยไม่จ่ายเงินหักเงิน" } : r);
  const res = run(rows);
  eq(res.summary[0].payDays, 26, "ลาป่วยไม่จ่ายเงิน 5 วัน -> จ่าย 26 วัน");
  eq(res.summary[0].total, 1500, "ลาป่วยไม่จ่ายเงิน 5 วัน -> 1,800 - 300 = 1,500");
  eq(res.summary[0].sickDays, 5, "ยังนับเป็นลาป่วยสำหรับการเตือน");
  eq(res.noteHits.unpaid, [{text:"ลาป่วยไม่จ่ายเงินหักเงิน", count:5}], "รายงานข้อความที่ตีว่าไม่ได้เงิน");
}

// ---------- เดาสาเหตุที่ไม่ตรง (อิงเคสจริง ก.ค. 2026 ทั้ง 11 ราย) ----------
// r จำลอง: อัตรา/เดือน, วันจ่ายที่ระบบคิด, ยอดระบบ, เฉลย
const cd = (monthlyRate, payDays, total, manual, extra={}) => M.classifyDiff({
  monthlyRate, payDays, total, manual, diff: Math.round((total-manual)*100)/100,
  families:"ดึก", month:"2026-07", joinDate:"", endDate:"", ...extra,
});
eq(cd(1800, 31, 1800, 1800), null, "ตรงกันพอดี -> ไม่ต้องเดาสาเหตุ");
eq(cd(1800, 31, 1800, 1799.5), null, "ต่างต่ำกว่าเกณฑ์ -> ไม่ถือว่าไม่ตรง");

// กลุ่ม 1: วันเท่ากัน ต่างแค่ตัวหาร 30 vs วันจริงในเดือน
eq(cd(1800, 30, 1741.94, 1800).key,  "base30", "AKR23030950: 30 วัน x (1800/30) = 1800");
eq(cd(1800, 19, 1103.23, 1140).key,  "base30", "AKR26071372: 19 วัน x 60 = 1,140");

// กลุ่ม 2: จำนวนวันที่คิดไม่ตรงกัน — ต้องถอดกลับได้ว่าเฉลยคิดกี่วัน
eq(cd(1800, 28, 1625.81, 1620).keyDays, 27, "AKR23030899: เฉลยคิด 27 วัน (ระบบ 28)");
eq(cd(1800, 31, 1800, 1620).keyDays,    27, "AKR23030890: เฉลยคิด 27 วัน (ระบบ 31)");
eq(cd(1800, 31, 1800, 1020).keyDays,    17, "AKR24021099: เฉลยคิด 17 วัน");
eq(cd(1800, 26, 1509.68, 360).keyDays,   6, "AKR24111246: เฉลยคิด 6 วัน");
eq(cd(1200, 31, 1200, 160).keyDays,      4, "AKR23020867: อัตรา 1,200 -> 40/วัน -> 4 วัน");

// ถ้าคนนั้นพ้นสภาพ/เข้าใหม่ในเดือนนั้น ให้บอกไว้ในป้ายด้วย
eq(cd(1800, 31, 1800, 1020, {endDate:"2026-07-18"}).label.includes("พ้นสภาพ 2026-07-18"), true,
   "มี end_date ในเดือนนั้น -> ชี้เบาะแสให้");
eq(cd(1800, 31, 1800, 1020, {joinDate:"2026-07-15"}).label.includes("เข้าใหม่ 2026-07-15"), true,
   "มี join_date ในเดือนนั้น -> ชี้เบาะแสให้");
eq(cd(1800, 31, 1800, 1020, {endDate:"2026-05-18"}).label.includes("พ้นสภาพ"), false,
   "วันพ้นสภาพคนละเดือน -> ไม่ใช่เบาะแสของเดือนนี้");

// กลุ่ม 3: เกณฑ์จำนวนตระกูลไม่ตรงกัน
eq(cd(0, 31, 0, 1200).key, "single-family", "AKR23020866: ระบบนับกะเดียว -> 0 แต่เฉลยจ่าย 1,200");
eq(cd(1800, 31, 1800, 0).key, "zero-key",   "AKR23030887: เฉลยไม่จ่ายเลย");
eq(cd(1200, 31, 1200, 0).key, "zero-key",   "AKR24061198: เฉลยไม่จ่ายเลย");

// ยอดที่ถอดกลับเป็นจำนวนวันเต็มไม่ได้ -> ต้องไม่มั่วสาเหตุ
eq(cd(1800, 31, 1800, 777.77).key, "other", "ยอดแปลก ๆ -> บอกตรง ๆ ว่ายังไม่รู้สาเหตุ");

// ---------- ระดับ ณ สิ้นเดือนของข้อมูลเวลา (user 2026-11-20: AKR25011257 O1 → S1 มีผล 2/11) ----------
{
  const mv = [{ emp_code:"E2", date:"2026-11-02", org_from:{ job_level:"O1" }, org_to:{ job_level:"S1" } }];
  eq(M.levelAt({ job_level:"S1" }, mv, "2026-10"), "O1", "ปรับระดับหลังสิ้นเดือน → ใช้ระดับเดิม");
  eq(M.levelAt({ job_level:"S1" }, mv, "2026-11"), "S1", "เดือนที่ปรับแล้ว → ระดับใหม่");
  eq(M.levelAt({ job_level:"S1" }, [{ date:"2026-11-01", org_from:'{"job_level":"O1"}', org_to:'{"job_level":"S1"}' }], "2026-10"), "O1", "มีผลวันที่ 1 → เดือนก่อนยังเป็นระดับเดิม (JSON เป็นข้อความก็อ่านได้)");
  eq(M.levelAt({ job_level:"O1" }, [{ date:"2026-11-02", org_from:{ job_level:"O1" }, org_to:{ job_level:"S1", _pending:true } }], "2026-10"), "O1", "ยังรอปรับทะเบียน → ไม่ย้อน");
  eq(M.levelAt({ job_level:"S1" }, [{ date:"2026-11-02", org_from:{ department:"Mining" } }], "2026-10"), "S1", "ไม่มีระดับเดิมใน org_from → ใช้ระดับปัจจุบัน");
  const two = [{ date:"2026-12-01", org_from:{ job_level:"S1" } }, { date:"2026-11-02", org_from:{ job_level:"O1" } }];
  eq(M.levelAt({ job_level:"S2" }, two, "2026-10"), "O1", "หลายรายการ → ใช้รายการแรกหลังสิ้นเดือน");
  const shifts = Array.from({ length:31 }, (_, i) => ["D01","A01","N01"][i % 3]);
  const r = M.computeShiftAllowance(month("E2", 2026, 10, shifts), empMap, undefined, undefined, new Set(), { moves: new Map([["E2", mv]]) }).summary[0];
  eq([r.job_level, r.level_now, r.eligible], ["O1", "S2", true], "คนที่ปรับเป็น S หลังเดือนนั้น ยังได้ค่ากะของเดือนนั้น");
}

// ---------- ลาพักร้อน/ลาหยุดชดเชยนับเป็นตระกูลกะ ตั้งแต่ time ต.ค. 2026 (user 2026-12-21) ----------
{
  // พ.ย. 30 วัน: D01 10 วัน, A01 10 วัน, สัปดาห์กะดึก N01 ลาพักร้อนทั้งหมด (10 วัน)
  const mk = (ym, note) => { const [y, m] = ym.split("-").map(Number);
    return month("E1", y, m, Array.from({ length: 30 }, (_, i) => i < 10 ? "D01" : i < 20 ? "A01" : "N01"))
      .map((r, i) => i >= 20 ? { ...r, Check_In: "", Check_Out: "", Leave_No_Deduct: 1, "หมายเหตุ": note } : { ...r, "หมายเหตุ": "" }); };   // ไฟล์จริงมีคอลัมน์หมายเหตุทุกแถว
  eq(one(mk("2026-11", " ลาพักร้อน  ลาพักผ่อน")).monthlyRate, 1800, "พ.ย.: กะดึกลาพักร้อนทั้งสัปดาห์ ยังนับ 3 ตระกูล → 1,800");
  eq(one(mk("2026-11", " ลาหยุดชดเชย  ไปธุระ")).monthlyRate, 1800, "ลาหยุดชดเชยก็นับ");
  eq(one(mk("2026-11", " ลาป่วย  ลาพักร้อนไม่ได้")).monthlyRate, 1200, "ลาป่วยไม่นับ (ดูคำ ลา… คำแรกเท่านั้น)");
  eq(one(mk("2026-10", " ลาพักร้อน")).monthlyRate, 1800, "time ต.ค. ใช้กติกาใหม่แล้ว (ตกเบิก)");
  eq(one(mk("2026-09", " ลาพักร้อน")).monthlyRate, 1200, "time ก.ย. ยังใช้กติกาเดิม");
  const rows = mk("2026-10", " ลาพักร้อน");
  const oldR = M.computeShiftAllowance(rows, empMap, undefined, undefined, new Set(), { legacy: true }).summary[0];
  eq([oldR.monthlyRate, one(rows).total - oldR.total], [1200, 600], "ตกเบิก time ต.ค. = 1,800 − 1,200");
  const nov = mk("2026-11", " ลาพักร้อน"), oldN = M.computeShiftAllowance(nov, empMap, undefined, undefined, new Set(), { legacy: true }).summary[0];
  eq([one(nov).monthlyRate, oldN.monthlyRate], [1800, 1800], "time พ.ย. ยังไม่ได้จ่าย → ไม่ขึ้นตกเบิก (กติกาใหม่ทั้งสองฝั่ง)");
  // วันหยุดประจำสัปดาห์ที่ติด N01 ยังไม่นับ (กันเคส 2026-10-16)
  const off = month("E1", 2026, 11, Array.from({ length: 30 }, (_, i) => i % 7 === 6 ? "N01" : "D01")).map((r, i) => i % 7 === 6 ? { ...r, Day_Type: "H", Check_In: "", Check_Out: "" } : r);
  eq(one(off).monthlyRate, 0, "รหัส N01 ติดวันหยุด ยังไม่นับ");
}

console.log(`\n${P} passed, ${F} failed`);
if (F > 0) throw new Error(F + " test(s) failed");

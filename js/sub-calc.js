// ============================================================================
// ทะเบียนผู้รับเหมา (SUB) — ตรรกะล้วน · ใช้โดยเว็บ /sub (sub/sb.js) · เทส test/sub.test.js
//   ห้าม import app.js
// ไฟล์ต้นทาง: "ข้อมูลบัตรผู้รับเหมา - <บริษัท>.xlsx" โฟลเดอร์ละบริษัท — ใช้ไฟล์ที่แก้ล่าสุดของแต่ละโฟลเดอร์ (ผู้ใช้ 2026-10-15)
//   หัวตาราง: No. · SUB No. · AC NO. (เลขระบบประตู) · Card Back Number (เลขหลังบัตร) · Title · Name · Surname · Company · หมู่ · ตำบล · อำเภอ · จังหวัด · หมายเหตุ
//   สถานะ/สัญชาติ/พื้นที่ เขียนปนอยู่ในหมายเหตุ (ก.ย. 2569: ออก/ลาออก/ออกแล้ว · ชาวต่างชาติ · HQ / KM.20 · ซ้ำ)
// ============================================================================

const clean = v => String(v ?? "").replace(/\s+/g, " ").trim();
const key = v => clean(v).toLowerCase();

export function normTitle(t) {
  const k = key(t).replace(/\.+$/, "");
  return { mr: "Mr.", mrs: "Mrs.", mrss: "Mrs.", miss: "Miss", ms: "Ms.", "นาย": "นาย", "นาง": "นาง", "นางสาว": "นางสาว", "น.ส": "นางสาว" }[k] ?? clean(t);
}

// หมายเหตุ (+ ช่องเลขหลังบัตรที่บางไฟล์เขียนข้อความลงไป) → ธง
const LEFT_RE = /ออก|ลาออก|พ้นสภาพ|former|resign|returned/i;
export function noteFlags(note, cardBack = "") {
  const n = clean(note), c = clean(cardBack), all = `${n} ${/\d{6,}/.test(c) ? "" : c}`;
  const area = /\bKM\.?\s*\d+/i.test(n) ? n.match(/KM\.?\s*\d+/i)[0].replace(/\s+/g, "").toUpperCase().replace(/^KM\.?/, "KM.") : /\bHQ\b/i.test(n) ? "HQ" : null;
  return { left: LEFT_RE.test(all) && !/active employee/i.test(all), foreign: /ต่างชาติ|foreign/i.test(n), area, dup: /ซ้ำ|duplicate/i.test(n),
           cardText: /\d{6,}/.test(c) ? null : c || null };
}

const H = { no: /^no\.?$/i, sub: /^sub\s*no/i, ac: /^ac\s*no/i, card: /card\s*back/i, title: /^title$/i, first: /^name$/i, last: /^surname$/i, company: /^company$/i,
  village: /^หมู่/, subdistrict: /^ตำบล/, district: /^อำเภอ/, province: /^จังหวัด/, note: /^หมายเหตุ/ };
// rows = sheet_to_json(header:1) · folder = ชื่อโฟลเดอร์บริษัท · companies = ชื่อบริษัทที่รู้จัก (ชื่อโฟลเดอร์ทั้งหมด)
export function parseSheet(rows, folder, companies = []) {
  const hi = rows.findIndex(r => (r || []).some(c => H.sub.test(clean(c))) && (r || []).some(c => H.first.test(clean(c))));
  if (hi < 0) return { rows: [], error: "ไม่พบหัวตาราง (SUB No. / Name)" };
  const col = {}; rows[hi].forEach((c, i) => { for (const [k, re] of Object.entries(H)) if (col[k] == null && re.test(clean(c))) col[k] = i; });
  const g = (r, k) => col[k] == null ? "" : clean(r[col[k]]);
  const known = companies.map(c => [key(c), c]);
  const out = []; let section = null;
  for (const r of rows.slice(hi + 1)) {
    if (!r) continue;
    // แถวคั่นกลุ่ม (มีแต่ช่อง Company เช่น "Epiroc LHM Team") = ทีมของแถวถัด ๆ ไป
    if (!g(r, "first") && !g(r, "sub")) { if (g(r, "company")) section = g(r, "company").replace(new RegExp(`^${folder}\\s*`, "i"), "").trim(); continue; }
    const f = noteFlags(g(r, "note"), g(r, "card")), comp = g(r, "company");
    // ช่อง Company: ชื่อบริษัทอื่นที่รู้จัก = ย้ายไปบริษัทนั้น · มีคำว่า team = ทีมย่อย · ชื่อยาวที่มีชื่อโฟลเดอร์ = ชื่อเต็มบริษัท
    const other = known.find(([k]) => k === key(comp) && k !== key(folder));
    const team = /team/i.test(comp) ? comp.replace(new RegExp(`^${folder}\\s*`, "i"), "").trim() : section;
    const legal = !other && !team && comp && key(comp) !== key(folder) && key(comp).includes(key(folder).split(" ")[0]) ? comp : null;
    out.push({ company: other ? other[1] : folder, legal_name: legal, sub_no: g(r, "sub").toUpperCase() || null, ac_no: g(r, "ac") || null,
      card_no: /\d{6,}/.test(g(r, "card")) ? g(r, "card") : null, title: normTitle(g(r, "title")) || null, first_name: g(r, "first"), last_name: g(r, "last") || null,
      team, area: f.area, village: g(r, "village") || null, subdistrict: g(r, "subdistrict") || null, district: g(r, "district") || null, province: g(r, "province") || null,
      nationality: f.foreign ? "Foreign" : "Thai", status: f.left ? "left" : "active", remark: g(r, "note") || f.cardText || null, flags: f, movedFrom: other ? folder : null });
  }
  return { rows: out };
}

// เลือกไฟล์ล่าสุดของแต่ละโฟลเดอร์ — files = [{ path: "SUB/Chanon/x.xlsx", lastModified }] (webkitRelativePath)
export function pickLatest(files) {
  const by = new Map();
  for (const f of files) {
    const parts = f.path.split("/"), name = parts[parts.length - 1];
    if (!/\.xlsx?$/i.test(name) || name.startsWith("~$") || parts.length < 2) continue;
    const folder = parts.length >= 3 ? parts[parts.length - 2] : parts[0];
    const cur = by.get(folder); if (!cur || f.lastModified > cur.lastModified) by.set(folder, f);
  }
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([folder, file]) => ({ folder, file }));
}

// เทียบกับทะเบียน: จับคู่ด้วย SUB No. ก่อน ไม่มีค่อยใช้ ชื่อ+สกุล+บริษัท
export const COMPARE = ["sub_no", "ac_no", "card_no", "title", "first_name", "last_name", "team", "area", "village", "subdistrict", "district", "province", "nationality", "position", "start_date", "title_th", "first_name_th", "last_name_th", "co_emp_id"];
export function diffImport(existing, incoming, companyIdOf) {
  const bySub = new Map(existing.filter(w => w.sub_no).map(w => [w.sub_no.toUpperCase(), w]));
  const byName = new Map(existing.map(w => [`${w.company_id}|${key(w.first_name)}|${key(w.last_name)}`, w]));
  const add = [], update = [], same = [], seen = new Set(), dupInFile = [];
  const subsInFile = new Map();
  for (const r of incoming) {
    if (r.sub_no) { if (subsInFile.has(r.sub_no)) { dupInFile.push(r); continue; } subsInFile.set(r.sub_no, r); }
    if (!r.first_name && !r.sub_no) continue;
    const cid = companyIdOf(r.company);
    const m = (r.sub_no && bySub.get(r.sub_no)) || byName.get(`${cid}|${key(r.first_name)}|${key(r.last_name)}`);
    if (!m) { add.push({ ...r, company_id: cid }); continue; }
    seen.add(m.id);
    const ch = {};
    for (const k of COMPARE) if (r[k] != null && r[k] !== "" && clean(r[k]) !== clean(m[k])) ch[k] = r[k];
    if (cid && cid !== m.company_id) ch.company_id = cid;
    if (r.status === "left" && m.status === "active") ch.status = "left";
    (Object.keys(ch).length ? update : same).push({ id: m.id, row: r, changes: ch, before: m });
  }
  const files = new Set(incoming.map(r => companyIdOf(r.company)));
  const missing = existing.filter(w => w.status === "active" && files.has(w.company_id) && !seen.has(w.id));
  return { add, update, same, missing, dupInFile };
}

// ---------------------------------------------------------------- รายงานรายเดือน
// อยู่ ณ สิ้นเดือน = เริ่มไม่เกินสิ้นเดือน (ว่าง = มีชื่อก่อนนำเข้า) และยังไม่ออก หรือออกหลังสิ้นเดือน
// left_on = วันทำงานวันสุดท้าย → นับออกในเดือนของ left_on · ต้นเดือน + เข้าใหม่ − ออก = สิ้นเดือน
export const lastDay = ym => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
export const prevYM = ym => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
export const activeAt = (w, day) => (!w.start_date || w.start_date <= day) && (!w.left_on || w.left_on > day);
export function monthly(workers, companies, ym) {
  const end = lastDay(ym), pend = lastDay(prevYM(ym));
  const rows = companies.map(c => {
    const ws = workers.filter(w => w.company_id === c.id);
    const r = { company_id: c.id, name: c.name, opening: ws.filter(w => activeAt(w, pend)).length,
      joined: ws.filter(w => w.start_date && w.start_date.startsWith(ym)).length, left: ws.filter(w => w.left_on && w.left_on.startsWith(ym)).length };
    const end_ = ws.filter(w => activeAt(w, end));
    return { ...r, ending: end_.length, thai: end_.filter(w => w.nationality === "Thai").length, foreign: end_.filter(w => w.nationality !== "Thai").length };
  }).filter(r => r.opening || r.joined || r.left || r.ending);
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  return { rows, total: { opening: sum("opening"), joined: sum("joined"), left: sum("left"), ending: sum("ending"), thai: sum("thai"), foreign: sum("foreign") } };
}

// เอกสารที่หมดหรือใกล้หมด (ภายใน days วัน) ของคนที่ยังทำงานอยู่
export const EXPIRY_DAYS = 30;
const DOCS = [["card_expiry", "บัตรเข้าพื้นที่"], ["induction_expiry", "อบรม Induction"], ["medical_expiry", "ใบรับรองแพทย์"], ["work_permit_expiry", "Work Permit"], ["visa_expiry", "Visa"]];
export function expiring(w, today, days = EXPIRY_DAYS) {
  if (w.status !== "active") return [];
  const t0 = Date.parse(today + "T00:00:00Z"), out = [];
  const chk = (label, d) => { if (!d) return; const left = Math.round((Date.parse(d + "T00:00:00Z") - t0) / 864e5); if (left <= days) out.push({ label, date: d, left }); };
  for (const [k, l] of DOCS) chk(l, w[k]);
  for (const x of w.licenses || []) chk(x.name || "ใบอนุญาต", x.expiry);
  return out.sort((a, b) => a.left - b.left);
}

// ---------------------------------------------------------------- ไฟล์รายงานบัตร (subcard-report-YYYYMMDD.xlsx, ผู้ใช้ 2026-12-24)
// ระบบบัตรส่งออกมา ชีต "รายชื่อ": รหัสบัตร (= SUB No.) · คำนำหน้า (ไทย) · ชื่อ/นามสกุล (ไทย) · Name/Surname · บริษัท (ชื่อจดทะเบียนภาษาไทย)
//   · ตำแหน่ง · วันที่เข้าทำงาน · สถานะบัตร (ใช้งาน / รอตัดระบบ / บัตรหาย) · วันพ้นสภาพ · หมู่ · ตำบล · อำเภอ · จังหวัด
// ชื่ออังกฤษ → first_name/last_name · ชื่อไทยเก็บแยก title_th/first_name_th/last_name_th (ผู้ใช้ 2026-12-24) · บริษัท = บริษัทเดิมของ SUB No. นั้น (คนใหม่: เทียบชื่อไทยกับคนที่รู้บริษัทแล้วในไฟล์เดียวกัน)
const CR = { sub: /^รหัสบัตร$/, title: /^คำนำหน้า$/, th_first: /^ชื่อ$/, th_last: /^นามสกุล$/, first: /^name$/i, last: /^surname$/i, company: /^บริษัท$/, position: /^ตำแหน่ง$/, start: /^วันที่เข้าทำงาน/,
  card: /^สถานะบัตร/, left: /^วันพ้นสภาพ/, village: /^หมู่$/, subdistrict: /^ตำบล/, district: /^อำเภอ/, province: /^จังหวัด/ };
const crHead = rows => rows.findIndex(r => (r || []).some(c => CR.sub.test(clean(c))) && (r || []).some(c => CR.company.test(clean(c))));
export const isCardReport = rows => crHead(rows) >= 0;
// วันที่: Date · เลข serial ของ Excel · "YYYY-MM-DD" · "D/M/YYYY" (ปี พ.ศ. ได้)
export function crDate(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return isNaN(v) ? null : `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  if (typeof v === "number") return v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : null;
  const s = clean(v); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${+m[1] > 2400 ? m[1] - 543 : m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${+m[3] > 2400 ? m[3] - 543 : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}
const blank = v => !v || /^[-0]$/.test(v);
export function parseCardReport(rows) {
  const hi = crHead(rows); if (hi < 0) return { rows: [], error: "ไม่พบหัวตาราง (รหัสบัตร / บริษัท)" };
  const col = {}; rows[hi].forEach((c, i) => { for (const [k, re] of Object.entries(CR)) if (col[k] == null && re.test(clean(c))) col[k] = i; });
  const raw = (r, k) => col[k] == null ? null : r[col[k]], g = (r, k) => { const v = clean(raw(r, k)); return blank(v) ? "" : v; };
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    if (!r || !g(r, "sub")) continue;
    const card = g(r, "card"), left = /ตัด|ยกเลิก|พ้น|ออก/.test(card);
    out.push({ sub_no: g(r, "sub").toUpperCase(), legal: g(r, "company"), title_th: g(r, "title"), first_name: g(r, "first") || g(r, "th_first"), last_name: g(r, "last") || (g(r, "first") ? null : g(r, "th_last") || null),
      title_th: g(r, "title") || null, first_name_th: g(r, "th_first") || null, last_name_th: g(r, "th_last") || null, position: g(r, "position") || null, start_date: crDate(raw(r, "start")), card_status: card, status: left ? "left" : "active", left_on: left ? crDate(raw(r, "left")) : null,
      village: g(r, "village") || null, subdistrict: g(r, "subdistrict") || null, district: g(r, "district") || null, province: g(r, "province") || null });
  }
  return { rows: out };
}
// ---------------------------------------------------------------- รายชื่อพนักงานจากบริษัทผู้รับเหมา (ผู้ใช้ 2026-12-25: "Lotushall รายชื่อพนักงาน 18-12-2569.xlsx")
// หัวตาราง: NO. | I.D (รหัสพนักงานของบริษัทนั้น) | (คอลัมน์ไม่มีหัว = SUB No.) | Name (Eng) "Mr.Udom  Rungrod" | Name (Thai) "นายอุดม  รุ่งโรจน์" | Position | Department
// SUB ที่ยังไม่ออกเลขเขียนแค่ "SUB" → คนใหม่ ไม่มีเลข (จับคู่ด้วยชื่อ) · บริษัท = บริษัทเดิมของ SUB No. (คนใหม่ = บริษัทส่วนใหญ่ในไฟล์)
const SL = { id: /^(i\.?\s*d\.?|emp\.?\s*(no|id|code)\.?|employee\s*(no|id|code)\.?|รหัสพนักงาน)$/i, eng: /^name\s*\(?\s*eng/i, th: /^name\s*\(?\s*thai|^ชื่อ.*ไทย/i, position: /^position|^ตำแหน่ง/i, dept: /^department|^dept\.?$|^แผนก|^ฝ่าย/i };
const slHead = rows => rows.findIndex(r => (r || []).some(c => SL.eng.test(clean(c))) && (r || []).some(c => SL.th.test(clean(c))));
export const isStaffList = rows => slHead(rows) >= 0;
// ชื่อ–สกุลในไฟล์บริษัทคั่นด้วยเว้นวรรค 2 ช่อง ("Mr.Adam Andrew  Smith") → ใช้ตรงนั้นก่อน · ไม่มีก็คำแรก = ชื่อ
const nameSplit = rest => { const t = String(rest).trim(), d = t.split(/\s{2,}/);
  if (d.length > 1) return { first: clean(d[0]), last: clean(d.slice(1).join(" ")) || null };
  const w = clean(t).split(" "); return { first: w[0] || "", last: w.slice(1).join(" ") || null }; };
export function splitEng(s) {
  const t = String(s ?? "").trim(), m = t.match(/^(Miss|Mrs|Ms|Mr)(?:\.|\s|(?=[A-Z]))\s*([\s\S]*)$/);
  return { title: m ? normTitle(m[1]) : null, ...nameSplit(m ? m[2] : t) };
}
export function splitTh(s) {
  const t = String(s ?? "").trim(), m = t.match(/^(นางสาว|น\.\s*ส\.|นาง|นาย)\s*([\s\S]*)$/);
  return { title: m ? (/^น\./.test(m[1]) ? "นางสาว" : m[1]) : null, ...nameSplit(m ? m[2] : t) };
}
export function parseStaffList(rows) {
  const hi = slHead(rows); if (hi < 0) return { rows: [], error: "ไม่พบหัวตาราง (Name (Eng) / Name (Thai))" };
  const col = {}; rows[hi].forEach((c, i) => { for (const [k, re] of Object.entries(SL)) if (col[k] == null && re.test(clean(c))) col[k] = i; });
  const data = rows.slice(hi + 1).filter(r => r && clean(r[col.eng]) || r && clean(r[col.th]));
  // คอลัมน์ SUB No. ไม่มีหัว → คอลัมน์ที่ค่าขึ้นต้น SUB มากที่สุด
  const hits = {}; for (const r of data) r.forEach((c, i) => { if (/^SUB/i.test(clean(c))) hits[i] = (hits[i] || 0) + 1; });
  const subCol = Object.entries(hits).sort((a, b) => b[1] - a[1])[0]?.[0];
  const out = [];
  for (const r of data) {
    const e = splitEng(r[col.eng]), t = splitTh(r[col.th]);
    const sub = subCol == null ? "" : clean(r[subCol]).toUpperCase().replace(/\s+/g, "");
    const id = col.id == null ? "" : clean(typeof r[col.id] === "number" ? String(Math.round(r[col.id])) : r[col.id]);
    out.push({ sub_no: /^SUB\d+$/.test(sub) ? sub : null, co_emp_id: id || null, eng_title: e.title, first_name: e.first || t.first, last_name: e.first ? e.last : t.last,
      title_th: t.title, first_name_th: t.first || null, last_name_th: t.last, position: col.position == null ? null : clean(r[col.position]) || null,
      team: col.dept == null ? null : clean(r[col.dept]) || null, legal: "", status: "active" });
  }
  return { rows: out };
}
// วันที่จากชื่อไฟล์ "… 18-12-2569" / "18.12.26" / "20261218"
export function fileDate(name) {
  let m = String(name).match(/(20\d{2})(\d{2})(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = String(name).match(/(\d{1,2})[-.](\d{1,2})[-.](\d{2,4})/); if (!m) return null;
  let y = +m[3]; if (y < 100) y += y > 50 ? 2500 : 2000; if (y > 2400) y -= 543;
  return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
const TH_TITLE = { "นาย": "Mr.", "นาง": "Mrs.", "นางสาว": "Miss", "น.ส.": "Miss" };
const FITS = { "Mr.": ["นาย"], "Mrs.": ["นาง"], "Miss": ["นางสาว", "น.ส."], "Ms.": ["นางสาว", "น.ส.", "นาง"] };
// ใส่บริษัท (ชื่อในทะเบียน) + คำนำหน้าอังกฤษ — คำนำหน้าเดิมที่เข้ากันได้ (Ms. = นางสาว) ไม่เปลี่ยน
export function resolveCardRows(rows, existing, companies) {
  const bySub = new Map(existing.filter(w => w.sub_no).map(w => [w.sub_no.toUpperCase(), w]));
  const coName = new Map(companies.map(c => [c.id, c.name])), votes = new Map();
  for (const r of rows) { const w = bySub.get(r.sub_no); if (w && coName.has(w.company_id)) { const m = votes.get(r.legal) || new Map(); m.set(w.company_id, (m.get(w.company_id) || 0) + 1); votes.set(r.legal, m); } }
  const legalCo = l => { const m = votes.get(l); if (m) return coName.get([...m].sort((a, b) => b[1] - a[1])[0][0]);
    const c = companies.find(c => key(c.legal_name) === key(l) || key(c.name) === key(l)); return c ? c.name : l || "ไม่ระบุบริษัท"; };
  return rows.map(r => { const w = bySub.get(r.sub_no);
    const title = w && w.title && (FITS[w.title] || []).includes(r.title_th) ? w.title : TH_TITLE[r.title_th] || r.title_th || null;
    return { ...r, company: (w && coName.get(w.company_id)) || legalCo(r.legal), title, regLeft: !!(w && w.status !== "active" && r.status === "active") }; });
}

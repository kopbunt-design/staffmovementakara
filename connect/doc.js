// ===== HR Self-Service — แบบพิมพ์ A4: AKR-OHR-FM-028 (ผู้รับผลประโยชน์สวัสดิการบริษัท) และ ล.ย.01 =====
// ใช้ร่วมกันระหว่างหน้าพนักงาน (connect/me.js) และหน้า HR (connect/hr.js) · ห้าม import js/app.js
// FM-028: ข้อความ/การจัดวางตามไฟล์ "AKR-OHR-FM-028 - แต่งตั้งผู้รับผลประโยชน์กรณีเสียชีวิต 6.pdf" (Rev. 00, 25-Feb-2026)
// ล.ย.01: ข้อมูลตามแบบกรมสรรพากร (loryor01) — แสดงเฉพาะที่พนักงานกรอก จัดสองคอลัมน์สมมาตร (user 2026-12-02: "ฟอร์มยังแปลกๆ")
import { LY, LY_ITEMS, LY_GROUPS, LINE_COLS, MARITAL, MARRIAGE, PARENT_SHORT, childAllow, lyClaimed, lyAmount, lyEstimate, lyYearCE, addrText, thDate } from "../js/annual-calc.js";
import { trimSigs } from "../js/sig-trim.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f = (v, w, cls = "") => `<span class="f ${cls}" style="min-width:${w}">${esc(v) || "&nbsp;"}</span>`;
const bx = on => `<span class="bx">${on ? "✓" : ""}</span>`;
const money = n => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sigOk = s => (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s || "") ? s : "");
export const COMPANY = "บริษัท อัครา รีซอร์สเซส จำกัด (มหาชน)";

function sign(role, name, sig, date) {
  return `<div class="sg"><div class="sg-r"><span>ลงชื่อ</span><span class="sg-l">${sig ? `<img src="${sig}" alt="">` : ""}</span><span>${role}</span></div>
    <div class="sg-r"><span></span><span class="sg-n">( ${esc(name) || "&nbsp;".repeat(40)} )</span><span></span></div>
    <div class="sg-r"><span>วันที่</span><span class="sg-l sg-d">${esc(date || "")}</span><span></span></div></div>`;
}

// ------------------------------------------------------------------ FM-028
export function fm028(sub) {
  const p = sub.payload || {}, bs = p.beneficiaries || [], logo = `${location.origin}/assets/logo.png`;
  const [first, ...rest] = String(sub.emp_name || "").trim().split(/\s+/);
  const title = p.title || "";
  const t = k => (title === k ? `<b class="ck">${k}</b>` : k);
  return `<section class="page fm">
    <div class="top"><img src="${logo}" alt="AKARA RESOURCES"><span>Chatree Gold Mine</span></div>
    <h1>เอกสารแต่งตั้งผู้รับผลประโยชน์กรณีเสียชีวิต<br>สวัสดิการของบริษัท อัครา รีซอร์สเซส จำกัด (มหาชน)</h1>
    <p class="mt2">ข้าพเจ้า ${t("นาย")} / ${t("นาง")} / ${t("นางสาว")}${f(first, "33mm")}นามสกุล${f(rest.join(" "), "36mm")}รหัสพนักงาน${f(sub.emp_code, "27mm")}</p>
    <p class="mt2 ind">หากข้าพเจ้ามีสิทธิได้รับสวัสดิการของบริษัทในกรณีเสียชีวิต ข้าพเจ้าขอแสดงเจตนากำหนดผู้มีสิทธิได้รับเงินสวัสดิการดังกล่าว
      เมื่อข้าพเจ้าถึงแก่กรรม ตามสัดส่วนที่กำหนดไว้ดังต่อไปนี้</p>
    ${[0, 1, 2].map(i => { const b = bs[i] || {};
      return `<div class="ben"><p>${i + 1}.&nbsp;&nbsp;ชื่อผู้รับผลประโยชน์${f(b.name, "108mm", "l")}</p>
        <p class="ind3">ความสัมพันธ์${f(b.relation, "46mm")} ส่วนแบ่งผลประโยชน์${f(b.percent ? b.percent : "", "26mm")}%</p></div>`; }).join("")}
    <p class="mt3 ind2">หมายเหตุ: ส่วนแบ่งผลประโยชน์รวมกันต้องเท่ากับ 100%</p>
    <p class="mt3 ind">หากผู้รับผลประโยชน์รายใดถึงแก่กรรมก่อนข้าพเจ้า ให้ส่วนแบ่งผลประโยชน์ของบุคคลดังกล่าว จัดสรรแก่ผู้รับผลประโยชน์
      รายอื่นที่ยังมีชีวิตอยู่ ตามสัดส่วนของผลประโยชน์ที่แต่ละรายพึงได้รับ</p>
    <p class="mt3 ind">ข้าพเจ้าทราบและตกลงว่า ข้าพเจ้าสามารถเปลี่ยนแปลงการแต่งตั้งผู้รับผลประโยชน์ได้โดยทำเป็นหนังสือตามแบบที่บริษัท
      กำหนด และให้ถือว่าหนังสือฉบับล่าสุดเป็นฉบับที่มีผลใช้บังคับ</p>
    <p class="mt3 ind">ในกรณีเกิดข้อพิพาทเกี่ยวกับสิทธิของผู้รับผลประโยชน์ บริษัทไม่มีหน้าที่รับผิดชอบต่อข้อพิพาทดังกล่าว และการจ่ายเงินให้แก่
      ผู้รับผลประโยชน์ตามที่ระบุในเอกสารฉบับนี้ ให้ถือว่าบริษัทได้ปฏิบัติภาระผูกพันครบถ้วนสมบูรณ์แล้ว และไม่มีผู้ใดมีสิทธิเรียกร้องใด ๆ
      ต่อบริษัทเพิ่มเติมอีก</p>
    <div class="sigs">${sign("พนักงานผู้แสดงเจตนา", sub.emp_name, sigOk(p.signature), thDate(sub.submitted_at))}${sign("พยาน / ผู้รับรอง", p.hr_sign?.name || "", sigOk(p.hr_sign?.sig), thDate(p.hr_sign?.at))}</div>
    <div class="foot"><span>AKR-OHR-FM-028 Rev. 00</span><span>Effective Date:25-Feb-2026</span><span>Page 1 of 1</span></div>
    ${sub.id ? `<div class="ref">ส่งออนไลน์ผ่าน Akara HR Self-Service · #${sub.id} · ${esc(new Date(sub.submitted_at).toLocaleString("th-TH"))}</div>` : ""}
  </section>`;
}

// ------------------------------------------------------------------ ล.ย.01
const idBoxes = id => { const d = String(id || "").replace(/\D/g, "").padEnd(13, " ").split("");
  const g = [1, 4, 5, 2, 1]; let i = 0;
  return `<span class="idb">${g.map(n => `<span class="idg">${d.slice(i, i += n).map(c => `<i>${c.trim() ? esc(c) : ""}</i>`).join("")}</span>`).join("<b>-</b>")}</span>`; };
const fmtId = v => { const d = String(v || "").replace(/\D/g, ""); return d.length === 13 ? `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}` : d; };
const fmtPhone = v => { const d = String(v || "").replace(/\D/g, ""); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d; };
const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v || "-"}</b></div>`;
export function ly01(sub, files = []) {
  const p = sub.payload || {}, it = p.items || {}, logo = `${location.origin}/assets/logo.png`;
  const claimed = lyClaimed(p), total = lyEstimate(p);
  const mar = MARITAL.find(([k]) => k === p.marital)?.[1] || "";
  const marTxt = p.marital === "married" ? `${mar} · ${MARRIAGE.find(([k]) => k === p.marriage)?.[1] || ""}` : mar;
  const cur = p.cur_mode === "other" ? addrText(p.cur_addr) : p.cur_mode === "same" ? "เหมือนที่อยู่ตามทะเบียนบ้าน" : "";
  const nf = k => files.filter(y => y.item === k).length;
  // รายละเอียดใต้แต่ละรายการ (เฉพาะที่กรอก)
  const detail = k => {
    const x = LY[k];
    if (x.kind === "children") { const c = childAllow(p.children, lyYearCE(p));
      return `<table class="dt"><tr><th>ลำดับ</th><th>ชื่อ-นามสกุล</th><th>วันเกิด</th><th>เลขประจำตัวประชาชน</th><th class="n">ลดหย่อน</th></tr>${(p.children || []).map((ch, i) => `<tr>
        <td class="c">${c.rows[i].order || ""}</td><td>${esc(ch.name)}${ch.study ? " <i>(กำลังศึกษา)</i>" : ""}</td><td>${esc(thDate(ch.dob))}</td><td class="mono">${esc(fmtId(ch.id))}</td>
        <td class="n">${c.rows[i].amount ? money(c.rows[i].amount) : "—"}</td></tr>`).join("")}</table>`; }
    if (x.kind === "parents") return `<table class="dt"><tr><th>ความสัมพันธ์</th><th>ชื่อ-นามสกุล</th><th>เลขประจำตัวประชาชน</th><th class="n">ลดหย่อน</th></tr>${(it.parents || []).map(q => `<tr>
        <td>${esc(PARENT_SHORT[q.rel] || q.rel || "")}</td><td>${esc(q.name || "")}</td><td class="mono">${esc(fmtId(q.id))}</td><td class="n">${money(30000)}</td></tr>`).join("")}</table>`;
    if (x.kind === "lines") { const cols = LINE_COLS[x.cols];
      return `<table class="dt"><tr>${cols.map(([, l]) => `<th>${l}</th>`).join("")}<th class="n">จำนวนเงิน</th></tr>${(p.lines?.[k] || []).map(q => `<tr>
        ${cols.map(([c]) => `<td>${esc(q[c] || "")}</td>`).join("")}<td class="n">${money(q.amount)}</td></tr>`).join("")}</table>`; }
    if (x.kind === "auto-spouse") return p.spouse_name ? `<div class="dn">คู่สมรส: ${esc(p.spouse_name)}</div>` : "";
    if (x.kind === "count") return `<div class="dn">${esc(it[k])} คน</div>`;
    return "";
  };
  const sumAmt = k => { const x = LY[k];
    if (x.kind === "lines") { const paid = +it[k] || 0, a = lyAmount(p, k); return k === "donate_edu" ? `${money(paid)}<small>หักได้ 2 เท่า = ${money(a)}</small>` : a < paid ? `${money(a)}<small>จ่าย ${money(paid)} · ใช้ได้ตามวงเงิน</small>` : money(a); }
    return money(lyAmount(p, k)); };
  let n = 0;
  const rows = LY_GROUPS.map(g => { const ks = claimed.filter(k => LY[k].g === g.key); if (!ks.length) return "";
    return `<tr class="g"><td colspan="3">${esc(g.title)}</td></tr>` + ks.map(k => `<tr class="it"><td class="no">${++n}</td>
      <td><div class="lb">${esc(LY[k].label)}</div>${detail(k)}${nf(k) ? `<div class="fl">📎 แนบหลักฐาน ${nf(k)} ไฟล์</div>` : ""}</td><td class="n amt">${sumAmt(k)}</td></tr>`).join(""); }).join("");
  return `<section class="page ly">
    <header class="ly-h"><img src="${logo}" alt=""><div class="ly-ht"><h1>แบบแจ้งรายการเพื่อการหักลดหย่อน</h1><div>ปีภาษี ${esc(p.tax_year || "")} · ${esc(COMPANY)}</div></div><div class="ly-code">ล.ย.01</div></header>
    <div class="ly-meta"><span>วันที่แจ้งรายการ <b>${esc(thDate(sub.submitted_at))}</b></span><span>รหัสพนักงาน <b>${esc(sub.emp_code)}</b></span>${sub.department ? `<span>${esc(sub.department)}</span>` : ""}</div>
    <h2 class="ly-s">ข้อมูลผู้มีเงินได้</h2>
    <div class="ly-2">
      <div class="ly-c k2">${kv("ชื่อ-นามสกุล", esc(sub.emp_name))}${kv("โทรศัพท์มือถือ", esc(fmtPhone(p.phone)))}
        <div class="kv w"><span>เลขประจำตัวผู้เสียภาษีอากร</span>${idBoxes(p.tax_id)}</div></div>
      <div class="ly-c k2"><div class="kv w"><span>สถานภาพ</span><b>${esc(marTxt) || "-"}</b></div>
        ${p.marital === "married" ? kv("คู่สมรส", `${esc(p.spouse_name || "-")} · ${p.spouse_income === "no" ? "ไม่มีเงินได้" : "มีเงินได้"}`) : kv("คู่สมรส", "-")}
        ${kv("จำนวนบุตรรวม", p.children_total ? `${esc(p.children_total)} คน` : "-")}</div>
    </div>
    <div class="ly-2 mt">
      <div class="ly-c"><div class="ah">ที่อยู่ตามทะเบียนบ้าน</div><div class="at">${esc(addrText(p.addr)) || "-"}</div></div>
      <div class="ly-c"><div class="ah">ที่อยู่ปัจจุบัน (ที่ติดต่อได้)</div><div class="at">${esc(cur) || "-"}</div></div>
    </div>
    <h2 class="ly-s">รายการลดหย่อนที่แจ้ง</h2>
    ${claimed.length ? `<table class="ly-t"><colgroup><col style="width:9mm"><col><col style="width:38mm"></colgroup>
      <thead><tr><th>#</th><th>รายการ / รายละเอียด</th><th class="n">ลดหย่อน (บาท)</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td></td><td>รวมค่าลดหย่อนที่แจ้ง (โดยประมาณ)</td><td class="n">${money(total)}</td></tr></tfoot></table>`
      : `<div class="ly-none">ไม่ได้แจ้งใช้สิทธิ์รายการลดหย่อนเพิ่มเติม</div>`}
    <p class="ly-auto">ค่าลดหย่อนส่วนตัว 60,000 บาท · เงินสมทบประกันสังคม · เงินสะสมกองทุนสำรองเลี้ยงชีพ — บริษัทหักให้ตามจริงจากเงินเดือน ไม่ต้องแจ้ง</p>
    <div class="ly-sign"><p>ขอรับรองว่ารายการที่แสดงไว้เป็นความจริงทุกประการ และหลักฐานที่แนบเป็นของจริง</p>${sign("ผู้มีเงินได้", sub.emp_name, sigOk(p.signature), thDate(sub.submitted_at))}</div>
    <div class="ly-n">หมายเหตุ : (1) ปีภาษี หมายถึง มกราคม – ธันวาคม (2) ค่าลดหย่อนต้องจ่ายจริงในปีภาษีที่แจ้ง และต้องมีหลักฐานแสดงสิทธิ (3) แจ้งก่อนถูกหักภาษี และทุกครั้งที่มีการเปลี่ยนแปลง
      (4) ยอดรวมเป็นยอดโดยประมาณ — ไม่รวมเพดานร้อยละของเงินได้ (เช่น RMF 30% · เงินบริจาค 10%) ซึ่ง HR คำนวณจากเงินเดือนจริง</div>
    ${sub.id ? `<div class="ref">ส่งออนไลน์ผ่าน Akara HR Self-Service · #${sub.id}</div>` : ""}
  </section>`;
}

const CSS = `
@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Sarabun',sans-serif;color:#000;background:#e9e9e9}
.page{width:210mm;min-height:297mm;padding:12mm 18mm 14mm;background:#fff;margin:0 auto 8mm;position:relative;font-size:13.5px;line-height:1.65;page-break-after:always}
.page:last-child{page-break-after:auto}
.f{display:inline-block;border-bottom:1px dotted #000;padding:0 5px;text-align:center;line-height:1.3;color:#0b2e8a;font-weight:600}.f.l{text-align:left}
.bx{display:inline-block;width:13px;height:13px;border:1.2px solid #000;text-align:center;line-height:11px;font-size:11px;font-weight:700;vertical-align:-2px}
.ck{color:#0b2e8a;text-decoration:underline}
.ind{text-indent:12mm}.ind2{padding-left:8mm}.ind3{padding-left:13mm}.mt{margin-top:6px}.mt2{margin-top:10px}.mt3{margin-top:14px}.r{text-align:right}.c{text-align:center}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2.5px solid #1F6FD1;padding-bottom:3px}
.top img{height:15mm}.top span{font-size:13px}
.fm h1{font-size:16px;text-align:center;line-height:1.5;margin:9mm 0 8mm}
.fm .ben{margin:7mm 0 0 8mm}
.sigs{display:flex;justify-content:space-between;gap:4mm;margin-top:14mm}.sigs.one{justify-content:center;margin-top:5mm}
.sg{display:grid;row-gap:2px}.sg-r{display:grid;grid-template-columns:10mm 44mm 30mm;font-size:12.5px;column-gap:2mm;align-items:end;white-space:nowrap}
.sg-l{border-bottom:1px dotted #000;height:9mm;position:relative;text-align:center;line-height:9mm}
.sg-l img{position:absolute;left:50%;bottom:-1mm;transform:translateX(-50%);height:14mm;max-width:100%;object-fit:contain;object-position:50% 100%}
.sg-d{color:#0b2e8a;font-weight:600}.sg-n{text-align:center}
.foot{position:absolute;left:18mm;right:18mm;bottom:9mm;display:flex;justify-content:space-between;font-size:10.5px;color:#333}
.ref{position:absolute;left:18mm;bottom:4.5mm;font-size:8.5px;color:#888}
.ly{font-size:12px;line-height:1.5;padding:11mm 15mm 14mm}
.ly-h{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:5mm;padding-bottom:3mm;border-bottom:2.5px solid #1D2B4F}
.ly-h img{height:12mm}.ly-ht h1{font-size:18px;color:#1D2B4F;line-height:1.25}.ly-ht div{font-size:11.5px;color:#444}
.ly-code{font-size:20px;font-weight:700;color:#fff;background:#1D2B4F;border-radius:2mm;padding:1.5mm 4mm}
.ly-meta{display:flex;gap:6mm;justify-content:space-between;font-size:11px;color:#444;margin:2mm 0 1mm}.ly-meta b{color:#000}
.ly-s{font-size:12.5px;color:#1D2B4F;margin:4mm 0 1.5mm;padding-left:2mm;border-left:3px solid #C9A13B;line-height:1.3}
.ly-2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:3mm}.ly-2.mt{margin-top:3mm}
.ly-c{border:1px solid #9AA3B8;border-radius:1.5mm;padding:2mm 3mm;display:grid;gap:1.2mm;align-content:start}
.kv>span{display:block;color:#555;font-size:10.5px;line-height:1.3}.kv>b{display:block;color:#0b2e8a;font-weight:600}.kv .idb{margin-top:.5mm}
.ly-c.k2{grid-template-columns:1fr 1fr;column-gap:3mm}.ly-c.k2 .w{grid-column:1/-1}
.ah{font-size:11px;color:#555}.at{color:#0b2e8a;font-weight:600;min-height:9mm}
.idb{display:inline-flex;align-items:center}.idb b{margin:0 .6mm}.idg{display:inline-flex}
.idb i{width:4.4mm;height:5.2mm;border:1px solid #000;border-left:none;font-style:normal;text-align:center;line-height:5mm;color:#0b2e8a;font-weight:700;font-size:11px}
.idg i:first-child{border-left:1px solid #000}
.ly-t{width:100%;border-collapse:collapse}.ly-t th,.ly-t td{border:1px solid #9AA3B8;padding:1.4mm 2.2mm;vertical-align:top}
.ly-t thead th{background:#1D2B4F;color:#fff;font-weight:600;text-align:left}.ly-t .n{text-align:right;white-space:nowrap}
.ly-t tr.g td{background:#EEF1F7;font-weight:700;color:#1D2B4F;padding:1mm 2.2mm}
.ly-t .no{text-align:center;color:#555}.ly-t .lb{font-weight:600}.ly-t .amt{color:#0b2e8a;font-weight:700}
.ly-t .amt small{display:block;font-size:9.5px;color:#555;font-weight:400}
.ly-t tfoot td{background:#F6F2E4;font-weight:700;border-top:2px solid #1D2B4F}.ly-t tfoot .n{color:#0b2e8a;font-size:13px}
.dt{width:100%;border-collapse:collapse;margin-top:1.2mm;font-size:10.5px}.dt th,.dt td{border:0;border-bottom:1px solid #E1E5EE;padding:.6mm 1.5mm;text-align:left}
.dt th{color:#666;font-weight:600;background:none}.dt .n{text-align:right}.dt .c{text-align:center}.dt .mono{font-variant-numeric:tabular-nums;white-space:nowrap}
.dn{font-size:10.5px;color:#444;margin-top:.6mm}.fl{font-size:10px;color:#555;margin-top:1mm}
.ly-none{border:1px dashed #9AA3B8;border-radius:1.5mm;padding:4mm;text-align:center;color:#555}
.ly-auto{font-size:10px;color:#555;margin-top:1.5mm}
.ly-sign{margin-top:6mm;display:grid;justify-items:center;gap:2mm;page-break-inside:avoid}.ly-sign p{font-weight:600}
.ly-n{margin-top:5mm;font-size:9px;color:#555;border-top:1px solid #ccc;padding-top:1.5mm}
@media print{body{background:#fff}.page{margin:0}}`;

// เอกสารเต็มหน้า (ใช้ทำ PDF เก็บเข้าแฟ้มพนักงาน — js/annual-folder.js)
export const docHTML = (title, html) => `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><title>${esc(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet"><style>${CSS}</style></head><body>${html}</body></html>`;

// เปิดหน้าต่างพิมพ์ (บันทึกเป็น PDF ได้) — ต้องเรียกจากการคลิกโดยตรง ไม่งั้นมือถือบล็อก pop-up
export function printDocs(title, html) {
  const w = window.open("", "_blank");
  if (!w) { alert("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กรุณาอนุญาต pop-up แล้วลองใหม่"); return; }
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(title)}</title><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
    <style>${CSS}</style></head><body>${html}</body></html>`);
  w.document.close();
  setTimeout(async () => {
    const imgs = [...w.document.images].filter(i => !i.complete).map(i => new Promise(r => { i.onload = i.onerror = r; }));
    try { await Promise.all([w.document.fonts?.ready, ...imgs]); } catch (_) { /* พิมพ์ต่อได้ */ }
    await trimSigs(w.document);                       // ลายเซ็นเล็ก/ลอย → ตัดเหลือแค่หมึก (user 2026-12-04)
    w.focus(); w.print();
  }, 400);
}

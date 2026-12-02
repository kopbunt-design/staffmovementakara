// ===== HR Self-Service — แบบพิมพ์ A4: AKR-OHR-FM-028 (ผู้รับผลประโยชน์สวัสดิการบริษัท) และ ล.ย.01 =====
// ใช้ร่วมกันระหว่างหน้าพนักงาน (connect/me.js) และหน้า HR (connect/hr.js) · ห้าม import js/app.js
// FM-028: ข้อความ/การจัดวางตามไฟล์ "AKR-OHR-FM-028 - แต่งตั้งผู้รับผลประโยชน์กรณีเสียชีวิต 6.pdf" (Rev. 00, 25-Feb-2026)
// ล.ย.01: ช่องตามแบบกรมสรรพากร (loryor01_290362) + รายการลดหย่อนที่เพิ่มหลังปี 2562 (LY_ITEMS ใน js/annual-calc.js)
import { LY_ITEMS, LY_GROUPS, MARITAL, MARRIAGE, PARENTS, thDate } from "../js/annual-calc.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f = (v, w, cls = "") => `<span class="f ${cls}" style="min-width:${w}">${esc(v) || "&nbsp;"}</span>`;
const bx = on => `<span class="bx">${on ? "✓" : ""}</span>`;
const money = n => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sigOk = s => (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s || "") ? s : "");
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
    <div class="sigs">${sign("พนักงานผู้แสดงเจตนา", sub.emp_name, sigOk(p.signature), thDate(sub.submitted_at))}${sign("พยาน / ผู้รับรอง", "", "", "")}</div>
    <div class="foot"><span>AKR-OHR-FM-028 Rev. 00</span><span>Effective Date:25-Feb-2026</span><span>Page 1 of 1</span></div>
    ${sub.id ? `<div class="ref">ส่งออนไลน์ผ่าน Akara HR Self-Service · #${sub.id} · ${esc(new Date(sub.submitted_at).toLocaleString("th-TH"))}</div>` : ""}
  </section>`;
}

// ------------------------------------------------------------------ ล.ย.01
const idBoxes = id => { const d = String(id || "").replace(/\D/g, "").padEnd(13, " ").split("");
  const g = [1, 4, 5, 2, 1]; let i = 0;
  return `<span class="idb">${g.map(n => `<span class="idg">${d.slice(i, i += n).map(c => `<i>${c.trim() ? esc(c) : ""}</i>`).join("")}</span>`).join("<b>-</b>")}</span>`; };
export function ly01(sub, files = []) {
  const p = sub.payload || {}, it = p.items || {}, a = p.addr || {}, logo = `${location.origin}/assets/logo.png`;
  const [first, ...rest] = String(sub.emp_name || "").trim().split(/\s+/);
  const amt = (k, v) => `<td class="amt">${v ? esc(v) : ""}</td>`;
  const rowsOf = g => LY_ITEMS.filter(x => x.g === g && x.kind !== "auto").map(x => {
    const v = it[x.key];
    let val = "";
    if (x.kind === "auto-spouse") val = p.marital === "married" && p.spouse_income === "no" ? money(60000) : "";
    else if (x.kind === "parents") val = (v || []).length ? `${v.length} คน · ${money(v.length * 30000)}` : "";
    else if (x.kind === "count") val = +v ? `${v} คน · ${money(+v * x.per)}` : "";
    else val = +v ? money(v) : "";
    let extra = "";
    if (x.kind === "parents") extra = `<div class="sub">${PARENTS.map(([k, l]) => `${bx((v || []).includes(k))} ${l}`).join("&nbsp;&nbsp; ")}</div>`;
    if (x.seller && +v) extra = `<div class="sub">ชื่อผู้ขายหน่วยลงทุน ${f(p.sellers?.[x.key], "60mm", "l")}</div>`;
    if (x.spec && +v) extra = `<div class="sub">ระบุ ${f(p.donate_spec, "80mm", "l")}</div>`;
    return `<tr><td>${esc(x.label)} <span class="cap">(${esc(x.cap)})</span>${extra}</td>${amt(x.key, val)}</tr>`;
  }).join("");
  const nFiles = files.length ? `<div class="att"><b>เอกสารแนบ ${files.length} ไฟล์:</b> ${LY_ITEMS.filter(x => files.some(y => y.item === x.key))
    .map(x => `${esc(x.label)} (${files.filter(y => y.item === x.key).length})`).join(" · ")}</div>` : "";
  return `<section class="page ly">
    <div class="ly-h"><img src="${logo}" alt=""><div><h1>แบบแจ้งรายการเพื่อการหักลดหย่อน</h1><div class="ly-y">ปีภาษี ${esc(p.tax_year || "")}</div></div><div class="ly-code">ล.ย.01</div></div>
    <p class="r">วัน/เดือน/ปี ที่แจ้งรายการ ${f(thDate(sub.submitted_at), "40mm")}</p>
    <div class="ly-box">ชื่อหน่วยงานผู้มีหน้าที่หักภาษี ณ ที่จ่าย ${f(COMPANY, "110mm", "l")}</div>
    <div class="ly-box">
      <p>เลขประจำตัวผู้เสียภาษีอากร ${idBoxes(p.tax_id)} &nbsp; รหัสพนักงาน ${f(sub.emp_code, "28mm")}</p>
      <p>ผู้มีเงินได้ชื่อ ${f(first, "62mm", "l")} ชื่อสกุล ${f(rest.join(" "), "62mm", "l")}</p>
      <p>ที่อยู่ : อาคาร ${f(a.building, "34mm")} ห้องเลขที่ ${f(a.room, "14mm")} ชั้นที่ ${f(a.floor, "10mm")} หมู่บ้าน ${f(a.village, "40mm")}</p>
      <p>เลขที่ ${f(a.no, "18mm")} หมู่ที่ ${f(a.moo, "10mm")} ตรอก/ซอย ${f(a.soi, "28mm")} แยก ${f(a.yaek, "16mm")} ถนน ${f(a.road, "36mm")}</p>
      <p>ตำบล/แขวง ${f(a.sub, "38mm")} อำเภอ/เขต ${f(a.dist, "38mm")} จังหวัด ${f(a.prov, "34mm")}</p>
      <p>รหัสไปรษณีย์ ${f(a.zip, "20mm")}</p>
    </div>
    <div class="ly-box two">
      <div><b>1. สถานภาพ</b><br>${MARITAL.map(([k, l]) => `${bx(p.marital === k)} ${l}`).join("&nbsp;&nbsp; ")}
        <br><b>2. สถานะการมีเงินได้ของคู่สมรส</b> ${bx(p.spouse_income === "yes")} มีเงินได้ ${bx(p.spouse_income === "no")} ไม่มีเงินได้
        ${p.spouse_name ? `<br>ชื่อคู่สมรส ${f(p.spouse_name, "60mm", "l")}` : ""}</div>
      <div><b>สถานภาพการสมรส</b><br>${MARRIAGE.map(([k, l]) => `${bx(p.marriage === k)} ${l}`).join("<br>")}</div>
    </div>
    <p class="mt">3. จำนวนบุตรรวม ${f(p.children_total, "14mm")} คน</p>
    <table class="ly-t"><thead><tr><th>รายการลดหย่อน</th><th class="amt">จำนวน (บาท)</th></tr></thead>
      ${LY_GROUPS.map(g => `<tbody><tr class="g"><td colspan="2">${esc(g.title)}</td></tr>${rowsOf(g.key)}</tbody>`).join("")}
      <tbody><tr><td>เงินสมทบกองทุนประกันสังคม / เงินสะสมกองทุนสำรองเลี้ยงชีพ <span class="cap">(บริษัทหักให้ตามจริงจากเงินเดือน)</span></td><td class="amt">ตามจริง</td></tr></tbody>
    </table>
    ${nFiles}
    <p class="c mt2">ขอรับรองว่ารายการที่แสดงไว้เป็นความจริงทุกประการ</p>
    <div class="sigs one">${sign("ผู้มีเงินได้", sub.emp_name, sigOk(p.signature), thDate(sub.submitted_at))}</div>
    <div class="ly-n">หมายเหตุ : (1) ปีภาษี หมายถึง เดือนมกราคม – ธันวาคม (2) กรณีหักค่าลดหย่อนต้องมีการจ่ายจริงในปีที่แจ้งรายการ และต้องแนบสำเนาหลักฐานแสดงสิทธิในการหักลดหย่อน
      (3) ให้แจ้งรายการเพื่อการหักลดหย่อนก่อนถูกหักภาษี และทุกครั้งที่มีการเปลี่ยนแปลงรายการข้างต้น</div>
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
.sg-l img{position:absolute;left:50%;bottom:-1mm;transform:translateX(-50%);height:14mm;max-width:100%;object-fit:contain}
.sg-d{color:#0b2e8a;font-weight:600}.sg-n{text-align:center}
.foot{position:absolute;left:18mm;right:18mm;bottom:9mm;display:flex;justify-content:space-between;font-size:10.5px;color:#333}
.ref{position:absolute;left:18mm;bottom:4.5mm;font-size:8.5px;color:#888}
.ly{font-size:12px;line-height:1.55;padding-top:10mm}
.ly-h{display:flex;align-items:center;gap:5mm;border-bottom:2px solid #000;padding-bottom:2mm}.ly-h img{height:11mm}
.ly-h h1{font-size:17px}.ly-y{font-size:12px}.ly-code{margin-left:auto;font-size:22px;font-weight:700}
.ly-box{border:1px solid #000;padding:2mm 3mm;margin-top:2mm}.ly-box.two{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.idb{display:inline-flex;align-items:center;vertical-align:middle}.idb b{margin:0 1mm}.idg{display:inline-flex}
.idb i{width:5mm;height:5.6mm;border:1px solid #000;border-left:none;font-style:normal;text-align:center;line-height:5.4mm;color:#0b2e8a;font-weight:700}
.idg i:first-child{border-left:1px solid #000}
.ly-t{width:100%;border-collapse:collapse;margin-top:2mm}.ly-t th,.ly-t td{border:1px solid #000;padding:1mm 2mm;vertical-align:top}
.ly-t th{background:#f0f0f0}.ly-t .amt{width:38mm;text-align:right;color:#0b2e8a;font-weight:600;white-space:nowrap}
.ly-t tr.g td{background:#f6f6f6;font-weight:700}.cap{font-size:10.5px;color:#444;font-style:italic}.sub{font-size:11px;margin-top:1mm}
.att{margin-top:2mm;font-size:11px}.ly-n{margin-top:4mm;font-size:9.5px;color:#333}
@media print{body{background:#fff}.page{margin:0}}`;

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
    w.focus(); w.print();
  }, 400);
}

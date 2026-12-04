// ============================================================================
// แฟ้มพนักงาน — ทำ PDF ของฟอร์มที่ HR รับเรื่องแล้ว แล้วเก็บเข้าแฟ้ม (user 2026-12-03)
//   ใช้ 3 ที่: connect/hr.js (รับเรื่อง FM-028 / ล.ย.01) · js/fund-forms.js (รับเรื่อง/อนุมัติ PVD) · docs/folders.js (เก็บที่ค้าง)
//   วาดฟอร์มเดิม (connect/doc.js · js/fund-print.js) ใน iframe ที่มองไม่เห็น → html2canvas + jsPDF → rpc af_folder_put_form
//   ข้อมูล/สิทธิ์ฝั่งเซิร์ฟเวอร์: azure-app/annual.py (af_folder_*) · ห้าม import js/app.js
// ============================================================================
import { supabase } from "./supabase-config.js";
import { fm028, ly01, docHTML } from "../connect/doc.js";
import { submissionHTML } from "./fund-print.js";
import { trimSigs } from "./sig-trim.js";

const LIBS = ["https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"];
const rpc = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data; };
const wait = ms => new Promise(r => setTimeout(r, ms));

// หน้าเอกสาร A4 (.page) → PDF base64 · ภาพหน้าละ 1 รูป (ตัวอักษรไทยออกตรงตามที่เห็นบนจอ)
export async function htmlToPdf(fullHtml) {
  const f = document.createElement("iframe");
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;left:-12000px;top:0;width:900px;height:1300px;border:0";
  document.body.appendChild(f);
  try {
    const d = f.contentDocument;
    d.open();
    d.write(fullHtml.replace("</body>", LIBS.map(u => `<script src="${u}"><\/script>`).join("") + "</body>"));
    d.close();
    const w = f.contentWindow;
    for (let i = 0; i < 150 && !(w.html2canvas && w.jspdf); i++) await wait(100);
    if (!w.html2canvas || !w.jspdf) throw new Error("โหลดตัวทำ PDF ไม่ได้ (ตรวจอินเทอร์เน็ต)");
    const imgs = [...d.images].filter(i => !i.complete).map(i => new Promise(r => { i.onload = i.onerror = r; }));
    try { await Promise.race([Promise.all([d.fonts?.ready, ...imgs]), wait(8000)]); } catch { /* ทำต่อ */ }
    await trimSigs(d);
    await wait(200);
    const pages = [...d.querySelectorAll(".page")];
    if (!pages.length) throw new Error("ไม่พบหน้าเอกสาร");
    const pdf = new w.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    for (let i = 0; i < pages.length; i++) {
      const c = await w.html2canvas(pages[i], { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
      const h = Math.min(297, 210 * c.height / c.width);
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL("image/jpeg", 0.88), "JPEG", 0, 0, 210, h);
    }
    return pdf.output("datauristring").split(",")[1];
  } finally { f.remove(); }
}

// เก็บ PDF ของฟอร์ม 1 รายการ: src = "af:<id>" (FM-028 / ล.ย.01) หรือ "fund:<id>" (กองทุนสำรองเลี้ยงชีพ)
export async function fileSource(src) {
  const d = await rpc("af_folder_src", { p_src: src });
  const html = d.kind === "af"
    ? docHTML(`${d.form} ${d.sub.emp_code}`, d.form === "benef_co" ? fm028(d.sub) : ly01(d.sub, d.files || []))
    : submissionHTML(d.sub, { committeeSig: d.committee_sig, witnessSig: d.witness_sig });
  const b64 = await htmlToPdf(html);
  return rpc("af_folder_put_form", { p_src: src, p_data: b64 });
}

// เรียกหลังรับเรื่อง (ไม่ขวางงานหลัก) — คืนข้อความให้หน้าเรียก toast เอง
export function fileInBackground(src, toast) {
  fileSource(src).then(() => toast?.("เก็บ PDF เข้าแฟ้มพนักงานแล้ว", "success"))
    .catch(e => toast?.(`เก็บ PDF เข้าแฟ้มพนักงานไม่สำเร็จ — กดเก็บได้ที่ สารบรรณ › แฟ้มพนักงาน (${e.message || e})`, "error"));
}

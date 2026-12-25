// ============================================================================
// HTML (หน้า A4 class .page หรือ .pg) → PDF base64 ด้วย html2canvas + jsPDF จาก cdnjs · ภาพหน้าละ 1 รูป (ตัวอักษรไทยตรงตามจอ)
//   ใช้: js/annual-folder.js (แฟ้มพนักงาน) · econtract/emp.js (พนักงานดาวน์โหลดสัญญา) · ห้าม import js/app.js
// ============================================================================
import { trimSigs } from "./sig-trim.js";

const LIBS = ["https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"];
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
    const pages = [...d.querySelectorAll(".page, .pg")];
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


// ============================================================================
// แฟ้มพนักงาน — ทำ PDF ของฟอร์มที่ HR รับเรื่องแล้ว แล้วเก็บเข้าแฟ้ม (user 2026-12-03)
//   ใช้ 3 ที่: connect/hr.js (รับเรื่อง FM-028 / ล.ย.01) · js/fund-forms.js (รับเรื่อง/อนุมัติ PVD) · docs/folders.js (เก็บที่ค้าง)
//   วาดฟอร์มเดิม (connect/doc.js · js/fund-print.js) ใน iframe ที่มองไม่เห็น → html2canvas + jsPDF → rpc af_folder_put_form
//   ข้อมูล/สิทธิ์ฝั่งเซิร์ฟเวอร์: azure-app/annual.py (af_folder_*) · ห้าม import js/app.js
// ============================================================================
import { supabase } from "./supabase-config.js";
import { fm028, ly01, docHTML } from "../connect/doc.js";
import { submissionHTML } from "./fund-print.js";
import { htmlToPdf } from "./pdf-html.js";
import { contractHTML } from "./emp-contract-doc.js";

const rpc = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data; };
export { htmlToPdf };

// เก็บ PDF ของฟอร์ม 1 รายการ: src = "af:<id>" (FM-028 / ล.ย.01) · "fund:<id>" (กองทุนสำรองเลี้ยงชีพ) · "ec:<id>" (สัญญาจ้างที่พนักงานเซ็นแล้ว)
export async function fileSource(src) {
  const d = await rpc("af_folder_src", { p_src: src });
  const html = d.kind === "ec" ? contractHTML(d.doc, { idFull: d.doc.id_card, sig: d.doc.sig, logo: new URL("/assets/logo.png", location.href).href, title: `สัญญาจ้างงาน ${d.doc.emp_code || ""}` })
    : d.kind === "af"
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

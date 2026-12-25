// ============================================================================
// สารบรรณ › แฟ้มพนักงาน (#/folders[/<รหัส>]) — user 2026-12-03
//   โฟลเดอร์ต่อพนักงาน 4 หมวด: กองทุนสำรองเลี้ยงชีพ · ผู้รับผลประโยชน์บริษัท · ลดหย่อนภาษี (+หลักฐานที่พนักงานแนบ) · AIA
//   PDF ฟอร์มที่ HR รับเรื่องแล้วมาจาก js/annual-folder.js · HR แนบไฟล์เพิ่มได้ทุกหมวด (กรณีพนักงานใช้เอกสารเดิม / สแกน AIA)
//   ข้อมูล rpc af_folder* (azure-app/annual.py) · สิทธิ์ page.annual (ดู) / data.annual.write (แนบ/ลบ) · ห้าม import js/app.js
// ============================================================================
import { supabase } from "../js/supabase-config.js";
import { LY } from "../js/annual-calc.js";
import { fileSource } from "../js/annual-folder.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = s => document.querySelector(s);
const rpc = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data; };
const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thDate = ts => { if (!ts) return ""; const d = new Date(ts); if (isNaN(d)) return ""; const b = new Date(d.getTime() + 7 * 3600e3);
  return `${b.getUTCDate()} ${TH_M[b.getUTCMonth()]} ${String(b.getUTCFullYear() + 543).slice(2)}`; };
const kb = n => !n ? "" : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
const ini = n => String(n || "").replace(/^(นาย|นางสาว|นาง)\s*/, "").trim().slice(0, 1) || "?";

const CATS = [
  { k: "pvd", t: "กองทุนสำรองเลี้ยงชีพ", s: "สมัคร · เปลี่ยนอัตราสะสม · ผู้รับผลประโยชน์", c: "c-pvd",
    ic: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>' },
  { k: "benef", t: "ผู้รับผลประโยชน์บริษัท", s: "AKR-OHR-FM-028 · สวัสดิการกรณีเสียชีวิต", c: "c-benef",
    ic: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>' },
  { k: "tax", t: "ลดหย่อนภาษี", s: "ล.ย.01 + หลักฐานที่พนักงานแนบ", c: "c-tax",
    ic: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h8M8 14h4M14 18h2"/>' },
  { k: "aia", t: "ประกันกลุ่ม AIA", s: "HR สแกนใบเปลี่ยนผู้รับผลประโยชน์แล้วแนบ", c: "c-aia",
    ic: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>' },
  // แฟ้มประวัติ + สัญญาจ้าง (user 2026-12-24) · สัญญาจ้างมีเงินเดือน → field.salary.read · ฉบับที่พนักงานเซ็นออนไลน์เข้าแฟ้มเอง
  { k: "profile", g: "person", t: "แฟ้มประวัติพนักงาน", s: "ใบสมัคร · สำเนาบัตร · ทะเบียนบ้าน · วุฒิการศึกษา · ใบผ่านงาน", c: "c-profile", ph: "เช่น ใบสมัครงาน + สำเนาวุฒิ ป.ตรี",
    ic: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17a3.5 3.5 0 0 1 7 0M14 9h4M14 13h4"/>' },
  { k: "contract", g: "person", t: "สัญญาจ้างงาน", s: "AKR-OHR-FM-006 · ฉบับที่พนักงานเซ็นออนไลน์เข้าแฟ้มเอง · มีเงินเดือน เห็นเฉพาะผู้มีสิทธิ์", c: "c-contract", ph: "เช่น สัญญาจ้างฉบับสแกน (ก่อนใช้ระบบ)",
    ic: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17c1.5-2 2.5-2 3.5 0s2 1 3-1"/>' },
  // เอกสารบุคคล — HR แนบเอง (user 2026-12-03) · หนังสือเตือนต้องมีสิทธิ์หมวดวินัย · PAF ต้องเห็นเงินเดือน (เซิร์ฟเวอร์กรองให้)
  { k: "memo", g: "person", t: "บันทึก", s: "บันทึกข้อความ · บันทึกการสนทนา · บันทึกเหตุการณ์", c: "c-memo", ph: "เช่น บันทึกการตักเตือนด้วยวาจา",
    ic: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>' },
  { k: "warn", g: "person", t: "หนังสือเตือน", s: "เอกสารลับ · เห็นเฉพาะผู้มีสิทธิ์หมวดวินัย", c: "c-warn", ph: "เช่น หนังสือเตือนครั้งที่ 1 — มาสาย",
    ic: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>' },
  { k: "paf", g: "person", t: "PAF", s: "Personnel Action Form · มีเงินเดือน เห็นเฉพาะผู้มีสิทธิ์", c: "c-paf", ph: "เช่น PAF-012-2026 ปรับตำแหน่ง",
    ic: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>' },
  { k: "other", g: "person", t: "อื่น ๆ", s: "เอกสารอื่นของพนักงาน", c: "c-other", ph: "เช่น สำเนาใบอนุญาตขับขี่",
    ic: '<path d="M21 8v13H3V8"/><path d="M1 3h22v5H1zM10 12h4"/>' },
];
const GROUPS = [["annual", "เอกสารประจำปี"], ["person", "เอกสารบุคคล"]];
const grp = c => c.g || "annual";
const ANNUAL = new Set(["pvd", "benef", "tax", "aia"]);
const visible = cats => CATS.filter(c => !cats || cats.includes(c.k));
const dateOf = x => x.doc_date || x.at;
const CAT = Object.fromEntries(CATS.map(c => [c.k, c]));
const svg = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const I = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  dl: '<path d="M12 15V3"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  del: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  up: '<path d="M16 16l-4-4-4 4M12 12v9"/><path d="M20.4 18.4A5 5 0 0 0 18 9h-1.3A8 8 0 1 0 3 16.3"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
};

let S = { list: null, q: "", f: "all", emp: null, cat: "pvd", d: null, busy: false };
let T = (m, t) => console.log(m, t);

export async function renderFolders(toast) {
  T = toast || T;
  const code = decodeURIComponent(location.hash.replace(/^#\/?folders\/?/, "").split("/")[0] || "");
  $("#spMain").innerHTML = `<div class="sp-loading">กำลังโหลดแฟ้มพนักงาน…</div>`;
  try { S.list = await rpc("af_folders"); } catch (e) { $("#spMain").innerHTML = `<div class="card card-b"><b>เปิดแฟ้มพนักงานไม่ได้</b><p class="sp-sub">${esc(e.message)}</p></div>`; return; }
  S.emp = code || null; S.d = null;
  draw();
  if (S.emp) openEmp(S.emp);
}

function people() {
  const q = S.q.trim().toLowerCase();
  return S.list.people.filter(p => (!q || `${p.code} ${p.name} ${p.dept}`.toLowerCase().includes(q))
    && (S.f === "all" || (S.f === "has" ? Object.keys(p.n).length : S.f === "miss" ? p.missing : !p.active)));
}
function draw() {
  const L = S.list, tot = k => L.people.reduce((t, p) => t + (p.n[k] || 0), 0);
  const withDocs = L.people.filter(p => Object.keys(p.n).length).length;
  $("#spMain").innerHTML = `<div class="sp-head"><div class="t"><div class="sp-title">แฟ้มพนักงาน</div>
      <div class="sp-sub">เอกสารประจำปีและเอกสารบุคคล แยกโฟลเดอร์ต่อคน · ฟอร์มที่รับเรื่องแล้วเก็บเป็น PDF เอง · HR แนบไฟล์เพิ่มได้ทุกหมวด</div></div>
      ${L.missing_total && L.can_write ? `<button class="btn btn-p" id="efAll">${svg(I.spark)} เก็บ PDF ที่ค้าง (${L.missing_total})</button>` : ""}</div>
    <div class="ef-kpis">${GROUPS.map(([g, gt]) => { const cs = visible(L.cats).filter(c => grp(c) === g); return cs.length ? `<div class="ef-kg card">
        <div class="ef-kgh"><b>${gt}</b><span>${cs.reduce((t, c) => t + tot(c.k), 0).toLocaleString()} ไฟล์</span></div>
        <div class="ef-kgr" style="grid-template-columns:repeat(${cs.length > 4 ? 3 : cs.length},minmax(0,1fr))">${cs.map(c => `<div class="ef-kpi ${c.c}"><div class="ef-ic">${svg(c.ic)}</div>
          <div><div class="v">${tot(c.k).toLocaleString()}</div><div class="l">${esc(c.t)}</div></div></div>`).join("")}</div></div>` : ""; }).join("")}</div>
    <div class="ef-wrap ${S.emp ? "has-emp" : ""}">
      <aside class="ef-list card">
        <div class="ef-search">${svg(I.search)}<input class="in" id="efQ" placeholder="ค้นหา ชื่อ / รหัส / แผนก" value="${esc(S.q)}"></div>
        <div class="ef-seg">${[["all", "ทั้งหมด"], ["has", `มีเอกสาร ${withDocs}`], ["miss", "ค้างเก็บ PDF"], ["left", "พ้นสภาพ"]].map(([k, t]) =>
          `<button data-f="${k}" class="${S.f === k ? "on" : ""}">${t}</button>`).join("")}</div>
        <div class="ef-rows" id="efRows"></div>
      </aside>
      <section class="ef-main" id="efMain">${S.emp ? `<div class="sp-loading">กำลังเปิดแฟ้ม…</div>` : emptyMain()}</section>
    </div>`;
  drawRows();
  $("#efQ").oninput = e => { S.q = e.target.value; drawRows(); };
  document.querySelectorAll(".ef-seg button").forEach(b => b.onclick = () => { S.f = b.dataset.f; document.querySelectorAll(".ef-seg button").forEach(x => x.classList.toggle("on", x === b)); drawRows(); });
  $("#efAll")?.addEventListener("click", fileAll);
}
const emptyMain = () => `<div class="ef-empty card">${svg(I.folder)}<b>เลือกพนักงานทางซ้ายเพื่อเปิดแฟ้ม</b>
  <span>เอกสารประจำปี 4 หมวด + เอกสารบุคคล (ประวัติ · สัญญาจ้าง · บันทึก · หนังสือเตือน · PAF · อื่น ๆ) — PDF ฟอร์มที่รับเรื่องแล้วเข้าแฟ้มเอง</span></div>`;
function drawRows() {
  const rows = people();
  $("#efRows").innerHTML = rows.slice(0, 400).map(p => `<button class="ef-row ${S.emp === p.code ? "on" : ""}" data-c="${esc(p.code)}">
      <span class="ef-fd">${svg(I.folder)}<i>${esc(ini(p.name))}</i></span>
      <span class="t"><b>${esc(p.name)}${p.active ? "" : ` <em class="bd n">พ้นสภาพ</em>`}</b><span>${esc(p.code)} · ${esc(p.dept || "-")}</span></span>
      <span class="ef-dots">${visible(S.list.cats).map(c => `<i class="${c.c} ${p.n[c.k] ? "on" : ""}" title="${esc(c.t)} ${p.n[c.k] || 0} ไฟล์"></i>`).join("")}${p.missing ? `<em class="ef-miss" title="รับเรื่องแล้วแต่ยังไม่มี PDF">${p.missing}</em>` : ""}</span>
    </button>`).join("") + (rows.length > 400 ? `<div class="ef-more">แสดง 400 จาก ${rows.length} คน — พิมพ์ค้นหาเพื่อกรอง</div>` : "")
    || `<div class="ef-more">ไม่พบพนักงาน</div>`;
  document.querySelectorAll(".ef-row").forEach(b => b.onclick = () => { history.replaceState(null, "", `#/folders/${encodeURIComponent(b.dataset.c)}`); openEmp(b.dataset.c); });
}

async function openEmp(code) {
  S.emp = code;
  document.querySelectorAll(".ef-row").forEach(b => b.classList.toggle("on", b.dataset.c === code));
  $(".ef-wrap")?.classList.add("has-emp");
  $("#efMain").innerHTML = `<div class="sp-loading">กำลังเปิดแฟ้ม…</div>`;
  try { S.d = await rpc("af_folder_get", { p_emp_code: code }); } catch (e) { $("#efMain").innerHTML = `<div class="card card-b">${esc(e.message)}</div>`; return; }
  const n = k => S.d.items.filter(x => x.cat === k).length + S.d.missing.filter(x => x.cat === k).length + (S.d.waiting || []).filter(x => x.cat === k).length;
  const vc = visible(S.d.cats);
  if (!vc.some(c => c.k === S.cat) || !n(S.cat)) S.cat = (vc.find(c => n(c.k)) || vc[0]).k;
  drawEmp();
}

function drawEmp() {
  const d = S.d, e = d.emp, c = CAT[S.cat], w = d.can_write;
  const its = d.items.filter(x => x.cat === S.cat), miss = d.missing.filter(x => x.cat === S.cat);
  const count = k => d.items.filter(x => x.cat === k).length;
  const forms = its.filter(x => x.kind === "form"), emp = its.filter(x => x.kind === "emp"), hr = its.filter(x => x.kind === "hr");
  // เก็บทุกฉบับ · หมวดประจำปี: ฉบับใหม่สุด (วันที่เอกสาร ไม่มีก็วันที่แนบ) = ฉบับล่าสุด รวมไฟล์ที่ HR แนบเอง (user 2026-12-03)
  //   PVD แยกตามเรื่อง (สมัคร / อัตราสะสม / ผู้รับผลประโยชน์) — ไฟล์ PVD ที่ HR แนบไม่รู้ว่าเรื่องไหน จึงไม่ติดป้าย · หมวดเอกสารบุคคลไม่ติดป้าย (แต่ละฉบับคนละเรื่อง)
  const seen = new Set(), key = x => x.cat === "pvd" && x.kind === "form" ? x.title : x.cat;
  for (const x of [...forms, ...hr].sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))))) {
    x.ver = ANNUAL.has(x.cat) && !(x.cat === "pvd" && x.kind === "hr") ? (seen.has(key(x)) ? "old" : "new") : null; seen.add(key(x)); }
  hr.sort((a, b) => String(dateOf(b)).localeCompare(String(dateOf(a))));
  $("#efMain").innerHTML = `<div class="ef-head card">
      <button class="ef-back" id="efBack" title="กลับรายชื่อ">‹</button>
      <div class="ef-av">${esc(ini(e.name))}</div>
      <div class="t"><b>${esc(e.name)}</b><span>${esc(e.code)} · ${esc(e.position || "")}${e.dept ? ` · ${esc(e.dept)}` : ""}</span></div>
      <div class="ef-tot"><b>${d.items.length}</b><span>ไฟล์ทั้งแฟ้ม</span></div></div>
    ${GROUPS.map(([g, gt]) => { const cs = visible(d.cats).filter(x => grp(x) === g); return cs.length ? `<div class="ef-gl">${gt}</div>
      <div class="ef-cats" style="grid-template-columns:repeat(${cs.length > 4 ? 3 : Math.max(cs.length, 2)},minmax(0,1fr))">${cs.map(x => `<button class="ef-cat ${x.c} ${x.k === S.cat ? "on" : ""}" data-k="${x.k}">
        <span class="ef-ic">${svg(x.ic)}</span><span class="t"><b>${esc(x.t)}</b><span>${count(x.k)} ไฟล์${d.missing.some(m => m.cat === x.k) ? ` · <em>ค้าง PDF</em>` : ""}</span></span></button>`).join("")}</div>` : ""; }).join("")}
    <div class="card ef-body ${c.c}">
      <div class="ef-bh"><div><b>${esc(c.t)}</b><span>${esc(c.s)}</span></div>
        ${w ? `<button class="btn btn-s" id="efUp">${svg(I.up)} แนบไฟล์เข้าหมวดนี้</button>` : ""}</div>
      ${miss.map(m => `<div class="ef-pend"><span class="ef-ic sm">${svg(I.spark)}</span><div class="t"><b>${esc(m.title)}</b>
          <span>รับเรื่องแล้ว${m.state === "approved" ? " · กรรมการอนุมัติแล้ว" : ""} — ยังไม่มี PDF หรือ PDF เป็นรูปแบบเก่า (กดแล้วทำใหม่ทับฉบับเดิม)</span></div>
          ${w ? `<button class="btn btn-sm btn-p" data-file="${esc(m.src)}">เก็บ PDF</button>` : ""}</div>`).join("")}
      ${(d.waiting || []).filter(x => x.cat === S.cat).map(x => `<div class="ef-pend ef-wait"><span class="ef-ic sm">${svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}</span><div class="t"><b>คำขอ #${x.id} · ${esc(x.title)}</b>
          <span>${esc(x.status)} — PDF ฉบับสมบูรณ์จะเข้าแฟ้มเองเมื่อกรรมการลงนาม</span></div></div>`).join("")}
      ${forms.length ? group(S.cat === "contract" ? "สัญญาที่เซ็นครบทุกฝ่าย (ออนไลน์)" : "แบบฟอร์มที่รับเรื่องแล้ว", forms) : ""}
      ${emp.length ? group(`หลักฐานที่พนักงานแนบ (${emp.length})`, emp) : ""}
      ${hr.length ? group(ANNUAL.has(S.cat) ? "HR แนบเพิ่ม" : `เอกสาร ${hr.length} ฉบับ · เรียงตามวันที่เอกสาร`, hr) : ""}
      ${!its.length && !miss.length ? `<div class="ef-none">${svg(c.ic)}<b>ยังไม่มีเอกสารในหมวดนี้</b>
        <span>${S.cat === "aia" ? "สแกนใบ AIA ที่พนักงานส่งแล้วกด “แนบไฟล์เข้าหมวดนี้”" : ANNUAL.has(S.cat) ? "PDF จะเข้ามาเองเมื่อ HR กดรับเรื่อง · ถ้าพนักงานใช้เอกสารเดิม แนบไฟล์เดิมเข้าหมวดนี้ได้" : "สแกนเอกสารแล้วกด “แนบไฟล์เข้าหมวดนี้” · ใส่วันที่เอกสารเพื่อเรียงตามลำดับเหตุการณ์"}</span></div>` : ""}
    </div>`;
  $("#efBack").onclick = () => { S.emp = null; history.replaceState(null, "", "#/folders"); $(".ef-wrap").classList.remove("has-emp"); $("#efMain").innerHTML = emptyMain(); drawRows(); };
  document.querySelectorAll(".ef-cat").forEach(b => b.onclick = () => { S.cat = b.dataset.k; drawEmp(); });
  document.querySelectorAll("[data-file]").forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = "กำลังทำ PDF…";
    try { await fileSource(b.dataset.file); T("เก็บ PDF เข้าแฟ้มแล้ว", "ok"); await refresh(); } catch (e) { b.disabled = false; b.textContent = "เก็บ PDF"; T(`ไม่สำเร็จ: ${e.message}`, "err"); }
  });
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!confirm("ลบไฟล์นี้ออกจากแฟ้ม?")) return;
    try { await rpc("af_folder_del", { p_id: +b.dataset.del }); T("ลบแล้ว", "ok"); await refresh(); } catch (e) { T(`ลบไม่สำเร็จ: ${e.message}`, "err"); }
  });
  $("#efUp")?.addEventListener("click", uploadDialog);
}
function group(title, list) {
  return `<div class="ef-g"><div class="ef-gh">${esc(title)}</div><div class="ef-files">${list.map(fileCard).join("")}</div></div>`;
}
function fileCard(x) {
  const pdf = /pdf/.test(x.ctype || ""), img = /^image\//.test(x.ctype || "");
  const sub = x.kind === "emp" ? (LY[x.item]?.label || x.item || "") : x.note || "";
  const ST = { accepted: "รับเรื่องแล้ว", "accepted+sign": "รับเรื่อง · HR ลงนามแล้ว", approved: "กรรมการอนุมัติแล้ว", emp_signed: "พนักงานเซ็นออนไลน์แล้ว" };
  const ver = x.ver === "new" ? `<em class="bd ef-new">ฉบับล่าสุด</em>` : x.ver === "old" ? `<em class="bd n">ฉบับเดิม</em>` : "";
  const who = `<span class="ef-tags">${ver}${x.kind === "form" ? `<em class="bd g">${esc(ST[x.state] || "จากฟอร์มออนไลน์")}</em>` : x.kind === "emp" ? `<em class="bd n">พนักงานแนบ</em>` : `<em class="bd p">HR แนบ · ${esc(x.by || "")}</em>`}</span>`;
  return `<div class="ef-file ${x.ver === "old" ? "old" : ""}">
    <a class="ef-th ${pdf ? "pdf" : img ? "img" : ""}" href="${esc(x.url)}" target="_blank" rel="noopener" ${img ? `style="background-image:url('${esc(x.url)}')"` : ""}>${img ? "" : `<span>${pdf ? "PDF" : "FILE"}</span>`}</a>
    <div class="t"><b title="${esc(x.title)}">${esc(x.title)}</b>${sub ? `<span class="s">${esc(sub)}</span>` : ""}
      <span class="m">${x.doc_date ? `ลงวันที่ ${thDate(x.doc_date + "T00:00:00+07:00")} · แนบ ` : ""}${thDate(x.at)}${x.kind === "emp" && x.src ? ` · แนบกับคำขอ #${esc(String(x.src).slice(3))}` : ""}${x.cycle ? ` · รอบ ${x.cycle}` : ""}${x.size ? ` · ${kb(x.size)}` : ""}</span>${who}</div>
    <div class="ef-act"><a class="btn btn-sm" href="${esc(x.url)}" target="_blank" rel="noopener" title="เปิด">${svg(I.open)}</a>
      ${x.kind === "hr" && S.d.can_write ? `<button class="btn btn-sm" data-del="${x.id}" title="ลบ">${svg(I.del)}</button>` : ""}</div></div>`;
}
async function refresh() {
  S.d = await rpc("af_folder_get", { p_emp_code: S.emp });
  try { S.list = await rpc("af_folders"); } catch { /* รายชื่อเดิมใช้ต่อได้ */ }
  drawEmp(); drawRows();
}

function uploadDialog() {
  const c = CAT[S.cat], cyc = S.d.cycle;
  const el = document.createElement("div"); el.className = "mo"; $("#spModal").appendChild(el);
  el.innerHTML = `<div class="mo-c" style="max-width:520px"><div class="mo-h"><b>แนบไฟล์ · ${esc(c.t)}</b><button class="x" data-x>×</button></div>
    <div class="mo-b" style="display:flex;flex-direction:column;gap:12px">
      <div class="sp-sub">${esc(S.d.emp.name)} (${esc(S.d.emp.code)}) · PDF / JPG / PNG ไม่เกิน 20 MB ต่อไฟล์ เลือกได้หลายไฟล์</div>
      <label class="dz" id="efDz">${svg(I.up)}<b>ลากไฟล์มาวาง หรือคลิกเพื่อเลือก</b><span id="efDzT">ยังไม่ได้เลือกไฟล์</span>
        <input type="file" id="efF" accept="application/pdf,image/jpeg,image/png" multiple hidden></label>
      <label class="fld"><span>ชื่อเอกสาร (เว้นว่าง = ชื่อไฟล์)</span><input class="in" id="efT" placeholder="${esc(c.ph || (S.cat === "aia" ? "เช่น ใบเปลี่ยนผู้รับผลประโยชน์ AIA" : "เช่น ใช้เอกสารฉบับเดิม (ปี 2568)"))}"></label>
      <div class="grid2"><label class="fld"><span>วันที่เอกสาร</span><input class="in" type="date" id="efD" value="${new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)}"></label>
        ${ANNUAL.has(S.cat) ? `<label class="fld"><span>รอบปี</span><select class="in" id="efC">${[cyc, cyc - 1, cyc - 2].map(y => `<option value="${y}">${y}</option>`).join("")}<option value="">ไม่ระบุ</option></select></label>` : ""}</div>
      <label class="fld"><span>หมายเหตุ</span><input class="in" id="efN" placeholder="ไม่บังคับ"></label>
      ${ANNUAL.has(S.cat) ? `<div class="hint" style="font-size:12px;color:var(--ink3)">ไฟล์ที่วันที่เอกสารใหม่สุดในหมวดนี้จะขึ้นป้าย “ฉบับล่าสุด”</div>` : ""}
    </div>
    <div class="mo-f"><button class="btn" data-x>ยกเลิก</button><button class="btn btn-p" id="efGo">แนบเข้าแฟ้ม</button></div></div>`;
  let files = [];
  const close = () => el.remove();
  el.querySelectorAll("[data-x]").forEach(b => b.onclick = close);
  const pick = fl => { files = [...fl].filter(f => /^(application\/pdf|image\/(jpeg|png))$/.test(f.type));
    $("#efDzT").textContent = files.length ? files.map(f => `${f.name} (${kb(f.size)})`).join(", ") : "ยังไม่ได้เลือกไฟล์ (รับเฉพาะ PDF/JPG/PNG)"; };
  $("#efF").onchange = e => pick(e.target.files);
  const dz = $("#efDz");
  dz.ondragover = e => { e.preventDefault(); dz.classList.add("on"); }; dz.ondragleave = () => dz.classList.remove("on");
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove("on"); pick(e.dataTransfer.files); };
  $("#efGo").onclick = async () => {
    if (!files.length) return T("เลือกไฟล์ก่อน", "err");
    const big = files.find(f => f.size > 20 * 1048576); if (big) return T(`${big.name} ใหญ่เกิน 20 MB`, "err");
    const b = $("#efGo"); b.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]; b.textContent = `กำลังแนบ ${i + 1}/${files.length}…`;
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(f); });
        const title = $("#efT").value.trim();
        await rpc("af_folder_upload", { p_emp_code: S.d.emp.code, p_cat: S.cat, p_name: f.name, p_type: f.type, p_data: data,
          p_title: title ? (files.length > 1 ? `${title} (${i + 1})` : title) : null, p_note: $("#efN").value.trim() || null, p_cycle: $("#efC")?.value || null, p_doc_date: $("#efD").value || null });
      }
      T(`แนบ ${files.length} ไฟล์เข้าแฟ้มแล้ว`, "ok"); close(); await refresh();
    } catch (e) { b.disabled = false; b.textContent = "แนบเข้าแฟ้ม"; T(`แนบไม่สำเร็จ: ${e.message}`, "err"); }
  };
}

// เก็บ PDF ที่ค้างทั้งหมด (ฟอร์มที่รับเรื่องก่อนมีแฟ้ม / รับเรื่องจากเครื่องที่ทำ PDF ไม่สำเร็จ / กรรมการอนุมัติจากลิงก์)
async function fileAll() {
  const b = $("#efAll"); b.disabled = true;
  let todo = [];
  try { todo = await rpc("af_folder_missing"); } catch (e) { b.disabled = false; return T(`โหลดรายการไม่สำเร็จ: ${e.message}`, "err"); }
  let ok = 0, bad = 0;
  for (let i = 0; i < todo.length; i++) {
    b.innerHTML = `${svg(I.spark)} กำลังทำ PDF ${i + 1}/${todo.length}…`;
    try { await fileSource(todo[i]); ok++; } catch { bad++; }
  }
  T(`เก็บ PDF แล้ว ${ok} รายการ${bad ? ` · ไม่สำเร็จ ${bad} (ลองกดใหม่)` : ""}`, bad ? "err" : "ok");
  renderFolders(T);
}

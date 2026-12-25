// ============================================================================
// สัญญาจ้างงาน — หน้าพนักงาน (ไม่ต้อง login) · user 2026-12-24
//   ลิงก์เซ็น:   ยืนยันตัว (เลขบัตร 5 ตัวท้าย) → อ่านสัญญา → เซ็นชื่อ → ตั้งรหัส 5 หลัก → เสร็จ (HR ได้แจ้งเตือน)
//   ลิงก์ดาวน์โหลด: ใส่รหัส 5 หลัก → PDF ฉบับลงนามครบทุกฝ่าย (ทำในเครื่องพนักงาน) · ลืมรหัส → HR ล้าง → ตั้งใหม่ด้วยเลขบัตร
//   rpc ec_emp_open / ec_emp_sign / ec_emp_download / ec_emp_setpin (azure-app/econtract.py) · ห้าม import js/app.js
// ============================================================================
import { supabase } from "../js/supabase-config.js";
import { contractHTML, LOC, thLong } from "../js/emp-contract-doc.js";
import { htmlToPdf } from "../js/pdf-html.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = s => document.querySelector(s);
const app = $("#app");
const token = new URLSearchParams(location.search).get("t") || "";
const money = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const thTime = iso => iso ? new Date(iso).toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" }) : "";
const logo = () => new URL("/assets/logo.png", location.href).href;
const svg = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const IC = {
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.2-8.2M17 6l2 2M15 8l2 2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3"/>',
};
const tick = `<div class="ee-tick">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>')}</div>`;
const inLine = /\bLine\//i.test(navigator.userAgent);
// โหมดแท็บเล็ต (econtract/kiosk.html เปิดหน้านี้ใน iframe): ซ่อนหัว/ท้าย · แจ้งแม่เมื่อเซ็นเสร็จ + เมื่อมีการแตะ (นับเวลาว่าง)
const KIOSK = new URLSearchParams(location.search).get("kiosk") === "1" && window.parent !== window;
const tell = m => { if (KIOSK) window.parent.postMessage({ src: "ec-emp", ...m }, location.origin); };
if (KIOSK) {
  document.body.classList.add("kiosk");
  let last = 0; const act = () => { const n = Date.now(); if (n - last > 4000) { last = n; tell({ type: "act" }); } };
  ["pointerdown", "keydown", "scroll"].forEach(ev => document.addEventListener(ev, act, { passive: true, capture: true }));
}

const S = { info: null, step: "", last5: "", pin1: "", pin2: "", pin: "", doc: null, sig: "", read: false, err: "", busy: false, show: false, pdf: null };

function toast(m, t = "") {
  const el = document.createElement("div"); el.className = `ee-toast ${t}`; el.textContent = m;
  $("#eeToasts").appendChild(el); setTimeout(() => el.remove(), 4500);
}
async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, { p_token: token, ...args });
  if (error) throw error;
  return data || {};
}
const wrongMsg = d => d.locked ? `ใส่ผิดหลายครั้ง ระบบล็อกไว้ ${d.locked} นาที — ลองใหม่ภายหลัง หรือติดต่อ HR`
  : d.wrong === "id" ? `เลขบัตรประชาชน 5 ตัวท้ายไม่ตรงกับสัญญา · เหลืออีก ${d.left} ครั้ง`
  : d.wrong === "pin" ? `รหัสไม่ถูกต้อง · เหลืออีก ${d.left} ครั้ง` : "";

// ---------------------------------------------------------------- รหัส 5 หลัก (กติกาเดียวกับเซิร์ฟเวอร์ pin_problem)
function pinRules(p1, p2, last5) {
  const d = p1.split("").map(Number), five = /^\d{5}$/.test(p1);
  const easy = five && (new Set(p1).size === 1 || d.every((x, i) => !i || x - d[i - 1] === 1) || d.every((x, i) => !i || x - d[i - 1] === -1));
  return [
    ["ตัวเลข 5 หลัก", five],
    ["ไม่ใช่เลขซ้ำ / เลขเรียง (11111, 12345)", five && !easy],
    ["ไม่ใช่เลขบัตรประชาชน 5 ตัวท้าย", five && (!last5 || p1 !== last5)],
    ["ใส่ซ้ำตรงกัน", five && p2 === p1],
  ];
}

// ---------------------------------------------------------------- ช่องตัวเลข 5 ช่อง
const pinBox = (g, auto) => `<div class="ee-pin ${S.show ? "show" : ""}" data-g="${g}">${[0, 1, 2, 3, 4].map(i =>
  `<input data-i="${i}" maxlength="1" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${esc((S[g] || "")[i] || "")}" ${auto && !i ? "autofocus" : ""} aria-label="ตัวที่ ${i + 1}">`).join("")}</div>`;
function wirePins(onFull, onChange) {
  document.querySelectorAll(".ee-pin").forEach(box => {
    const g = box.dataset.g, ins = [...box.querySelectorAll("input")];
    const sync = () => { S[g] = ins.map(x => x.value).join(""); ins.forEach(x => x.classList.toggle("f", !!x.value)); box.classList.remove("bad"); onChange?.(g); };
    ins.forEach((inp, i) => {
      inp.oninput = () => {
        const v = inp.value.replace(/\D/g, "");
        if (v.length > 1) { v.slice(0, 5 - i).split("").forEach((c, k) => { ins[i + k].value = c; }); ins[Math.min(4, i + v.length)].focus(); }
        else { inp.value = v; if (v && i < 4) ins[i + 1].focus(); }
        sync();
        if (S[g].length === 5) onFull?.(g);
      };
      inp.onkeydown = e => { if (e.key === "Backspace" && !inp.value && i) { ins[i - 1].value = ""; ins[i - 1].focus(); sync(); e.preventDefault(); } };
      inp.onpaste = e => { const t = (e.clipboardData?.getData("text") || "").replace(/\D/g, "").slice(0, 5); if (t.length > 1) { e.preventDefault(); t.split("").forEach((c, k) => { if (ins[k]) ins[k].value = c; }); ins[Math.min(4, t.length)].focus(); sync(); if (S[g].length === 5) onFull?.(g); } };
      inp.onfocus = () => inp.select();
    });
  });
  $("#eeEye")?.addEventListener("click", () => { S.show = !S.show; document.querySelectorAll(".ee-pin").forEach(b => b.classList.toggle("show", S.show)); $("#eeEye").textContent = S.show ? "ซ่อนตัวเลข" : "แสดงตัวเลข"; });
}
const shake = g => { const b = document.querySelector(`.ee-pin[data-g="${g}"]`); if (!b) return; b.classList.remove("bad"); void b.offsetWidth; b.classList.add("bad"); };

// ---------------------------------------------------------------- โครงหน้า
const STEPS = [["id", "ยืนยันตัวตน"], ["read", "อ่านสัญญา"], ["sign", "ลงลายมือชื่อ"], ["pin", "ตั้งรหัส"]];
function hero(sub) {
  const i = S.info || {}, idx = STEPS.findIndex(s => s[0] === S.step), done = S.step === "done";
  const loc = S.doc ? (LOC[S.doc.location]?.label || "") : "";
  return `<section class="ee-hero">
    <span class="ee-tag">✦ สัญญาจ้างงาน · AKR-OHR-FM-006</span>
    <h1>${i.name ? `สวัสดี คุณ${esc(String(i.name).replace(/^(นาย|นางสาว|นาง|Mr\.|Ms\.|Mrs\.)\s*/, ""))}` : "สัญญาจ้างงานออนไลน์"}</h1>
    <p>${sub || "ลงนามสัญญาจ้างงานของคุณได้ที่นี่ ใช้เวลาประมาณ 3 นาที"}</p>
    ${i.position || i.start_date ? `<div class="ee-facts">${i.position ? `<span>ตำแหน่ง <b>${esc(i.position)}</b></span>` : ""}${i.start_date ? `<span>เริ่มงาน <b>${esc(thLong(i.start_date))}</b></span>` : ""}${loc ? `<span>สถานที่ <b>${esc(loc)}</b></span>` : ""}</div>` : ""}
    ${i.mode === "sign" && (idx >= 0 || done) ? `<div class="ee-steps">${STEPS.map(([k, t], n) =>
      `<div class="ee-step ${done || n < idx ? "done" : n === idx ? "on" : ""}"><i></i><span><em>${done || n < idx ? "✓" : n + 1}</em><b>${t}</b></span></div>`).join("")}</div>` : ""}
  </section>`;
}
const msgCard = (ic, title, text, extra = "") => `<section class="ee-card ee-center"><div class="ee-ic">${svg(ic)}</div><h2>${title}</h2><p class="ee-sub">${text}</p>${extra}</section>`;
const errLine = () => `<div class="ee-err" id="eeErr">${esc(S.err)}</div>`;
const setErr = m => { S.err = m; const e = $("#eeErr"); if (e) e.textContent = m; };
const busyBtn = (id, label, dis) => `<button class="pc-btn" id="${id}" ${S.busy || dis ? "disabled" : ""}>${S.busy ? '<span class="pc-spin"></span> กำลังดำเนินการ…' : label}</button>`;

function render() {
  const i = S.info || {};
  let body = "";
  switch (S.step) {
    case "id": body = `<section class="ee-card ee-center"><div class="ee-ic">${svg(IC.id)}</div>
        <h2>ยืนยันตัวตน</h2><p class="ee-sub">ใส่ <b>เลขบัตรประชาชน 5 ตัวท้าย</b> ของคุณ เพื่อเปิดอ่านสัญญา</p>
        ${pinBox("last5", true)}
        <div class="ee-pinlbl" style="justify-content:center"><button class="ee-eye" id="eeEye">${S.show ? "ซ่อนตัวเลข" : "แสดงตัวเลข"}</button></div>
        ${errLine()}<div class="ee-acts" style="justify-content:center">${busyBtn("eeGo", "เปิดสัญญา →", S.last5.length < 5)}</div>
        <div class="ee-note">🔒 สัญญามีข้อมูลเงินเดือนของคุณ ระบบจึงให้ยืนยันตัวก่อน · ใส่ผิด 5 ครั้งระบบล็อก 30 นาที</div></section>`; break;
    case "read": { const d = S.doc, loc = LOC[d.location]?.label || d.location || "";
      body = `<section class="ee-card"><h2>อ่านสัญญาจ้างงาน</h2><p class="ee-sub">ตรวจรายละเอียดให้ถูกต้องก่อนลงนาม · ผู้แทนบริษัทและพยานลงนามเรียบร้อยแล้ว</p>
        <div class="ee-sum">
          <div><span>ตำแหน่ง</span><b>${esc(d.position_th || "-")}${d.job_level ? ` · ${esc(d.job_level)}` : ""}</b></div>
          <div class="gold"><span>เงินเดือนพื้นฐาน</span><b>${money(d.salary)} บาท</b></div>
          <div><span>เริ่มงาน</span><b>${esc(thLong(d.start_date))}</b></div>
          <div><span>ทดลองงานถึง</span><b>${d.no_probation ? "ไม่มีทดลองงาน" : esc(thLong(d.probation_end) || "-")}</b></div>
          ${loc ? `<div><span>สถานที่ทำงาน</span><b>${esc(loc)}</b></div>` : ""}
        </div>
        <div class="ee-docbar"><span>สัญญา 4 หน้า · เลื่อนอ่านในกรอบ</span>${KIOSK ? "" : `<button class="ee-eye" id="eeFull">เปิดเต็มจอ ↗</button>`}</div>
        <div class="ee-doc clip" id="eeDoc"></div><div class="ee-read"><i id="eeBar"></i></div>
        <label class="ee-check ${S.read ? "on" : ""}" id="eeChk"><input type="checkbox" ${S.read ? "checked" : ""}>
          <span>ข้าพเจ้าได้อ่านและเข้าใจข้อความในสัญญาจ้างงานฉบับนี้ทั้งหมดแล้ว และยินยอมลงนามด้วยลายมือชื่ออิเล็กทรอนิกส์</span></label>
        <div class="ee-acts"><span></span><button class="pc-btn" id="eeNext" ${S.read ? "" : "disabled"}>ถัดไป: ลงลายมือชื่อ →</button></div></section>`; break; }
    case "sign": body = `<section class="ee-card"><h2>ลงลายมือชื่อ</h2><p class="ee-sub">เซ็นชื่อในกรอบด้วยนิ้วหรือเมาส์ — ลายเซ็นนี้จะไปอยู่ในช่อง "พนักงาน" ของสัญญา</p>
        <div class="ee-padw ${S.sig ? "on" : ""}" id="eePadW"><canvas class="ee-pad" id="eePad"></canvas>${S.sig ? "" : `<div class="ee-padph" id="eePh">✍️ เซ็นชื่อที่นี่</div>`}<span class="ee-padx">✕</span></div>
        <div class="ee-padtools"><span>${esc(i.name || "")}</span><button class="ee-eye" id="eeClr">ล้างแล้วเซ็นใหม่</button></div>
        ${errLine()}<div class="ee-acts"><button class="ee-back" id="eeBack">‹ กลับไปอ่านสัญญา</button><button class="pc-btn" id="eeNext" ${S.sig ? "" : "disabled"}>ถัดไป: ตั้งรหัส →</button></div></section>`; break;
    case "pin": body = `<section class="ee-card"><div class="ee-ic">${svg(IC.key)}</div><h2>ตั้งรหัส 5 หลักของคุณ</h2>
        <p class="ee-sub">ใช้รหัสนี้เปิดลิงก์ดาวน์โหลดสัญญาที่ HR จะส่งให้ภายหลัง — <b>จำไว้ให้ดี</b> ไม่ต้องบอกใคร รวมถึง HR</p>
        <div class="ee-pinlbl"><span>รหัส 5 หลัก</span><button class="ee-eye" id="eeEye">${S.show ? "ซ่อนตัวเลข" : "แสดงตัวเลข"}</button></div>${pinBox("pin1", true)}
        <div class="ee-pinlbl"><span>ใส่รหัสอีกครั้ง</span></div>${pinBox("pin2")}
        <ul class="ee-rules" id="eeRules"></ul>
        ${errLine()}<div class="ee-acts"><button class="ee-back" id="eeBack">‹ กลับไปแก้ลายเซ็น</button>${busyBtn("eeGo", "✓ ลงนามและยืนยัน", true)}</div></section>`; break;
    case "done": body = `<section class="ee-card ee-done">${tick}<h2>ลงนามสัญญาเรียบร้อย</h2>
        <p>ขอบคุณ${esc(i.name ? ` ${i.name}` : "")} ระบบบันทึกลายมือชื่อแล้ว${i.signed_at ? ` เมื่อ ${esc(thTime(i.signed_at))}` : ""} และแจ้ง HR ให้ทราบแล้ว</p>
        <div class="ee-next"><div><em>1</em><span>HR จะส่ง <b>ลิงก์ดาวน์โหลดสัญญา</b> ฉบับลงนามครบทุกฝ่ายให้ทาง LINE / SMS</span></div>
          <div><em>2</em><span>เปิดลิงก์แล้วใส่ <b>รหัส 5 หลัก</b> ที่เพิ่งตั้ง เพื่อดาวน์โหลด PDF เก็บไว้</span></div>
          <div><em>3</em><span>ลืมรหัส? แจ้ง HR ให้ล้างรหัส แล้วตั้งใหม่ด้วยเลขบัตรประชาชน 5 ตัวท้าย</span></div></div></section>`; break;
    case "dl": body = `<section class="ee-card ee-center"><div class="ee-ic">${svg(IC.lock)}</div><h2>ดาวน์โหลดสัญญาจ้างงาน</h2>
        <p class="ee-sub">ใส่ <b>รหัส 5 หลัก</b> ที่คุณตั้งไว้ตอนลงนามสัญญา</p>${pinBox("pin", true)}
        <div class="ee-pinlbl" style="justify-content:center"><button class="ee-eye" id="eeEye">${S.show ? "ซ่อนตัวเลข" : "แสดงตัวเลข"}</button></div>
        ${errLine()}<div class="ee-acts" style="justify-content:center">${busyBtn("eeGo", "เปิดสัญญา →", S.pin.length < 5)}</div>
        <div class="ee-note">💡 ลืมรหัส? แจ้งฝ่ายทรัพยากรบุคคลให้ล้างรหัส แล้วเปิดลิงก์นี้อีกครั้งเพื่อตั้งรหัสใหม่</div></section>`; break;
    case "setpin": body = `<section class="ee-card"><div class="ee-ic">${svg(IC.key)}</div><h2>ตั้งรหัสใหม่</h2>
        <p class="ee-sub">HR ล้างรหัสเดิมให้แล้ว · ยืนยันตัวด้วยเลขบัตรประชาชน 5 ตัวท้าย แล้วตั้งรหัสใหม่</p>
        <div class="ee-pinlbl"><span>เลขบัตรประชาชน 5 ตัวท้าย</span><button class="ee-eye" id="eeEye">${S.show ? "ซ่อนตัวเลข" : "แสดงตัวเลข"}</button></div>${pinBox("last5", true)}
        <div class="ee-pinlbl"><span>รหัสใหม่ 5 หลัก</span></div>${pinBox("pin1")}
        <div class="ee-pinlbl"><span>ใส่รหัสใหม่อีกครั้ง</span></div>${pinBox("pin2")}
        <ul class="ee-rules" id="eeRules"></ul>
        ${errLine()}<div class="ee-acts"><span></span>${busyBtn("eeGo", "ตั้งรหัสและเปิดสัญญา →", true)}</div></section>`; break;
    case "dlok": body = `<section class="ee-card ee-done">${tick}<h2>สัญญาของคุณพร้อมแล้ว</h2>
        <p>ฉบับลงนามครบทุกฝ่าย${S.doc?.emp_signed_at ? ` · พนักงานลงนาม ${esc(thTime(S.doc.emp_signed_at))}` : ""}</p>
        <div class="ee-acts" style="justify-content:center;margin-top:20px">${S.pdf ? `<button class="pc-btn ee-big" id="eeSave">${svg(IC.file).replace("<svg", '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"')} ดาวน์โหลด PDF</button>
          <button class="pc-btn ghost" id="eeOpen">เปิดดู</button>` : `<button class="pc-btn ee-big" disabled><span class="pc-spin"></span> กำลังทำไฟล์ PDF…</button>`}</div>
        ${inLine ? `<div class="ee-note warn" style="text-align:left">📱 เปิดจาก LINE แล้วกดดาวน์โหลดไม่ได้? แตะ ⋯ มุมขวาบน → <b>เปิดในเบราว์เซอร์</b> แล้วใส่รหัสอีกครั้ง</div>` : ""}
        <div class="ee-note" style="text-align:left">🔒 เก็บไฟล์ไว้ในที่ปลอดภัย สัญญามีข้อมูลเงินเดือนและเลขบัตรประชาชนของคุณ</div></section>
        <section class="ee-card"><div class="ee-docbar"><span>ตัวอย่างสัญญา</span></div><div class="ee-doc" id="eeDoc"></div></section>`; break;
  }
  app.innerHTML = hero(S.step === "dl" || S.step === "setpin" || S.step === "dlok" ? "ฉบับลงนามครบทุกฝ่าย — ดาวน์โหลดเก็บไว้ได้ตลอด" : "") + body;
  wire();
}

// ---------------------------------------------------------------- สัญญา (A4 ย่อให้พอดีจอ)
const docHtml = full => contractHTML(S.doc, { idFull: full ? S.doc.id_card : null, sig: S.doc.sig, logo: logo(), title: "สัญญาจ้างงาน" });
function drawDoc(full) {
  const box = $("#eeDoc"); if (!box) return;
  box.innerHTML = `<iframe title="สัญญาจ้างงาน" scrolling="no"></iframe>`;
  const f = box.querySelector("iframe"), inner = document.createElement("div");
  const fit = () => {
    const h = f.contentDocument?.body?.scrollHeight || 4600, sc = Math.min(1, box.clientWidth / 794);
    f.style.height = h + "px"; f.style.transform = `scale(${sc})`;
    inner.style.height = Math.ceil(h * sc) + "px"; if (!box.classList.contains("clip")) box.style.height = Math.ceil(h * sc) + "px";
  };
  inner.style.cssText = "width:1px;pointer-events:none"; box.appendChild(inner);
  f.onload = () => { fit(); f.contentDocument.fonts?.ready.then(fit); };
  f.srcdoc = docHtml(full);
  window.onresize = fit;
  if (box.classList.contains("clip")) box.onscroll = () => {
    const p = Math.min(1, (box.scrollTop + box.clientHeight) / Math.max(1, box.scrollHeight)); const b = $("#eeBar"); if (b) b.style.width = `${Math.round(p * 100)}%`;
  };
}

// ---------------------------------------------------------------- แผ่นเซ็นชื่อ
function initPad() {
  const c = $("#eePad"); if (!c) return;
  const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  const g = c.getContext("2d"); g.scale(dpr, dpr); g.lineWidth = 2.6; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#0b2e8a";
  if (S.sig) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, r.width, r.height); im.src = S.sig; }
  let down = false, last = null, drew = false;
  const pt = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = e => { down = true; last = pt(e); c.setPointerCapture(e.pointerId); e.preventDefault(); $("#eePh")?.remove(); $("#eePadW").classList.add("on"); };
  c.onpointermove = e => { if (!down) return; const p = pt(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; drew = true; };
  c.onpointerup = c.onpointercancel = () => {
    if (!down) return; down = false; if (!drew) return;
    const out = document.createElement("canvas"); out.width = 600; out.height = 200;
    out.getContext("2d").drawImage(c, 0, 0, 600, 200); S.sig = out.toDataURL("image/png");
    $("#eeNext").disabled = false;
  };
}

// ---------------------------------------------------------------- ปุ่ม/การทำงาน
function rulesLive() {
  const ul = $("#eeRules"); if (!ul) return;
  const rs = pinRules(S.pin1, S.pin2, S.last5), all = rs.every(r => r[1]);
  ul.innerHTML = rs.map(([t, ok], n) => `<li class="${ok ? "ok" : (n === 3 ? S.pin2.length === 5 : S.pin1.length === 5) ? "no" : ""}">${t}</li>`).join("");
  const p2 = document.querySelector('.ee-pin[data-g="pin2"]'); p2?.classList.toggle("good", all);
  const go = $("#eeGo"); if (go && !S.busy) go.disabled = !all || (S.step === "setpin" && S.last5.length < 5);
}
function wire() {
  const st = S.step;
  if (st === "id") {
    wirePins(() => verifyId(), () => { $("#eeGo").disabled = S.last5.length < 5; });
    $("#eeGo").onclick = verifyId;
  }
  if (st === "read") {
    drawDoc(false);
    $("#eeChk").onchange = e => { S.read = e.target.checked; $("#eeChk").classList.toggle("on", S.read); $("#eeNext").disabled = !S.read; };
    $("#eeNext").onclick = () => go("sign");
    if ($("#eeFull")) $("#eeFull").onclick = () => { const u = URL.createObjectURL(new Blob([docHtml(false)], { type: "text/html" })); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); };
  }
  if (st === "sign") {
    initPad();
    $("#eeClr").onclick = () => { S.sig = ""; render(); };
    $("#eeBack").onclick = () => go("read");
    $("#eeNext").onclick = () => S.sig ? go("pin") : setErr("ยังไม่ได้เซ็นชื่อ");
  }
  if (st === "pin" || st === "setpin") {
    wirePins(g => { const ins = [...document.querySelectorAll(".ee-pin")]; const i = ins.findIndex(b => b.dataset.g === g); ins[i + 1]?.querySelector("input")?.focus(); }, rulesLive);
    rulesLive();
    $("#eeGo").onclick = st === "pin" ? submitSign : submitSetpin;
    $("#eeBack")?.addEventListener("click", () => go("sign"));
  }
  if (st === "dl") {
    wirePins(() => openDl(), () => { $("#eeGo").disabled = S.pin.length < 5; });
    $("#eeGo").onclick = openDl;
  }
  if (st === "dlok") {
    drawDoc(true);
    $("#eeSave")?.addEventListener("click", savePdf);
    $("#eeOpen")?.addEventListener("click", () => window.open(S.pdf.url, "_blank"));
  }
}
const go = step => { S.step = step; S.err = ""; render(); window.scrollTo({ top: 0, behavior: "smooth" }); };

async function verifyId() {
  if (S.busy || S.last5.length < 5) return;
  S.busy = true; render();
  try {
    const d = await call("ec_emp_open", { p_last5: S.last5 });
    S.busy = false;
    if (d.doc) { S.info = { ...S.info, ...d }; S.doc = d.doc; return go("read"); }
    if (handleEnd(d)) return;
    S.last5 = ""; render(); setErr(wrongMsg(d)); shake("last5");
  } catch (e) { S.busy = false; render(); setErr(e.message); }
}
async function submitSign() {
  if (S.busy) return;
  S.busy = true; render();
  try {
    const d = await call("ec_emp_sign", { p_last5: S.last5, p_sig: S.sig, p_pin: S.pin1 });
    S.busy = false;
    if (d.done) { S.info = { ...S.info, signed_at: d.signed_at }; S.pin1 = S.pin2 = ""; S.last5 = ""; S.sig = ""; tell({ type: "done", signed_at: d.signed_at }); return go("done"); }
    if (d.pin_bad) { S.pin1 = S.pin2 = ""; render(); return setErr(d.pin_bad); }
    if (d.sig_bad) { S.sig = ""; go("sign"); return setErr(d.sig_bad); }
    if (d.wrong) { S.last5 = ""; go("id"); return setErr("เลขบัตรไม่ตรง กรุณายืนยันตัวอีกครั้ง"); }
    if (handleEnd(d)) return;
    render(); setErr(wrongMsg(d) || "ลงนามไม่สำเร็จ ลองใหม่");
  } catch (e) { S.busy = false; render(); setErr(e.message); }
}
async function openDl() {
  if (S.busy || S.pin.length < 5) return;
  S.busy = true; render();
  try {
    const d = await call("ec_emp_download", { p_pin: S.pin });
    S.busy = false;
    if (d.ok) return showDoc(d);
    if (d.setpin) return go("setpin");
    if (handleEnd(d)) return;
    S.pin = ""; render(); setErr(wrongMsg(d)); shake("pin");
  } catch (e) { S.busy = false; render(); setErr(e.message); }
}
async function submitSetpin() {
  if (S.busy) return;
  S.busy = true; render();
  try {
    const d = await call("ec_emp_setpin", { p_last5: S.last5, p_pin: S.pin1 });
    S.busy = false;
    if (d.ok) return showDoc(d);
    if (d.has_pin) return go("dl");
    if (d.pin_bad) { S.pin1 = S.pin2 = ""; render(); return setErr(d.pin_bad); }
    if (handleEnd(d)) return;
    S.last5 = ""; render(); setErr(wrongMsg(d)); shake("last5");
  } catch (e) { S.busy = false; render(); setErr(e.message); }
}
function handleEnd(d) {
  if (d.error) { app.innerHTML = hero() + msgCard(IC.link, "ลิงก์ใช้ไม่ได้", esc(d.error)); return true; }
  if (d.gone) { app.innerHTML = hero() + msgCard(IC.file, "เปิดสัญญาไม่ได้", esc(d.gone)); return true; }
  if (d.expired) { app.innerHTML = hero() + msgCard(IC.clock, "ลิงก์หมดอายุแล้ว", "ลิงก์ลงนามใช้ได้ 14 วัน — ขอลิงก์ใหม่จากฝ่ายทรัพยากรบุคคล"); return true; }
  return false;
}

// ---------------------------------------------------------------- PDF (ทำในเครื่อง · ไม่ใช้ FileReader — บาง in-app browser ไม่มี)
async function showDoc(d) {
  S.doc = d.doc; S.info = { ...S.info, name: d.name }; S.pin = S.pin1 = S.pin2 = ""; S.pdf = null;
  go("dlok");
  try {
    const b64 = await htmlToPdf(docHtml(true));
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    S.pdf = { url: URL.createObjectURL(new Blob([u8], { type: "application/pdf" })), name: `สัญญาจ้างงาน_${String(d.name || "").replace(/\s+/g, "_")}.pdf` };
  } catch (e) { toast(`ทำ PDF ไม่สำเร็จ: ${e.message}`, "err"); }
  if (S.step === "dlok") render();
}
function savePdf() {
  const a = document.createElement("a"); a.href = S.pdf.url; a.download = S.pdf.name; document.body.appendChild(a); a.click(); a.remove();
  toast("กำลังดาวน์โหลด…");
}

// ---------------------------------------------------------------- เริ่ม
(async function load() {
  if (!token) { app.innerHTML = hero() + msgCard(IC.link, "ลิงก์ไม่ครบ", "กรุณาเปิดจากลิงก์ที่ HR ส่งให้อีกครั้ง"); return; }
  try {
    const d = await call("ec_emp_open", {});
    if (handleEnd(d)) return;
    S.info = d;
    if (d.mode === "dl") return go(d.pin ? "dl" : "setpin");
    if (d.signed) {
      app.innerHTML = hero("ลงนามเรียบร้อยแล้ว") + `<section class="ee-card ee-done">${tick}<h2>คุณลงนามสัญญานี้แล้ว</h2>
        <p>${d.signed_at ? `เมื่อ ${esc(thTime(d.signed_at))} · ` : ""}รอ HR ส่งลิงก์ดาวน์โหลดสัญญาให้ แล้วใช้รหัส 5 หลักที่ตั้งไว้เปิด</p></section>`;
      return;
    }
    go("id");
  } catch (e) { app.innerHTML = hero() + msgCard(IC.link, "เปิดสัญญาไม่ได้", esc(e.message)); }
})();

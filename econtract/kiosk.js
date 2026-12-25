// ============================================================================
// โหมดแท็บเล็ต — พนักงานลงนามสัญญาจ้างต่อหน้า HR บนแท็บเล็ตกลาง (user 2026-12-25)
//   คิว (ec_kiosk_list) → แตะชื่อ → แผ่นยืนยัน "ส่งแท็บเล็ตให้ …" → เต็มจอ + กันจอดับ → emp.html?kiosk=1 ใน iframe
//   → emp.js แจ้ง "done" → ล้าง iframe ทันที → QR ลิงก์ดาวน์โหลด (ec_emp_dl_link) ให้สแกนเก็บในมือถือ → นับถอยหลัง กลับคิว
//   ว่าง 3 นาที → ถาม "ยังทำอยู่ไหม" 20 วินาที → ล้าง · ออกกลางคัน = กดค้าง 1.5 วินาที (กันพนักงานกดพลาด)
//   ลิงก์ที่ส่งทาง LINE ไปแล้วยังใช้ได้ (ec_emp_link ไม่หมุนลิงก์ที่ยังไม่หมดอายุ) · ห้าม import js/app.js
// ============================================================================
import { supabase } from "../js/supabase-config.js";
import { LOC, thLong } from "../js/emp-contract-doc.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = s => document.querySelector(s);
const kx = $("#kx");
const rpc = async (fn, args = {}) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw new Error(error.message); return data; };
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const days = d => d ? Math.round((Date.parse(d.slice(0, 10)) - Date.parse(today())) / 864e5) : null;
const ini = n => String(n || "").replace(/^(นาย|นางสาว|นาง)\s*/, "").trim().slice(0, 1) || "?";
const bare = n => String(n || "").replace(/^(นาย|นางสาว|นาง)\s*/, "");
const IDLE_S = 180, IDLE_ASK = 20, DONE_S = 120;

const S = { list: [], q: "", cur: null, lastAct: 0, idle: 0, timer: null, wake: null, poll: null, beat: null };
// ---------------------------------------------------------------- เครื่องนี้ (ตั้งครั้งเดียว · เก็บในเครื่อง): ชื่อ + รหัสออก 4 หลักของ HR
const DEV_KEY = "ecKioskDevice";
const dev = () => { try { return JSON.parse(localStorage.getItem(DEV_KEY) || "null"); } catch { return null; } };
function toast(m, t = "") { const el = document.createElement("div"); el.className = `ee-toast ${t === "error" ? "err" : ""}`; el.textContent = m; $("#eeToasts").appendChild(el); setTimeout(() => el.remove(), 4500); }

// ---------------------------------------------------------------- คิว
async function load() {
  S.list = await rpc("ec_kiosk_list");
  queue();
}
function queue() {
  stopTimers();
  const q = S.q.trim().toLowerCase(), td = today();
  const match = c => !q || `${c.name} ${c.position} ${c.emp_code || ""}`.toLowerCase().includes(q);
  const wait = S.list.filter(c => c.stage !== "signed").sort((a, b) => {
    const da = days(a.start_date) ?? 9999, db = days(b.start_date) ?? 9999;     // เริ่มงานใกล้ ๆ ขึ้นก่อน (วันนี้ → อนาคต → ที่ผ่านมาแล้ว)
    return (da < 0) - (db < 0) || (da < 0 ? db - da : da - db);
  });
  const doneToday = S.list.filter(c => c.stage === "signed" && String(new Date(Date.parse(c.signed_at) + 7 * 3600e3).toISOString()).slice(0, 10) === td);
  const soon = wait.filter(c => { const d = days(c.start_date); return d !== null && d >= 0 && d <= 7; }).length;
  const card = (c, done) => { const d = days(c.start_date);
    const when = d === 0 ? `<span class="kx-tag hot">เริ่มงานวันนี้</span>` : d === 1 ? `<span class="kx-tag hot">เริ่มพรุ่งนี้</span>` : d > 1 && d <= 7 ? `<span class="kx-tag hot">เริ่มอีก ${d} วัน</span>` : "";
    const busy = !done && c.busy && c.busy !== dev()?.name;
    const st = busy ? `<span class="kx-tag busy">🔒 กำลังเซ็นที่ ${esc(c.busy)}</span>` : done ? `<span class="kx-tag ok">✓ เซ็นแล้ว ${new Date(c.signed_at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}</span>`
      : c.stage === "opened" ? `<span class="kx-tag read">เคยเปิดอ่านแล้ว</span>` : c.stage === "link" ? `<span class="kx-tag">ส่งลิงก์ไปแล้ว</span>` : "";
    return `<button class="kx-card ${done ? "done" : ""} ${busy ? "busy" : ""}" data-id="${c.id}"><span class="kx-av">${done ? "✓" : esc(ini(c.name))}</span>
      <span class="t"><b>${esc(c.name)}</b><span>${esc(c.position || "")} · เริ่ม ${esc(thLong(c.start_date))}${c.location ? ` · ${esc(LOC[c.location]?.label || "")}` : ""}</span>
      <span class="kx-tags">${when}${st}</span></span><span class="kx-go">${done ? "QR" : "›"}</span></button>`; };
  const W = wait.filter(match), D = doneToday.filter(match);
  kx.innerHTML = `<header class="kx-top"><span class="pc-a">A</span><h1>โหมดแท็บเล็ต · ลงนามสัญญาจ้าง<small>แตะชื่อพนักงาน แล้วส่งแท็บเล็ตให้เซ็น · คิวอัปเดตเองทุก 15 วินาที</small></h1>
      <button id="kxDev" title="เปลี่ยนชื่อเครื่อง / รหัสออก">📱 ${esc(dev()?.name || "")}</button><button id="kxFs">⛶ เต็มจอ</button><a href="/econtract/#/employee">กลับ Akara Contract</a></header>
    <div class="kx-wrap">
      <div class="kx-kpis"><div class="kx-kpi"><b>${wait.length}</b><span>รอพนักงานเซ็น</span></div>
        <div class="kx-kpi gold"><b>${soon}</b><span>เริ่มงานภายใน 7 วัน</span></div>
        <div class="kx-kpi"><b>${doneToday.length}</b><span>เซ็นแล้ววันนี้</span></div></div>
      <label class="kx-search">🔍<input id="kxQ" placeholder="ค้นหาชื่อ / ตำแหน่ง" value="${esc(S.q)}" autocomplete="off"></label>
      <div class="kx-h">รอพนักงานเซ็น <em>${W.length}</em></div>
      ${W.length ? `<div class="kx-grid">${W.map(c => card(c, false)).join("")}</div>` : `<div class="kx-empty">${q ? "ไม่พบชื่อที่ค้นหา" : "ไม่มีสัญญารอพนักงานเซ็น 🎉<br><small>สัญญาจะขึ้นที่นี่เมื่อผู้แทนบริษัทและพยานลงนามครบ</small>"}</div>`}
      ${D.length ? `<div class="kx-h">เซ็นแล้ววันนี้ <em>${D.length}</em> · แตะเพื่อแสดง QR อีกครั้ง</div><div class="kx-grid">${D.map(c => card(c, true)).join("")}</div>` : ""}
    </div>`;
  const qi = $("#kxQ"); qi.oninput = () => { S.q = qi.value; const p = qi.selectionStart; queue(); const n = $("#kxQ"); n.focus(); n.setSelectionRange(p, p); };
  $("#kxFs").onclick = fullscreen;
  $("#kxDev").onclick = () => askCode("ใส่รหัสออกของเครื่องนี้ เพื่อเปลี่ยนการตั้งค่า", () => deviceSetup(queue));
  S.poll = setInterval(() => { if (!S.cur && !document.querySelector(".kx-sheet, .kx-pad") && document.visibilityState === "visible")
    rpc("ec_kiosk_list").then(l => { S.list = l; if (!S.cur && !document.querySelector(".kx-sheet, .kx-pad")) queue(); }).catch(() => {}); }, 15000);
  kx.querySelectorAll("[data-id]").forEach(b => b.onclick = () => { const c = S.list.find(x => x.id === +b.dataset.id); c.stage === "signed" ? done(c, true) : sheet(c); });
  if (S.q) { const n = $("#kxQ"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
}

// ---------------------------------------------------------------- ส่งต่อให้พนักงาน
function sheet(c) {
  const busy = c.busy && c.busy !== dev()?.name;
  if (busy && !confirm(`${c.busy} กำลังเปิดสัญญาของคนนี้อยู่\n\nถ้าพนักงานไม่ได้เซ็นที่เครื่องนั้นแล้ว (เช่น เครื่องดับ) กด OK เพื่อย้ายมาเซ็นที่เครื่องนี้`)) return;
  const el = document.createElement("div"); el.className = "kx-sheet";
  el.innerHTML = `<div><div class="kx-av">${esc(ini(c.name))}</div><h2>ส่งแท็บเล็ตให้ คุณ${esc(bare(c.name))}</h2>
    <p>${esc(c.position || "")} · เริ่มงาน ${esc(thLong(c.start_date))}</p>
    <ol><li>ให้พนักงานเตรียม <b>เลขบัตรประชาชน 5 ตัวท้าย</b></li><li>อ่านสัญญา แล้วเซ็นชื่อบนจอ</li><li>ตั้งรหัส 5 หลักของตัวเอง (ไว้โหลดสัญญาเก็บ)</li></ol>
    <button class="pc-btn" id="kxGo">เริ่มให้พนักงานเซ็น →</button><button class="ee-back" id="kxNo">ยกเลิก</button></div>`;
  document.body.appendChild(el);
  el.querySelector("#kxNo").onclick = () => el.remove();
  el.onclick = e => { if (e.target === el) el.remove(); };
  el.querySelector("#kxGo").onclick = async () => {
    const b = el.querySelector("#kxGo"); b.disabled = true; b.innerHTML = '<span class="pc-spin"></span> กำลังเตรียม…';
    fullscreen(); keepAwake();
    try {
      const t = await rpc("ec_emp_link", { p_id: c.id });
      const k = await rpc("ec_kiosk_claim", { p_id: c.id, p_device: dev().name, p_force: !!busy });
      if (k.busy) { el.remove(); toast(`${k.busy} เพิ่งเปิดคนนี้ไป — เลือกคนอื่น`, "error"); return load(); }
      if (k.signed) { el.remove(); toast("คนนี้เซ็นแล้ว"); return load(); }
      el.remove(); run(c, t.token);
    }
    catch (e) { b.disabled = false; b.textContent = "เริ่มให้พนักงานเซ็น →"; toast(e.message, "error"); }
  };
}
function run(c, token) {
  S.cur = c; S.lastAct = Date.now();
  kx.innerHTML = `<div class="kx-run"><div class="kx-bar"><span class="pc-a">A</span><b>สัญญาจ้างงาน · คุณ${esc(bare(c.name))}</b>
      <button class="kx-exit" id="kxExit"><i></i><span>กดค้างเพื่อออก (HR)</span></button></div>
    <iframe id="kxFrame" title="ลงนามสัญญาจ้างงาน" src="/econtract/emp.html?t=${encodeURIComponent(token)}&kiosk=1"></iframe></div>`;
  holdToExit($("#kxExit"), () => askCode("HR ใส่รหัสออก 4 หลัก", () => { toast("ออกแล้ว — ลายเซ็นยังไม่ถูกบันทึก"); back(); }));
  S.timer = setInterval(idleTick, 1000);
  S.beat = setInterval(() => rpc("ec_kiosk_claim", { p_id: c.id, p_device: dev().name }).catch(() => {}), 60000);
  lockOn();
}
// ---------------------------------------------------------------- ล็อกหน้าจอระหว่างพนักงานเซ็น: กดย้อนกลับ / ปัดย้อน / รีเฟรช / ปิดแท็บ ไม่หลุด
const trapBack = () => { if (!S.cur) return; history.pushState({ kx: 1 }, ""); toast("กำลังลงนามอยู่ — ออกได้เฉพาะ HR (กดค้างปุ่มมุมขวาบน)"); };
const stopUnload = e => { if (S.cur) { e.preventDefault(); e.returnValue = ""; } };
function lockOn() {
  history.pushState({ kx: 1 }, ""); history.pushState({ kx: 1 }, "");
  window.addEventListener("popstate", trapBack); window.addEventListener("beforeunload", stopUnload);
  document.body.classList.add("kx-locked");
}
function lockOff() {
  window.removeEventListener("popstate", trapBack); window.removeEventListener("beforeunload", stopUnload);
  document.body.classList.remove("kx-locked"); $("#kxFsBack")?.remove();
}
document.addEventListener("contextmenu", e => { if (S.cur) e.preventDefault(); });
// หลุดเต็มจอ (ปัดขอบจอ) → แผ่นใหญ่ให้แตะกลับเต็มจอ (เบราว์เซอร์ต้องให้แตะเองถึงจะเต็มจอได้)
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement || !S.cur || $("#kxFsBack")) return;
  const el = document.createElement("div"); el.className = "kx-idle"; el.id = "kxFsBack";
  el.innerHTML = `<div><p style="margin:0 0 10px;color:var(--ink-2)">หน้าจอออกจากโหมดเต็มจอ</p><button class="pc-btn" style="width:100%;justify-content:center">แตะเพื่อทำต่อ</button></div>`;
  el.onclick = () => { fullscreen(); el.remove(); };
  document.body.appendChild(el);
});

// ---------------------------------------------------------------- แป้นรหัส HR (ตัวเลขใหญ่ แตะด้วยนิ้ว ไม่เปิดคีย์บอร์ด)
function askCode(title, ok) {
  const want = dev()?.code; if (!want) return ok();
  let v = "";
  const el = document.createElement("div"); el.className = "kx-sheet kx-pad";
  const draw = (bad) => { el.innerHTML = `<div><h2 style="font-size:18px">${esc(title)}</h2>
    <div class="kx-dots ${bad ? "bad" : ""}">${[0, 1, 2, 3].map(i => `<i class="${i < v.length ? "on" : ""}"></i>`).join("")}</div>
    <div class="kx-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button data-k="${k}">${k}</button>`).join("")}</div>
    <button class="ee-back" data-x>ยกเลิก</button></div>`;
    el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const k = b.dataset.k; v = k === "⌫" ? v.slice(0, -1) : (v + k).slice(0, 4);
      if (v.length === 4) { if (v === want) { el.remove(); ok(); return; } v = ""; draw(true); return; } draw(); });
    el.querySelector("[data-x]").onclick = () => el.remove(); };
  draw(); document.body.appendChild(el);
}

// ---------------------------------------------------------------- ตั้งค่าเครื่อง (ครั้งแรก): เลือกเครื่องที่ 1–5 + รหัสออก
function deviceSetup(after) {
  const cur = dev() || {};
  let name = cur.name || "", c1 = "";
  const el = document.createElement("div"); el.className = "kx-sheet kx-pad";
  const step1 = () => { el.innerHTML = `<div><h2>ตั้งค่าแท็บเล็ตเครื่องนี้</h2><p>ทำครั้งเดียว · ใช้ชื่อนี้บอกเครื่องอื่นว่าเครื่องนี้กำลังให้ใครเซ็นอยู่</p>
      <div class="kx-devs">${[1, 2, 3, 4, 5].map(n => `<button data-n="แท็บเล็ต ${n}" class="${name === `แท็บเล็ต ${n}` ? "on" : ""}">📱<b>${n}</b></button>`).join("")}</div>
      <input class="kx-in" id="kxName" placeholder="หรือพิมพ์ชื่อเอง เช่น แท็บเล็ตพิจิตร" value="${esc(name)}" maxlength="40">
      <button class="pc-btn" id="kxNext" style="margin-top:14px">ถัดไป: ตั้งรหัสออก →</button>${cur.name ? `<button class="ee-back" data-x>ยกเลิก</button>` : ""}</div>`;
    el.querySelectorAll("[data-n]").forEach(b => b.onclick = () => { name = b.dataset.n; el.querySelector("#kxName").value = name; el.querySelectorAll("[data-n]").forEach(x => x.classList.toggle("on", x === b)); });
    el.querySelector("#kxName").oninput = e => { name = e.target.value.trim(); };
    el.querySelector("#kxNext").onclick = () => name ? pad("ตั้งรหัสออก 4 หลัก (ของ HR — ไม่บอกพนักงาน)", v => { c1 = v; pad("ใส่รหัสออกอีกครั้ง", v2 => v2 === c1 ? save() : (toast("รหัสไม่ตรงกัน ลองใหม่", "error"), step1())); }) : toast("เลือกเครื่อง หรือพิมพ์ชื่อ", "error");
    el.querySelector("[data-x]")?.addEventListener("click", () => el.remove()); };
  const pad = (title, ok) => { let v = "";
    const draw = () => { el.innerHTML = `<div><h2 style="font-size:18px">${esc(title)}</h2><div class="kx-dots">${[0, 1, 2, 3].map(i => `<i class="${i < v.length ? "on" : ""}"></i>`).join("")}</div>
      <div class="kx-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button data-k="${k}">${k}</button>`).join("")}</div><button class="ee-back" data-b>‹ ย้อนกลับ</button></div>`;
      el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const k = b.dataset.k; v = k === "⌫" ? v.slice(0, -1) : (v + k).slice(0, 4); if (v.length === 4) return ok(v); draw(); });
      el.querySelector("[data-b]").onclick = step1; };
    draw(); };
  const save = () => { localStorage.setItem(DEV_KEY, JSON.stringify({ name: name.slice(0, 40), code: c1 })); el.remove(); toast(`ตั้งค่าแล้ว · ${name}`, "success"); after?.(); };
  document.body.appendChild(el); step1();
}
function holdToExit(btn, fn) {
  let t = null;
  const start = e => { e.preventDefault(); btn.classList.add("hold"); t = setTimeout(fn, 1500); };
  const stop = () => { btn.classList.remove("hold"); clearTimeout(t); };
  btn.onpointerdown = start; btn.onpointerup = btn.onpointerleave = btn.onpointercancel = stop;
}
// ว่างนาน → ถามก่อนล้าง (กันพนักงานเดินไปแล้วข้อมูลค้างบนจอ)
function idleTick() {
  if (!S.cur || $("#kxIdle")) return;
  if ((Date.now() - S.lastAct) / 1000 < IDLE_S) return;
  let n = IDLE_ASK;
  const el = document.createElement("div"); el.className = "kx-idle"; el.id = "kxIdle";
  el.innerHTML = `<div><p style="margin:0 0 6px;color:var(--ink-2)">ยังทำอยู่ไหม?</p><b id="kxN">${n}</b><p style="color:var(--ink-3);font-size:13px">จะล้างหน้าจอเพื่อความปลอดภัยของข้อมูล</p>
    <button class="pc-btn" id="kxStay" style="width:100%;justify-content:center;margin-top:8px">ยังทำอยู่ ✋</button></div>`;
  document.body.appendChild(el);
  const iv = setInterval(() => { n--; const x = $("#kxN"); if (x) x.textContent = n; if (n <= 0) { clearInterval(iv); el.remove(); toast("ไม่มีการใช้งาน — ล้างหน้าจอแล้ว"); back(); } }, 1000);
  el.querySelector("#kxStay").onclick = () => { clearInterval(iv); el.remove(); S.lastAct = Date.now(); };
  S.idleIv = iv;
}
window.addEventListener("message", e => {
  if (e.origin !== location.origin || e.data?.src !== "ec-emp" || !S.cur) return;
  if (e.data.type === "act") S.lastAct = Date.now();
  if (e.data.type === "done") { const c = { ...S.cur, stage: "signed", signed_at: e.data.signed_at || new Date().toISOString() }; done(c, false); }
});

// ---------------------------------------------------------------- เสร็จ → QR เก็บสัญญาในมือถือ
let qrLib = null;
const loadQr = () => qrLib || (qrLib = new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"; s.onload = () => ok(window.qrcode); s.onerror = no; document.head.appendChild(s); }));
async function done(c, again) {
  stopTimers(); S.cur = null; lockOff();
  const i = S.list.findIndex(x => x.id === c.id); if (i >= 0) S.list[i] = { ...S.list[i], ...c };
  kx.innerHTML = `<div class="kx-done"><div class="kx-done-in"><div>
      <div class="ee-tick">${'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'}</div>
      <h2>${again ? "สัญญาของ" : "ลงนามเรียบร้อย"}<br>คุณ${esc(bare(c.name))}</h2>
      <p>${again ? "สแกน QR เพื่อเก็บสัญญาไว้ในมือถือ" : "ขอบคุณครับ/ค่ะ · สัญญาลงนามครบทุกฝ่ายแล้ว"}</p>
      <div class="kx-steps"><div><em>1</em>เปิดกล้องมือถือ สแกน QR ด้านขวา</div><div><em>2</em>ใส่รหัส 5 หลักที่เพิ่งตั้ง</div><div><em>3</em>กดดาวน์โหลด PDF เก็บไว้</div></div>
      <button class="pc-btn" id="kxBack">เสร็จสิ้น · คืนแท็บเล็ตให้ HR</button><div class="kx-count" id="kxCnt"></div></div>
    <div class="kx-qr" id="kxQr"><div class="ee-load" style="padding:90px 40px"><span class="pc-spin"></span></div></div></div></div>`;
  $("#kxBack").onclick = back;
  let n = DONE_S; const cnt = () => { const x = $("#kxCnt"); if (x) x.textContent = `กลับหน้าคิวอัตโนมัติใน ${n} วินาที`; };
  cnt(); S.timer = setInterval(() => { n--; cnt(); if (n <= 0) back(); }, 1000);
  try {
    const [d, qrcode] = await Promise.all([rpc("ec_emp_dl_link", { p_id: c.id }), loadQr()]);
    const url = `${location.origin}/econtract/emp.html?t=${d.token}`, qr = qrcode(0, "M"); qr.addData(url); qr.make();
    $("#kxQr").innerHTML = `${qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}<span>ไม่สะดวกสแกนตอนนี้? HR ส่งลิงก์ทาง LINE ให้ภายหลังได้จากหน้าสัญญาจ้าง</span>`;
  } catch (e) { const x = $("#kxQr"); if (x) x.innerHTML = `<span style="padding:30px 10px">สร้าง QR ไม่ได้ (${esc(e.message)})<br>HR ส่งลิงก์ดาวน์โหลดทาง LINE แทนได้</span>`; }
  if (!again && c.emp_code) import("../js/annual-folder.js").then(m => m.fileInBackground(`ec:${c.id}`, (msg, t) => t === "error" && console.warn(msg))).catch(() => {});
}
function back() {
  if (S.cur) rpc("ec_kiosk_release", { p_id: S.cur.id, p_device: dev()?.name }).catch(() => {});
  stopTimers(); S.cur = null; S.q = ""; lockOff();
  load().catch(e => toast(e.message, "error"));
}
function stopTimers() { clearInterval(S.timer); clearInterval(S.idleIv); clearInterval(S.poll); clearInterval(S.beat); $("#kxIdle")?.remove(); }

// ---------------------------------------------------------------- เต็มจอ + กันจอดับ
function fullscreen() { const d = document.documentElement; if (!document.fullscreenElement) (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d)?.catch?.(() => {}); }
async function keepAwake() { try { if ("wakeLock" in navigator && !S.wake) { S.wake = await navigator.wakeLock.request("screen"); S.wake.addEventListener("release", () => { S.wake = null; }); } } catch { /* ไม่รองรับ */ } }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.cur) keepAwake(); });

// ---------------------------------------------------------------- เริ่ม
// พังเงียบ = จอเปล่า (2026-12-25 เกิดจริง) → บอกสาเหตุบนจอแทน
const showErr = m => { if (!document.querySelector(".kx-sheet") && !kx.querySelector(".kx-card, .kx-run, .kx-done"))
  kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>เปิดโหมดแท็บเล็ตไม่สำเร็จ</h2><p class="ee-sub">${esc(m)}</p><button class="pc-btn" onclick="location.reload()">ลองใหม่</button></section></div>`; };
window.addEventListener("error", e => showErr(e.message || "ข้อผิดพลาดไม่ทราบสาเหตุ"));
window.addEventListener("unhandledrejection", e => showErr(e.reason?.message || String(e.reason || "")));
(async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>กรุณาเข้าสู่ระบบ HR บนแท็บเล็ตนี้ก่อน</h2><p class="ee-sub">โหมดแท็บเล็ตใช้บัญชี HR ที่มีสิทธิ์ทำสัญญาจ้าง</p><a class="pc-btn" href="/">ไปหน้าเข้าสู่ระบบ</a></section></div>`; return; }
  const { data: perms } = await supabase.rpc("my_permissions");
  const P = new Set((perms || []).map(p => typeof p === "string" ? p : p.perm_key || p.key));
  if (!P.has("data.empcontract.write")) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>บัญชีนี้ไม่มีสิทธิ์ทำสัญญาจ้าง</h2><p class="ee-sub">ให้ Admin เพิ่มสิทธิ์ที่ User Management</p></section></div>`; return; }
  if (!dev()?.name) await new Promise(res => { kx.innerHTML = ""; deviceSetup(res); });
  try { await load(); } catch (e) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>โหลดไม่สำเร็จ</h2><p class="ee-sub">${esc(e.message)}</p></section></div>`; return; }
  const id = +new URLSearchParams(location.search).get("id");
  if (id) { history.replaceState(null, "", location.pathname); const c = S.list.find(x => x.id === id); if (c) c.stage === "signed" ? done(c, true) : sheet(c); }
})();

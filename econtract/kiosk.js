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

const S = { list: [], q: "", cur: null, lastAct: 0, idle: 0, timer: null, wake: null };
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
    const st = done ? `<span class="kx-tag ok">✓ เซ็นแล้ว ${new Date(c.signed_at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}</span>`
      : c.stage === "opened" ? `<span class="kx-tag read">เคยเปิดอ่านแล้ว</span>` : c.stage === "link" ? `<span class="kx-tag">ส่งลิงก์ไปแล้ว</span>` : "";
    return `<button class="kx-card ${done ? "done" : ""}" data-id="${c.id}"><span class="kx-av">${done ? "✓" : esc(ini(c.name))}</span>
      <span class="t"><b>${esc(c.name)}</b><span>${esc(c.position || "")} · เริ่ม ${esc(thLong(c.start_date))}${c.location ? ` · ${esc(LOC[c.location]?.label || "")}` : ""}</span>
      <span class="kx-tags">${when}${st}</span></span><span class="kx-go">${done ? "QR" : "›"}</span></button>`; };
  const W = wait.filter(match), D = doneToday.filter(match);
  kx.innerHTML = `<header class="kx-top"><span class="pc-a">A</span><h1>โหมดแท็บเล็ต · ลงนามสัญญาจ้าง<small>แตะชื่อพนักงาน แล้วส่งแท็บเล็ตให้เซ็น</small></h1>
      <button id="kxFs">⛶ เต็มจอ</button><a href="/econtract/#/employee">กลับ Akara Contract</a></header>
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
  kx.querySelectorAll("[data-id]").forEach(b => b.onclick = () => { const c = S.list.find(x => x.id === +b.dataset.id); c.stage === "signed" ? done(c, true) : sheet(c); });
}

// ---------------------------------------------------------------- ส่งต่อให้พนักงาน
function sheet(c) {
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
    try { const t = await rpc("ec_emp_link", { p_id: c.id }); el.remove(); run(c, t.token); }
    catch (e) { b.disabled = false; b.textContent = "เริ่มให้พนักงานเซ็น →"; toast(e.message, "error"); }
  };
}
function run(c, token) {
  S.cur = c; S.lastAct = Date.now();
  kx.innerHTML = `<div class="kx-run"><div class="kx-bar"><span class="pc-a">A</span><b>สัญญาจ้างงาน · คุณ${esc(bare(c.name))}</b>
      <button class="kx-exit" id="kxExit"><i></i><span>กดค้างเพื่อออก (HR)</span></button></div>
    <iframe id="kxFrame" title="ลงนามสัญญาจ้างงาน" src="/econtract/emp.html?t=${encodeURIComponent(token)}&kiosk=1"></iframe></div>`;
  holdToExit($("#kxExit"), () => { toast("ออกแล้ว — ลายเซ็นยังไม่ถูกบันทึก"); back(); });
  S.timer = setInterval(idleTick, 1000);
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
  stopTimers(); S.cur = null;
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
  stopTimers(); S.cur = null; S.q = "";
  load().catch(e => toast(e.message, "error"));
}
function stopTimers() { clearInterval(S.timer); clearInterval(S.idleIv); $("#kxIdle")?.remove(); }

// ---------------------------------------------------------------- เต็มจอ + กันจอดับ
function fullscreen() { const d = document.documentElement; if (!document.fullscreenElement) (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d)?.catch?.(() => {}); }
async function keepAwake() { try { if ("wakeLock" in navigator && !S.wake) { S.wake = await navigator.wakeLock.request("screen"); S.wake.addEventListener("release", () => { S.wake = null; }); } } catch { /* ไม่รองรับ */ } }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.cur) keepAwake(); });

// ---------------------------------------------------------------- เริ่ม
(async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>กรุณาเข้าสู่ระบบ HR บนแท็บเล็ตนี้ก่อน</h2><p class="ee-sub">โหมดแท็บเล็ตใช้บัญชี HR ที่มีสิทธิ์ทำสัญญาจ้าง</p><a class="pc-btn" href="/">ไปหน้าเข้าสู่ระบบ</a></section></div>`; return; }
  const { data: perms } = await supabase.rpc("my_permissions");
  const P = new Set((perms || []).map(p => typeof p === "string" ? p : p.perm_key || p.key));
  if (!P.has("data.empcontract.write")) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>บัญชีนี้ไม่มีสิทธิ์ทำสัญญาจ้าง</h2><p class="ee-sub">ให้ Admin เพิ่มสิทธิ์ที่ User Management</p></section></div>`; return; }
  try { await load(); } catch (e) { kx.innerHTML = `<div class="ee-main"><section class="ee-card ee-center"><h2>โหลดไม่สำเร็จ</h2><p class="ee-sub">${esc(e.message)}</p></section></div>`; return; }
  const id = +new URLSearchParams(location.search).get("id");
  if (id) { history.replaceState(null, "", location.pathname); const c = S.list.find(x => x.id === id); if (c) c.stage === "signed" ? done(c, true) : sheet(c); }
})();

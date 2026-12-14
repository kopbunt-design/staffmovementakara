// ===== Akara HR Self-Service — หน้าพนักงาน (/connect) · user 2026-12-02 =====
// เข้าด้วยรหัสพนักงาน + เลขบัตร 5 ตัวท้าย → token (sessionStorage) → เลือกเรื่อง → กรอก → ลงชื่อบนจอ → ส่ง → พิมพ์/บันทึก PDF
// ข้อมูล/ตรวจซ้ำ azure-app/annual.py (af_my_*) · กติกา js/annual-calc.js · แบบพิมพ์ ./doc.js · ห้าม import js/app.js
import { supabase } from "../js/supabase-config.js";
import * as A from "../js/annual-calc.js";
import { fm028, ly01, printDocs } from "./doc.js";
import { PVD_POLICIES, PVD_MATCH, printSubmission, serviceYears, matchTier } from "../js/fund-print.js";

const $app = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const digits = v => String(v ?? "").replace(/\D/g, "");
const fmtId = v => { const d = digits(v).slice(0, 13); return d.length === 13 ? `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}` : d; };
const idCls = v => { const d = digits(v); return !d ? "" : d.length < 13 ? "" : A.validThaiId(d) ? "ok" : "bad"; };
const kb = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const store = { get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* ไม่มีที่เก็บ = เข้าใหม่ตอนรีเฟรช */ } } };
const I = {
  back: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  clip: '<svg viewBox="0 0 24 24"><path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 7"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M8 7h8M8 11h6"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19.5 7"/></svg>',
};
const S = { token: store.get("pc_tok"), me: null, view: "login", busy: false, err: "", d: {}, done: null, code: "" };
const OPEN_ST = ["submitted", "accepted", "received", "pending_approval", "approved", "sent"];
const latest = f => (S.me?.subs || []).find(s => s.form === f && s.status !== "cancelled");
const stChip = s => { const c = s.status === "rejected" ? "bad" : ["accepted", "received", "approved", "sent"].includes(s.status) ? "ok" : "info";
  return `<span class="pc-chip ${c}">${s.status === "submitted" ? "✓ " : ""}${esc(A.STATUS_TH[s.status] || s.status)}</span>`; };

// ---------------------------------------------------------------- server
async function call(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message?.includes("429") || error.code === "429" ? "มีคนใช้งานพร้อมกันมาก กรุณารอสักครู่แล้วลองใหม่" : error.message);
  if (data?.expired) { logout("หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบอีกครั้ง (ข้อมูลที่ยังไม่ได้ส่งต้องกรอกใหม่)"); throw new Error("expired"); }
  return data;
}
function logout(msg = "") {
  S.pw = "";
  if (S.token) supabase.rpc("af_my_logout", { p_token: S.token });
  S.token = null; S.me = null; S.d = {}; store.set("pc_tok", null); S.err = msg; go("login");
}
function go(v) { S.view = v; if (v !== "login") S.err = ""; render(); window.scrollTo({ top: 0, behavior: "smooth" }); }

// ---------------------------------------------------------------- render
function render() {
  const w = document.getElementById("pcWho");
  document.body.classList.toggle("is-auth", S.view === "login");
  w.innerHTML = S.me ? `<span>${esc(S.me.name)} · ${esc(S.me.emp_code)}</span><button data-act="logout">ออกจากระบบ</button>` : "";
  const v = { login, home, done: doneView, benef_co: benefForm, ly01: lyForm, pvd_apply: pvdForm, pvd_rate: pvdForm, pvd_benef: pvdForm }[S.view] || home;
  $app.innerHTML = v();
  if (S.view in FORM_VIEWS) initPad();
}
const FORM_VIEWS = { benef_co: 1, ly01: 1, pvd_apply: 1, pvd_rate: 1, pvd_benef: 1 };
const errBox = () => S.err ? `<div class="pc-err">${esc(S.err)}</div>` : "";
const dueInfo = () => {
  const dl = S.me?.settings?.deadline; if (!dl) return "";
  const left = Math.round((Date.parse(dl) - Date.parse(S.me.today)) / 864e5);
  return left < 0 ? `<div class="pc-due late">ปิดรับแล้ว · กำหนดส่ง ${esc(A.thDate(dl))}</div>`
    : `<div class="pc-due">📅 ส่งภายใน <b>${esc(A.thDate(dl))}</b> · ${left === 0 ? "วันนี้วันสุดท้าย" : `เหลืออีก ${left} วัน`}</div>`;
};

// หน้าเข้าระบบ (ออกแบบใหม่ 2026-12-02 — user ไม่ชอบแบบแรก): ซ้าย = แผง navy บอกว่าทำอะไรได้ · ขวา = การ์ดเข้าระบบ
// รหัสผ่าน = ช่อง 5 ช่อง (พิมพ์แล้วเลื่อนเอง · วางทั้ง 5 ตัวได้ · ชาวต่างชาติสลับเป็นตัวอักษรได้)
const LOGIN_ITEMS = [["ผู้รับผลประโยชน์สวัสดิการบริษัท", "กรณีเสียชีวิต"], ["ค่าลดหย่อนภาษี ล.ย.01", "แนบหลักฐานในเว็บได้เลย"],
  ["กองทุนสำรองเลี้ยงชีพ", "สมัคร · อัตราเงินสะสม · ผู้รับผลประโยชน์"]];
function login() {
  const inf = S.info || {}, cyc = inf.cycle || A.defaultTaxYear(new Date(Date.now() + 7 * 3600e3).toISOString());
  const left = inf.deadline && inf.today ? Math.round((Date.parse(inf.deadline) - Date.parse(inf.today)) / 864e5) : null;
  const pw = (S.pw || "").padEnd(5).split("");
  return `<div class="pc-auth">
    <section class="pc-auth-l"><div class="pc-auth-in">
      <div class="pc-auth-brand"><span class="pc-a">A</span><span>AKARA <b>HR Self-Service</b></span></div>
      <div class="pc-auth-tag">อัปเดตข้อมูลประจำปี</div>
      <h1>ข้อมูลของคุณ<br><span>ปี ${esc(cyc)}</span></h1>
      <p class="pc-auth-sub">ตรวจและอัปเดตด้วยตัวเองได้ทุกที่ ใช้เวลาไม่กี่นาที</p>
      <ul class="pc-auth-list">${LOGIN_ITEMS.map(([t, s], i) => `<li><b>${i + 1}</b><div>${esc(t)}<small>${esc(s)}</small></div></li>`).join("")}</ul>
      ${inf.deadline ? `<div class="pc-auth-due ${left < 0 ? "late" : ""}"><span>${left < 0 ? "ปิดรับแล้ว" : "ส่งภายใน"}</span><b>${esc(A.thDate(inf.deadline))}</b>${left >= 0 ? `<em>${left === 0 ? "วันสุดท้าย" : `อีก ${left} วัน`}</em>` : ""}</div>` : ""}
    </div></section>
    <section class="pc-auth-r"><form class="pc-auth-card" data-act="login" autocomplete="on">
      <img src="/assets/logo.png" alt="Akara Resources" class="pc-auth-logo">
      <h2>เข้าสู่ระบบ</h2><p class="pc-auth-hint">สำหรับพนักงานบริษัท อัครา รีซอร์สเซส</p>
      ${errBox()}
      <label class="pc-f"><span>รหัสพนักงาน</span><input class="pc-i" name="code" value="${esc(S.code)}" placeholder="AKR…" autocomplete="username" autocapitalize="characters" spellcheck="false" required></label>
      <div class="pc-f"><span>รหัสผ่าน <em>· เลขบัตรประชาชน 5 ตัวท้าย</em></span>
        <div class="pc-pin ${S.pwShow ? "show" : ""}">${pw.map((c, i) => `<input data-pin="${i}" maxlength="1" value="${esc(c.trim())}" inputmode="${S.pwAlpha ? "text" : "numeric"}" autocomplete="${i ? "off" : "one-time-code"}" aria-label="ตัวที่ ${i + 1}">`).join("")}
          <button type="button" class="pc-eye" data-act="pweye" aria-label="แสดง/ซ่อน">${S.pwShow ? "ซ่อน" : "แสดง"}</button></div>
        <button type="button" class="pc-alpha" data-act="pwalpha">${S.pwAlpha ? "ใช้แป้นตัวเลข" : "ชาวต่างชาติ: เลขมีตัวอักษร?"}</button></div>
      <button class="pc-btn block" ${S.busy ? "disabled" : ""}>${S.busy ? '<span class="pc-spin"></span> กำลังตรวจสอบ…' : "เข้าสู่ระบบ →"}</button>
      <div class="pc-auth-foot"><span>🔒</span><span>ใส่ผิดเกิน 8 ครั้ง ระบบล็อก 30 นาที · เข้าไม่ได้ ติดต่อฝ่ายทรัพยากรบุคคล</span></div>
    </form></section></div>`;
}
const pinVal = () => [...document.querySelectorAll("[data-pin]")].map(x => x.value).join("").toUpperCase();

function pvdChip(f) {
  const p = S.me.pvd, rate = p?.emp_rate != null ? Math.round(p.emp_rate * 100) : null;
  if (f === "pvd_apply") return p?.status === "active" ? `<span class="pc-chip ok">เป็นสมาชิกแล้ว</span>` : "";
  if (p?.status === "active") return `<span class="pc-chip">${f === "pvd_rate" && rate ? `อัตราปัจจุบัน ${rate}%` : "สมาชิกกองทุน"}</span>`;
  return `<span class="pc-chip">สำหรับสมาชิกกองทุน</span>`;
}
function home() {
  const me = S.me, first = me.first || me.name;
  const cards = A.FORMS.map((f, i) => {
    const s = latest(f.key), open = me.open[f.key];
    const miss = f.key === "ly01" && s && s.status !== "cancelled" ? A.lyMissing(s.payload, s.payload?.files, off()) : [];
    const chips = [s ? stChip(s) : "", f.pvd ? pvdChip(f.key) : "", miss.length ? `<span class="pc-chip bad">ยังขาดหลักฐาน: ${esc(miss.length > 2 ? `${miss.length} รายการ` : miss.map(k => A.LY[k].label).join(" · "))}</span>` : "", !open ? `<span class="pc-chip bad">ปิดรับแล้ว</span>` : ""].join("");
    return `<button class="pc-card ${s && s.status !== "rejected" ? "done" : ""} ${open ? "" : "off"}" data-act="open" data-f="${f.key}" style="animation-delay:${.05 * i + .1}s">
      <span class="pc-num">${s && s.status !== "rejected" ? I.tick.replace("<svg", '<svg style="width:22px;height:22px;fill:none;stroke:#fff;stroke-width:3"') : i + 1}</span>
      <span><span class="pc-card-t">${esc(f.title)}</span><span class="pc-card-s" style="display:block">${esc(f.en)}</span>${chips ? `<span class="pc-chips">${chips}</span>` : ""}</span>
      <span class="pc-btn">${s ? (OPEN_ST.includes(s.status) ? "ดู / แก้ไข" : "แก้ไขแล้วส่งใหม่") : "อัปเดต"} <span class="ar">→</span></span></button>`;
  }).join("");
  return `<section class="pc-hero"><div class="pc-hi"><i>${esc((first || "?").slice(0, 1))}</i>สวัสดี คุณ${esc(first)}</div>
      <h1>การอัปเดตข้อมูลประจำปี ${esc(me.settings.cycle)}</h1><p>กรุณาเลือกเรื่องที่ต้องการอัปเดต</p>${dueInfo()}</section>
    <div class="pc-list">${cards}</div>
    <div class="pc-note"><span class="bang">!</span><div><div class="lbl">หมายเหตุ</div>
      <div class="txt">${noteHTML(me.settings.aia_note)}</div>${me.settings.contact && !/ติดต่อ/.test(me.settings.aia_note) ? `<div class="ct">${esc(me.settings.contact)}</div>` : ""}</div></div>`;
}
// "ผู้รับผลประโยชน์ประกันชีวิตกลุ่ม AIA กรุณาติดต่อฝ่ายทรัพยากรบุคคล" → ขึ้นบรรทัดใหม่ก่อน "กรุณา" และขีดเส้นใต้ส่วนติดต่อ (ตามแบบที่ user ร่าง)
const noteHTML = t => { const s = esc(t || ""); const m = s.match(/^(.*?)\s*(กรุณา)(.*)$/);
  return m ? `${m[1]}<br>${m[2]}<u>${m[3]}</u>` : s; };

// ---------------------------------------------------------------- เปิดแบบฟอร์ม (ตรวจสถานะ PVD → เด้งเตือน)
function modal({ level = "info", title, msg, ok, okText = "ดำเนินการต่อ", closeText = "ปิด" }) {
  const m = document.createElement("div"); m.className = "pc-mbg";
  m.innerHTML = `<div class="pc-modal" role="dialog" aria-modal="true"><div class="ic ${level}">${level === "block" ? "!" : level === "warn" ? "!" : "i"}</div>
    <h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="bt"><button class="pc-btn ghost" data-x>${esc(ok ? "ยกเลิก" : closeText)}</button>${ok ? `<button class="pc-btn" data-ok>${esc(okText)}</button>` : ""}</div></div>`;
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m || e.target.closest("[data-x]")) m.remove(); if (e.target.closest("[data-ok]")) { m.remove(); ok(); } };
  m.querySelector(ok ? "[data-ok]" : "[data-x]").focus();
}
function openForm(f) {
  const me = S.me, s = latest(f);
  if (!me.open[f] && !s) return modal({ level: "block", title: "ปิดรับแล้ว", msg: `หมดเขตส่งแล้ว — ถ้าต้องการแก้ไขข้อมูล ติดต่อ${me.settings.contact}` });
  const def = A.FORMS.find(x => x.key === f);
  if (def.pvd) {
    const g = A.pvdGate(f, me.pvd, me.join_date, me.today);
    if (g.level === "block" && !s) return modal({ level: "block", title: g.title, msg: g.msg });
    if (g.level === "warn" && !s) return modal({ level: "warn", title: g.title, msg: g.msg, ok: () => start(f), okText: f === "pvd_apply" ? "สมัคร" : "ดำเนินการต่อ" });
  }
  start(f);
}
function start(f) {
  // กลับมาเปิดฟอร์มเดิมที่ยังไม่ได้ส่ง → ใช้ที่กรอก/แก้ไว้ ไม่โหลดค่าเดิมทับ (user 2026-12-04: ลบ "เขาดิน" ออกแล้วกลับไปหน้าแรก เปิดใหม่ค่าเด้งกลับ)
  if (S.d[f]) return go(f);
  const s = latest(f), p = s?.payload || {};
  const bens = (p.beneficiaries || []).map(b => ({ name: b.name || "", ...relIn(b.relation), percent: b.percent != null ? String(b.percent) : "" }));
  const nb = () => [{ name: "", relation: "", other: "", percent: "" }];
  if (f === "benef_co") S.d[f] = { title: p.title || S.me.profile?.title || "", beneficiaries: bens.length ? bens : nb(), consent: false, signature: null };
  if (f === "pvd_apply") S.d[f] = { rate: p.rate ? String(p.rate) : "", policy: p.policy || "", beneficiaries: bens.length ? bens : nb(), consent: false, signature: null };
  if (f === "pvd_rate") S.d[f] = { rate: p.rate ? String(p.rate) : "", consent: false, signature: null };
  if (f === "pvd_benef") S.d[f] = { beneficiaries: bens.length ? bens : nb(), consent: false, signature: null };
  if (f === "ly01") {
    const files = {};
    for (const x of [...(s?.files || []), ...(S.me.pending_files || [])]) {
      const keep = !s || !p.files || Object.values(p.files).flat().includes(x.id) || !x.sub_id;
      if (keep) (files[x.item] ||= []).push(x);
    }
    // กรอกให้ล่วงหน้า (user 2026-12-02): ฉบับที่ส่งเองล่าสุด → ข้อมูลที่บริษัทมี (ทะเบียนภาษี / สัญญาจ้าง) — แก้ได้ทุกช่อง
    const pf = S.me.profile || {}, has = o => o && Object.values(o).some(Boolean);
    const addr = has(p.addr) ? p.addr : has(pf.addr) ? pf.addr : pf.addr_text ? A.splitAddr(pf.addr_text, pf.zip) : {};
    const items = { ...(p.items || {}) };
    if (Array.isArray(items.parents)) items.parents = items.parents.map(x => typeof x === "string" ? { rel: x, name: "", id: "" } : { ...x, id: fmtId(x.id) });
    const lines = {};
    for (const it of A.LY_ITEMS) if (it.kind === "lines" && +items[it.key])
      lines[it.key] = (p.lines?.[it.key] || [{ name: "", ref: "", amount: items[it.key] }]).map(x => ({ name: x.name || "", ref: x.ref || "", amount: String(x.amount ?? "") }));
    const children = (p.children || []).map(c => ({ name: c.name || "", dob: c.dob || "", id: fmtId(c.id), study: !!c.study }));
    const on = Object.fromEntries(Object.keys(items).map(k => [k, true]));
    if (children.length) on.children = true;
    for (const k of Object.keys(files)) on[k] = true;
    S.d.ly01 = { tax_id: fmtId(p.tax_id || pf.tax_id || ""), phone: p.phone || pf.phone || "", addr: { ...addr },
      pre: !has(p.addr) && (has(pf.addr) || !!pf.addr_text), cur_mode: p.cur_mode || pf.cur_mode || "", cur_addr: { ...(p.cur_addr || pf.cur_addr || {}) },
      marital: p.marital || "", marriage: p.marriage || "", spouse_income: p.spouse_income || "", spouse_name: p.spouse_name || "",
      children, items, lines, on, files, consent: false, signature: null };
  }
  go(f);
}
const relIn = r => A.RELATIONS.includes(r) ? { relation: r, other: "" } : { relation: r ? "อื่น ๆ" : "", other: r || "" };

// ---------------------------------------------------------------- ส่วนประกอบของฟอร์ม
function formHead(f, sub = "") {
  const def = A.FORMS.find(x => x.key === f), n = A.FORMS.indexOf(def) + 1, s = latest(f);
  let banner = "";
  if (s?.status === "rejected") banner = `<div class="pc-banner bad"><div><b>HR ส่งกลับให้แก้ไข</b>${esc(s.hr_note || "")}<div style="font-size:13px">ข้อมูลเดิมกรอกไว้ให้แล้ว แก้ตามที่แจ้งแล้วส่งใหม่</div></div></div>`;
  else if (s) banner = `<div class="pc-banner ok"><div><b>ส่งแล้วเมื่อ ${esc(A.thDate(s.submitted_at))} · ${esc(A.STATUS_TH[s.status] || s.status)}</b>
      ${["pending_approval", "approved", "sent"].includes(s.status) ? "คำขอนี้อยู่กับคณะกรรมการกองทุนแล้ว ถ้าต้องการแก้ติดต่อ HR" : "ถ้าส่งใหม่ ฉบับใหม่จะแทนฉบับเดิม"}</div>
      <button class="pc-btn sm ghost" data-act="print" data-id="${s.id}">${I.print} พิมพ์ฉบับที่ส่ง</button></div>`;
  return `<button class="pc-back" data-act="home">${I.back} กลับหน้าหลัก</button>
    <div class="pc-fh"><span class="pc-num">${n}</span><div><h2>${esc(def.title)}</h2><div class="pc-card-s">${esc(def.en)} · แบบ ${esc(def.doc)}${sub ? ` · ${sub}` : ""}</div></div></div>${banner}`;
}
const locked = f => ["pending_approval", "approved", "sent"].includes(latest(f)?.status) || !S.me.open[f];

function benEditor(f, d) {
  const tot = Math.round(d.beneficiaries.reduce((s, b) => s + (+b.percent || 0), 0) * 100) / 100;
  return `${d.beneficiaries.map((b, i) => `<div class="pc-ben"><div class="hd">ผู้รับผลประโยชน์คนที่ ${i + 1}${d.beneficiaries.length > 1 ? `<button class="x" type="button" data-act="bdel" data-i="${i}">✕ ลบ</button>` : ""}</div>
      <div class="row"><label class="pc-f nm"><span>ชื่อ-นามสกุล</span><input class="pc-i" data-b="${i}" data-k="name" value="${esc(b.name)}" placeholder="ชื่อ นามสกุล"></label>
        <label class="pc-f"><span>ความสัมพันธ์</span><select class="pc-i" data-b="${i}" data-k="relation"><option value="">เลือก</option>
          ${[...A.RELATIONS, "อื่น ๆ"].map(r => `<option ${b.relation === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
        <label class="pc-f pc-pct"><span>ส่วนแบ่ง</span><input class="pc-i" data-b="${i}" data-k="percent" inputmode="decimal" value="${esc(b.percent)}" placeholder="0"></label></div>
      ${b.relation === "อื่น ๆ" ? `<label class="pc-f" style="margin:8px 0 0"><span>ระบุความสัมพันธ์</span><input class="pc-i" data-b="${i}" data-k="other" value="${esc(b.other)}" placeholder="เช่น หลาน ป้า"></label>` : ""}
    </div>`).join("")}
    <div class="pc-tools"><div style="display:flex;gap:8px;flex-wrap:wrap">${d.beneficiaries.length < 3 ? `<button class="pc-btn sm ghost" type="button" data-act="badd">+ เพิ่มผู้รับผลประโยชน์</button>` : ""}
      ${d.beneficiaries.length > 1 ? `<button class="pc-btn sm ghost" type="button" data-act="beq">แบ่งเท่ากัน</button>` : ""}</div>
      <span class="pc-sum ${tot === 100 ? "ok" : "bad"}" id="pcSum">${sumText(tot)}</span></div>`;
}
const sumText = t => t === 100 ? "รวม 100% ✓" : t > 100 ? `รวม ${t}% · เกิน ${Math.round((t - 100) * 100) / 100}%` : `รวม ${t}% · ขาดอีก ${Math.round((100 - t) * 100) / 100}%`;
const benOut = d => d.beneficiaries.map(b => ({ name: b.name.trim(), relation: b.relation === "อื่น ๆ" ? b.other.trim() : b.relation, percent: +b.percent || 0 }))
  .filter(b => b.name || b.relation || b.percent);

function signBlock(f, consentText) {
  const d = S.d[f];
  return `<div class="pc-sec"><h3><span class="n">✍</span>ลงลายมือชื่อ</h3>
    <p>เซ็นชื่อในกรอบด้วยนิ้วหรือเมาส์ — ลายเซ็นจะอยู่บนแบบฟอร์มที่ HR พิมพ์</p>
    <div class="pc-pad-w"><canvas class="pc-pad" id="pcPad"></canvas>${d.signature ? "" : '<div class="ph" id="pcPh">เซ็นชื่อที่นี่</div>'}
      <button class="pc-btn sm ghost clr" type="button" data-act="clearsig">ล้าง</button></div>
    <label class="pc-check" style="margin-top:14px"><input type="checkbox" data-act="consent" ${d.consent ? "checked" : ""}><span>${consentText}</span></label>
    ${errBox()}
    <button class="pc-btn block gold" style="margin-top:16px" data-act="submit" ${S.busy || locked(f) ? "disabled" : ""}>${S.busy ? '<span class="pc-spin"></span> กำลังส่ง…' : latest(f) ? "ส่งฉบับใหม่ →" : "ส่งข้อมูล →"}</button></div>`;
}
function initPad() {
  const c = document.getElementById("pcPad"); if (!c) return;
  const f = S.view, r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  const g = c.getContext("2d"); g.scale(dpr, dpr); g.lineWidth = 2.6; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#0b2e8a";
  if (S.d[f].signature) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, r.width, r.height); im.src = S.d[f].signature; }
  let down = false, last = null, drew = false;
  const pt = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = e => { down = true; last = pt(e); c.setPointerCapture(e.pointerId); e.preventDefault(); document.getElementById("pcPh")?.remove(); };
  c.onpointermove = e => { if (!down) return; const p = pt(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; drew = true; };
  c.onpointerup = c.onpointercancel = () => {
    if (!down) return; down = false; if (!drew) return;
    const out = document.createElement("canvas"); out.width = 600; out.height = 200;
    out.getContext("2d").drawImage(c, 0, 0, 600, 200); S.d[f].signature = out.toDataURL("image/png");
  };
}

// ---------------------------------------------------------------- 1. ผู้รับผลประโยชน์สวัสดิการบริษัท
function benefForm() {
  const d = S.d.benef_co, me = S.me;
  return `${formHead("benef_co")}
    <div class="pc-sec"><h3><span class="n">1</span>ข้อมูลพนักงาน</h3>
      <div class="pc-grid"><label class="pc-f"><span>คำนำหน้า</span><div class="pc-seg">${[...new Set(["นาย", "นาง", "นางสาว", d.title].filter(Boolean))].map(t => `<button type="button" class="pc-opt ${d.title === t ? "on" : ""}" data-act="set" data-k="title" data-v="${t}">${t}</button>`).join("")}</div></label>
        <label class="pc-f"><span>ชื่อ-นามสกุล</span><input class="pc-i" value="${esc(me.name)}" disabled></label>
        <label class="pc-f"><span>รหัสพนักงาน</span><input class="pc-i" value="${esc(me.emp_code)}" disabled></label></div></div>
    <div class="pc-sec"><h3><span class="n">2</span>ผู้รับผลประโยชน์ (สูงสุด 3 คน)</h3>
      <p>หากข้าพเจ้ามีสิทธิได้รับสวัสดิการของบริษัทในกรณีเสียชีวิต ข้าพเจ้าขอแสดงเจตนากำหนดผู้มีสิทธิได้รับเงินสวัสดิการดังกล่าว ตามสัดส่วนดังนี้ — <b>ส่วนแบ่งรวมกันต้องเท่ากับ 100%</b></p>
      ${benEditor("benef_co", d)}</div>
    <div class="pc-sec" style="font-size:13.5px;color:var(--ink-2)"><p>• หากผู้รับผลประโยชน์รายใดถึงแก่กรรมก่อนข้าพเจ้า ให้ส่วนแบ่งของบุคคลนั้นจัดสรรแก่ผู้รับผลประโยชน์รายอื่นที่ยังมีชีวิตอยู่ ตามสัดส่วนที่แต่ละรายพึงได้รับ</p>
      <p>• ข้าพเจ้าเปลี่ยนแปลงการแต่งตั้งได้โดยทำเป็นหนังสือตามแบบที่บริษัทกำหนด และให้ถือว่าหนังสือฉบับล่าสุดเป็นฉบับที่มีผลใช้บังคับ</p>
      <p style="margin:0">• ในกรณีเกิดข้อพิพาทเกี่ยวกับสิทธิของผู้รับผลประโยชน์ บริษัทไม่มีหน้าที่รับผิดชอบต่อข้อพิพาทดังกล่าว และการจ่ายเงินตามเอกสารฉบับนี้ให้ถือว่าบริษัทได้ปฏิบัติภาระผูกพันครบถ้วนแล้ว</p></div>
    ${signBlock("benef_co", "ข้าพเจ้าได้อ่านและเข้าใจข้อความข้างต้น และยืนยันว่าข้อมูลถูกต้อง")}`;
}

// ---------------------------------------------------------------- 3–5. กองทุนสำรองเลี้ยงชีพ
// เงินสมทบบริษัท (user 2026-12-02: "ทำให้เห็นชัด เด่นๆ กลัวพนักงานไม่อ่าน") — เพดานตามอายุงาน ณ วันที่มีผล
function matchInfo(f) {
  const me = S.me, eff = f === "pvd_rate" ? me.settings.pvd_effective : "";
  const at = eff || me.today, yrs = serviceYears(me.join_date, new Date(at + "T00:00:00")), tier = matchTier(yrs);
  if (!tier) return null;
  const nt = PVD_MATCH[PVD_MATCH.indexOf(tier) + 1];
  let nextOn = "";
  if (nt && me.join_date) { const j = me.join_date.split("-").map(Number); nextOn = `${j[0] + nt.fromYears}-${String(j[1]).padStart(2, "0")}-${String(j[2]).padStart(2, "0")}`; }
  return { eff, at, yrs, tier, cap: tier.cap, nt, nextOn };
}
const tierLbl = (t, i) => { const n = PVD_MATCH[i + 1]; return n ? (t.fromYears ? `${t.fromYears}–${n.fromYears - 1} ปี` : `ไม่ถึง ${n.fromYears} ปี`) : `${t.fromYears} ปีขึ้นไป`; };
function matchCard(f, d) {
  const m = matchInfo(f); if (!m) return "";
  const r = +d.rate || 0, er = r ? Math.min(r, m.cap) : 0;
  const msg = !r ? `<div class="pv-msg">เลือกอัตราเงินสะสมด้านบน แล้วดูว่าบริษัทสมทบให้เท่าไร</div>`
    : r < m.cap ? `<div class="pv-msg warn"><b>⚠ ท่านยังได้เงินสมทบไม่เต็มสิทธิ์</b>ถ้าเลือก ${m.cap}% บริษัทจะสมทบให้เพิ่มเป็น ${m.cap}% — ได้เงินเพิ่มอีก ${m.cap - r}% ของเงินเดือน ทุกเดือน
        <button type="button" class="pc-btn sm gold" data-act="set" data-k="rate" data-v="${m.cap}">เลือก ${m.cap}% รับสมทบเต็มสิทธิ์</button></div>`
    : r === m.cap ? `<div class="pv-msg ok"><b>✓ ได้เงินสมทบเต็มสิทธิ์ตามอายุงานแล้ว</b>ทุกเดือนเข้ากองทุนรวม ${r + er}% ของเงินเดือน (ท่าน ${r}% + บริษัท ${er}%)</div>`
    : `<div class="pv-msg info"><b>บริษัทสมทบสูงสุด ${m.cap}% ตามอายุงานของท่าน</b>ส่วนที่ท่านสะสมเกิน (${r - m.cap}%) เป็นเงินออมของท่านเอง บริษัทไม่สมทบเพิ่ม — ยังนำไปลดหย่อนภาษีได้</div>`;
  return `<div class="pv-co">
      <div class="pv-top"><div><div class="pv-eb">เงินสมทบจากบริษัท · ได้เพิ่มจากเงินเดือน</div>
          <div class="pv-big"><b>${r ? er : m.cap}<i>%</i></b><span>${r ? "บริษัทสมทบให้ท่าน<br>ทุกเดือน" : "สูงสุดที่บริษัท<br>สมทบให้ท่านได้"}</span></div>
          ${r ? `<div class="pv-eq"><span>ท่านสะสม <b>${r}%</b></span><em>+</em><span>บริษัทสมทบ <b>${er}%</b></span><em>=</em><span class="t">เข้ากองทุน <b>${r + er}%</b> ของเงินเดือน</span></div>` : ""}</div>
        ${m.eff ? `<div class="pv-eff"><span>มีผลตั้งแต่</span><b>${esc(A.thDate(m.eff))}</b><small>(${esc(new Date(m.eff + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))})</small></div>` : ""}</div>
      ${msg}
      <div class="pv-tiers">${PVD_MATCH.map((t, i) => `<div class="${t === m.tier ? "on" : ""}"><b>${t.cap}%</b><span>อายุงาน ${tierLbl(t, i)}</span>${t === m.tier ? "<em>ท่านอยู่ขั้นนี้</em>" : ""}</div>`).join("")}</div>
      <p class="pv-rule">บริษัทสมทบเท่ากับที่ท่านสะสม แต่ไม่เกินเพดานตามอายุงาน · อายุงานของท่าน ณ ${esc(A.thDate(m.at))} = <b>${m.yrs} ปี</b>${m.nt && m.nextOn > m.at ? ` · ครบ ${m.nt.fromYears} ปีวันที่ ${esc(A.thDate(m.nextOn))} เพดานขึ้นเป็น ${m.nt.cap}% ตั้งแต่งวดเงินเดือนเดือนนั้น` : ""}</p>
    </div>`;
}
function pvdForm() {
  const f = S.view, d = S.d[f], me = S.me, cur = me.pvd?.emp_rate != null ? Math.round(me.pvd.emp_rate * 100) : null;
  const eff = f === "pvd_rate" ? me.settings.pvd_effective : "";
  const rateSec = n => `<div class="pc-sec"><h3><span class="n">${n}</span>อัตราเงินสะสม (หักจากเงินเดือน)</h3>
      ${cur != null && f === "pvd_rate" ? `<p>อัตราปัจจุบันของท่าน <b>${cur}%</b> — เลือกอัตราใหม่ (2–15%)</p>` : "<p>เลือกได้ 2–15% ของเงินเดือน</p>"}
      <div class="pc-rates">${Array.from({ length: 14 }, (_, i) => i + 2).map(r => `<button type="button" class="pc-opt ${+d.rate === r ? "on" : ""} ${cur === r ? "cur" : ""}" data-act="set" data-k="rate" data-v="${r}">${r}%</button>`).join("")}</div>
      ${matchCard(f, d)}</div>`;
  const polSec = n => `<div class="pc-sec"><h3><span class="n">${n}</span>นโยบายการลงทุน</h3><div class="pc-pol">
      ${PVD_POLICIES.map(p => `<button type="button" class="pc-opt ${d.policy === p.key ? "on" : ""}" data-act="set" data-k="policy" data-v="${p.key}"><span>${esc(p.label)} <small>(${p.key})</small></span><small>${esc(p.risk)}</small></button>`).join("")}</div></div>`;
  const benSec = n => `<div class="pc-sec"><h3><span class="n">${n}</span>ผู้รับผลประโยชน์ (สูงสุด 3 คน)</h3><p>กรณีท่านถึงแก่กรรม ให้คณะกรรมการกองทุนจ่ายเงินผลประโยชน์แก่ผู้รับผลประโยชน์ดังนี้</p>${benEditor(f, d)}</div>`;
  const body = f === "pvd_apply" ? rateSec(1) + polSec(2) + benSec(3) : f === "pvd_rate" ? rateSec(1) : benSec(1);
  const consent = f === "pvd_apply" ? "ข้าพเจ้าสมัครเข้าเป็นสมาชิกกองทุนโดยสมัครใจ ได้อ่านและเข้าใจข้อบังคับกองทุนแล้ว และยินยอมให้บริษัทหักเงินสะสมจากเงินได้รายเดือนเพื่อนำส่งเข้ากองทุน"
    : f === "pvd_rate" ? `ข้าพเจ้ายินยอมให้บริษัทหักเงินสะสมตามอัตราใหม่ที่เลือก${eff ? ` มีผลตั้งแต่วันที่ ${A.thDate(eff)}` : " ตั้งแต่งวดเงินเดือนที่คณะกรรมการกองทุนอนุมัติ"} และรับทราบว่าบริษัทสมทบไม่เกินเพดานตามอายุงาน`
    : "ข้าพเจ้ายืนยันการแต่งตั้ง/เปลี่ยนแปลงผู้รับผลประโยชน์ตามข้างต้น และให้ถือฉบับล่าสุดเป็นฉบับที่มีผล";
  return `${formHead(f, "ส่งเข้าคณะกรรมการกองทุนพิจารณา")}${body}${signBlock(f, consent)}`;
}

// ---------------------------------------------------------------- 2. ล.ย.01
const off = () => S.me.settings.ly_off || [];
const num = v => { const n = Number(String(v ?? "").replace(/,/g, "")); return isFinite(n) ? n : 0; };
function lyPayload(d) {
  const items = {}, lines = {};
  for (const it of A.LY_ITEMS) {
    if (!d.on[it.key] || off().includes(it.key) || !A.LY_INPUT(it)) continue;
    if (it.kind === "lines") {
      const rows = (d.lines[it.key] || []).filter(x => (x.name || "").trim() || num(x.amount))
        .map(x => ({ name: x.name.trim(), ref: (x.ref || "").trim(), amount: num(x.amount) }));
      if (rows.length) { lines[it.key] = rows; items[it.key] = A.lineTotal(rows); }
    } else if (it.kind === "parents") {
      const v = (d.items.parents || []).filter(x => x.rel || (x.name || "").trim() || digits(x.id)).map(x => ({ rel: x.rel, name: (x.name || "").trim(), id: digits(x.id) }));
      if (v.length) items.parents = v;
    } else if (it.kind === "amount" || it.kind === "count") {
      if (d.items[it.key] != null && d.items[it.key] !== "") items[it.key] = d.items[it.key];
    }
  }
  const children = d.on.children && !off().includes("children") ? d.children.filter(c => (c.name || "").trim() || c.dob || digits(c.id))
    .map(c => ({ name: c.name.trim(), dob: c.dob, id: digits(c.id), study: !!c.study })) : [];
  const files = {}; for (const [k, v] of Object.entries(d.files)) files[k] = v.filter(x => x.id).map(x => x.id);
  const m = d.marital === "married";
  return { tax_year: S.me.settings.cycle, tax_id: digits(d.tax_id), phone: digits(d.phone), addr: d.addr, cur_mode: d.cur_mode,
    cur_addr: d.cur_mode === "other" ? d.cur_addr : {}, marital: d.marital, marriage: m ? d.marriage : "", spouse_income: m ? d.spouse_income : "",
    spouse_name: m ? d.spouse_name : "", children, children_total: children.length ? String(children.length) : "", items, lines, files };
}
const married0 = d => d.marital === "married" && d.spouse_income === "no";
// ช่องที่อยู่ — data-ad (ทะเบียนบ้าน) / data-ca (ปัจจุบัน)
const addrGrid = (a, attr) => `<div class="pc-grid ly-addr">${A.ADDR_KEYS.map(([k, l]) => `<label class="pc-f"><span>${l}</span><input class="pc-i" ${attr}="${k}" value="${esc(a[k] || "")}" ${k === "zip" ? 'inputmode="numeric" maxlength="5"' : ""}></label>`).join("")}</div>`;
const idInput = (attrs, v, label = "เลขบัตรประชาชน 13 หลัก") => `<label class="pc-f"><span>${label}</span><input class="pc-i pc-id ${idCls(v)}" ${attrs} inputmode="numeric" maxlength="17" value="${esc(v)}" placeholder="x-xxxx-xxxxx-xx-x"></label>`;
const delBtn = (act, attrs) => `<button type="button" class="ly-x" data-act="${act}" ${attrs} aria-label="ลบ">✕</button>`;

function linesEd(it, d) {
  const rows = d.lines[it.key] ||= [{ name: "", ref: "", amount: "" }], cols = A.LINE_COLS[it.cols];
  return `<div class="ly-rows">${rows.map((x, i) => `<div class="ly-row c${cols.length}"><span class="ly-i">${i + 1}</span>
      ${cols.map(([k, l, ph]) => `<label class="pc-f"><span>${l}</span><input class="pc-i" data-ln="${it.key}" data-i="${i}" data-k="${k}" value="${esc(x[k] || "")}" placeholder="${esc(ph)}"></label>`).join("")}
      <label class="pc-f ly-amtf"><span>จำนวนเงิน (บาท)</span><input class="pc-i" data-ln="${it.key}" data-i="${i}" data-k="amount" inputmode="decimal" value="${esc(x.amount)}" placeholder="0.00"></label>
      ${rows.length > 1 ? delBtn("ldel", `data-k="${it.key}" data-i="${i}"`) : "<span></span>"}</div>`).join("")}
    <div class="ly-rowsf">${rows.length < 20 ? `<button type="button" class="pc-btn sm ghost" data-act="ladd" data-k="${it.key}">+ เพิ่มรายการ</button>` : "<span></span>"}
      <span class="ly-tot">รวม <b id="lt-${it.key}">${money(A.lineTotal(rows.map(x => ({ amount: num(x.amount) }))))}</b> บาท</span></div></div>`;
}
function kidsEd(d) {
  const kids = d.children.length ? d.children : (d.children = [{ name: "", dob: "", id: "", study: false }]);
  const calc = A.childAllow(kids.map(c => ({ ...c, id: digits(c.id) })), A.lyYearCE({ tax_year: S.me.settings.cycle }));
  return `<div class="ly-rows">${kids.map((c, i) => { const a = calc.rows[i];
    return `<div class="ly-kid"><div class="ly-kid-h"><b>บุตรคนที่ ${i + 1}</b>
        <span class="ly-badge ${a.amount ? "ok" : a.order ? "" : "mute"}">${a.order ? `ลำดับที่ ${a.order} · ` : ""}${a.amount ? `ลดหย่อน ${money(a.amount)} บาท` : esc(a.why || "")}</span>
        ${kids.length > 1 ? delBtn("cdel", `data-i="${i}"`) : ""}</div>
      <div class="pc-grid ly-g3"><label class="pc-f"><span>ชื่อ-นามสกุล</span><input class="pc-i" data-ch="${i}" data-k="name" value="${esc(c.name)}" placeholder="ด.ช./ด.ญ. ชื่อ นามสกุล"></label>
        <label class="pc-f"><span>วันเกิด</span><input class="pc-i" type="date" data-ch="${i}" data-k="dob" value="${esc(c.dob)}" max="${esc(S.me.today)}"></label>
        ${idInput(`data-ch="${i}" data-k="id"`, c.id)}</div>
      ${a.age != null && a.age > 20 && a.age <= 25 ? `<label class="pc-check" style="margin-top:10px"><input type="checkbox" data-ch="${i}" data-k="study" ${c.study ? "checked" : ""}><span>ยังศึกษาอยู่ (อายุ 21–25 ปี ต้องแนบหนังสือรับรองการศึกษา)</span></label>` : ""}</div>`; }).join("")}
    <div class="ly-rowsf"><button type="button" class="pc-btn sm ghost" data-act="cadd">+ เพิ่มบุตร</button>
      <span class="ly-tot">รวม <b>${money(calc.total)}</b> บาท</span></div></div>`;
}
function parentsEd(d) {
  const opts = A.PARENTS.filter(([k]) => married0(d) || !k.startsWith("s")), list = d.items.parents ||= [];
  if (!list.length) list.push({ rel: opts.find(([k]) => !list.some(x => x.rel === k))?.[0] || "", name: "", id: "" });
  return `<div class="ly-rows">${list.map((x, i) => `<div class="ly-kid"><div class="ly-kid-h"><b>${esc(A.PARENT_SHORT[x.rel] || `คนที่ ${i + 1}`)}</b><span class="ly-badge ok">ลดหย่อน 30,000 บาท</span>
        ${list.length > 1 ? delBtn("pdel", `data-i="${i}"`) : ""}</div>
      <div class="pc-grid ly-g3"><label class="pc-f"><span>เป็น</span><select class="pc-i" data-pa="${i}" data-k="rel"><option value="">เลือก</option>
          ${opts.map(([k, l]) => `<option value="${k}" ${x.rel === k ? "selected" : ""} ${x.rel !== k && list.some(y => y.rel === k) ? "disabled" : ""}>${l}</option>`).join("")}</select></label>
        <label class="pc-f"><span>ชื่อ-นามสกุล</span><input class="pc-i" data-pa="${i}" data-k="name" value="${esc(x.name)}" placeholder="ชื่อ นามสกุล"></label>
        ${idInput(`data-pa="${i}" data-k="id"`, x.id)}</div></div>`).join("")}
    ${list.length < opts.length ? `<div class="ly-rowsf"><button type="button" class="pc-btn sm ghost" data-act="padd">+ เพิ่มบิดา/มารดา</button><span></span></div>` : ""}</div>`;
}
function lyItem(it, d) {
  if (it.kind === "auto") return `<div class="ly-it auto"><div class="ly-hd"><span class="ly-tg" style="border-style:dashed"></span><span class="ly-t"><b>${esc(it.label)}</b><small>${esc(it.note)}</small></span></div></div>`;
  if (it.kind === "na") return `<div class="ly-it na"><div class="ly-hd"><span class="ly-tg lock">🔒</span><span class="ly-t"><b>${esc(it.label)}</b><small>${esc(it.note)}</small></span><span class="pc-chip">ใช้ไม่ได้</span></div></div>`;
  if ((it.kind === "auto-spouse" || it.key === "spouse_life") && !married0(d)) return "";
  const on = it.kind === "auto-spouse" ? true : !!d.on[it.key], v = d.items[it.key], P = lyPayload(d);
  const amt = on && A.lyClaimed(P, off()).includes(it.key) ? A.lyAmount(P, it.key) : 0;
  const val = it.kind === "count" ? (+v ? `${v} คน` : "") : amt ? money(amt) : "";
  const fl = d.files[it.key] || [];
  let inp = "";
  if (it.kind === "amount") inp = `<label class="pc-f" style="margin:0;max-width:260px"><span>จำนวนเงินที่จ่าย/คาดว่าจะจ่ายทั้งปี (บาท)</span><input class="pc-i" data-ly="${it.key}" inputmode="decimal" value="${esc(v ?? "")}" placeholder="0.00"></label>`;
  if (it.kind === "count") inp = `<label class="pc-f" style="margin:0;max-width:200px"><span>จำนวน (คน)</span><input class="pc-i" data-ly="${it.key}" inputmode="numeric" value="${esc(v ?? "")}" placeholder="0"></label>`;
  if (it.kind === "lines") inp = linesEd(it, d);
  if (it.kind === "children") inp = kidsEd(d);
  if (it.kind === "parents") inp = parentsEd(d);
  return `<div class="ly-it ${on ? "on" : ""}" id="ly-${it.key}"><div class="ly-hd" ${it.kind === "auto-spouse" ? "" : `data-act="tog" data-k="${it.key}"`}><span class="ly-tg"></span>
      <span class="ly-t"><b>${esc(it.label)}</b><small>${esc(it.cap)}</small></span>${on && val ? `<span class="ly-amt" id="la-${it.key}">${val}</span>` : ""}</div>
    ${on ? `<div class="ly-bd">${it.note ? `<div class="ly-note">${esc(it.note)}</div>` : ""}${inp}
      <div class="ly-docs"><b>${I.clip.replace("<svg", '<svg style="width:14px;height:14px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:2"')} ต้องแนบ:</b><ul>${it.docs.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>
      <div class="ly-files">${fl.map((x, i) => `<span class="ly-file ${x.id ? "" : "up"}">${x.id ? "📄" : '<span class="pc-spin" style="width:12px;height:12px"></span>'}<span title="${esc(x.name)}">${esc(x.name)}</span><small>${x.size ? kb(x.size) : ""}</small>${x.id ? `<button type="button" data-act="fdel" data-k="${it.key}" data-i="${i}" aria-label="ลบไฟล์">✕</button>` : ""}</span>`).join("")}
        <label class="ly-up">${I.clip} แนบไฟล์<input type="file" accept="image/*,application/pdf" multiple data-up="${it.key}"></label></div></div>` : ""}</div>`;
}
function lyForm() {
  const d = S.d.ly01, me = S.me;
  const est = A.lyEstimate(lyPayload(d), off());
  return `${formHead("ly01", `ปีภาษี ${esc(me.settings.cycle)}`)}
    <div class="pc-gd ${S.gOpen ? "open" : ""}" id="pcGuide">
      <button type="button" class="pc-gd-h" data-act="gtog" aria-expanded="${S.gOpen ? "true" : "false"}"><span class="pc-ico">${I.book}</span>
        <span class="t"><b>คู่มือแนบเอกสารลดหย่อน</b><small>ทุกรายการที่ขอใช้สิทธิ์ต้องแนบหลักฐาน · ดูว่าต้องแนบอะไร และถ่ายรูปอย่างไรให้ HR ตรวจผ่าน</small></span>
        <span class="chev">${S.gOpen ? "ปิด ▴" : "เปิดอ่าน ▾"}</span></button>
      ${S.gOpen ? `<div class="pc-gd-b">${guideBody()}<button type="button" class="pc-btn ghost block" data-act="gtog" style="margin-top:14px">ปิดคู่มือ แล้วกรอกต่อ ▴</button></div>` : ""}</div>
    <div class="pc-sec"><h3><span class="n">1</span>ข้อมูลผู้มีเงินได้</h3>
      ${d.pre ? `<div class="pc-pre">✨ ระบบกรอกข้อมูลที่บริษัทมีไว้ให้แล้ว — กรุณาตรวจให้ถูกต้อง แก้ได้ทุกช่อง</div>` : ""}
      <div class="pc-grid ly-g3"><label class="pc-f"><span>ชื่อ-นามสกุล</span><input class="pc-i" value="${esc(me.name)}" disabled></label>
        ${idInput('data-lt="tax_id"', d.tax_id, "เลขผู้เสียภาษี (เลขบัตรประชาชน)")}
        <label class="pc-f"><span>เบอร์โทรศัพท์มือถือ</span><input class="pc-i" data-lt="phone" type="tel" inputmode="tel" maxlength="12" value="${esc(d.phone)}" placeholder="08x-xxx-xxxx"></label></div>
      <div class="ly-g" style="margin-top:18px">ที่อยู่ตามทะเบียนบ้าน</div>
      ${addrGrid(d.addr, "data-ad")}
      <div class="ly-g" style="margin-top:18px">ที่อยู่ปัจจุบัน (ที่ติดต่อได้)</div>
      <div class="pc-seg">${[["same", "เหมือนที่อยู่ตามทะเบียนบ้าน"], ["other", "ที่อื่น — กรอกที่อยู่ปัจจุบัน"]].map(([k, l]) => `<button type="button" class="pc-opt ${d.cur_mode === k ? "on" : ""}" data-act="lset" data-k="cur_mode" data-v="${k}">${l}</button>`).join("")}</div>
      ${d.cur_mode === "other" ? `<div style="margin-top:12px">${addrGrid(d.cur_addr, "data-ca")}</div>` : ""}</div>
    <div class="pc-sec"><h3><span class="n">2</span>สถานภาพ</h3>
      <div class="pc-seg">${A.MARITAL.map(([k, l]) => `<button type="button" class="pc-opt ${d.marital === k ? "on" : ""}" data-act="lset" data-k="marital" data-v="${k}">${l}</button>`).join("")}</div>
      ${d.marital === "married" ? `<div class="ly-g" style="margin-top:14px">สถานภาพการสมรส</div><div class="pc-seg">${A.MARRIAGE.map(([k, l]) => `<button type="button" class="pc-opt ${d.marriage === k ? "on" : ""}" data-act="lset" data-k="marriage" data-v="${k}">${l}</button>`).join("")}</div>
        <div class="ly-g" style="margin-top:14px">คู่สมรสมีเงินได้หรือไม่</div><div class="pc-seg">${[["yes", "มีเงินได้"], ["no", "ไม่มีเงินได้"]].map(([k, l]) => `<button type="button" class="pc-opt ${d.spouse_income === k ? "on" : ""}" data-act="lset" data-k="spouse_income" data-v="${k}">${l}</button>`).join("")}</div>
        <label class="pc-f" style="margin:14px 0 0;max-width:420px"><span>ชื่อ-นามสกุลคู่สมรส</span><input class="pc-i" data-lt="spouse_name" value="${esc(d.spouse_name)}"></label>` : ""}</div>
    <div class="pc-sec"><h3><span class="n">3</span>เลือกรายการที่ต้องการใช้สิทธิ์</h3><p>แตะรายการเพื่อเลือก แล้วกรอกรายละเอียดและแนบหลักฐาน · มีหลายกรมธรรม์/หลายกองทุน/หลายที่ กด “+ เพิ่มรายการ” · วงเงินตามประกาศกรมสรรพากรปีภาษี 2569 (ปีถัดไปอาจเปลี่ยน)</p>
      ${A.LY_GROUPS.map(g => { const rows = A.LY_ITEMS.filter(x => x.g === g.key && !off().includes(x.key)).map(x => lyItem(x, d)).join("");
        return rows ? `<div class="ly-g">${esc(g.title)}</div>${rows}` : ""; }).join("")}</div>
    <div class="ly-sum"><div><small>ค่าลดหย่อนที่แจ้ง (โดยประมาณ ไม่รวมค่าลดหย่อนส่วนตัว 60,000 · ประกันสังคม · กองทุนสำรองฯ)</small><b id="lyEst">${money(est)} บาท</b></div></div>
    ${signBlock("ly01", "ขอรับรองว่ารายการที่แสดงไว้เป็นความจริงทุกประการ และหลักฐานที่แนบเป็นของจริง")}`;
}

// ---------------------------------------------------------------- คู่มือ
// คู่มืออยู่ในหน้า ล.ย.01 เป็นส่วนพับ/กาง (user 2026-12-02: "เอาไปใส่ด้านใน") — เดิมเป็นปุ่มแยกที่หน้าแรก
function guideBody() {
  const rows = A.LY_GROUPS.map(g => `<tr class="g"><td colspan="2">${esc(g.title)}</td></tr>` + A.LY_ITEMS.filter(x => x.g === g.key && !off().includes(x.key))
    .map(x => `<tr><td>${esc(x.label)}<span class="cap">${esc(x.cap)}</span></td><td>${x.docs.length ? x.docs.map(esc).join("<br>") : `<span style="color:var(--ok)">ไม่ต้องแนบ — ${esc(x.note)}</span>`}</td></tr>`).join("")).join("");
  return `
    <div class="pc-gd-s"><h4>ทำอย่างไร</h4><ol class="pc-steps">
      <li><div><b>เตรียมเอกสาร</b><br>ดูตารางด้านล่างว่ารายการที่จะใช้สิทธิ์ต้องแนบอะไร — ถ่ายรูปหรือสแกนไว้ในมือถือ</div></li>
      <li><div><b>กรอก ล.ย.01</b><br>แตะรายการที่ใช้สิทธิ์ กรอกจำนวนเงินที่จ่ายหรือคาดว่าจะจ่ายทั้งปี แล้วกด “แนบไฟล์” ใต้รายการนั้น (แนบได้หลายไฟล์)</div></li>
      <li><div><b>เซ็นชื่อแล้วส่ง</b><br>HR ตรวจหลักฐานแล้วนำไปคำนวณภาษีหัก ณ ที่จ่ายรายเดือน — ถ้าไม่ครบ HR ส่งกลับให้แก้ในหน้านี้</div></li>
      <li><div><b>มีอะไรเปลี่ยนระหว่างปี</b><br>(แต่งงาน มีบุตร ซื้อประกันเพิ่ม) แจ้งใหม่ได้ ฉบับล่าสุดมีผล</div></li></ol></div>
    <div class="pc-gd-s"><h4>ถ่ายรูปเอกสารให้ตรวจผ่าน</h4><div class="pc-do">
      <div class="y"><b>✓ ควรทำ</b><ul><li>ถ่ายให้เห็นทั้งแผ่น ตัวหนังสืออ่านออก</li><li>เห็นชื่อผู้มีเงินได้ / ผู้เอาประกัน และปีที่จ่าย</li><li>เอกสารหลายหน้า แนบทุกหน้า หรือรวมเป็น PDF</li><li>สำเนาบัตร/ทะเบียน เขียน “ใช้เพื่อการลดหย่อนภาษีเท่านั้น” แล้วเซ็นรับรอง</li></ul></div>
      <div class="n"><b>✕ หลีกเลี่ยง</b><ul><li>รูปเบลอ มืด มีแสงสะท้อน ถูกตัดขอบ</li><li>ใบเสนอราคา / ตารางผลประโยชน์ (ไม่ใช่หลักฐานการจ่าย)</li><li>ไฟล์ที่ต้องใส่รหัสผ่านเปิด</li><li>ไฟล์ใหญ่เกิน 10 MB (รูปจากมือถือระบบย่อให้อัตโนมัติ)</li></ul></div></div>
      <p style="margin:12px 0 0;font-size:13.5px">รับไฟล์ PDF, JPG, PNG · หนังสือรับรองการชำระเบี้ยประกัน/หน่วยลงทุนขอได้จากแอปหรือเว็บไซต์ของบริษัทประกัน/บลจ. · แบบ ล.ย.03 / ล.ย.04 ดาวน์โหลดได้จากเว็บไซต์กรมสรรพากร (rd.go.th) · เงินบริจาคผ่าน e-Donation ตรวจได้ที่ระบบ My Tax Account ของกรมสรรพากร</p></div>
    <div class="pc-gd-s"><h4>แต่ละรายการต้องแนบอะไร</h4><table class="pc-tbl">${rows}</table>
      <p style="margin:12px 0 0;font-size:12.5px;color:var(--ink-3)">วงเงินสรุปจากประกาศปีภาษี 2569 — กรมสรรพากรอาจปรับในปีถัดไป HR จะแจ้งถ้ามีเปลี่ยนแปลง · ค่าลดหย่อนส่วนตัว 60,000 บาท ระบบใส่ให้ทุกคนแล้ว</p></div>`;
}

// ---------------------------------------------------------------- ส่งแล้ว
function doneView() {
  const x = S.done, def = A.FORMS.find(f => f.key === x.form);
  const next = x.form.startsWith("pvd") ? "HR จะตรวจแล้วส่งให้คณะกรรมการกองทุนพิจารณา ผลจะแสดงที่หน้าหลักของระบบนี้"
    : x.form === "ly01" ? (x.miss?.length ? `ยังขาดหลักฐาน: ${x.miss.map(k => A.LY[k].label).join(" · ")} — กลับมาเปิดแบบฟอร์มนี้ แนบไฟล์ แล้วกดส่งอีกครั้ง${S.me.settings.deadline ? ` ภายใน ${A.thDate(S.me.settings.deadline)}` : ""}` : "HR จะตรวจหลักฐาน แล้วปรับการหักภาษี ณ ที่จ่ายตามรายการที่แจ้ง ถ้าเอกสารไม่ครบ HR จะส่งกลับให้แก้")
    : "HR จะตรวจและเก็บเอกสารไว้ในแฟ้มประวัติ — ฉบับนี้เป็นฉบับล่าสุดที่มีผล";
  return `<div class="pc-done"><div class="pc-tick">${I.tick}</div><h2>ส่งเรียบร้อยแล้ว</h2><div style="color:var(--ink-2)">${esc(def.title)} · เลขที่อ้างอิง #${x.id}</div>
    <div class="pc-panel"><b>ขั้นต่อไป</b><div style="color:var(--ink-2);margin-top:4px">${next}</div></div>
    <div class="acts"><button class="pc-btn ghost block" data-act="print" data-id="${x.id}">${I.print} พิมพ์ / บันทึกเป็น PDF</button>
      <button class="pc-btn block" data-act="home">กลับหน้าหลัก</button></div></div>`;
}
function printSub(id) {
  const s = (S.me.subs || []).find(x => x.id === +id); if (!s) return;
  const me = S.me, base = { id: s.id, emp_code: me.emp_code, emp_name: me.name, department: me.department, submitted_at: s.submitted_at };
  if (s.form === "benef_co") return printDocs(`FM-028 ${me.emp_code}`, fm028({ ...base, payload: s.payload }));
  if (s.form === "ly01") {
    const tid = S.done?.id === s.id ? S.done.tax_id : "";
    return printDocs(`ล.ย.01 ${me.emp_code}`, ly01({ ...base, payload: { ...s.payload, tax_id: tid || s.payload.tax_id || s.payload.tax_id_masked } }, s.files || []));
  }
  printSubmission({ ...base, form_type: "pvd", status: "submitted", payload: { ...s.payload, requests: [A.PVD_REQ[s.form]] } });
}

// ---------------------------------------------------------------- ไฟล์แนบ (ย่อรูปในเครื่องก่อนส่ง)
async function shrink(file) {
  if (file.type === "application/pdf") return { blob: file, size: file.size, type: "application/pdf", name: file.name };
  if (!file.type.startsWith("image/")) throw new Error(`${file.name}: แนบได้เฉพาะรูปภาพหรือ PDF`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error(`${file.name}: เปิดรูปไม่ได้ — ลองถ่ายใหม่หรือส่งเป็น JPG/PDF`)); i.src = url; });
    const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.85).split(",")[1];   // ไม่ใช้ toBlob/FileReader — บางแอป (เบราว์เซอร์ในแอปบน iPhone) ไม่มี (user 2026-12-14)
    return { data, size: Math.floor(data.length * 3 / 4), type: "image/jpeg", name: file.name.replace(/\.[^.]+$/, "") + ".jpg" };
  } finally { URL.revokeObjectURL(url); }
}
// base64 ของไฟล์ — FileReader ถ้ามี ไม่มี (เบราว์เซอร์ในแอปบางตัว: "Can't find variable: FileReader") ใช้ arrayBuffer + btoa
async function b64(blob) {
  if (typeof FileReader !== "undefined") {
    try { return await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = bad; r.readAsDataURL(blob); }); } catch { /* ลองวิธีถัดไป */ }
  }
  const u = new Uint8Array(blob.arrayBuffer ? await blob.arrayBuffer() : await new Response(blob).arrayBuffer());
  let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function upload(key, files) {
  const d = S.d.ly01, list = (d.files[key] ||= []);
  for (const f of files) {
    const tmp = { name: f.name, size: f.size }; list.push(tmp); render();
    try {
      const s = await shrink(f);
      if (s.size > 10 * 1024 * 1024) throw new Error(`${f.name}: ใหญ่เกิน 10 MB`);
      const r = await call("af_my_upload", { p_token: S.token, p_item: key, p_name: s.name, p_type: s.type, p_data: s.data || await b64(s.blob) });
      if (r?.blocked) throw new Error(r.blocked);
      Object.assign(tmp, r);
    } catch (e) {
      list.splice(list.indexOf(tmp), 1);
      if (e.message !== "expired") modal({ level: "block", title: "แนบไฟล์ไม่สำเร็จ", msg: e.message });
    }
    if (S.view === "ly01") render();
  }
}

// ---------------------------------------------------------------- ส่ง
async function submit(sure = false) {
  const f = S.view, d = S.d[f];
  let payload, err = "";
  if (f === "ly01") {
    payload = lyPayload(d);
    err = A.lyCheck(payload, payload.files, off());
  } else {
    payload = {};
    if (f === "benef_co") { if (!d.title) err = "กรุณาเลือกคำนำหน้า"; payload.title = d.title; }
    if ("beneficiaries" in d) { payload.beneficiaries = benOut(d); err ||= A.benefCheck(d.beneficiaries.map(b => ({ ...b, relation: b.relation === "อื่น ๆ" ? b.other : b.relation }))); }
    if ("rate" in d) { payload.rate = +d.rate; if (!d.rate) err ||= "กรุณาเลือกอัตราเงินสะสม"; }
    if (f === "pvd_apply") { payload.policy = d.policy; if (!d.policy) err ||= "กรุณาเลือกนโยบายการลงทุน"; }
  }
  if (!err && !d.signature) err = "กรุณาเซ็นชื่อในกรอบ";
  if (!err && !d.consent) err = "กรุณาติ๊กยืนยันก่อนส่ง";
  if (err) { S.err = err; render(); document.querySelector(".pc-err")?.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  const miss = f === "ly01" ? A.lyMissing(payload, payload.files, off()) : [];   // ยังไม่มีหลักฐาน → ถาม ส่งยอดไปก่อนได้ (user 2026-12-14)
  if (!sure && miss.length) return modal({ level: "warn", title: "ยังไม่ได้แนบหลักฐาน",
    msg: `${miss.map(k => A.LY[k].label).join(" · ")} — ส่งยอดไปก่อนได้ แล้วกลับมาเปิดแบบฟอร์มนี้ แนบไฟล์ และกดส่งอีกครั้ง${S.me.settings.deadline ? ` ภายใน ${A.thDate(S.me.settings.deadline)}` : ""}`,
    ok: () => submit(true), okText: "ส่งยอดไปก่อน", closeText: "กลับไปแนบ" });
  const m = "rate" in d ? matchInfo(f) : null;                // เลือกต่ำกว่าสิทธิ์สมทบ → ถามย้ำก่อนส่ง (กันพนักงานไม่ได้อ่าน)
  if (!sure && m && +d.rate < m.cap) return modal({ level: "warn", title: `เลือก ${d.rate}% — ยังได้เงินสมทบไม่เต็มสิทธิ์`,
    msg: `อายุงานของท่านได้รับเงินสมทบจากบริษัทสูงสุด ${m.cap}% ถ้าเลือก ${m.cap}% บริษัทจะสมทบให้เพิ่มอีก ${m.cap - d.rate}% ของเงินเดือนทุกเดือน — ยืนยันส่ง ${d.rate}% หรือกลับไปเลือกใหม่?`,
    ok: () => submit(true), okText: `ยืนยัน ${d.rate}%` });
  S.busy = true; S.err = ""; render();
  try {
    const r = await call("af_my_submit", { p_token: S.token, p_form: f, p_payload: { ...payload, signature: d.signature, consent: true } });
    S.busy = false;
    if (r?.blocked) { S.err = r.blocked; render(); return; }
    S.me = r.me; S.done = { form: f, id: r.id, tax_id: f === "ly01" ? (payload.tax_id || "") : "", miss }; delete S.d[f]; go("done");
  } catch (e) { S.busy = false; if (e.message !== "expired") { S.err = e.message; render(); } }
}

const focusLast = sel => { const xs = document.querySelectorAll(sel); xs[xs.length - 1]?.focus(); };

// ---------------------------------------------------------------- events
$app.addEventListener("submit", async e => {
  const fm = e.target.closest("form[data-act=login]"); if (!fm) return;
  e.preventDefault();
  const code = fm.code.value.trim().toUpperCase(), pw = pinVal(); S.pw = pw;
  S.code = code;
  if (!/^[0-9A-Z]{5}$/.test(pw)) { S.err = "รหัสผ่านคือเลขบัตรประชาชน 5 ตัวท้าย"; render(); return; }
  S.busy = true; S.err = ""; render();
  try {
    const { data, error } = await supabase.rpc("af_my_login", { p_emp_code: code, p_last5: pw });
    if (error) throw new Error(error.message);
    if (data?.locked) throw new Error("ใส่ผิดหลายครั้งเกินไป ระบบล็อกรหัสนี้ไว้ 30 นาที — ถ้ามั่นใจว่าถูก ติดต่อฝ่ายทรัพยากรบุคคล");
    if (!data?.token) throw new Error("รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง");
    S.token = data.token; S.me = data.me; store.set("pc_tok", data.token); S.busy = false; go("home");
  } catch (er) { S.busy = false; S.err = /429/.test(er.message) ? "มีคนใช้งานพร้อมกันมาก กรุณารอสักครู่แล้วลองใหม่" : er.message; render(); }
});
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "FORM" || b.dataset.act === "consent") return;
  const a = b.dataset.act, d = S.d[S.view];
  if (a === "logout") return logout();
  if (a === "pweye" || a === "pwalpha") { S.pw = pinVal(); S.code = document.querySelector("[name=code]")?.value || S.code;
    if (a === "pweye") S.pwShow = !S.pwShow; else S.pwAlpha = !S.pwAlpha; render(); return; }
  if (a === "home") { e.preventDefault(); return go("home"); }
  if (a === "gtog") { S.gOpen = !S.gOpen; render(); if (S.gOpen) document.getElementById("pcGuide")?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (a === "open") return openForm(b.dataset.f);
  if (a === "print") return printSub(b.dataset.id);
  if (a === "submit") return submit();
  if (a === "clearsig") { d.signature = null; return render(); }
  if (a === "set") { d[b.dataset.k] = b.dataset.v; S.err = ""; return render(); }
  if (a === "badd") { d.beneficiaries.push({ name: "", relation: "", other: "", percent: "" }); return render(); }
  if (a === "bdel") { d.beneficiaries.splice(+b.dataset.i, 1); return render(); }
  if (a === "beq") { const n = d.beneficiaries.length, base = Math.floor(10000 / n) / 100;
    d.beneficiaries.forEach((x, i) => { x.percent = String(i === n - 1 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base); }); return render(); }
  if (a === "lset") { d[b.dataset.k] = b.dataset.v; return render(); }
  if (a === "tog") { d.on[b.dataset.k] = !d.on[b.dataset.k]; return render(); }
  if (a === "ladd") { d.lines[b.dataset.k].push({ name: "", ref: "", amount: "" }); render(); return focusLast(`[data-ln="${b.dataset.k}"][data-k=name]`); }
  if (a === "ldel") { d.lines[b.dataset.k].splice(+b.dataset.i, 1); return render(); }
  if (a === "cadd") { d.children.push({ name: "", dob: "", id: "", study: false }); render(); return focusLast("[data-ch][data-k=name]"); }
  if (a === "cdel") { d.children.splice(+b.dataset.i, 1); return render(); }
  if (a === "padd") { const ks = A.PARENTS.filter(([k]) => married0(d) || !k.startsWith("s")).map(([k]) => k);
    d.items.parents.push({ rel: ks.find(k => !d.items.parents.some(x => x.rel === k)) || "", name: "", id: "" }); render(); return focusLast("[data-pa][data-k=name]"); }
  if (a === "pdel") { d.items.parents.splice(+b.dataset.i, 1); return render(); }
  if (a === "fdel") { const l = d.files[b.dataset.k], x = l[+b.dataset.i]; l.splice(+b.dataset.i, 1);
    if (x?.id && !x.sub_id) supabase.rpc("af_my_file_del", { p_token: S.token, p_id: x.id }); return render(); }
});
$app.addEventListener("input", e => {
  const t = e.target;
  if (t.dataset.pin != null) {                    // ช่องรหัสผ่าน: เลื่อนไปช่องถัดไป · วางทั้งชุดได้
    const v = t.value.replace(/[^0-9a-z]/gi, "").toUpperCase(), all = [...document.querySelectorAll("[data-pin]")], i = +t.dataset.pin;
    if (v.length > 1) { v.slice(0, 5 - i).split("").forEach((c, k) => { all[i + k].value = c; }); all[Math.min(4, i + v.length - 1)].focus(); }
    else { t.value = v; if (v && i < 4) all[i + 1].focus(); }
    if (pinVal().length === 5 && document.querySelector("[name=code]").value.trim()) document.querySelector("form[data-act=login] .pc-btn").focus();
    return;
  }
  const d = S.d[S.view]; if (!d) return;
  if (t.dataset.b != null) {
    const bb = d.beneficiaries[+t.dataset.b]; bb[t.dataset.k] = t.value;
    if (t.dataset.k === "relation") return render();
    const tot = Math.round(d.beneficiaries.reduce((s, x) => s + (+x.percent || 0), 0) * 100) / 100, el = document.getElementById("pcSum");
    if (el) { el.textContent = sumText(tot); el.className = `pc-sum ${tot === 100 ? "ok" : "bad"}`; }
  }
  if (t.classList.contains("pc-id")) {                       // เลขบัตร: ใส่ขีดให้เอง + บอกว่าถูก/ผิดทันที
    const at = t.selectionStart === t.value.length; t.value = fmtId(t.value); if (at) t.setSelectionRange(t.value.length, t.value.length);
    t.classList.remove("ok", "bad"); const c = idCls(t.value); if (c) t.classList.add(c);
  }
  if (t.dataset.ly) d.items[t.dataset.ly] = t.value.replace(/[^\d.]/g, "");
  if (t.dataset.ln) { const k = t.dataset.ln, row = d.lines[k][+t.dataset.i];
    if (t.dataset.k === "amount") { t.value = t.value.replace(/[^\d.,]/g, ""); }
    row[t.dataset.k] = t.value;
    const el = document.getElementById(`lt-${k}`); if (el) el.textContent = money(A.lineTotal(d.lines[k].map(x => ({ amount: num(x.amount) })))); }
  if (t.dataset.ch != null && t.type !== "checkbox") d.children[+t.dataset.ch][t.dataset.k] = t.value;
  if (t.dataset.pa != null && t.tagName !== "SELECT") d.items.parents[+t.dataset.pa][t.dataset.k] = t.value;
  if (t.dataset.lt) d[t.dataset.lt] = t.value;
  if (t.dataset.ad) d.addr[t.dataset.ad] = t.value;
  if (t.dataset.ca) d.cur_addr[t.dataset.ca] = t.value;
  if (S.view === "ly01" && (t.dataset.ly || t.dataset.ln)) {                 // ยอดรวมด้านล่าง + ยอดหัวรายการ อัปเดตทันที (ไม่วาดใหม่ — เคอร์เซอร์ไม่หลุด)
    const P = lyPayload(d), el = document.getElementById("lyEst"); if (el) el.textContent = `${money(A.lyEstimate(P, off()))} บาท`;
    const k = t.dataset.ly || t.dataset.ln, la = document.getElementById(`la-${k}`);
    if (la) la.textContent = A.lyClaimed(P, off()).includes(k) ? money(A.lyAmount(P, k)) : "";
  }
});
$app.addEventListener("keydown", e => {
  const t = e.target; if (t.dataset.pin == null) return;
  const all = [...document.querySelectorAll("[data-pin]")], i = +t.dataset.pin;
  if (e.key === "Backspace" && !t.value && i > 0) { all[i - 1].value = ""; all[i - 1].focus(); e.preventDefault(); }
  if (e.key === "ArrowLeft" && i > 0) all[i - 1].focus();
  if (e.key === "ArrowRight" && i < 4) all[i + 1].focus();
});
$app.addEventListener("change", e => {
  const t = e.target, d = S.d[S.view];
  if (t.dataset.act === "consent" && d) d.consent = t.checked;
  if (t.dataset.b != null && t.dataset.k === "relation") render();
  if (d && t.dataset.ch != null && (t.dataset.k === "dob" || t.dataset.k === "study")) {      // ลำดับ/สิทธิ์บุตรขึ้นกับวันเกิด → วาดใหม่
    d.children[+t.dataset.ch][t.dataset.k] = t.type === "checkbox" ? t.checked : t.value; render(); }
  if (d && t.dataset.pa != null && t.dataset.k === "rel") { d.items.parents[+t.dataset.pa].rel = t.value; render(); }
  if (t.dataset.up) { const fs = [...t.files]; t.value = ""; upload(t.dataset.up, fs); }
});

// ---------------------------------------------------------------- start
(async () => {
  if (S.token) {
    try { const r = await call("af_my_get", { p_token: S.token }); S.me = r.me; return go("home"); }
    catch (_) { /* หมดเวลา → หน้าเข้าระบบ */ }
  }
  go("login");                                    // แสดงหน้าเข้าทันที — ปี/กำหนดส่งเติมตามมาเมื่อได้คำตอบ
  supabase.rpc("af_my_info", {}).then(({ data }) => { if (data) { S.info = data; if (S.view === "login" && !S.busy) {
    const c = document.querySelector("[name=code]")?.value; S.pw = pinVal(); if (c != null) S.code = c; render(); } } }, () => {});
})();

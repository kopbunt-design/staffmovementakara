// ===== HR Self-Service — หน้า HR (/connect/hr.html) · user 2026-12-02 =====
// ดูคำขอที่พนักงานส่งจาก /connect · รับเรื่อง/ส่งกลับ (ผู้รับผลประโยชน์บริษัท · ล.ย.01) · คำขอกองทุนสำรองฯ ทำต่อใน Akara Fund
// ใครยังไม่ส่ง · ใครเข้าระบบไม่ได้ (ตั้งเลข 5 ตัวท้ายให้) · Excel ล.ย.01 ไปคีย์ระบบเงินเดือน · ข้อมูล azure-app/annual.py · ห้าม import js/app.js
import { supabase } from "../js/supabase-config.js";
import * as A from "../js/annual-calc.js";
import { fm028, ly01, printDocs } from "./doc.js";
import { printSubmission } from "../js/fund-print.js";
import { fileInBackground } from "../js/annual-folder.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tsTH = v => { const d = new Date(v); return isNaN(d) ? "-" : d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }); };
const ini = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w.replace(/^[เแโใไ]/, "")[0] || "").join("").toUpperCase() || "?";
const S = { perms: new Set(), B: null, L: [], q: "", form: "", st: "live", pq: "", pf: "", lq: "" };
const can = p => S.perms.has(p) || S.B?.can_write && p === "data.annual.write";
const W = () => !!S.B?.can_write;
const LOGIN_TH = { hr: "HR ตั้งให้", tax: "เลขผู้เสียภาษี", pvd: "ทะเบียน PVD", contract: "สัญญาจ้าง", invite: "คำเชิญกองทุน" };
const ST_CHIP = { submitted: "chip-blue", accepted: "chip-em", received: "chip-em", approved: "chip-em", sent: "chip-em", pending_approval: "chip-gold", rejected: "chip-red", cancelled: "chip-gray" };
const chip = s => `<span class="chip ${ST_CHIP[s] || "chip-gray"}">${esc(A.STATUS_TH[s] || s)}</span>`;
const short = { benef_co: "ผู้รับผลประโยชน์บริษัท", ly01: "ล.ย.01", pvd_apply: "สมัคร PVD", pvd_rate: "อัตราสะสม PVD", pvd_benef: "ผู้รับผลประโยชน์ PVD" };

function toast(msg, type = "") {
  const t = document.createElement("div"); t.className = "toast " + (type === "error" ? "err" : type === "success" ? "ok" : ""); t.textContent = msg;
  $("#fxToasts").appendChild(t); setTimeout(() => t.remove(), 4200);
}
const rpc = async (name, args = {}) => { const { data, error } = await supabase.rpc(name, args); if (error) throw new Error(error.message); return data; };
const head = (eyebrow, title, sub, actions = "") => `<div class="fx-head"><div><div class="fx-eyebrow">${eyebrow}</div><div class="fx-title">${title}</div>
  <div class="fx-sub">${sub}</div></div><div class="fx-actions">${actions}</div></div>`;
const render = html => { $("#fxMain").innerHTML = html; };
function modal(title, body, okText, onOk) {
  const m = document.createElement("div"); m.className = "modal-bg";
  m.innerHTML = `<div class="modal"><div class="mh">${title}</div><div class="mb">${body}</div><div class="mf"><button class="btn" data-c>${okText ? "ยกเลิก" : "ปิด"}</button>${okText ? `<button class="btn btn-p" data-ok>${okText}</button>` : ""}</div></div>`;
  document.body.appendChild(m);
  m.querySelector("[data-c]").onclick = () => m.remove();
  const ok = m.querySelector("[data-ok]");
  if (ok) ok.onclick = async () => { ok.disabled = true; try { if (await onOk(m) !== false) m.remove(); } catch (e) { toast(e.message, "error"); } finally { ok.disabled = false; } };
  return m;
}

// ---------------------------------------------------------------- โหลด
async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { render(`<div class="card card-b" style="max-width:460px;margin:60px auto;text-align:center"><div class="card-t" style="justify-content:center">กรุณาเข้าสู่ระบบ</div>
      <p class="muted">ใช้บัญชีเดียวกับระบบ HR</p><a class="btn btn-p" href="/">ไปหน้าเข้าสู่ระบบ HR</a></div>`); return; }
  const { data: perms } = await supabase.rpc("my_permissions");
  S.perms = new Set((perms || []).map(p => typeof p === "string" ? p : p.perm_key || p.key));
  const name = session.user.user_metadata?.full_name || session.user.email || "";
  if (!S.perms.has("page.annual")) { render(`<div class="empty">บัญชีนี้ยังไม่มีสิทธิ์ใช้ HR Self-Service — ให้ Admin เพิ่มสิทธิ์ “HR Self-Service · อัปเดตข้อมูลประจำปี” ที่ User Management</div>`); return; }
  try { await load(); } catch (e) { render(`<div class="card card-b"><b>โหลดข้อมูลไม่สำเร็จ</b><p class="muted">${esc(e.message)}</p></div>`); return; }
  $("#fxUser").innerHTML = `<div class="av">${esc(ini(name))}</div><div><b>${esc(name)}</b><span>${W() ? "จัดการคำขอ" : "ดูอย่างเดียว"}</span></div>`;
  window.addEventListener("hashchange", route);
  route();
}
async function load() {
  const [B, L] = await Promise.all([rpc("af_boot"), rpc("af_list")]);
  S.B = B; S.L = L;
  S.E = new Map(B.people.map(p => [p.code, p]));
  $("#navNew").textContent = L.filter(x => x.status === "submitted").length || "";
  $("#navLogin").textContent = B.people.filter(p => !p.login || p.locked).length || "";
}
function route() {
  const r = location.hash.replace(/^#\/?/, "").split("/")[0] || "overview";
  document.querySelectorAll("#fxNav a[data-r]").forEach(a => a.classList.toggle("on", a.dataset.r === r));
  ({ overview, list, people, login: loginPage, settings: settingsPage, log: logPage }[r] || overview)();
  window.scrollTo(0, 0);
  const id = +(location.hash.match(/^#\/?list\/(\d+)/) || [])[1];   // ลิงก์จากกระดิ่งระบบ HR: #/list/<id>
  if (id) { history.replaceState(null, "", "#/list"); openSub(id); }
}
const live = () => S.L.filter(x => x.status !== "cancelled");
const byEmp = () => { const m = new Map(); for (const x of live()) { const o = m.get(x.emp_code) || {}; if (!o[x.form]) o[x.form] = x; m.set(x.emp_code, o); } return m; };

// ---------------------------------------------------------------- ภาพรวม
function overview() {
  const st = S.B.settings, L = live(), n = S.B.people.length, emp = byEmp();
  const left = st.deadline ? Math.round((Date.parse(st.deadline) - Date.parse(S.B.today)) / 864e5) : null;
  const kpi = (href, cls, l, v, d) => `<a class="kpi" href="${href}"><div class="ico ${cls}"><svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></div><div><div class="kpi-l">${l}</div><div class="kpi-v">${v}</div><div class="kpi-d">${d}</div></div></a>`;
  const sentAny = emp.size;
  const forms = A.FORMS.map(f => {
    const xs = L.filter(x => x.form === f.key), wait = xs.filter(x => x.status === "submitted").length, rej = xs.filter(x => x.status === "rejected").length;
    const pc = n ? Math.round(xs.length / n * 100) : 0;
    return `<div class="pcx-it"><div class="h"><a href="#/list" data-form="${f.key}">${esc(f.title)}</a><span>${xs.length} คน${f.pvd ? "" : ` · ${pc}%`}</span></div>
      <div class="pcx-mini">${wait ? `<span class="chip chip-blue">รอตรวจ ${wait}</span> ` : ""}${rej ? `<span class="chip chip-red">ส่งกลับ ${rej}</span> ` : ""}${f.pvd ? "ทำต่อใน Akara Fund › แบบฟอร์มกองทุน" : (S.B.settings.closed || []).includes(f.key) ? "ปิดรับ" : ""}</div>
      ${f.pvd ? "" : `<div class="pcx-prog"><i style="width:${pc}%"></i></div>`}</div>`;
  }).join("");
  render(`${head("HR Self-Service", `อัปเดตข้อมูลประจำปี ${esc(st.cycle)}`, `พนักงานส่งเองที่ <a href="/connect/" target="_blank">/connect</a> · เข้าด้วยรหัสพนักงาน + เลขบัตร 5 ตัวท้าย`,
      `<button class="btn" id="bCopy">คัดลอกลิงก์ + ข้อความประกาศ</button>`)}
    <div class="kpis">
      ${kpi("#/settings", "", "กำหนดส่ง", st.deadline ? A.thDate(st.deadline) : "ไม่กำหนด", left == null ? "" : left < 0 ? "ปิดรับแล้ว" : left === 0 ? "วันนี้วันสุดท้าย" : `เหลือ ${left} วัน`)}
      ${kpi("#/people", "ico-gold", "พนักงานที่ส่งแล้ว (อย่างน้อย 1 เรื่อง)", `${sentAny} / ${n}`, `${n ? Math.round(sentAny / n * 100) : 0}% ของพนักงานที่ยังทำงาน`)}
      ${kpi("#/list", "", "รอ HR ตรวจ", L.filter(x => x.status === "submitted" && !x.fund_sub_id).length, "ผู้รับผลประโยชน์บริษัท + ล.ย.01")}
      ${kpi("#/login", "ico-red", "เข้าระบบไม่ได้", S.B.people.filter(p => !p.login).length, "ยังไม่มีเลขบัตรในระบบ — ตั้งให้ได้")}
    </div>
    <div class="two"><div class="card"><div class="card-h"><div><div class="card-t">แต่ละเรื่อง</div><div class="card-s">นับฉบับล่าสุดต่อคน (ส่งใหม่ = แทนฉบับเดิม)</div></div></div><div class="card-b">${forms}</div></div>
      <div class="card"><div class="card-h"><div><div class="card-t">ส่งล่าสุด</div></div></div><div class="card-b">
        ${L.slice(0, 12).map(x => `<div class="log-i click" data-id="${x.id}" style="cursor:pointer"><span class="d"></span><div><b>${esc(x.emp_name)}</b> · ${esc(short[x.form])} ${chip(x.status)}<div class="pcx-mini">${tsTH(x.submitted_at)}</div></div></div>`).join("") || `<div class="empty">ยังไม่มีใครส่ง</div>`}</div></div></div>`);
  $("#bCopy").onclick = () => {
    const url = `${location.origin}/connect/`;
    const txt = `📣 อัปเดตข้อมูลประจำปี ${st.cycle}\nพนักงานทุกคนกรุณาตรวจ/อัปเดต: ผู้รับผลประโยชน์สวัสดิการบริษัท · ค่าลดหย่อนภาษี (ล.ย.01 พร้อมแนบหลักฐาน) · กองทุนสำรองเลี้ยงชีพ (สมัคร/เปลี่ยนอัตราสะสม/เปลี่ยนผู้รับผลประโยชน์)\n👉 ${url}\nเข้าด้วยรหัสพนักงาน + เลขบัตรประชาชน 5 ตัวท้าย${st.deadline ? `\n⏰ ภายใน ${A.thDate(st.deadline)}` : ""}\n${st.aia_note || ""}`;
    navigator.clipboard.writeText(txt).then(() => toast("คัดลอกแล้ว — วางใน LINE / อีเมลได้เลย", "success"));
  };
  wireOpen(); document.querySelectorAll("[data-form]").forEach(a => a.onclick = () => { S.form = a.dataset.form; });
}
const wireOpen = () => document.querySelectorAll("[data-id]").forEach(r => r.onclick = e => { if (!e.target.closest("a,button")) openSub(+r.dataset.id); });

// ---------------------------------------------------------------- คำขอทั้งหมด
function list() {
  const q = S.q.trim().toLowerCase();
  const rows = S.L.filter(x => (!S.form || x.form === S.form) && (S.st === "all" || (S.st === "live" ? x.status !== "cancelled" : S.st === "missing" ? missOf(x).length > 0 : x.status === S.st))
    && (!q || `${x.emp_code} ${x.emp_name} ${x.department}`.toLowerCase().includes(q)));
  render(`${head("คำขอ", "คำขอทั้งหมด", `${rows.length} รายการ · คลิกแถวเพื่อดูรายละเอียด ไฟล์แนบ และพิมพ์แบบฟอร์ม`,
      `<button class="btn" id="bXls">Excel ล.ย.01</button><button class="btn" id="bXlsB">Excel ผู้รับผลประโยชน์</button>`)}
    <div class="card"><div class="card-h" style="flex-wrap:wrap;gap:10px">
      <div class="seg" id="segF">${[["", "ทุกเรื่อง"], ...A.FORMS.map(f => [f.key, short[f.key]])].map(([k, t]) => `<button data-v="${k}" class="${S.form === k ? "on" : ""}">${t}</button>`).join("")}</div>
      <div class="seg" id="segS">${[["live", "ฉบับล่าสุด"], ["submitted", "รอตรวจ"], ["rejected", "ส่งกลับ"], ["accepted", "รับแล้ว"], ["missing", "ค้างเอกสาร"], ["all", "ทั้งหมด"]].map(([k, t]) => `<button data-v="${k}" class="${S.st === k ? "on" : ""}">${t}</button>`).join("")}</div>
      <div class="search"><input class="inp" id="q" placeholder="ค้นหา ชื่อ / รหัส / แผนก" value="${esc(S.q)}"></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>พนักงาน</th><th>เรื่อง</th><th>รายละเอียด</th><th>ส่งเมื่อ</th><th>สถานะ</th></tr></thead><tbody>
    ${rows.map(x => `<tr class="click" data-id="${x.id}" style="cursor:pointer"><td class="muted">${x.id}</td><td><b>${esc(x.emp_name)}</b><div class="pcx-mini">${esc(x.emp_code)} · ${esc(x.department || "")}</div></td>
      <td>${esc(short[x.form])}</td><td class="small">${summary(x)}</td><td class="small">${tsTH(x.submitted_at)}</td><td>${chip(x.status)}${x.hr_note && x.status === "rejected" ? `<div class="pcx-mini">${esc(x.hr_note)}</div>` : ""}</td></tr>`).join("")
      || `<tr><td colspan="6" class="empty">ไม่มีรายการ</td></tr>`}</tbody></table></div></div>`);
  $("#segF").onclick = e => { const b = e.target.closest("button"); if (b) { S.form = b.dataset.v; list(); } };
  $("#segS").onclick = e => { const b = e.target.closest("button"); if (b) { S.st = b.dataset.v; list(); } };
  $("#q").oninput = e => { S.q = e.target.value; clearTimeout(S.t); S.t = setTimeout(() => { list(); const i = $("#q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $("#bXls").onclick = xlsLy; $("#bXlsB").onclick = xlsBen;
  wireOpen();
}
// ล.ย.01 ที่ยังขาดไฟล์หลักฐาน (พนักงานส่งยอดก่อน — user 2026-12-14)
const missOf = x => x.form === "ly01" && x.status !== "cancelled" ? A.lyMissing(x.payload || {}, x.payload?.files, S.B.settings.ly_off || []) : [];
function summary(x) {
  const p = x.payload || {};
  if (p.beneficiaries && x.form !== "pvd_rate") return esc(p.beneficiaries.map(b => `${b.name} (${b.relation}) ${b.percent}%`).join(" · ")) + (p.rate ? ` · สะสม ${p.rate}% · ${esc(p.policy || "")}` : "");
  if (x.form === "pvd_rate") return `อัตราใหม่ ${p.rate}%`;
  if (x.form === "ly01") { const c = A.lyClaimed(p), m = missOf(x);
    return `${c.length} รายการ · ~${money(A.lyEstimate(p))} · แนบ ${x.files} ไฟล์${m.length ? ` <span class="chip chip-red" title="${esc(m.map(k => A.LY[k].label).join(" · "))}">ค้างเอกสาร ${m.length}</span>` : ""}`; }
  return "";
}

// ---------------------------------------------------------------- รายละเอียด
async function openSub(id) {
  let X; try { X = await rpc("af_get", { p_id: id }); } catch (e) { return toast(e.message, "error"); }
  const p = X.payload || {}, e = S.E.get(X.emp_code) || {}, def = A.FORMS.find(f => f.key === X.form);
  let body = "";
  if (p.beneficiaries) body += `<div class="card"><div class="card-h"><div class="card-t">ผู้รับผลประโยชน์</div></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ชื่อ-นามสกุล</th><th>ความสัมพันธ์</th><th class="r">ส่วนแบ่ง</th></tr></thead><tbody>
    ${p.beneficiaries.map(b => `<tr><td>${esc(b.name)}</td><td>${esc(b.relation)}</td><td class="r"><b>${b.percent}%</b></td></tr>`).join("")}</tbody></table></div></div>`;
  if (p.rate || p.policy) body += `<div class="card" style="margin-top:14px"><div class="card-b">${p.rate ? `อัตราเงินสะสม <b>${p.rate}%</b>` : ""} ${p.policy ? ` · นโยบาย <b>${esc(p.policy)}</b>` : ""}</div></div>`;
  if (X.form === "ly01") {
    const mm = X.status !== "cancelled" ? A.lyMissing(p, p.files, S.B.settings.ly_off || []) : [];
    if (mm.length) body += `<div style="margin-bottom:14px;padding:12px 14px;border-radius:12px;background:var(--amber-100);color:var(--ink)"><div><b style="color:var(--amber-600)">ค้างเอกสาร ${mm.length} รายการ</b> — ${esc(mm.map(k => A.LY[k].label).join(" · "))} · พนักงานส่งยอดไว้ก่อน จะแนบแล้วส่งฉบับใหม่ภายหลัง</div></div>`;
    const it = p.items || {}, mar = A.MARITAL.find(([k]) => k === p.marital)?.[1] || "-";
    const fby = k => X.files.filter(f => f.item === k);
    const fid = v => { const d = String(v || "").replace(/\D/g, ""); return d.length === 13 ? `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}` : d; };
    const sub = k => { const x = A.LY[k];                     // รายละเอียดที่พนักงานกรอก (บุตร/บิดามารดา/หลายรายการ)
      if (x.kind === "children") { const c = A.childAllow(p.children, A.lyYearCE(p));
        return (p.children || []).map((ch, i) => `<div class="pcx-mini">${c.rows[i].order || "-"}. ${esc(ch.name)} · เกิด ${esc(A.thDate(ch.dob))} · ${esc(fid(ch.id))}${ch.study ? " · กำลังศึกษา" : ""} → <b>${c.rows[i].amount ? money(c.rows[i].amount) : esc(c.rows[i].why || "ไม่ได้สิทธิ์")}</b></div>`).join(""); }
      if (x.kind === "parents") return (it.parents || []).map(q => `<div class="pcx-mini">${esc(A.PARENT_SHORT[q.rel] || q.rel)} · ${esc(q.name || "")} · ${esc(fid(q.id))}</div>`).join("");
      if (x.kind === "lines") return (p.lines?.[k] || []).map(q => `<div class="pcx-mini">${esc(q.name)}${q.ref ? ` · ${esc(q.ref)}` : ""} · <b>${money(q.amount)}</b></div>`).join("");
      return ""; };
    const line = k => { const x = A.LY[k];
      const val = x.kind === "count" ? `${it[k]} คน` : money(A.lyAmount(p, k));
      return `<div class="pcx-it"><div class="h"><span>${esc(x.label)}</span><span>${esc(val)}</span></div>${sub(k)}
        <div class="pcx-mini" style="margin:4px 0 8px">ต้องแนบ: ${esc(x.docs.join(" · "))}</div>
        <div class="pcx-files">${fby(k).map(f => `<a class="pcx-file" href="${esc(f.url)}" target="_blank" rel="noopener"><div class="th" ${f.ctype.startsWith("image/") ? `style="background-image:url('${esc(f.url)}')"` : ""}>${f.ctype.startsWith("image/") ? "" : "📄"}</div><div title="${esc(f.name)}">${esc(f.name)}</div></a>`).join("") || `<span class="chip chip-red">ไม่มีไฟล์</span>`}</div></div>`; };
    const cur = p.cur_mode === "other" ? A.addrText(p.cur_addr) : p.cur_mode === "same" ? "เหมือนทะเบียนบ้าน" : "-";
    body += `<div class="card"><div class="card-b"><div class="grid-f">
        <div><span class="pcx-mini">เลขประจำตัวผู้เสียภาษี</span><div><b>${esc(fid(p.tax_id))}</b></div></div><div><span class="pcx-mini">โทรศัพท์</span><div><b>${esc(p.phone || "-")}</b></div></div>
        <div><span class="pcx-mini">สถานภาพ</span><div><b>${esc(mar)}</b>${p.marital === "married" ? ` · คู่สมรส${p.spouse_income === "no" ? "ไม่มี" : "มี"}เงินได้ ${esc(p.spouse_name || "")}` : ""}</div></div>
        <div><span class="pcx-mini">บุตรรวม</span><div><b>${esc(p.children_total || "-")}</b></div></div>
        <div><span class="pcx-mini">ที่อยู่ตามทะเบียนบ้าน</span><div class="small">${esc(A.addrText(p.addr) || "-")}</div></div><div><span class="pcx-mini">ที่อยู่ปัจจุบัน</span><div class="small">${esc(cur)}</div></div></div></div></div>
      <div class="card" style="margin-top:14px"><div class="card-h"><div><div class="card-t">รายการลดหย่อน</div><div class="card-s">ประมาณ ${money(A.lyEstimate(p))} บาท (ไม่รวมส่วนตัว/ประกันสังคม/PVD) · คลิกไฟล์เพื่อเปิด (ลิงก์ใช้ได้ 1 ชม.)</div></div></div>
        <div class="card-b">${A.lyClaimed(p).map(line).join("") || `<div class="empty">ไม่ได้ใช้สิทธิ์รายการใด</div>`}</div></div>`;
  }
  const fund = X.fund;
  const acts = X.status === "cancelled" ? `<span class="muted small">ฉบับนี้ถูกแทนด้วยฉบับใหม่</span>`
    : fund ? `<a class="btn btn-p" href="/fund/?fund=${fund.id}#/forms" target="_blank">เปิดใน Akara Fund (คำขอ #${fund.id}) →</a>`
    : W() ? `${X.status !== "rejected" ? `<button class="btn" data-a="rejected">ส่งกลับให้แก้</button>` : ""}${X.status !== "accepted" ? `<button class="btn btn-p" data-a="accepted">รับเรื่อง ✓</button>` : `<button class="btn" data-a="submitted">ยกเลิกการรับเรื่อง</button>`}` : "";
  $("#fxDrawer").innerHTML = `<div class="dr-bg" data-x></div><div class="dr">
    <div class="dr-h"><button class="x" data-x>×</button><div class="t">${esc(X.emp_name)}</div>
      <div class="s">${esc(X.emp_code)} · ${esc(X.department || "")} · ${esc(def?.title || X.form)} · #${X.id}</div>
      <div class="dr-stats"><div><span>ส่งเมื่อ</span><b style="font-size:14px">${tsTH(X.submitted_at)}</b></div><div><span>สถานะ</span><b style="font-size:14px">${esc(A.STATUS_TH[fund?.status || X.status] || X.status)}</b></div>
        <div><span>วันเริ่มงาน</span><b style="font-size:14px">${e.join ? A.thDate(e.join) : "-"}</b></div><div><span>${X.updated_by_name ? "ล่าสุดโดย" : "ปีข้อมูล"}</span><b style="font-size:14px">${esc(X.updated_by_name || X.cycle)}</b></div></div></div>
    <div class="dr-b">${X.status === "rejected" && X.hr_note ? `<div class="card al red" style="margin-bottom:14px"><div class="card-b"><b>ส่งกลับแล้ว:</b> ${esc(X.hr_note)}</div></div>` : ""}${body}</div>
    <div class="dr-f"><button class="btn" data-p>พิมพ์แบบฟอร์ม</button><span style="flex:1"></span>${acts}</div></div>`;
  const close = () => { $("#fxDrawer").innerHTML = ""; };
  $("#fxDrawer").querySelectorAll("[data-x]").forEach(b => b.onclick = close);
  $("#fxDrawer [data-p]").onclick = () => {
    const base = { id: X.id, emp_code: X.emp_code, emp_name: X.emp_name, department: X.department, submitted_at: X.submitted_at, payload: p };
    if (X.form === "benef_co") return printDocs(`FM-028 ${X.emp_code}`, fm028(base));
    if (X.form === "ly01") return printDocs(`ล.ย.01 ${X.emp_code}`, ly01(base, X.files));
    printSubmission({ ...base, id: fund?.id, form_type: "pvd", status: fund?.status || "submitted", payload: { ...p, requests: [A.PVD_REQ[X.form]] } });
  };
  $("#fxDrawer").querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
    const st = b.dataset.a;
    const go = async note => { await rpc("af_set_status", { p_id: X.id, p_status: st, p_note: note || null });
      if (st === "accepted") fileInBackground(`af:${X.id}`, toast);      // PDF เข้าแฟ้มพนักงาน (สารบรรณ › แฟ้มพนักงาน)
      toast(st === "accepted" ? (X.form === "benef_co" ? "รับเรื่องแล้ว — ลงนามช่องพยาน / ผู้รับรองด้วยลายเซ็นของคุณ" : "รับเรื่องแล้ว") : st === "rejected" ? "ส่งกลับแล้ว — พนักงานเห็นเหตุผลในหน้า HR Self-Service" : "เปลี่ยนสถานะแล้ว", "success");
      close(); await load(); route(); };
    if (st !== "rejected") return go().catch(e => toast(e.message, "error"));
    modal("ส่งกลับให้แก้ไข", `<label class="fld"><span>เหตุผล (พนักงานจะเห็นข้อความนี้)</span><textarea class="inp" id="rNote" style="height:90px;padding:10px" placeholder="เช่น หนังสือรับรองเบี้ยประกันไม่ใช่ปีนี้ / รูปอ่านไม่ออก"></textarea></label>`, "ส่งกลับ",
      async m => { const n = m.querySelector("#rNote").value.trim(); if (!n) { toast("กรุณาใส่เหตุผล", "error"); return false; } await go(n); });
  });
}

// ---------------------------------------------------------------- รายคน
function people() {
  const emp = byEmp(), q = S.pq.trim().toLowerCase();
  const miss = { benef_co: "ยังไม่ส่งผู้รับผลประโยชน์บริษัท", ly01: "ยังไม่ส่ง ล.ย.01", none: "ยังไม่ส่งอะไรเลย" };
  const rows = S.B.people.filter(p => (!q || `${p.code} ${p.name} ${p.dept}`.toLowerCase().includes(q))
    && (!S.pf || (S.pf === "none" ? !emp.has(p.code) : !(emp.get(p.code) || {})[S.pf])));
  const cell = (p, f) => { const x = (emp.get(p.code) || {})[f]; return x ? `<span class="chip ${ST_CHIP[x.status] || "chip-gray"} click" data-id="${x.id}" style="cursor:pointer">${x.status === "rejected" ? "ส่งกลับ" : x.status === "submitted" ? "รอตรวจ" : "✓"}</span>` : `<span class="muted">—</span>`; };
  render(`${head("พนักงาน", "รายคน · ใครยังไม่ส่ง", `${rows.length} คน (พนักงานที่ยังทำงาน)`, `<button class="btn" id="bXlsP">Excel รายชื่อ</button>`)}
    <div class="card"><div class="card-h" style="flex-wrap:wrap;gap:10px"><div class="seg" id="segP">${[["", "ทุกคน"], ["none", miss.none], ["benef_co", miss.benef_co], ["ly01", miss.ly01]].map(([k, t]) => `<button data-v="${k}" class="${S.pf === k ? "on" : ""}">${t}</button>`).join("")}</div>
      <div class="search"><input class="inp" id="pq" placeholder="ค้นหา ชื่อ / รหัส / แผนก" value="${esc(S.pq)}"></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>พนักงาน</th>${A.FORMS.map(f => `<th style="text-align:center">${esc(short[f.key])}</th>`).join("")}<th>เข้าระบบด้วย</th></tr></thead><tbody>
    ${rows.map(p => `<tr><td><b>${esc(p.name)}</b><div class="pcx-mini">${esc(p.code)} · ${esc(p.dept)}</div></td>${A.FORMS.map(f => `<td style="text-align:center">${cell(p, f.key)}</td>`).join("")}
      <td>${p.login ? `<span class="pcx-mini">${esc(LOGIN_TH[p.login] || p.login)}</span>` : `<a href="#/login" class="chip chip-red">เข้าไม่ได้</a>`}</td></tr>`).join("")}</tbody></table></div></div>`);
  $("#segP").onclick = e => { const b = e.target.closest("button"); if (b) { S.pf = b.dataset.v; people(); } };
  $("#pq").oninput = e => { S.pq = e.target.value; clearTimeout(S.t); S.t = setTimeout(() => { people(); const i = $("#pq"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $("#bXlsP").onclick = () => xls(`PeopleConnect_รายชื่อ_${S.B.settings.cycle}.xlsx`, [["รหัส", "ชื่อ", "แผนก", ...A.FORMS.map(f => short[f.key])],
    ...rows.map(p => [p.code, p.name, p.dept, ...A.FORMS.map(f => { const x = (emp.get(p.code) || {})[f.key]; return x ? A.STATUS_TH[x.status] || x.status : ""; })])]);
  wireOpen();
}

// ---------------------------------------------------------------- เข้าระบบไม่ได้
// เข้าระบบไม่ได้ (user 2026-12-03 "HR รีเซ็ตได้อย่างไร"): ไม่มีเลข · ใช้เลขที่ HR ตั้ง · ถูกล็อก (ผิด 8 ครั้ง) แสดงเสมอ —
// ค้นหาได้ทุกคน เผื่อเลขในทะเบียนผิด ตั้ง 5 ตัวท้ายใหม่ทับได้ · ตั้ง/ล้าง/ปลดล็อก = ลบประวัติใส่ผิดของคนนั้น
function loginPage() {
  const q = S.lq.trim().toLowerCase();
  const no = S.B.people.filter(p => !p.login), lock = S.B.people.filter(p => p.locked);
  const base = S.B.people.filter(p => p.locked || !p.login || p.login === "hr");
  const show = (q ? S.B.people.filter(p => `${p.code} ${p.name}`.toLowerCase().includes(q)) : base)
    .sort((x, y) => (y.locked - x.locked) || (!!x.login - !!y.login));
  render(`${head("พนักงาน", "เข้าระบบไม่ได้", `${no.length} คนยังไม่มีเลข (ส่วนใหญ่ = พนักงานใหม่ที่ยังไม่ขึ้น ภ.ง.ด.1 / ชาวต่างชาติ)${lock.length ? ` · <b style="color:var(--red,#B3261E)">${lock.length} คนถูกล็อก</b>` : ""}`)}
    <div class="card"><div class="card-h"><div class="card-s">พนักงานแจ้งว่าเข้าไม่ได้: ค้นหาชื่อ/รหัส → ถ้าถูกล็อก (ใส่ผิดเกิน 8 ครั้ง) กด “ปลดล็อก” · ถ้าเลขในระบบผิด/ไม่มี ใส่ 5 ตัวท้ายที่ถูกแล้วกดบันทึก
      (ชาวต่างชาติใช้ 5 ตัวท้ายของเลขหนังสือเดินทาง ตัวอักษรได้) · ล้างช่องแล้วบันทึก = กลับไปใช้เลขจากทะเบียน</div>
      <div class="search"><input class="inp" id="lq" placeholder="ค้นหาชื่อ / รหัส (ทุกคน)" value="${esc(S.lq)}"></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>พนักงาน</th><th>สัญชาติ</th><th>เริ่มงาน</th><th>ใช้เลขจาก</th><th>5 ตัวท้าย</th></tr></thead><tbody>
    ${show.slice(0, 200).map(p => `<tr><td><b>${esc(p.name)}</b><div class="pcx-mini">${esc(p.code)} · ${esc(p.dept)}</div></td><td>${esc(p.nat || "")}</td><td class="small">${p.join ? A.thDate(p.join) : ""}</td>
      <td>${p.login ? `<span class="chip ${p.login === "hr" ? "chip-gold" : "chip-gray"}">${esc(LOGIN_TH[p.login] || p.login)}</span>` : `<span class="chip chip-red">ไม่มีเลข</span>`}
        ${p.locked ? `<div style="margin-top:4px"><span class="chip chip-red">🔒 ถูกล็อก</span>${W() ? ` <button class="btn btn-sm" data-unlock="${esc(p.code)}">ปลดล็อก</button>` : ""}</div>` : ""}</td>
      <td>${W() ? `<div style="display:flex;gap:6px"><input class="inp" style="width:110px;letter-spacing:.15em" maxlength="5" data-code="${esc(p.code)}" placeholder="${p.login === "hr" ? "ตั้งแล้ว" : "เช่น 12345"}"><button class="btn btn-sm" data-save="${esc(p.code)}">บันทึก</button></div>` : p.login === "hr" ? "ตั้งแล้ว" : "—"}</td></tr>`).join("")
      || `<tr><td colspan="5" class="empty">${q ? "ไม่พบ" : "ทุกคนเข้าระบบได้แล้ว 🎉"}</td></tr>`}</tbody></table></div></div>`);
  $("#lq").oninput = e => { S.lq = e.target.value; clearTimeout(S.t); S.t = setTimeout(() => { loginPage(); const i = $("#lq"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  document.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
    const code = b.dataset.save, v = document.querySelector(`input[data-code="${code}"]`).value.trim();
    try { await rpc("af_id_set", { p_emp_code: code, p_last5: v || null }); toast(v ? `ตั้งแล้ว — แจ้ง ${code} ให้ใช้ ${v.toUpperCase()}` : "ล้างแล้ว", "success"); await load(); loginPage(); }
    catch (e) { toast(e.message, "error"); }
  });
  document.querySelectorAll("[data-unlock]").forEach(b => b.onclick = async () => {
    try { await rpc("af_unlock", { p_emp_code: b.dataset.unlock }); toast(`ปลดล็อก ${b.dataset.unlock} แล้ว — ให้พนักงานลองเข้าใหม่`, "success"); await load(); loginPage(); }
    catch (e) { toast(e.message, "error"); }
  });
}

// ---------------------------------------------------------------- ตั้งค่า
function settingsPage() {
  const st = S.B.settings, dis = W() ? "" : "disabled";
  render(`${head("ระบบ", "ตั้งค่า", "ปีข้อมูล · กำหนดส่ง · เปิด/ปิดรับ · ข้อความหมายเหตุ · รายการ ล.ย.01 ที่ใช้ปีนี้")}
    <div class="two"><div class="card"><div class="card-b" style="display:grid;gap:14px">
      <label class="fld"><span>ปีข้อมูล / ปีภาษีที่แจ้ง (พ.ศ.)</span><input class="inp" id="sCycle" type="number" value="${esc(st.cycle)}" ${dis}></label>
      <label class="fld"><span>กำหนดส่ง (หลังวันนี้ปิดรับอัตโนมัติ)</span><input class="inp" id="sDl" type="date" value="${esc(st.deadline || "")}" ${dis}></label>
      <label class="fld"><span>วันที่มีผล — เปลี่ยนอัตราเงินสะสมกองทุนสำรองฯ (แสดงในฟอร์มและพิมพ์ในแบบ FM-020)</span><input class="inp" id="sEff" type="date" value="${esc(st.pvd_effective || "")}" ${dis}></label>
      <label class="fld"><span>ข้อความหมายเหตุหน้าแรก (AIA)</span><textarea class="inp" id="sAia" style="height:70px;padding:10px" ${dis}>${esc(st.aia_note)}</textarea></label>
      <label class="fld"><span>ช่องทางติดต่อ HR (แสดงเมื่อปิดรับ/มีปัญหา)</span><input class="inp" id="sCt" value="${esc(st.contact)}" ${dis}></label>
      <div class="fld"><span>เปิดรับแต่ละเรื่อง</span>${A.FORMS.map(f => `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-open="${f.key}" ${(st.closed || []).includes(f.key) ? "" : "checked"} ${dis}> ${esc(f.title)}</label>`).join("")}</div>
    </div></div>
    <div class="card"><div class="card-h"><div><div class="card-t">รายการ ล.ย.01 ที่เปิดให้กรอก</div><div class="card-s">วงเงินตามประกาศปีภาษี 2569 — ถ้ากรมสรรพากรยกเลิกรายการใด (เช่น Thai ESG หลังปี 2569) ให้ปิดที่นี่</div></div></div>
      <div class="card-b">${A.LY_ITEMS.filter(A.LY_INPUT).map(x => `<label style="display:flex;gap:8px;align-items:flex-start;padding:4px 0"><input type="checkbox" data-ly="${x.key}" ${(st.ly_off || []).includes(x.key) ? "" : "checked"} ${dis}><span>${esc(x.label)} <span class="pcx-mini">${esc(x.cap)}</span></span></label>`).join("")}</div></div></div>
    ${W() ? `<div style="margin-top:16px;text-align:right"><button class="btn btn-p" id="sSave">บันทึก</button></div>` : ""}
    ${extCard(st)}`);
  wireExt();
  $("#sSave") && ($("#sSave").onclick = async () => {
    const v = { cycle: +$("#sCycle").value, deadline: $("#sDl").value || null, pvd_effective: $("#sEff").value || null, aia_note: $("#sAia").value, contact: $("#sCt").value,
      closed: [...document.querySelectorAll("[data-open]")].filter(c => !c.checked).map(c => c.dataset.open),
      ly_off: [...document.querySelectorAll("[data-ly]")].filter(c => !c.checked).map(c => c.dataset.ly) };
    try { S.B.settings = await rpc("af_settings_save", { p_settings: v }); toast("บันทึกแล้ว", "success"); await load(); }
    catch (e) { toast(e.message, "error"); }
  });
}
// เปิดรับรายคนหลังกำหนดส่ง (user 2026-12-21: บางคนเพิ่งอยากเข้า) — คนอื่นยังปิด · ฟอร์มที่ปิดรายเรื่องยังปิด
function extCard(st) {
  const ext = Object.entries(st.extend || {}).sort((a, b) => a[0].localeCompare(b[0])), today = S.B.today;
  const pName = c => S.B.people.find(p => p.code === c)?.name || "";
  const plus7 = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
  return `<div class="card" style="margin-top:16px"><div class="card-h"><div><div class="card-t">เปิดรับรายคน (หลังกำหนดส่ง)</div>
      <div class="card-s">ให้เฉพาะคนที่ระบุส่ง/แก้ได้ถึงวันที่กำหนด — คนอื่นยังปิดรับ · คนที่ HR ส่งกลับให้แก้ ส่งใหม่ได้เองอยู่แล้ว</div></div></div>
    <div class="card-b">
      ${W() ? `<div style="display:grid;grid-template-columns:2fr 1fr 2fr auto;gap:8px;align-items:end">
        <label class="fld"><span>พนักงาน (รหัสหรือชื่อ)</span><input class="inp" id="xCode" list="xPeople" autocomplete="off" placeholder="AKR… หรือชื่อ"></label>
        <datalist id="xPeople">${S.B.people.map(p => `<option value="${esc(p.code)}">${esc(p.name)} · ${esc(p.dept || "")}</option>`).join("")}</datalist>
        <label class="fld"><span>ส่งได้ถึง</span><input class="inp" id="xUntil" type="date" min="${esc(today)}" value="${esc(plus7)}"></label>
        <label class="fld"><span>หมายเหตุ</span><input class="inp" id="xNote" placeholder="เช่น ขอเข้าภายหลัง"></label>
        <button class="btn btn-p" id="xAdd">เปิดให้</button></div>` : ""}
      ${ext.length ? `<div class="tbl-wrap" style="margin-top:12px"><table class="tbl"><thead><tr><th>พนักงาน</th><th>ส่งได้ถึง</th><th>หมายเหตุ</th><th>เปิดโดย</th>${W() ? "<th></th>" : ""}</tr></thead><tbody>
        ${ext.map(([c, x]) => `<tr><td><b>${esc(c)}</b> ${esc(pName(c))}</td><td>${esc(A.thDate(x.until))}${x.until < today ? ` <span class="pcx-mini">หมดแล้ว</span>` : ""}</td>
          <td>${esc(x.note || "")}</td><td class="pcx-mini">${esc(x.by || "")}</td>${W() ? `<td><button class="btn btn-sm" data-xdel="${esc(c)}">ยกเลิก</button></td>` : ""}</tr>`).join("")}
        </tbody></table></div>` : `<div class="pcx-mini" style="margin-top:10px">ยังไม่มีใครเปิดรายคน</div>`}
    </div></div>`;
}
function wireExt() {
  const save = async (code, until, note) => {
    try { S.B.settings.extend = await rpc("af_extend_set", { p_emp_code: code, p_until: until, p_note: note }); toast(until ? `เปิดให้ ${code} ถึง ${A.thDate(until)} แล้ว` : `ยกเลิก ${code} แล้ว`, "success"); settingsPage(); }
    catch (e) { toast(e.message, "error"); }
  };
  $("#xAdd") && ($("#xAdd").onclick = () => {
    const v = $("#xCode").value.trim(), q = v.toLowerCase();
    const p = S.B.people.find(x => x.code === v.toUpperCase()) || (q.length >= 2 ? S.B.people.filter(x => x.name.toLowerCase().includes(q)) : []).find((x, i, a) => a.length === 1);
    if (!p) return toast("ไม่พบพนักงาน — พิมพ์รหัส หรือเลือกจากรายการ", "error");
    if (!$("#xUntil").value) return toast("เลือกวันที่", "error");
    save(p.code, $("#xUntil").value, $("#xNote").value.trim());
  });
  document.querySelectorAll("[data-xdel]").forEach(b => b.onclick = () => save(b.dataset.xdel, null, null));
}
async function logPage() {
  const rows = await rpc("af_log_list", { p_limit: 400 });
  render(`${head("ระบบ", "ประวัติ", "พนักงานเข้าระบบ/ส่ง · HR เปิดดู/รับเรื่อง/ส่งกลับ/ตั้งค่า")}
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>เวลา</th><th>ผู้ทำ</th><th>พนักงาน</th><th>รายละเอียด</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td class="small">${tsTH(x.at)}</td><td>${esc(x.by_name || "")}</td><td>${esc(x.emp_code || "")}</td><td class="small">${esc(x.detail || "")}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">ยังไม่มีประวัติ</td></tr>`}</tbody></table></div></div>`);
}

// ---------------------------------------------------------------- Excel
function xls(name, aoa) {
  const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
  ws["!cols"] = aoa[0].map((_, i) => ({ wch: Math.min(40, Math.max(10, ...aoa.slice(0, 200).map(r => String(r[i] ?? "").length + 2))) }));
  XLSX.utils.book_append_sheet(wb, ws, "data"); XLSX.writeFile(wb, name);
}
// ล.ย.01 ฉบับล่าสุดต่อคน → แถวละคน คอลัมน์ละรายการ (ไว้คีย์ระบบเงินเดือน)
function xlsLy() {
  const xs = live().filter(x => x.form === "ly01"), items = A.LY_ITEMS.filter(A.LY_INPUT);
  if (!xs.length) return toast("ยังไม่มี ล.ย.01", "error");
  const pl = l => (l || []).map(q => `${q.name}${q.ref ? ` (${q.ref})` : ""} ${q.amount}`).join(" · ");
  xls(`ล.ย.01_${S.B.settings.cycle}.xlsx`, [["รหัส", "ชื่อ", "แผนก", "เลขผู้เสียภาษี", "โทรศัพท์", "ที่อยู่ตามทะเบียนบ้าน", "ที่อยู่ปัจจุบัน", "สถานภาพ", "คู่สมรสมีเงินได้", "บุตรรวม",
      ...items.map(x => x.label), "รวมโดยประมาณ", "รายละเอียด (บุตร · บิดามารดา · กรมธรรม์/กองทุน/ธนาคาร/ผู้รับบริจาค)", "ไฟล์แนบ", "ค้างเอกสาร", "สถานะ", "ส่งเมื่อ"],
    ...xs.map(x => { const p = x.payload, it = p.items || {}, c = A.lyClaimed(p);
      const det = [(p.children || []).length ? `บุตร: ${p.children.map(ch => `${ch.name} ${ch.dob} ${ch.id}`).join(" · ")}` : "",
        (it.parents || []).length ? `บิดามารดา: ${it.parents.map(q => `${A.PARENT_SHORT[q.rel] || q.rel} ${q.name} ${q.id}`).join(" · ")}` : "",
        ...Object.entries(p.lines || {}).map(([k, l]) => `${A.LY[k]?.label || k}: ${pl(l)}`)].filter(Boolean).join("\n");
      return [x.emp_code, x.emp_name, x.department, p.tax_id || "", p.phone || "", A.addrText(p.addr), p.cur_mode === "other" ? A.addrText(p.cur_addr) : p.cur_mode === "same" ? "เหมือนทะเบียนบ้าน" : "",
        A.MARITAL.find(([k]) => k === p.marital)?.[1] || "", p.marital === "married" ? (p.spouse_income === "no" ? "ไม่มี" : "มี") : "", p.children_total || "",
        ...items.map(i => !c.includes(i.key) ? "" : i.kind === "count" ? +it[i.key] : A.lyAmount(p, i.key)),
        A.lyEstimate(p), det, x.files, missOf(x).map(k => A.LY[k].label).join(" · "), A.STATUS_TH[x.status] || x.status, tsTH(x.submitted_at)]; })]);
}
function xlsBen() {
  const xs = live().filter(x => x.form === "benef_co" || x.form === "pvd_benef" || x.form === "pvd_apply");
  if (!xs.length) return toast("ยังไม่มีข้อมูลผู้รับผลประโยชน์", "error");
  const aoa = [["รหัส", "ชื่อ", "แผนก", "เรื่อง", "ลำดับ", "ผู้รับผลประโยชน์", "ความสัมพันธ์", "%", "สถานะ", "ส่งเมื่อ"]];
  for (const x of xs) (x.payload.beneficiaries || []).forEach((b, i) => aoa.push([x.emp_code, x.emp_name, x.department, short[x.form], i + 1, b.name, b.relation, b.percent, A.STATUS_TH[x.status] || x.status, tsTH(x.submitted_at)]));
  xls(`ผู้รับผลประโยชน์_${S.B.settings.cycle}.xlsx`, aoa);
}

boot();

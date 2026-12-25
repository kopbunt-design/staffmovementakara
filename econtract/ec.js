// ============================================================================
// Akara Contract — สัญญาจ้างงาน AKR-OHR-FM-006 เว็บแยก /econtract (user 2026-12-25; เดิมหน้า empcontract ในระบบ HR)
//   #/overview  สิ่งที่ต้องทำต่อ (ขั้นต่อไปของทุกสัญญา + ปุ่มลัด) · #/list ทั้งหมด · #/sign รอฉันลงนาม
//   #/employee  ให้พนักงานเซ็น (ลิงก์ LINE / แท็บเล็ต) · #/c/<id> หน้าสัญญา · #/new · #/tablets จับคู่แท็บเล็ต · #/settings แบบอีเมล
//   ข้อมูล: emp_contracts (REST) · ec_signers / ec_submit / ec_sign / ec_reject / ec_sign_link (rpc.py)
//           ec_emp_* (econtract.py — พนักงานเซ็นออนไลน์ + รหัส 5 หลัก) · ห้าม import js/app.js (index.html ใช้ import map → /fund/app-shim.js)
// ============================================================================
import { supabase } from "../js/supabase-config.js";
import { initShim } from "../fund/app-shim.js";
import { renderMail, mailList, downloadEml } from "../js/hr-letters.js";
import { tplEditorHTML, wireTplEditor } from "../js/mail-templates.js";
import { contractHTML, LOC, probationEnd, thLong, idValid } from "../js/emp-contract-doc.js";
import { readIdCard, readRegion, complete } from "../js/idcard-read.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = s => document.querySelector(s);
const money = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const thDT = iso => iso ? new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "";
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const daysTo = d => d ? Math.round((Date.parse(String(d).slice(0, 10)) - Date.parse(today())) / 864e5) : null;
const ini = n => String(n || "").replace(/^(นาย|นางสาว|นาง)\s*/, "").trim().replace(/^[เแโใไ]/, "").slice(0, 1) || "?";
const who = r => `${r.title_th || ""}${r.name_th || ""}`;
const svg = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const I = {
  draft: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  wait: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  emp: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
  done: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.3 2.3 4.7-4.8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  tab: '<rect x="4" y="2" width="16" height="20" rx="2.5"/><path d="M11 18h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const DEFAULT_MAIL = [{ key: "ec_sign", label: "ขอลงนามสัญญาจ้าง", subject: "[ขอลงนาม] สัญญาจ้างงาน — {{person}}", html: `<p>มีสัญญาจ้างงานรอลงนามจากท่าน: {{person}} · {{kind}}</p><p><a href="{{link}}">เปิดสัญญา</a></p>` }];
const MAIL_TO = { ec_sign: "ผู้แทนบริษัท ({{link}} = ลิงก์ลงนามไม่ต้อง login) และพยาน (ลิงก์เข้าระบบ) — ส่งแยกฉบับ", ec_signed: "HR คนที่ส่งลงนาม", ec_rejected: "HR คนที่ส่งลงนาม" };

const S = { user: null, perms: new Set(), rows: [], signers: [], emp: {}, mailCfg: { mode: "outlook" }, mailTpl: [], positions: [], q: "", f: "all", tplKey: "ec_sign" };
const can = p => S.perms.has(p);
const canWrite = () => can("data.empcontract.write");
const nameOf = uid => S.signers.find(s => s.user_id === uid)?.name || "—";
function toast(msg, type = "") {
  const t = document.createElement("div"); t.className = "toast " + (type === "error" ? "err" : type === "success" ? "ok" : ""); t.textContent = msg;
  $("#fxToasts").appendChild(t); setTimeout(() => t.remove(), type === "error" ? 6000 : 3800);
}
const copy = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); toast(msg, "success"); } catch { prompt("คัดลอกข้อความนี้", txt); } };

// ---------------------------------------------------------------- ขั้นตอน + ขั้นต่อไป (หัวใจของหน้า: ทุกสัญญาบอกว่าต้องทำอะไรต่อ)
//   step: 0 ทำสัญญา · 1 ผู้แทนบริษัท · 2 พยาน · 3 พนักงานเซ็น · 4 ส่งมอบ (ลิงก์ดาวน์โหลด + เข้าแฟ้ม)
function flow(r) {
  const e = S.emp[r.id] || {}, d = daysTo(r.start_date), soon = d !== null && d <= 7;
  if (r.status === "cancelled") return { step: -1, key: "cancel", t: "ยกเลิกแล้ว", g: "cancel" };
  if (r.status === "draft") return { step: 0, key: "draft", t: "ร่าง · รอส่งลงนาม", g: "draft", mine: true };
  if (r.status === "rejected") return { step: 0, key: "fix", t: `ส่งกลับแก้ไข${r.reject_reason ? ` · ${r.reject_reason}` : ""}`, g: "draft", bad: true, mine: true };
  if (r.status === "pending") return !r.signed_at ? { step: 1, key: "signer", t: `รอผู้แทนบริษัท · ${nameOf(r.signer_id)}`, g: "company" }
    : { step: 2, key: "witness", t: `รอพยาน · ${nameOf(r.witness_id)}`, g: "company" };
  if (e.stage !== "signed") {
    const t = e.stage === "opened" ? "พนักงานเปิดอ่านแล้ว · ยังไม่เซ็น" : e.stage === "link" ? (e.expired ? "ลิงก์หมดอายุ · ส่งใหม่" : "ส่งลิงก์แล้ว · รอพนักงานเปิด") : "พร้อมให้พนักงานเซ็น";
    return { step: 3, key: e.stage === "link" || e.stage === "opened" ? (e.expired ? "emp_new" : "emp_wait") : "emp_new", t, g: "employee", soon, mine: !e.stage || e.stage === "none" || e.expired };
  }
  if (!e.accepted_at) return { step: 4, key: "accept", t: "พนักงานเซ็นแล้ว · รอ HR รับเรื่อง", g: "deliver", mine: true };
  if (!e.dl) return { step: 4, key: "dl", t: "พนักงานเซ็นแล้ว · ส่งลิงก์ดาวน์โหลด", g: "deliver", mine: true };
  if (!r.emp_code) return { step: 4, key: "code", t: "ใส่รหัสพนักงาน เพื่อเก็บเข้าแฟ้ม", g: "deliver", mine: true };
  return { step: 5, key: "done", t: e.dl_count ? `เสร็จ · พนักงานโหลดแล้ว ${e.dl_count} ครั้ง` : "เสร็จ · ส่งลิงก์โหลดแล้ว", g: "done" };
}
const dots = f => `<span class="ec-dots">${[0, 1, 2, 3, 4].map(i => `<i class="${f.step < 0 ? "" : i < f.step ? "ok" : i === f.step ? (f.bad ? "bad" : "on") : ""}"></i>`).join("")}</span>`;
const mineToSign = () => S.rows.filter(r => r.status === "pending" && ((r.signer_id === S.user?.id && !r.signed_at) || (r.witness_id === S.user?.id && !r.witnessed_at)));

// ---------------------------------------------------------------- โหลด
async function fetchAll(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; }
async function load() {
  const [c, sg, mc, mt, es, dv] = await Promise.all([
    supabase.from("emp_contracts").select("*").order("created_at", { ascending: false }).limit(2000), supabase.rpc("ec_signers"),
    supabase.from("mail_settings").select("*").eq("id", 1).maybeSingle(), supabase.from("mail_templates").select("*").like("key", "ec_%"),
    supabase.rpc("ec_emp_states"), supabase.rpc("ec_kiosk_devices")]);
  if (c.error) throw c.error;
  S.rows = c.data || []; S.signers = sg.data || []; S.emp = es.data || {}; S.devs = (dv.data || []).filter(d => !d.revoked && !d.code);
  if (!mc.error && mc.data) S.mailCfg = mc.data;
  S.mailTpl = !mt.error && mt.data?.length ? mt.data.sort((a, b) => a.key.localeCompare(b.key)) : DEFAULT_MAIL;
}
async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { $("#fxMain").innerHTML = `<div class="card card-b" style="max-width:460px;margin:60px auto;text-align:center"><div class="card-t" style="justify-content:center">กรุณาเข้าสู่ระบบ</div>
      <p class="muted">ใช้บัญชีเดียวกับระบบ HR</p><a class="btn btn-p" href="/">ไปหน้าเข้าสู่ระบบ HR</a></div>`; return; }
  S.user = session.user;
  const { data: perms } = await supabase.rpc("my_permissions");
  S.perms = new Set((perms || []).map(p => typeof p === "string" ? p : p.perm_key || p.key));
  const name = S.user.user_metadata?.full_name || S.user.email || "";
  $("#fxUser").innerHTML = `<div class="av">${esc(ini(name).toUpperCase())}</div><div><b>${esc(name)}</b><span>${canWrite() ? "ทำสัญญาจ้าง" : can("data.empcontract.sign") ? "ผู้ลงนาม" : "ดูอย่างเดียว"}</span></div>`;
  if (!canWrite() && !can("data.empcontract.sign")) { $("#fxMain").innerHTML = `<div class="empty">บัญชีนี้ยังไม่มีสิทธิ์ใช้ Akara Contract — ให้ Admin เพิ่มสิทธิ์ “ทำสัญญาจ้างงาน” หรือ “ลงนามสัญญาจ้างงาน” ที่ User Management</div>`; return; }
  initShim({ user: S.user, perms: S.perms, toast });
  try { await load(); } catch (e) { $("#fxMain").innerHTML = `<div class="card card-b"><b>โหลดข้อมูลไม่สำเร็จ</b><p class="muted">${esc(e.message)}</p></div>`; return; }
  if (!canWrite()) ["navNew", "navKiosk", "navSet"].forEach(id => $("#" + id).style.display = "none"), document.querySelectorAll('#fxNav a[data-r="employee"],#fxNav a[data-r="overview"]').forEach(a => a.style.display = "none");
  fetchAll(() => supabase.from("employees").select("position")).then(x => { S.positions = [...new Set(x.map(e => e.position).filter(Boolean))].sort(); }).catch(() => {});
  // ลิงก์เดิม /?econtract=<id> (อีเมล / กระดิ่ง) ระบบ HR ส่งต่อมาเป็น #/c/<id>
  window.addEventListener("hashchange", route);
  route();
}
function badges() {
  const F = S.rows.map(flow);
  $("#navTodo").textContent = F.filter(f => f.mine).length || "";
  $("#navSign").textContent = mineToSign().length || "";
  $("#navEmp").textContent = F.filter(f => f.g === "employee").length || "";
}
function route() {
  const [r, id] = location.hash.replace(/^#\/?/, "").split("/");
  const page = r || (canWrite() ? "overview" : "sign");
  document.querySelectorAll("#fxNav a[data-r]").forEach(a => a.classList.toggle("on", a.dataset.r === page || (page === "c" && a.dataset.r === "list")));
  badges();
  if (page === "c") return contract(S.rows.find(x => x.id === +id) || null, +id);
  if (page === "new") return canWrite() ? contract(null) : overview();
  ({ overview, list, sign: signPage, employee: employeePage, settings, tablets: tabletsPage }[page] || overview)();
  window.scrollTo(0, 0);
}
const head = (eyebrow, title, sub, actions = "") => `<div class="fx-head"><div><div class="fx-eyebrow">${eyebrow}</div><div class="fx-title">${title}</div><div class="fx-sub">${sub}</div></div><div class="fx-actions">${actions}</div></div>`;
const render = html => { $("#fxMain").innerHTML = html; $("#fxMain").querySelectorAll("[data-open]").forEach(b => b.onclick = e => { if (e.target.closest("[data-q], a")) return; location.hash = `#/c/${b.dataset.open}`; }); wireQuick($("#fxMain")); };
const whoCell = r => `<div class="who"><div class="a">${esc(ini(r.name_th))}</div><div><b>${esc(who(r))}</b><span>${esc(r.position_th || "")}${r.job_level ? ` · ${esc(r.job_level)}` : ""}</span></div></div>`;

// ---------------------------------------------------------------- ปุ่มลัด (ใช้ได้ทั้งหน้าภาพรวม / ให้พนักงานเซ็น / หน้าสัญญา)
const empUrl = t => `${location.origin}/econtract/emp.html?t=${t}`;
const signMsg = (r, url, exp) => `เรียน คุณ${(r.name_th || "").trim()}\n\nฝ่ายทรัพยากรบุคคล บริษัท อัครา รีซอร์สเซส ขอเชิญลงนามสัญญาจ้างงานออนไลน์\nตำแหน่ง ${r.position_th || "-"} · เริ่มงาน ${thLong(r.start_date)}\n\n👉 ${url}\n\n1) ยืนยันตัวด้วยเลขบัตรประชาชน 5 ตัวท้าย\n2) อ่านสัญญา แล้วเซ็นชื่อบนหน้าจอ\n3) ตั้งรหัส 5 หลักของคุณเอง ไว้เปิดดาวน์โหลดสัญญาภายหลัง\n\nลิงก์ใช้ได้ถึง ${thLong(String(exp || "").slice(0, 10))} · ใช้เวลาประมาณ 3 นาที · สงสัยสอบถามฝ่ายทรัพยากรบุคคล`;
const dlMsg = (r, url) => `เรียน คุณ${(r.name_th || "").trim()}\n\nสัญญาจ้างงานฉบับลงนามครบทุกฝ่ายพร้อมแล้ว ดาวน์โหลดเก็บไว้ได้ที่\n👉 ${url}\n\nใส่รหัส 5 หลักที่คุณตั้งไว้ตอนลงนาม · ลืมรหัสแจ้งฝ่ายทรัพยากรบุคคลให้ล้างรหัสได้ · ลิงก์นี้ใช้ได้ตลอด`;
function quickBtn(r, f) {
  if (!canWrite()) return "";
  if (f.key === "emp_new") return `<button class="btn btn-sm btn-g" data-q="link" data-id="${r.id}">✍️ ส่งลิงก์ให้เซ็น</button>${tabBtn(r)}`;
  if (f.key === "emp_wait") return `<button class="btn btn-sm" data-q="link" data-id="${r.id}">คัดลอกลิงก์อีกครั้ง</button>${tabBtn(r)}`;
  if (f.key === "accept") return `<button class="btn btn-sm btn-g" data-q="accept" data-id="${r.id}">✅ รับเรื่อง</button>`;
  if (f.key === "dl") return `<button class="btn btn-sm btn-g" data-q="dl" data-id="${r.id}">📥 ส่งลิงก์ดาวน์โหลด</button>`;
  if (f.key === "signer" || f.key === "witness") return `<button class="btn btn-sm" data-q="remind" data-id="${r.id}">ส่งอีเมลเตือน</button>`;
  return `<button class="btn btn-sm" data-open="${r.id}">เปิด</button>`;
}
// ---------------------------------------------------------------- ส่งเข้าคิวแท็บเล็ต (แท็บเล็ตเห็นเฉพาะคนที่ส่งเข้าเครื่องนั้น — user 2026-12-25)
const devName = id => S.devs?.find(d => d.id === id)?.name;
const tabBtn = r => { if (!canWrite()) return ""; const n = devName(S.emp[r.id]?.kiosk_for);
  return `<button class="btn btn-sm ${n ? "ec-ontab" : ""}" data-q="tab" data-id="${r.id}" title="ส่งเข้าคิวแท็บเล็ต">📱 ${n ? esc(n) : "แท็บเล็ต"}</button>`; };
function tabletPick(r, after) {
  const cur = S.emp[r.id]?.kiosk_for;
  const ov = document.createElement("div"); ov.className = "ec-ov";
  ov.innerHTML = `<div class="ec-ovc"><h3>ส่งเข้าแท็บเล็ต</h3><p>${esc(r.title_th || "")}${esc(r.name_th || "")} — จะขึ้นเฉพาะบนเครื่องที่เลือก · เซ็นเสร็จแล้วหายจากเครื่องเองใน 24 ชม.</p>
    ${S.devs?.length ? `<div class="ec-pick" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr))">${S.devs.map(d => `<button data-d="${d.id}" class="${d.id === cur ? "on" : ""}">📱<b style="font-size:14px">${esc(d.name)}</b>${d.id === cur ? "<i>อยู่เครื่องนี้</i>" : `<i>${d.queue?.length || 0} คนในคิว</i>`}</button>`).join("")}</div>`
      : `<div class="empty">ยังไม่มีแท็บเล็ตที่จับคู่ — ไปที่เมนู “แท็บเล็ต” ก่อน</div>`}
    <div class="ec-ovb">${cur ? `<button class="btn" data-d="0" style="margin-right:auto;color:#B42318">เอาออกจากแท็บเล็ต</button>` : ""}<button class="btn" data-x>ปิด</button></div></div>`;
  document.body.appendChild(ov);
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.querySelector("[data-x]").onclick = () => ov.remove();
  ov.querySelectorAll("[data-d]").forEach(b => b.onclick = async () => {
    const id = +b.dataset.d || null; if (id === cur) return ov.remove();
    try { await rpc("ec_kiosk_assign", { p_id: r.id, p_dev: id }); S.emp[r.id] = { ...(S.emp[r.id] || {}), kiosk_for: id };
      toast(id ? `ส่งเข้า ${devName(id)} แล้ว — ขึ้นบนแท็บเล็ตภายใน 1 นาที` : "เอาออกจากแท็บเล็ตแล้ว", "success"); ov.remove(); refreshDevs().then(after); }
    catch (e) { toast(e.message, "error"); }
  });
}
// HR รับเรื่อง: ออกจากแท็บเล็ตทันที + ลิงก์ดาวน์โหลด (คัดลอกข้อความ LINE ให้) + เก็บ PDF เข้าแฟ้มพนักงานถ้ามีรหัสแล้ว
async function acceptEmp(r, file = true) {
  const t = await rpc("ec_emp_accept", { p_id: r.id });
  S.emp[r.id] = { ...(S.emp[r.id] || {}), accepted_at: new Date().toISOString(), dl: true };
  await copy(dlMsg(r, empUrl(t.token)), "รับเรื่องแล้ว · คัดลอกข้อความพร้อมลิงก์ดาวน์โหลดไว้แล้ว — วางใน LINE / SMS ส่งพนักงานได้เลย");
  if (r.emp_code && file) import("../js/annual-folder.js").then(m => m.fileInBackground(`ec:${r.id}`, toast)).catch(() => {});
  else if (!r.emp_code) setTimeout(() => toast("ยังไม่มีรหัสพนักงาน — ใส่รหัสในหน้าสัญญาเมื่อมีแล้ว สัญญาจะเข้าแฟ้มพนักงานเอง"), 1800);
}
const refreshDevs = async () => { try { S.devs = (await rpc("ec_kiosk_devices") || []).filter(d => !d.revoked && !d.code); } catch { /* คงของเดิม */ } };
function wireQuick(root) {
  root.querySelectorAll("[data-q]").forEach(b => b.onclick = async ev => {
    ev.stopPropagation(); const r = S.rows.find(x => x.id === +b.dataset.id); if (!r) return;
    if (b.dataset.q === "tab") return tabletPick(r, route);
    b.disabled = true;
    try {
      if (b.dataset.q === "link") { const t = await rpc("ec_emp_link", { p_id: r.id }); await copy(signMsg(r, empUrl(t.token), t.exp), "คัดลอกข้อความพร้อมลิงก์แล้ว — วางใน LINE / SMS ได้เลย"); }
      if (b.dataset.q === "accept") await acceptEmp(r);
      if (b.dataset.q === "dl") { const t = await rpc("ec_emp_dl_link", { p_id: r.id }); await copy(dlMsg(r, empUrl(t.token)), "คัดลอกข้อความพร้อมลิงก์ดาวน์โหลดแล้ว — วางใน LINE / SMS ได้เลย"); }
      if (b.dataset.q === "remind") toast(await sendMail(r, "ec_sign"), "success");
      await refreshEmp(); route();
    } catch (e) { b.disabled = false; toast(e.message, "error"); }
  });
}
const rpc = async (fn, a = {}) => { const { data, error } = await supabase.rpc(fn, a); if (error) throw new Error(error.message); return data; };
const refreshEmp = async () => { try { S.emp = await rpc("ec_emp_states") || {}; } catch { /* คงของเดิม */ } };

// ---------------------------------------------------------------- ภาพรวม
function overview() {
  const F = S.rows.map(r => [r, flow(r)]), by = g => F.filter(([, f]) => f.g === g);
  const thisMonth = today().slice(0, 7), doneM = F.filter(([r, f]) => f.step >= 4 && String((S.emp[r.id] || {}).signed_at || "").slice(0, 7) === thisMonth).length;
  const soon = F.filter(([r, f]) => f.step >= 0 && f.step < 4 && (daysTo(r.start_date) ?? 99) <= 7 && (daysTo(r.start_date) ?? -99) >= -30);
  const kpi = (ic, cls, l, v, d, href) => `<a class="kpi click" href="${href}"><div class="ico ${cls}">${svg(ic)}</div><div><div class="kpi-l">${l}</div><div class="kpi-v">${v}</div><div class="kpi-d">${d}</div></div></a>`;
  const groups = [["draft", "ร่าง / ส่งกลับแก้ — ส่งลงนาม"], ["company", "รอผู้แทนบริษัท / พยานลงนาม"], ["employee", "ให้พนักงานเซ็น"], ["deliver", "ส่งมอบให้พนักงาน + เก็บเข้าแฟ้ม"]];
  const name = (S.user.user_metadata?.full_name || "").split(" ")[0];
  render(`<div class="ec-hero"><div class="ey">Akara Contract</div><h2>สวัสดี${name ? ` คุณ${esc(name)}` : ""} 👋</h2>
      <p>${F.filter(([, f]) => f.mine).length ? `มีสัญญา <b style="color:#FFCB3D">${F.filter(([, f]) => f.mine).length}</b> ฉบับรอคุณทำขั้นต่อไป` : "ทุกสัญญาเดินตามขั้นตอนเรียบร้อย ไม่มีอะไรค้างที่คุณ"}${soon.length ? ` · <b style="color:#FFCB3D">${soon.length}</b> คนเริ่มงานภายใน 7 วันแต่ยังเซ็นไม่ครบ` : ""}</p>
      <div class="acts"><a class="btn btn-g" href="#/new">${svg(I.plus).replace("<svg", '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2"')} ทำสัญญาจ้าง</a><a class="btn" href="#/tablets">📱 แท็บเล็ต</a></div></div>
    <div class="kpis">${kpi(I.draft, "ico-blue", "ร่าง / ส่งกลับแก้", by("draft").length, "รอส่งลงนาม", "#/list/draft")}
      ${kpi(I.wait, "ico-gold", "รอบริษัทลงนาม", by("company").length, "ผู้แทนบริษัท + พยาน", "#/list/company")}
      ${kpi(I.emp, "ico-red", "รอพนักงานเซ็น", by("employee").length, "ส่งลิงก์ หรือใช้แท็บเล็ต", "#/employee")}
      ${kpi(I.done, "ico-em", "พนักงานเซ็นเดือนนี้", doneM, `ทั้งหมด ${F.filter(([, f]) => f.step >= 4).length} ฉบับ`, "#/list/done")}</div>
    <div class="card mt"><div class="card-h"><div><div class="card-t">สิ่งที่ต้องทำต่อ</div><div class="card-s">ทุกสัญญาที่ยังไม่จบ เรียงตามขั้นตอน · ปุ่มด้านขวาทำขั้นต่อไปได้เลย</div></div></div>
      <div class="ec-todo">${groups.map(([g, gt]) => { const L = by(g).sort(([a], [b]) => String(a.start_date).localeCompare(String(b.start_date))); return L.length ? `<div class="ec-todo-h">${gt} <span class="chip chip-gray">${L.length}</span></div>${L.map(([r, f]) => {
        const d = daysTo(r.start_date), hot = d !== null && d <= 7 && d >= -30;
        return `<div class="ec-todo-row"><div class="who" data-open="${r.id}"><div class="a">${esc(ini(r.name_th))}</div><div><b>${esc(who(r))}</b><span>${esc(r.position_th || "")} · เริ่ม ${esc(thLong(r.start_date))}${hot ? ` · <span class="ec-hot">${d < 0 ? `เริ่มงานแล้ว ${-d} วัน` : d === 0 ? "เริ่มวันนี้" : `อีก ${d} วัน`}</span>` : ""}</span></div></div>
          <div class="nx">${dots(f)}<small>${esc(f.t)}</small></div><div>${quickBtn(r, f)}</div></div>`; }).join("")}` : ""; }).join("") || `<div class="empty">🎉 ไม่มีสัญญาค้าง</div>`}</div></div>`);
}

// ---------------------------------------------------------------- รายการทั้งหมด
const FILTERS = [["all", "ทั้งหมด"], ["draft", "ร่าง"], ["company", "รอบริษัท"], ["employee", "รอพนักงาน"], ["deliver", "ส่งมอบ"], ["done", "เสร็จ"], ["cancel", "ยกเลิก"]];
function list() {
  const sub = location.hash.split("/")[2]; if (sub) S.f = sub;
  const q = S.q.trim().toLowerCase();
  const F = S.rows.map(r => [r, flow(r)]).filter(([r, f]) => (S.f === "all" ? f.g !== "cancel" : S.f === "done" ? f.g === "done" : f.g === S.f)
    && (!q || [who(r), r.name_en, r.position_th, r.position_en, r.emp_code].join(" ").toLowerCase().includes(q)));
  const n = g => S.rows.filter(r => { const f = flow(r); return g === "all" ? f.g !== "cancel" : f.g === g; }).length;
  render(head("สัญญาจ้างงาน", "สัญญาทั้งหมด", "AKR-OHR-FM-006 · สำนักงานกรุงเทพ / พิจิตร", canWrite() ? `<a class="btn btn-p" href="#/new">+ ทำสัญญาจ้าง</a>` : "") +
    `<div class="card"><div class="card-h"><div class="seg">${FILTERS.map(([k, t]) => `<button data-f="${k}" class="${S.f === k ? "on" : ""}">${t} ${n(k)}</button>`).join("")}</div>
      <div class="search">${svg(I.search).replace("<svg", '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"')}<input class="inp" id="ecQ" placeholder="ค้นหา ชื่อ / ตำแหน่ง / รหัส" value="${esc(S.q)}"></div></div>
    <div class="tbl-wrap">${F.length ? `<table class="tbl"><thead><tr><th>พนักงาน</th><th>สถานที่</th><th>เริ่มงาน</th><th>ขั้นตอน</th><th></th></tr></thead><tbody>
      ${F.map(([r, f]) => `<tr class="click" data-open="${r.id}"><td>${whoCell(r)}</td><td>${esc(LOC[r.location]?.label || r.location || "")}</td><td style="white-space:nowrap">${esc(thLong(r.start_date))}</td>
        <td>${dots(f)}<span class="ec-nx">${esc(f.t)}</span></td><td style="text-align:right;white-space:nowrap">${quickBtn(r, f)}</td></tr>`).join("")}</tbody></table>`
      : `<div class="empty">ไม่มีสัญญาในกลุ่มนี้</div>`}</div></div>`);
  document.querySelectorAll(".seg [data-f]").forEach(b => b.onclick = () => { S.f = b.dataset.f; location.hash = `#/list/${S.f}`; });
  const qi = $("#ecQ"); qi.oninput = () => { S.q = qi.value; const p = qi.selectionStart; list(); const x = $("#ecQ"); x.focus(); x.setSelectionRange(p, p); };
}

// ---------------------------------------------------------------- รอฉันลงนาม
function signPage() {
  const L = mineToSign();
  render(head("ผู้แทนบริษัท / พยาน", "รอฉันลงนาม", "เปิดอ่านสัญญาแล้วกดลงนามด้วยลายเซ็นที่ตั้งไว้ (ตั้งที่ “ลายเซ็นของฉัน” หน้าออกหนังสือ HR)") +
    `<div class="card">${L.length ? `<div class="ec-todo">${L.map(r => `<div class="ec-todo-row"><div class="who" data-open="${r.id}"><div class="a">${esc(ini(r.name_th))}</div><div><b>${esc(who(r))}</b><span>${esc(r.position_th || "")} · เริ่ม ${esc(thLong(r.start_date))}</span></div></div>
      <div class="nx"><span class="chip ${r.signer_id === S.user.id && !r.signed_at ? "chip-gold" : "chip-blue"}">${r.signer_id === S.user.id && !r.signed_at ? "ลงนามในนามบริษัท" : "ลงนามเป็นพยาน"}</span></div>
      <button class="btn btn-p btn-sm" data-open="${r.id}">เปิดอ่าน / ลงนาม</button></div>`).join("")}</div>` : `<div class="empty">ไม่มีสัญญารอคุณลงนาม 🎉</div>`}</div>`);
}

// ---------------------------------------------------------------- ให้พนักงานเซ็น
function employeePage() {
  const F = S.rows.map(r => [r, flow(r)]).filter(([, f]) => f.g === "employee" || f.g === "deliver")
    .sort(([a], [b]) => String(a.start_date).localeCompare(String(b.start_date)));
  render(head("พนักงานลงนาม", "ให้พนักงานเซ็น", "ผู้แทนบริษัทและพยานลงนามครบแล้ว — ส่งลิงก์ทาง LINE / SMS หรือให้เซ็นที่แท็บเล็ต") +
    `<a class="ec-tablet" href="#/tablets"><span class="ic">${svg(I.tab)}</span><span><b>โหมดแท็บเล็ต</b><span>ทุกคนในตารางนี้ขึ้นคิวบนแท็บเล็ตที่จับคู่แล้วอัตโนมัติ — แตะชื่อบนแท็บเล็ตแล้วยื่นให้เซ็น · เสร็จแล้วสแกน QR เก็บสัญญาเข้ามือถือ</span></span><em>แท็บเล็ต ›</em></a>
    <div class="card mt"><div class="tbl-wrap">${F.length ? `<table class="tbl"><thead><tr><th>พนักงาน</th><th>เริ่มงาน</th><th>สถานะ</th><th></th></tr></thead><tbody>
      ${F.map(([r, f]) => { const d = daysTo(r.start_date); return `<tr class="click" data-open="${r.id}"><td>${whoCell(r)}</td>
        <td style="white-space:nowrap">${esc(thLong(r.start_date))}${d !== null && d <= 7 && d >= -30 ? `<span class="ec-nx ec-hot">${d < 0 ? `เริ่มงานแล้ว ${-d} วัน` : d === 0 ? "เริ่มวันนี้" : `อีก ${d} วัน`}</span>` : ""}</td>
        <td>${dots(f)}<span class="ec-nx">${esc(f.t)}</span></td><td style="text-align:right;white-space:nowrap">${quickBtn(r, f)}</td></tr>`; }).join("")}</tbody></table>`
      : `<div class="empty">ไม่มีสัญญารอพนักงานเซ็น</div>`}</div></div>`);
}

// ---------------------------------------------------------------- ตั้งค่า: แท็บเล็ต (จับคู่เครื่อง ไม่ต้องเข้าบัญชี HR) + แบบอีเมล
const KIOSK_URL = () => `${location.origin}/econtract/kiosk.html`;
// QR (แท็บเล็ตไม่มีแชทให้ส่งลิงก์ — user 2026-12-25) · qrcode-generator เดียวกับหน้าแท็บเล็ต
let qrLib = null;
const loadQr = () => qrLib || (qrLib = new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"; sc.onload = () => ok(window.qrcode); sc.onerror = () => { qrLib = null; no(new Error("โหลดตัวสร้าง QR ไม่ได้")); }; document.head.appendChild(sc); }));
const qrInto = async (el, text) => { try { const q = (await loadQr())(0, "M"); q.addData(text); q.make(); if (el) el.innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); } catch (e) { if (el) el.textContent = e.message; } };
function settings() {
  render(head("ตั้งค่า", "แบบอีเมลแจ้งลงนาม", `โหมดส่งอีเมล: <b>${S.mailCfg.mode === "auto" ? "ส่งอัตโนมัติจากอีเมลกลาง" : "ดาวน์โหลดไฟล์เมลเปิดใน Outlook"}</b> (ตั้งที่หน้าออกหนังสือ HR → ตั้งค่า) · ลิงก์ให้พนักงานเซ็นส่งทาง LINE / SMS ไม่ใช้อีเมล`) +
    `<div class="card card-b fx-legacy" id="ecTpl">${tplEditorHTML(S.mailTpl, S.tplKey, k => MAIL_TO[k] || "-")}</div>
    <div class="card card-b mt" style="font-size:13px;color:var(--ink-2)">ลายเซ็นของผู้แทนบริษัท / พยาน ตั้งที่ “ลายเซ็นของฉัน” หน้าออกหนังสือ HR · ผู้แทนบริษัทต้องมีสิทธิ์ “ลงนามสัญญาจ้างงาน” · พยานเป็นคนออกสัญญา (HR ที่มีสิทธิ์ทำสัญญา) ก็ได้</div>`);
  wireTplEditor($("#ecTpl"), S.mailTpl, { sample: { person: "นายทดสอบ สมมติ", kind: "สัญญาจ้างงาน · เจ้าหน้าที่", emp_code: "เริ่มงาน 2027-01-05",
    link: `${location.origin}/econtract/#/c/1`, reason: "แก้เงินเดือน", requester: "HR", approver: "ผู้แทนบริษัท" }, onSwitch: k => { S.tplKey = k; settings(); } });
}
function tabletsPage() {
  if (!canWrite()) return overview();
  render(head("โหมดแท็บเล็ต", "แท็บเล็ตให้พนักงานเซ็น", "จับคู่แท็บเล็ตกลางของ HR ครั้งเดียว — แท็บเล็ตไม่ต้องเข้าบัญชี HR") +
    `<div class="card card-b" id="ecTabs"><div class="ee-load" style="padding:16px;color:var(--ink-3)">กำลังโหลดแท็บเล็ต…</div></div>
    <div class="card card-b mt" style="font-size:13.5px;color:var(--ink-2);line-height:1.8"><b style="color:var(--ink)">วิธีจับคู่</b><br>
      1. กด “＋ จับคู่แท็บเล็ต” เลือกเลขเครื่อง → ได้รหัส 6 หลัก<br>2. บนแท็บเล็ต เปิดลิงก์โหมดแท็บเล็ต (กดลิงก์ในการ์ดด้านบนเพื่อคัดลอก) แล้วกดรหัส 6 หลัก<br>
      3. แท็บเล็ตให้ตั้งรหัสออก 4 หลักของ HR → เสร็จ เห็นคิวพนักงานที่รอเซ็น</div>`);
  tablets();
}
async function tablets() {
  const box = $("#ecTabs"); if (!box) return;
  let list = [];
  try { const { data, error } = await supabase.rpc("ec_kiosk_devices"); if (error) throw error; list = data || []; }
  catch (e) { box.innerHTML = `<p class="ec-bad">โหลดรายการแท็บเล็ตไม่ได้: ${esc(e.message)}</p>`; return; }
  const ago = iso => { if (!iso) return "ยังไม่เคยใช้"; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4);
    return m < 2 ? "ออนไลน์อยู่" : m < 60 ? `ใช้ล่าสุด ${m} นาทีที่แล้ว` : `ใช้ล่าสุด ${thDT(iso)}`; };
  const live = list.filter(d => !d.revoked);
  S.devs = live.filter(d => !d.code);
  box.innerHTML = `<div style="display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:240px"><b style="font-size:15.5px">📱 แท็บเล็ตให้พนักงานเซ็น</b>
      <div style="font-size:13px;color:var(--ink-2);margin-top:4px">ไม่ต้องเข้าบัญชี HR บนแท็บเล็ต — เปิด <a data-t="url" style="cursor:pointer;text-decoration:underline">${esc(KIOSK_URL())}</a> บนแท็บเล็ต แล้วใส่รหัสจับคู่ 6 หลักครั้งเดียว<br>
      <b>แต่ละเครื่องเห็นเฉพาะคนที่ส่งเข้าเครื่องนั้น</b> (ชื่อ / ตำแหน่ง / วันเริ่มงาน — ไม่เห็นเงินเดือน · เลขบัตร · คนอื่น) · เซ็นเสร็จแล้วหายจากเครื่องเองใน 24 ชม. · พนักงานยังต้องใส่เลขบัตร 5 ตัวท้ายเอง · เครื่องหายกด “ยกเลิกเครื่อง” ได้ทันที</div></div>
      <div class="ec-qrs"><div class="ec-qr" id="ecQrUrl"></div><span>สแกนด้วยกล้องแท็บเล็ต<br>เพื่อเปิดโหมดแท็บเล็ต</span></div>
      <button class="btn btn-g" data-t="pair">＋ จับคู่แท็บเล็ต</button></div>
    ${live.length ? `<div class="ec-devs">${live.map(d => `<div class="ec-devc ${d.code ? "wait" : ""}"><div class="ec-dev"><span class="ic">${svg(I.tab)}</span><span class="t"><b>${esc(d.name)}</b>
      <span>${d.code ? `รอจับคู่ · รหัส <b style="letter-spacing:2px">${esc(d.code)}</b>` : `${esc(ago(d.last_seen))} · จับคู่ ${esc(thDT(d.paired_at))}`}</span></span>
      <button class="btn btn-sm" data-rv="${d.id}" data-n="${esc(d.name)}">${d.code ? "ยกเลิกรหัส" : "ยกเลิกเครื่อง"}</button></div>
      ${d.code ? "" : `<div class="ec-q">${(d.queue || []).map(q => `<div class="ec-qi ${q.signed_at ? "ok" : ""}"><span>${esc(q.name)}<small>${q.signed_at ? `✓ เซ็นแล้ว ${esc(thDT(q.signed_at))}` : `เริ่มงาน ${esc(thLong(q.start_date))}`}</small></span>${q.signed_at ? "" : `<button data-un="${q.id}" title="เอาออกจากเครื่องนี้">✕</button>`}</div>`).join("")
        || `<div class="ec-qe">ยังไม่มีคนในคิว — แท็บเล็ตจะว่าง</div>`}
        <button class="btn btn-sm" data-add="${d.id}" style="margin-top:8px;width:100%">＋ เพิ่มคนเข้าเครื่องนี้</button></div>`}</div>`).join("")}</div>`
      : `<div class="empty" style="padding:18px 0 4px">ยังไม่มีแท็บเล็ตที่จับคู่ — กด “จับคู่แท็บเล็ต”</div>`}`;
  qrInto($("#ecQrUrl"), KIOSK_URL());
  box.querySelector('[data-t="url"]').onclick = () => copy(KIOSK_URL(), "คัดลอกลิงก์โหมดแท็บเล็ตแล้ว");
  box.querySelector('[data-t="pair"]').onclick = () => pairDialog(live);
  box.querySelectorAll("[data-un]").forEach(b => b.onclick = async () => {
    try { await rpc("ec_kiosk_assign", { p_id: +b.dataset.un, p_dev: null }); S.emp[+b.dataset.un] = { ...(S.emp[+b.dataset.un] || {}), kiosk_for: null }; tablets(); } catch (e) { toast(e.message, "error"); } });
  box.querySelectorAll("[data-add]").forEach(b => b.onclick = () => addToTablet(live.find(d => d.id === +b.dataset.add)));
  box.querySelectorAll("[data-rv]").forEach(b => b.onclick = async () => {
    if (!confirm(`ยกเลิก “${b.dataset.n}”?\nเครื่องนี้จะเปิดคิวไม่ได้อีก จนกว่าจะจับคู่ใหม่`)) return;
    const { error } = await supabase.rpc("ec_kiosk_revoke", { p_id: +b.dataset.rv }); if (error) return toast(error.message, "error");
    toast("ยกเลิกเครื่องแล้ว", "success"); tablets();
  });
}
// เลือกหลายคนเข้าเครื่องเดียว · คนที่อยู่เครื่องอื่นแล้วจะถูกย้ายมา
function addToTablet(dev) {
  const wait = S.rows.map(r => [r, flow(r)]).filter(([, f]) => f.g === "employee").map(([r]) => r)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  const pick = new Set();
  const ov = document.createElement("div"); ov.className = "ec-ov";
  ov.innerHTML = `<div class="ec-ovc" style="width:min(560px,100%)"><h3>เพิ่มคนเข้า ${esc(dev.name)}</h3><p>คนที่ผู้แทนบริษัทและพยานลงนามครบแล้ว รอพนักงานเซ็น</p>
    <input class="ec-in" id="ecAddQ" placeholder="ค้นหาชื่อ / ตำแหน่ง" autocomplete="off">
    <div class="ec-addl" id="ecAddL"></div>
    <div class="ec-ovb"><button class="btn" data-x>ยกเลิก</button><button class="btn btn-g" data-ok disabled>ส่งเข้าเครื่อง</button></div></div>`;
  const list = () => { const q = ov.querySelector("#ecAddQ").value.trim().toLowerCase();
    const rows = wait.filter(r => !q || `${r.name_th} ${r.position_th} ${r.name_en || ""}`.toLowerCase().includes(q));
    ov.querySelector("#ecAddL").innerHTML = rows.map(r => { const at = S.emp[r.id]?.kiosk_for, here = at === dev.id;
      return `<label class="${here ? "dis" : ""}"><input type="checkbox" data-c="${r.id}" ${here ? "checked disabled" : pick.has(r.id) ? "checked" : ""}>
        <span><b>${esc(r.title_th || "")}${esc(r.name_th || "")}</b><small>${esc(r.position_th || "")} · เริ่ม ${esc(thLong(r.start_date))}${here ? " · อยู่เครื่องนี้แล้ว" : at && devName(at) ? ` · ตอนนี้อยู่ ${esc(devName(at))} (จะย้ายมา)` : ""}</small></span></label>`; }).join("")
      || `<div class="empty">ไม่มีคนรอเซ็น</div>`;
    ov.querySelectorAll("[data-c]").forEach(c => c.onchange = () => { c.checked ? pick.add(+c.dataset.c) : pick.delete(+c.dataset.c);
      const ok = ov.querySelector("[data-ok]"); ok.disabled = !pick.size; ok.textContent = pick.size ? `ส่ง ${pick.size} คนเข้าเครื่อง` : "ส่งเข้าเครื่อง"; }); };
  document.body.appendChild(ov); list();
  ov.querySelector("#ecAddQ").oninput = list;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.querySelector("[data-x]").onclick = () => ov.remove();
  ov.querySelector("[data-ok]").onclick = async e => {
    e.target.disabled = true; let n = 0;
    for (const id of pick) { try { await rpc("ec_kiosk_assign", { p_id: id, p_dev: dev.id }); S.emp[id] = { ...(S.emp[id] || {}), kiosk_for: dev.id }; n++; } catch (er) { toast(er.message, "error"); } }
    toast(`ส่ง ${n} คนเข้า ${dev.name} แล้ว`, "success"); ov.remove(); tablets();
  };
}
function pairDialog(live) {
  const used = new Set(live.filter(d => !d.code).map(d => d.name));
  let name = [1, 2, 3, 4, 5].map(n => `แท็บเล็ต ${n}`).find(n => !used.has(n)) || "", iv = null, poll = null;
  const ov = document.createElement("div"); ov.className = "ec-ov";
  const close = () => { clearInterval(iv); clearInterval(poll); ov.remove(); tablets(); };
  const step1 = () => {
    ov.innerHTML = `<div class="ec-ovc"><h3>จับคู่แท็บเล็ต</h3><p>เลือกชื่อเครื่อง (ใช้บอกว่าใครกำลังเซ็นที่เครื่องไหน)</p>
      <div class="ec-pick">${[1, 2, 3, 4, 5].map(n => `<button data-n="แท็บเล็ต ${n}" class="${name === `แท็บเล็ต ${n}` ? "on" : ""}">📱<b>${n}</b>${used.has(`แท็บเล็ต ${n}`) ? "<i>มีแล้ว</i>" : ""}</button>`).join("")}</div>
      <input class="ec-in" id="ecDevN" placeholder="หรือพิมพ์ชื่อเอง เช่น แท็บเล็ตพิจิตร" value="${esc(name)}" maxlength="40">
      ${used.has(name) ? `<p class="ec-bad" style="font-size:12.5px;margin:6px 0 0">มี “${esc(name)}” อยู่แล้ว — ตัวเดิมจะยังใช้ได้ (ยกเลิกเองได้ภายหลัง)</p>` : ""}
      <div class="ec-ovb"><button class="btn" data-x>ยกเลิก</button><button class="btn btn-g" data-go>สร้างรหัสจับคู่ →</button></div></div>`;
    ov.querySelectorAll("[data-n]").forEach(b => b.onclick = () => { name = b.dataset.n; step1(); });
    ov.querySelector("#ecDevN").oninput = e => { name = e.target.value.trim(); };
    ov.querySelector("[data-x]").onclick = close;
    ov.querySelector("[data-go]").onclick = async () => {
      if (!name) return toast("ตั้งชื่อเครื่องก่อน", "error");
      const { data, error } = await supabase.rpc("ec_kiosk_pair_new", { p_name: name }); if (error) return toast(error.message, "error");
      step2(data);
    };
  };
  const step2 = d => {
    const end = Date.parse(d.exp);
    ov.innerHTML = `<div class="ec-ovc" style="text-align:center"><h3>${esc(d.name)}</h3>
      <p><b>สแกน QR นี้ด้วยกล้องแท็บเล็ต</b> — เปิดโหมดแท็บเล็ตและจับคู่ให้เลย</p>
      <div class="ec-qr big" id="ecQrPair"></div>
      <p style="margin-top:12px">หรือเปิดหน้าโหมดแท็บเล็ตแล้วกดรหัส</p>
      <div class="ec-code">${esc(d.code.slice(0, 3))}<span></span>${esc(d.code.slice(3))}</div>
      <p class="ec-cd" id="ecCd"></p>
      <div class="ec-ovb" style="justify-content:center"><button class="btn" data-u>📋 คัดลอกลิงก์แท็บเล็ต</button><button class="btn" data-x>ปิด</button></div></div>`;
    ov.querySelector("[data-x]").onclick = close;
    ov.querySelector("[data-u]").onclick = () => copy(KIOSK_URL(), "คัดลอกลิงก์แล้ว");
    const tick = () => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); const x = $("#ecCd");
      if (x) x.textContent = s ? `รหัสหมดอายุใน ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} นาที · ใช้ได้ครั้งเดียว` : "รหัสหมดอายุแล้ว — สร้างใหม่ได้"; };
    tick(); iv = setInterval(tick, 1000);
    qrInto($("#ecQrPair"), `${KIOSK_URL()}#pair=${d.code}`);
    poll = setInterval(async () => {
      const { data } = await supabase.rpc("ec_kiosk_devices");
      const me = (data || []).find(x => x.id === d.id);
      if (me?.paired_at) { toast(`จับคู่ ${d.name} แล้ว ✓`, "success"); close(); }
    }, 3000);
  };
  document.body.appendChild(ov); ov.onclick = e => { if (e.target === ov) close(); };
  step1();
}

// ---------------------------------------------------------------- อีเมลขอลงนาม (ส่งอัตโนมัติ หรือไฟล์ .eml)
async function sendMail(c, action) {
  const roles = action === "ec_sign" ? [!c.signed_at && "signer", !c.witnessed_at && "witness"].filter(Boolean) : [null];
  const out = []; for (const role of roles) out.push(await sendOne(c, action, role)); return out.join(" · ");
}
async function sendOne(c, action, role) {
  if (S.mailCfg.mode === "auto") { try { const { data, error } = await supabase.functions.invoke("letter-notify", { body: { ec_id: c.id, action, role } }); if (error) throw error; if (data?.sent) return `ส่งอีเมลถึง ${data.to} แล้ว`; } catch { /* ใช้ไฟล์เมล */ } }
  const t = S.mailTpl.find(x => x.key === action); if (!t) return "แจ้งในระบบแล้ว";
  const uid = role === "signer" ? c.signer_id : c.witness_id;
  const to = action === "ec_sign" ? S.signers.find(s => s.user_id === uid)?.email || "" : c.requested_email || "";
  let link = `${location.origin}/econtract/#/c/${c.id}`;
  if (role === "signer") { const { data: tk } = await supabase.rpc("ec_sign_link", { p_id: c.id }); if (tk) link = `${location.origin}/econtract/sign.html?t=${tk}`; }
  const v = { doc_no: "", kind: `สัญญาจ้างงาน · ${c.position_th}`, person: who(c), emp_code: `เริ่มงาน ${thLong(c.start_date)}`, link,
    reason: c.reject_reason || "-", requester: S.user?.email || "", approver: action === "ec_sign" ? nameOf(uid) : (S.signers.find(s => s.user_id === S.user?.id)?.name || "") };
  const direct = link.includes("/econtract/sign.html");
  downloadEml(mailList(to, direct ? "" : t.to_extra || ""), renderMail(t.subject, v, false), renderMail(t.html, v, true),
    `สัญญาจ้าง ${who(c)}${role ? (role === "signer" ? " (ผู้แทนบริษัท)" : " (พยาน)") : ""}.eml`, direct ? [] : mailList(t.cc || ""));
  return `ดาวน์โหลดไฟล์เมล${role === "signer" ? "ถึงผู้แทนบริษัท" : role === "witness" ? "ถึงพยาน" : ""}แล้ว — เปิดใน Outlook แล้วกด Send`;
}

// ---------------------------------------------------------------- หน้าสัญญา (ฟอร์มซ้าย · ตัวอย่างขวา · แถบปุ่มล่าง)
async function sigData(path) {
  if (!path) return "";
  const { data } = await supabase.storage.from("letter-assets").download(path); if (!data) return "";
  return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(data); });
}
const STEPS = ["ทำสัญญา", "ผู้แทนบริษัท", "พยาน", "พนักงานเซ็น", "ส่งมอบ"];
function contract(r, missingId) {
  if (missingId && !r) { render(`<div class="card card-b">ไม่พบสัญญานี้ หรือไม่มีสิทธิ์ดู <a href="#/list">กลับรายการ</a></div>`); return; }
  const editable = !r || (canWrite() && ["draft", "rejected"].includes(r.status));
  let d = r ? { ...r } : { location: "phichit", contract_date: today(), title_th: "นาย", salary: "" };
  let idFull = r?.id_card || "", sig = null, EMP = null, lastPage = null;
  const read = new Set();
  const f0 = r ? flow(r) : { step: 0, t: "ร่างใหม่" };
  const sub = r ? `${esc(r.position_th || "")} · เริ่มงาน ${esc(thLong(r.start_date))} · ${esc(LOC[r.location]?.label || "")}` : "กรอกเอง หรืออ่านจากรูปบัตรประชาชน — ตัวอย่างสัญญาด้านขวาเปลี่ยนตามทันที";
  const stTime = [r?.created_at, r?.signed_at, r?.witnessed_at, null, null];
  render(`<div class="fx-head"><div><div class="fx-eyebrow"><a href="#/list">สัญญาทั้งหมด</a> › ${r ? "สัญญา" : "ทำสัญญาใหม่"}</div>
      <div class="fx-title">${r ? esc(who(r)) : "ทำสัญญาจ้างงาน"}</div><div class="fx-sub">${sub}</div></div></div>
    ${r && r.status !== "cancelled" ? `<div class="ec-stepper">${STEPS.map((t, i) => `<div class="${i < f0.step ? "ok" : i === f0.step ? "on" : ""}"><i>${i < f0.step ? "✓" : i + 1}</i>${t}${i < f0.step && stTime[i] && i < 3 ? `<small>${esc(thDT(stTime[i]))}</small>` : ""}</div>`).join("")}</div>`
      : r ? `<div class="ec-next red"><div class="t">ยกเลิกแล้ว</div><b>สัญญาฉบับนี้ถูกยกเลิก</b><p>ประวัติยังเก็บไว้ · ทำใหม่ได้จาก “ทำสัญญาจ้าง”</p></div><div style="height:14px"></div>` : ""}
    <div class="ec-page"><div class="ec-left">
      <div id="ecNext"></div>
      ${r?.status === "signed" && canWrite() ? `<div class="card card-b" id="ecEmpBox"><div class="muted">กำลังโหลด…</div></div>` : ""}
      <div class="card card-b"><div class="ec-form" id="ecForm"></div></div>
    </div><div class="ec-right"><div class="ec-prevbar"><span>ตัวอย่างสัญญา (4 หน้า A4)</span><button class="btn btn-sm btn-ghost" id="ecFull">เปิดเต็มจอ ↗</button></div><div class="ec-prev" id="ecPrev"><iframe title="ตัวอย่างสัญญา" scrolling="no"></iframe></div></div></div>
    <div class="ec-bar" id="ecBar"></div>`);
  const html = () => contractHTML(d, { idFull: idFull || undefined, sig, logo: new URL("/assets/logo.png", location.href).href,
    draft: r?.status === "signed" ? "" : r?.status === "pending" ? "รอลงนาม" : r?.status === "cancelled" ? "ยกเลิก" : "ร่าง" });
  const frame = $("#ecPrev iframe"), box = $("#ecPrev");
  const fit = () => { const h = frame.contentDocument?.body?.scrollHeight || 4600, sc = Math.min(1, (box.clientWidth - 2) / 794);
    frame.style.height = h + "px"; frame.style.transform = `scale(${sc})`; frame.style.left = Math.max(0, (box.clientWidth - 794 * sc) / 2) + "px";
    let sp = box.querySelector(".sp"); if (!sp) { sp = document.createElement("div"); sp.className = "sp"; sp.style.width = "1px"; box.appendChild(sp); } sp.style.height = Math.ceil(h * sc) + "px"; };
  frame.onload = () => { fit(); frame.contentDocument.fonts?.ready.then(fit); };
  let pv = 0; const preview = () => { clearTimeout(pv); pv = setTimeout(() => { const y = box.scrollTop; frame.srcdoc = html(); frame.addEventListener("load", () => { box.scrollTop = y; }, { once: true }); }, 180); };
  window.onresize = fit;
  $("#ecFull").onclick = () => { const u = URL.createObjectURL(new Blob([html()], { type: "text/html" })); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); };

  // ---- ฟอร์ม
  const fld = (k, label, type = "text", extra = "") => `<label class="fld ${read.has(k) ? "ec-read" : ""}"><span>${label}</span><input class="inp" data-k="${k}" type="${type}" value="${esc(d[k] ?? "")}" ${editable ? "" : "disabled"} ${extra}></label>`;
  const L = () => LOC[d.location] || LOC.phichit;
  const form = () => {
    const idOk = idFull && idValid(idFull), mismatch = !editable && idFull && d.id_last5 && idFull.replace(/\D/g, "").slice(-5) !== d.id_last5;
    $("#ecForm").innerHTML = `
      ${editable ? `<div class="ec-ocr"><b>📷 อ่านจากบัตรประชาชน</b> — รูปถ่ายหรือ PDF สำเนาบัตร อ่านในเครื่องนี้ ไฟล์ไม่ถูกส่งขึ้นที่ไหน · ช่องที่อ่านได้จะเป็นสีเหลือง ตรวจทุกช่อง
        <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="btn btn-sm btn-p" style="cursor:pointer">เลือกรูป / PDF บัตร<input type="file" id="ecImg" accept="image/*,application/pdf,.pdf" hidden></label><span id="ecOcr"></span></div></div>` : ""}
      <div class="ec-sec">สัญญา</div>
      <div class="ec-2"><label class="fld"><span>สถานที่ทำงาน</span><select class="inp" data-k="location" ${editable ? "" : "disabled"}>${Object.entries(LOC).map(([k, v]) => `<option value="${k}" ${d.location === k ? "selected" : ""}>${v.label}</option>`).join("")}</select></label>${fld("contract_date", "วันที่ทำสัญญา", "date")}</div>
      <div class="ec-sec">พนักงาน</div>
      <div class="ec-2 t"><label class="fld ${read.has("title_th") ? "ec-read" : ""}"><span>คำนำหน้า</span><select class="inp" data-k="title_th" ${editable ? "" : "disabled"}>${["นาย", "นาง", "นางสาว"].map(t => `<option ${d.title_th === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>${fld("name_th", "ชื่อ-สกุล (ไทย)")}</div>
      ${fld("name_en", "ชื่อ-สกุล (อังกฤษ)")}
      <label class="fld ${read.has("id") ? "ec-read" : ""}"><span>เลขบัตรประชาชน 13 หลัก</span>
        <input class="inp" id="ecId" inputmode="numeric" value="${esc(idFull)}" placeholder="${d.id_last5 ? `ที่บันทึกไว้: …${esc(d.id_last5)} (ฉบับเก่า — ใส่เลขเต็มแล้วระบบเก็บไว้)` : "พิมพ์หรืออ่านจากรูปบัตร"}">
        <span class="ec-hint ${idFull ? (idOk && !mismatch ? "ec-ok" : "ec-bad") : ""}">${idFull ? (mismatch ? "✕ ไม่ตรงกับ 5 ตัวท้ายที่บันทึกไว้" : idOk ? "✓ เลขถูกต้อง (ตรวจหลักสุดท้ายแล้ว)" : "✕ เลขไม่ถูกต้อง — ตรวจอีกครั้ง") : "พนักงานใช้ 5 ตัวท้ายยืนยันตัวตอนเซ็นออนไลน์"}</span></label>
      ${fld("birth_date", "วันเกิด", "date")}
      <label class="fld ${read.has("address") ? "ec-read" : ""}"><span>ที่อยู่ (ตามบัตร)</span><textarea class="inp" data-k="address" rows="2" ${editable ? "" : "disabled"}>${esc(d.address || "")}</textarea></label>
      <div class="ec-sec">ตำแหน่ง · ค่าตอบแทน</div>
      ${fld("start_date", "วันเริ่มงาน", "date")}
      <div class="ec-2">${fld("position_th", "ตำแหน่ง (ไทย)")}${fld("position_en", "Position (EN)", "text", 'list="ecPos"')}</div><datalist id="ecPos">${S.positions.map(p => `<option value="${esc(p)}">`).join("")}</datalist>
      <div class="ec-2">${fld("job_level", "ระดับ", "text", 'placeholder="เช่น O1, S3"')}${fld("salary", "เงินเดือนพื้นฐาน (บาท)", "number", 'step="0.01" min="0"')}</div>
      <div class="ec-sec">วันเวลา · สถานที่ <span class="ec-hint" style="font-weight:400">(ว่าง = ตาม${esc(L().label)})</span></div>
      <div class="ec-2">${fld("work_days", "วันทำงาน", "text", `placeholder="${esc(L().days)}"`)}${fld("work_hours", "เวลาทำงาน", "text", `placeholder="${esc(L().hours)}"`)}</div>
      ${fld("workplace", "สถานที่ทำงาน", "text", `placeholder="${esc(L().workplace)}"`)}
      <label class="ec-check"><input type="checkbox" id="ecNoProb" ${d.no_probation ? "checked" : ""} ${editable ? "" : "disabled"}> ไม่มีทดลองงาน</label>
      ${d.no_probation ? "" : `${fld("probation_end", "ทดลองงานถึงวันที่", "date")}<div class="ec-hint">ว่าง = ${d.start_date ? esc(thLong(probationEnd(d.start_date))) : "คำนวณจากวันเริ่มงาน"} (วันที่ 119 นับวันเริ่มงานเป็นวันที่ 1)</div>`}
      ${r ? `<div class="ec-sec">รหัสพนักงาน</div><label class="fld"><span>ใส่เมื่อมีรหัสแล้ว${r.status === "signed" ? " — สัญญาที่พนักงานเซ็นแล้วจะเข้าแฟ้มพนักงานเอง" : ""}</span><input class="inp" id="ecEmp" value="${esc(r.emp_code || "")}" placeholder="เช่น AKR27010001" ${canWrite() ? "" : "disabled"}></label>` : ""}`;
    $("#ecForm").querySelectorAll("[data-k]").forEach(i => i.oninput = i.onchange = () => { d[i.dataset.k] = i.value; if (i.dataset.k === "location") form(); preview(); });
    $("#ecForm").querySelector('[data-k="start_date"]')?.addEventListener("change", () => form());
    $("#ecNoProb")?.addEventListener("change", e => { d.no_probation = e.target.checked; form(); preview(); });
    $("#ecId").oninput = e => { idFull = e.target.value.replace(/\D/g, "").slice(0, 13); const p = e.target.selectionStart; form(); preview(); const n = $("#ecId"); n.focus(); n.setSelectionRange(p, p); };
    $("#ecImg")?.addEventListener("change", async e => {
      const file = e.target.files[0]; if (!file) return; e.target.value = ""; $("#ecOcr").textContent = "กำลังโหลดตัวอ่านภาพ… (ครั้งแรก 10–20 วินาที)";
      try { ocrDone(await readIdCard(file, t => { $("#ecOcr").textContent = `กำลังอ่าน · ${t}`; })); } catch (er) { $("#ecOcr").textContent = `อ่านไม่สำเร็จ: ${er.message} — กรอกเองได้`; }
    });
    $("#ecEmp")?.addEventListener("change", async e => {
      const v = e.target.value.trim().toUpperCase() || null;
      const { error } = await supabase.from("emp_contracts").update({ emp_code: v }).eq("id", r.id);
      if (error) return toast(error.message, "error");
      r.emp_code = v; d.emp_code = v; toast("บันทึกรหัสพนักงานแล้ว", "success"); autoFile(); nextCard();
    });
  };
  const ocrDone = x => {
    const got = { title_th: x.title_th, name_th: x.name_th, name_en: x.name_en, birth_date: x.birth_date, address: x.address };
    const filled = Object.entries(got).filter(([, v]) => v); for (const [k, v] of filled) { d[k] = v; read.add(k); }
    if (x.id && (x.idOk || !idValid(idFull))) { idFull = x.id; read.add("id"); }
    if (x.pages?.length) lastPage = x.pages[(x.page || 1) - 1]?.canvas || x.pages[0].canvas; else if (x.canvas) lastPage = x.canvas;
    form(); preview();
    const ok = complete({ ...d, id: idFull, idOk: idValid(idFull) });
    $("#ecOcr").innerHTML = `${filled.length || x.id ? `อ่านได้ ${filled.length + (x.id ? 1 : 0)} ช่อง${x.id && !x.idOk ? " · เลขบัตรอ่านไม่ชัด" : ""}` : "อ่านข้อมูลบัตรไม่ออก"}
      ${lastPage ? `<button class="btn btn-sm ${ok ? "" : "btn-g"}" id="ecCrop" type="button">✂ ลากกรอบที่บัตรแล้วอ่านใหม่</button>` : ""}`;
    $("#ecCrop")?.addEventListener("click", () => cropPicker(lastPage, async rect => {
      $("#ecOcr").textContent = "กำลังอ่านส่วนที่เลือก…";
      try { ocrDone({ ...(await readRegion(lastPage, rect, t => { $("#ecOcr").textContent = t; })), pages: null, canvas: lastPage }); } catch (er) { $("#ecOcr").textContent = "อ่านไม่สำเร็จ: " + er.message; }
    }));
  };
  const row = () => { const x = { location: d.location, contract_date: d.contract_date, title_th: d.title_th, name_th: (d.name_th || "").trim(), name_en: d.name_en?.trim() || null,
    birth_date: d.birth_date || null, address: d.address?.trim() || null, start_date: d.start_date, position_th: (d.position_th || "").trim(), position_en: d.position_en?.trim() || null,
    job_level: d.job_level?.trim() || null, salary: Number(d.salary), work_days: d.work_days || null, work_hours: d.work_hours || null, workplace: d.workplace || null,
    probation_end: d.no_probation ? null : d.probation_end || null, no_probation: !!d.no_probation, updated_at: new Date().toISOString() };
    if (idFull) { x.id_last5 = idFull.slice(-5); x.id_card = idFull; } return x; };
  const check = () => { const x = row();
    if (!x.name_th) return "กรอกชื่อ"; if (!x.start_date) return "กรอกวันเริ่มงาน"; if (!x.position_th) return "กรอกตำแหน่ง"; if (!(x.salary > 0)) return "กรอกเงินเดือน";
    if (idFull && !idValid(idFull)) return "เลขบัตรประชาชนไม่ถูกต้อง"; if (!idFull && !d.id_last5) return "กรอกเลขบัตรประชาชน"; return ""; };
  const save = async () => { const e = check(); if (e) { toast(e, "error"); return null; }
    const x = row();
    const res = r ? await supabase.from("emp_contracts").update(x).eq("id", r.id).select().single() : await supabase.from("emp_contracts").insert(x).select().single();
    if (res.error) { toast("บันทึกไม่สำเร็จ: " + res.error.message, "error"); return null; }
    if (r) Object.assign(r, res.data); else { r = res.data; S.rows.unshift(r); }
    d = { ...r }; return r; };
  const reopen = msg => { if (msg) toast(msg, "success"); badges(); if (location.hash === `#/c/${r.id}`) route(); else location.hash = `#/c/${r.id}`; };

  // ---- ลายเซ็น (ผู้แทน / พยาน / พนักงาน) บนตัวอย่าง + พิมพ์
  const loadSig = async () => { if (!r || (!r.signer && !r.witness)) return;
    sig = { signer: r.signer && r.signed_at ? { name: r.signer.name_th, img: await sigData(r.signer.signature_path) } : null,
      witness: r.witness && r.witnessed_at ? { name: r.witness.name_th, img: await sigData(r.witness.signature_path) } : null,
      employee: EMP?.sig ? { name: who(r), img: EMP.sig } : null }; preview(); };

  // ---- การ์ด "ขั้นต่อไป"
  const nextCard = () => {
    const el = $("#ecNext"); if (!el || !r || r.status === "cancelled") { if (el) el.innerHTML = ""; return; }
    const f = flow(r), me = S.user.id, myTurn = r.status === "pending" && ((r.signer_id === me && !r.signed_at) || (r.witness_id === me && !r.witnessed_at));
    const signs = `<div class="ec-signs" style="margin-top:10px">${[["ผู้แทนบริษัท", r.signer_id, r.signed_at], ["พยาน", r.witness_id, r.witnessed_at]].map(([t, u, at]) => u ? `<div class="${at ? "ok" : ""}"><i>${at ? "✓" : "○"}</i><div>${t}: <b>${esc(nameOf(u))}</b> <span>${at ? esc(thDT(at)) : "ยังไม่ลงนาม"}</span></div></div>` : "").join("")}</div>`;
    let t = "ขั้นต่อไป", b = f.t, p = "", cls = "", acts = "";
    if (r.status === "draft" || r.status === "rejected") { b = r.status === "rejected" ? "แก้ไขแล้วส่งลงนามอีกครั้ง" : "ตรวจข้อมูล แล้วส่งให้ผู้แทนบริษัท + พยานลงนาม"; p = r.status === "rejected" ? `เหตุผลที่ส่งกลับ: ${esc(r.reject_reason || "-")}` : "เลือกผู้แทนบริษัทและพยานที่แถบด้านล่าง"; cls = r.status === "rejected" ? "red" : ""; }
    else if (myTurn) { b = r.signer_id === me && !r.signed_at ? "รอคุณลงนามในนามบริษัท" : "รอคุณลงนามเป็นพยาน"; p = "อ่านสัญญาด้านขวา แล้วกดลงนามที่แถบด้านล่าง"; }
    else if (r.status === "pending") { p = "ระบบแจ้งผู้ลงนามแล้ว — กดเตือนได้ถ้ายังเงียบ"; acts = canWrite() ? `<button class="btn btn-sm" data-n="remind">ส่งอีเมลเตือน</button>` : ""; }
    else if (f.step === 3) { p = "ส่งลิงก์ให้พนักงานทาง LINE / SMS หรือให้เซ็นที่แท็บเล็ต — ใช้แผงด้านล่าง"; }
    else if (f.step === 4) { p = f.key === "accept" ? "กด “รับเรื่อง” ในแผงพนักงานลงนาม — ออกจากแท็บเล็ต + คัดลอกลิงก์ดาวน์โหลดส่ง LINE + เก็บเข้าแฟ้ม" : f.key === "code" ? "ใส่รหัสพนักงานในฟอร์ม แล้วสัญญาจะเข้าแฟ้มพนักงานหมวด “สัญญาจ้างงาน” เอง" : "สร้างลิงก์ดาวน์โหลดในแผงด้านล่างแล้วส่งให้พนักงาน"; }
    else if (f.step === 5) { t = "เสร็จสมบูรณ์"; b = "สัญญาลงนามครบทุกฝ่ายและส่งมอบแล้ว"; p = EMP?.filed ? "📁 อยู่ในแฟ้มพนักงานแล้ว" : ""; cls = "done"; }
    el.innerHTML = `<div class="ec-next ${cls}"><div class="t">${t}</div><b>${esc(b)}</b><p>${p}</p>${acts ? `<div class="acts">${acts}</div>` : ""}${r.status !== "draft" ? signs : ""}</div>`;
    el.querySelector('[data-n="remind"]')?.addEventListener("click", async () => toast(await sendMail(r, "ec_sign"), "success"));
  };

  // ---- แผงพนักงานลงนาม
  const LOGT = { accepted: "✅ HR รับเรื่อง", kiosk_assign: "📱 แท็บเล็ต", link_new: "สร้างลิงก์เซ็น", link_rotate: "สร้างลิงก์เซ็นใหม่ (ลิงก์เดิมใช้ไม่ได้)", opened: "พนักงานเปิดอ่านสัญญา", signed: "พนักงานลงนาม + ตั้งรหัส",
    dl_new: "สร้างลิงก์ดาวน์โหลด", dl_rotate: "สร้างลิงก์ดาวน์โหลดใหม่", download: "พนักงานดาวน์โหลด", pin_reset: "ล้างรหัส", pin_set: "พนักงานตั้งรหัสใหม่", unlock: "ปลดล็อก", wrong_id: "ใส่เลขบัตรผิด", wrong_pin: "ใส่รหัสผิด" };
  const autoFile = async () => {
    if (!EMP?.sig || !EMP.state?.accepted_at || EMP.filed || !r.emp_code || !canWrite()) return;   // เข้าแฟ้มหลัง HR รับเรื่อง
    EMP.filed = true; const { fileInBackground } = await import("../js/annual-folder.js"); fileInBackground(`ec:${r.id}`, toast);
  };
  const empPanel = async (reload = true) => {
    const box = $("#ecEmpBox"); if (!box) return;
    if (reload) { try { const had = !!EMP?.sig; EMP = await rpc("ec_emp_get", { p_id: r.id }); S.emp[r.id] = EMP.state; if (EMP.sig && !had) loadSig(); autoFile(); nextCard(); badges(); }
      catch (er) { box.innerHTML = `<div class="ec-bad">${esc(er.message)}</div>`; return; } }
    const s = EMP.state || {}, signed = s.stage === "signed", noId = !(r.id_last5 || r.id_card);
    const tabLine = () => canWrite() ? `<div class="ec-meta">📱 ${devName(s.kiosk_for) ? `อยู่ในคิว <b>${esc(devName(s.kiosk_for))}</b> · <a data-e="tab">เปลี่ยน / เอาออก</a>` : `<a data-e="tab">ส่งเข้าแท็บเล็ต</a> ให้เซ็นต่อหน้า`}</div>` : "";
    box.innerHTML = `<div class="card-t" style="font-size:14.5px">✍️ พนักงานลงนามออนไลน์</div>
      ${EMP.locked ? `<div class="ec-next red" style="padding:10px 12px;margin-top:10px"><b style="font-size:13px">🔒 ใส่เลข/รหัสผิดหลายครั้ง ล็อกอยู่ ${EMP.locked} นาที</b><div class="acts"><button class="btn btn-sm" data-e="unlock">ปลดล็อก</button></div></div>` : ""}
      ${!signed ? (noId ? `<p class="ec-bad" style="font-size:12.5px">ใส่เลขบัตรประชาชนในสัญญาก่อน — พนักงานใช้ 5 ตัวท้ายยืนยันตัว</p>`
        : EMP.sign_token && !s.expired ? `<div class="ec-link"><input class="inp" readonly value="${esc(empUrl(EMP.sign_token))}"><button class="btn btn-sm btn-g" data-e="msg">คัดลอกข้อความ LINE</button><button class="btn btn-sm" data-e="url">ลิงก์</button></div>
          <div class="ec-meta">${s.opened_at ? `◔ พนักงานเปิดอ่านแล้ว ${esc(thDT(s.opened_at))} · ยังไม่ได้ลงนาม` : "ยังไม่ได้เปิด"} · ใช้ได้ถึง ${esc(thLong(String(s.link_exp || "").slice(0, 10)))} · <a data-e="rotate">สร้างลิงก์ใหม่</a></div>${tabLine()}`
        : `${s.expired ? `<p class="ec-bad" style="font-size:12.5px;margin:8px 0">ลิงก์เดิมหมดอายุแล้ว</p>` : ""}<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-sm btn-g" data-e="new">✍️ สร้างลิงก์ส่ง LINE / SMS</button>${canWrite() ? `<button class="btn btn-sm" data-e="tab">📱 ${devName(s.kiosk_for) ? `อยู่ที่ ${esc(devName(s.kiosk_for))}` : "ส่งเข้าแท็บเล็ต"}</button>` : ""}</div>
          <div class="ec-meta" style="margin-top:6px">พนักงานยืนยันด้วยเลขบัตร 5 ตัวท้าย อ่าน เซ็น แล้วตั้งรหัส 5 หลักเอง · ลิงก์ใช้ได้ 14 วัน</div>`)
      : `<p class="ec-ok" style="font-size:13px;margin:8px 0">✓ พนักงานลงนามแล้ว ${esc(thDT(s.signed_at))}${s.pin ? "" : " · <b>รหัสถูกล้าง</b> รอพนักงานตั้งใหม่"}${s.accepted_at ? ` · รับเรื่องแล้ว${s.accepted_by ? ` โดย ${esc(s.accepted_by)}` : ""}` : ""}${EMP.filed ? " · 📁 อยู่ในแฟ้มพนักงานแล้ว" : ""}</p>
        ${!s.accepted_at ? `<button class="btn btn-g" data-e="accept" style="width:100%;justify-content:center">✅ รับเรื่อง + ส่งลิงก์ดาวน์โหลดให้พนักงาน</button>
          <div class="ec-meta" style="margin-top:6px">กดแล้ว: ออกจากแท็บเล็ตทันที · คัดลอกข้อความ LINE พร้อมลิงก์ดาวน์โหลด (พนักงานใช้รหัส 5 หลักที่ตั้งไว้) · ${r.emp_code ? "เก็บเข้าแฟ้มพนักงานหมวด “สัญญาจ้างงาน”" : "ใส่รหัสพนักงานเมื่อมีแล้ว สัญญาจะเข้าแฟ้มพนักงานเอง"}</div>`
        : EMP.dl_token ? `<div class="ec-link"><input class="inp" readonly value="${esc(empUrl(EMP.dl_token))}"><button class="btn btn-sm btn-g" data-e="dlmsg">คัดลอกข้อความ LINE</button><button class="btn btn-sm" data-e="dlurl">ลิงก์</button></div>
          <div class="ec-meta">${s.dl_count ? `ดาวน์โหลดแล้ว ${s.dl_count} ครั้ง · ล่าสุด ${esc(thDT(s.last_dl))}` : "ยังไม่ได้ดาวน์โหลด"} · <a data-e="reset">พนักงานลืมรหัส → ล้างรหัส</a> · <a data-e="dlrotate">สร้างลิงก์ใหม่</a></div>`
        : `<button class="btn btn-sm btn-g" data-e="dlnew">📥 สร้างลิงก์ดาวน์โหลดให้พนักงาน</button><div class="ec-meta" style="margin-top:6px">พนักงานเปิดด้วยรหัส 5 หลักที่ตั้งไว้ · ลิงก์ใช้ได้ตลอด</div>`}`}
      ${EMP.log?.length ? `<details class="ec-log"><summary>ประวัติ (${EMP.log.length})</summary>${EMP.log.map(x => `<div><span>${esc(thDT(x.at))}</span>${esc(LOGT[x.action] || x.action)}${x.who && x.who !== "พนักงาน" ? ` · ${esc(x.who)}` : ""}</div>`).join("")}</details>` : ""}`;
    box.querySelectorAll("[data-e]").forEach(b => b.onclick = async ev => { ev.preventDefault(); const k = b.dataset.e;
      try {
        if (k === "tab") return tabletPick(r, () => empPanel());
        if (k === "accept") { b.disabled = true; await acceptEmp(r, false); await empPanel(); badges(); return; }   // empPanel → autoFile เก็บเข้าแฟ้ม
        if (k === "url") return copy(empUrl(EMP.sign_token), "คัดลอกลิงก์แล้ว");
        if (k === "msg") return copy(signMsg(r, empUrl(EMP.sign_token), s.link_exp), "คัดลอกข้อความแล้ว — วางใน LINE / SMS ได้เลย");
        if (k === "dlurl") return copy(empUrl(EMP.dl_token), "คัดลอกลิงก์แล้ว");
        if (k === "dlmsg") return copy(dlMsg(r, empUrl(EMP.dl_token)), "คัดลอกข้อความแล้ว — วางใน LINE / SMS ได้เลย");
        if (k === "rotate" && !confirm("สร้างลิงก์ใหม่? ลิงก์เดิมที่ส่งไปจะใช้ไม่ได้ทันที")) return;
        if (k === "dlrotate" && !confirm("สร้างลิงก์ดาวน์โหลดใหม่? ลิงก์เดิมจะใช้ไม่ได้ (รหัสของพนักงานยังเหมือนเดิม)")) return;
        if (k === "reset" && !confirm("ล้างรหัสของพนักงาน? เมื่อพนักงานเปิดลิงก์ดาวน์โหลด ระบบจะให้ยืนยันเลขบัตร 5 ตัวท้ายแล้วตั้งรหัสใหม่")) return;
        const fn = { new: "ec_emp_link", rotate: "ec_emp_link", dlnew: "ec_emp_dl_link", dlrotate: "ec_emp_dl_link", reset: "ec_emp_pin_reset", unlock: "ec_emp_unlock" }[k];
        const data = await rpc(fn, { p_id: r.id, ...(k.includes("rotate") ? { p_rotate: true } : {}) });
        await empPanel();
        if (k === "new" || k === "rotate") copy(signMsg(r, empUrl(data.token), data.exp), "สร้างลิงก์แล้ว · คัดลอกข้อความไว้แล้ว — วางใน LINE / SMS ได้เลย");
        else if (k === "dlnew" || k === "dlrotate") copy(dlMsg(r, empUrl(data.token)), "สร้างลิงก์แล้ว · คัดลอกข้อความไว้แล้ว — วางใน LINE / SMS ได้เลย");
        else toast(k === "reset" ? "ล้างรหัสแล้ว — ส่งลิงก์ดาวน์โหลดเดิมให้พนักงานตั้งรหัสใหม่" : "ปลดล็อกแล้ว", "success");
      } catch (er) { toast(er.message, "error"); }
    });
  };

  // ---- แถบปุ่มล่าง
  const bar = () => {
    const sgList = S.signers.filter(s => s.can_sign !== false), me = S.user.id;
    const sgSel = r?.signer_id || (sgList.find(s => s.user_id !== me) || sgList[0])?.user_id || "";
    const wtSel = r?.witness_id || (S.signers.find(s => s.user_id === me && s.user_id !== sgSel) || S.signers.find(s => s.user_id !== sgSel))?.user_id || "";
    const canPair = sgList.length > 0 && S.signers.some(s => s.user_id !== sgSel);
    const noPair = !sgList.length ? "ยังไม่มีผู้แทนบริษัท — ให้ Admin ให้สิทธิ์ “ลงนามสัญญาจ้างงาน” และให้คนนั้นตั้งลายเซ็นก่อน"
      : sgList.length === 1 && sgList[0].user_id === me ? "ผู้แทนบริษัทกับพยานต้องเป็นคนละคน — ต้องมีผู้แทนบริษัทอีกคน" : "ต้องมีพยานอีกคน — คนออกสัญญาเป็นพยานได้ ตั้งลายเซ็นของคุณก่อน";
    const st = r?.status || "draft", myTurn = st === "pending" && ((r.signer_id === me && !r.signed_at) || (r.witness_id === me && !r.witnessed_at));
    $("#ecBar").innerHTML = editable ? `${r ? `<button class="btn btn-sm" data-cancel>ยกเลิกสัญญา</button>` : ""}<span class="sp"></span>
        <button class="btn" data-save>บันทึกร่าง</button><button class="btn" data-print>พิมพ์ร่าง</button>
        <select class="inp" id="ecSg">${sgList.map(s => `<option value="${s.user_id}" ${sgSel === s.user_id ? "selected" : ""}>ผู้แทนบริษัท: ${esc(s.name)}</option>`).join("") || `<option value="">ยังไม่มีผู้ลงนาม</option>`}</select>
        <select class="inp" id="ecWt">${S.signers.map(s => `<option value="${s.user_id}" ${wtSel === s.user_id ? "selected" : ""}>พยาน: ${s.user_id === me ? "ฉัน · " : ""}${esc(s.name)}</option>`).join("") || `<option value="">ยังไม่มีพยาน</option>`}</select>
        ${canPair ? "" : `<span class="warn">${esc(noPair)}</span>`}<button class="btn btn-p" data-submit ${canPair ? "" : "disabled"}>ส่งลงนาม →</button>`
      : myTurn ? `<button class="btn" data-reject>ส่งกลับแก้ไข</button><span class="sp"></span><button class="btn btn-g" data-sign>✓ ลงนาม${r.signer_id === me && !r.signed_at ? "ในนามบริษัท" : "เป็นพยาน"}</button>`
      : st === "signed" && canWrite() ? `<button class="btn btn-sm" data-cancel>ยกเลิกสัญญา</button><span class="sp"></span><span class="ec-hint">พิมพ์ฉบับจริงต้องมีเลขบัตรเต็ม 13 หลัก</span><button class="btn btn-p" data-print>🖨 พิมพ์ / PDF ฉบับลงนาม</button>`
      : st === "pending" && canWrite() ? `<button class="btn btn-sm" data-cancel>ยกเลิกสัญญา</button><span class="sp"></span><button class="btn" data-resend>ส่งอีเมลเตือน</button>`
      : `<span class="sp"></span><a class="btn" href="#/list">กลับรายการ</a>`;
    const on = (sel, fn) => $("#ecBar").querySelector(sel)?.addEventListener("click", fn);
    on("[data-save]", async () => { if (await save()) reopen("บันทึกร่างแล้ว"); });
    on("[data-print]", async () => {
      if (r?.status === "signed") { if (!idFull || !idValid(idFull)) { toast("ใส่เลขบัตรประชาชนเต็ม 13 หลักก่อนพิมพ์ฉบับจริง", "error"); $("#ecId")?.focus(); return; }
        if (r.id_last5 && idFull.slice(-5) !== r.id_last5) { toast("เลขบัตรไม่ตรงกับ 5 ตัวท้ายที่บันทึกไว้", "error"); return; }
        if (!r.id_card) { const { error } = await supabase.from("emp_contracts").update({ id_card: idFull }).eq("id", r.id); if (!error) r.id_card = idFull; } }
      const w = window.open("", "_blank"); if (!w) { toast("เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาต pop-up แล้วลองใหม่", "error"); return; }
      w.document.open(); w.document.write(html()); w.document.close(); setTimeout(async () => { try { await w.document.fonts?.ready; } catch { /* พิมพ์ต่อ */ } w.focus(); w.print(); }, 700);
    });
    on("[data-submit]", async () => {
      const sg = $("#ecSg").value, wt = $("#ecWt").value; if (!sg || !wt) return toast("เลือกผู้แทนบริษัทและพยาน", "error"); if (sg === wt) return toast("ผู้แทนบริษัทกับพยานต้องเป็นคนละคน", "error");
      if (!(await save())) return;
      try {
        Object.assign(r, await rpc("ec_submit", { p_id: r.id, p_signer: sg, p_witness: wt }));
        if (wt === me && confirm("คุณเป็นพยานของสัญญานี้ — ลงนามพยานด้วยลายเซ็นที่ตั้งไว้เลยไหม?")) { try { Object.assign(r, await rpc("ec_sign", { p_id: r.id })); } catch (e) { toast(e.message, "error"); } }
        reopen(`ส่งลงนามแล้ว · ${await sendMail(r, "ec_sign")}`);
      } catch (e) { toast(e.message, "error"); }
    });
    on("[data-resend]", async () => toast(await sendMail(r, "ec_sign"), "success"));
    on("[data-sign]", async () => {
      if (!confirm(`ลงนามสัญญาจ้างของ ${who(r)} ด้วยลายเซ็นที่ตั้งไว้?`)) return;
      try { Object.assign(r, await rpc("ec_sign", { p_id: r.id })); reopen(r.status === "signed" ? `ลงนามครบแล้ว · ${await sendMail(r, "ec_signed")} · ขั้นต่อไป: ให้พนักงานเซ็น` : "ลงนามแล้ว · รออีกคนลงนาม"); }
      catch (e) { toast(e.message, "error"); }
    });
    on("[data-reject]", async () => {
      const why = prompt("เหตุผลที่ส่งกลับ"); if (why == null) return;
      try { Object.assign(r, await rpc("ec_reject", { p_id: r.id, p_reason: why })); reopen(`ส่งกลับแล้ว · ${await sendMail(r, "ec_rejected")}`); } catch (e) { toast(e.message, "error"); }
    });
    on("[data-cancel]", async () => {
      if (!confirm("ยกเลิกสัญญาฉบับนี้? (ประวัติยังอยู่)")) return;
      const { data, error } = await supabase.from("emp_contracts").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", r.id).select().single();
      if (error) return toast(error.message, "error"); Object.assign(r, data); reopen("ยกเลิกแล้ว");
    });
  };
  form(); bar(); nextCard(); preview();
  if (r?.status === "signed" && canWrite()) empPanel().then(() => { if (!EMP?.sig) loadSig(); }); else loadSig();
}

// ---------------------------------------------------------------- ลากกรอบที่บัตร (อ่านไม่ครบ)
function cropPicker(canvas, onPick) {
  const el = document.createElement("div"); el.className = "ec-modal";
  el.innerHTML = `<div><div class="h">ลากกรอบรอบหน้าบัตร<button class="btn btn-sm btn-ghost" data-x>✕</button></div>
    <div class="b"><div class="muted" style="font-size:12.5px;margin-bottom:8px">ลากเมาส์ (หรือนิ้ว) คลุมเฉพาะหน้าบัตรที่มีชื่อ เลขบัตร ที่อยู่</div>
      <div id="cpWrap" style="position:relative;touch-action:none;user-select:none"><img id="cpImg" style="display:block;width:100%" draggable="false">
      <div id="cpBox" style="position:absolute;border:2px solid #1F4C8F;background:rgba(31,76,143,.12);display:none;pointer-events:none"></div></div></div>
    <div class="f"><button class="btn" data-x>ยกเลิก</button><button class="btn btn-p" id="cpGo" disabled>อ่านส่วนที่เลือก</button></div></div>`;
  document.body.appendChild(el);
  const q = s => el.querySelector(s), img = q("#cpImg"), bx = q("#cpBox"), wrap = q("#cpWrap"); let st = null, rect = null;
  img.src = canvas.toDataURL("image/jpeg", .85);
  el.querySelectorAll("[data-x]").forEach(b => b.onclick = () => el.remove());
  const pos = e => { const b = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(b.width, e.clientX - b.left)), y: Math.max(0, Math.min(b.height, e.clientY - b.top)) }; };
  wrap.onpointerdown = e => { st = pos(e); wrap.setPointerCapture(e.pointerId); };
  wrap.onpointermove = e => { if (!st) return; const p = pos(e), x = Math.min(st.x, p.x), y = Math.min(st.y, p.y), w = Math.abs(p.x - st.x), h = Math.abs(p.y - st.y);
    Object.assign(bx.style, { display: "block", left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    const k = canvas.width / img.getBoundingClientRect().width; rect = { x: x * k, y: y * k, w: w * k, h: h * k }; q("#cpGo").disabled = !(w > 20 && h > 20); };
  wrap.onpointerup = () => { st = null; };
  q("#cpGo").onclick = () => { el.remove(); onPick(rect); };
}

boot();

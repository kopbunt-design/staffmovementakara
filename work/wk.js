// ===== Akara Work (/work) — ติดตามงานทีม Com&Ben · user 2026-12-11 "ติดตามงาน + ป้องกันงานเราหลุด" =====
// งานประจำ (สร้างเองทุกรอบ) · งานแทรก · โปรเจกต์ · งานที่ระบบเตือนจากข้อมูลจริง — ข้อมูล azure-app/work.py · กติกา js/work-calc.js
// ห้าม import js/app.js · งานหมวดลับ (เงินเดือน/วินัย/สุขภาพ) เซิร์ฟเวอร์กรองตามสิทธิ์แล้ว หน้านี้ไม่ต้องกรองซ้ำ
import { supabase } from "../js/supabase-config.js";
import * as W from "../js/work-calc.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const I = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  ck: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  cmt: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg>',
  rep: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7Z"/></svg>',
  l: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>', r: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
};
const CAT = { general: "ทั่วไป", salary: "เงินเดือน/ค่าตอบแทน", discipline: "วินัย", health: "สุขภาพ" };
const ST = { todo: "ยังไม่เริ่ม", doing: "กำลังทำ", waiting: "รอคนอื่น", done: "เสร็จ", cancelled: "ยกเลิก" };
const PRI = { 1: "ด่วน", 2: "ปกติ", 3: "ไม่ด่วน" };
const KIND = { routine: ["งานประจำ", "chip-blue"], auto: ["ระบบเตือน", "chip-gold"], project: ["โปรเจกต์", "chip-em"], adhoc: ["", ""] };

const S = { D: null, team: new Map(), who: "*", show: {}, open: null, calYm: "", dragId: null };
const today = () => S.D?.today || new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const nameOf = uid => uid ? (S.team.get(uid)?.name || "(ไม่ได้อยู่ในทีมแล้ว)") : "ยังไม่มีคนรับ";
const ini = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "?";
const av = uid => `<span class="av ${uid ? "" : "none"}" title="${esc(nameOf(uid))}">${uid ? esc(ini(nameOf(uid))) : "?"}</span>`;
const bkkTs = v => { const d = new Date(v); return isNaN(d) ? String(v || "") : new Date(d.getTime() + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 16); };

function toast(msg, type = "") {
  const t = document.createElement("div"); t.className = "toast " + (type === "error" ? "err" : type === "success" ? "ok" : ""); t.textContent = msg;
  $("#fxToasts").appendChild(t); setTimeout(() => t.remove(), type === "error" ? 7000 : 3000);
}
const rpc = async (name, args) => { const { data, error } = await supabase.rpc(name, args); if (error) throw new Error(error.message); return data; };
const head = (eyebrow, title, sub, actions = "") => `<div class="fx-head"><div><div class="fx-eyebrow">${eyebrow}</div><div class="fx-title">${title}</div>
  <div class="fx-sub">${sub}</div></div><div class="fx-actions">${actions}</div></div>`;
const userOpts = (sel, blank = "ยังไม่มีคนรับ") => `<option value="">${blank}</option>` +
  S.D.team.map(u => `<option value="${esc(u.uid)}" ${u.uid === sel ? "selected" : ""}>${esc(u.name)}</option>`).join("");
const catOpts = sel => S.D.cats.map(c => `<option value="${c}" ${c === (sel || "general") ? "selected" : ""}>${c === "general" ? "" : "🔒 "}${CAT[c]}</option>`).join("");
const projOpts = sel => `<option value="">— ไม่อยู่ในโปรเจกต์ —</option>` +
  S.D.projects.filter(p => p.status === "active" || p.id === +sel).map(p => `<option value="${p.id}" ${p.id === +sel ? "selected" : ""}>${esc(p.title)}</option>`).join("");

// ---------------------------------------------------------------- โหลด
async function load() {
  S.D = await rpc("work_data", {});
  S.team = new Map(S.D.team.map(u => [u.uid, u]));
  badge();
}
async function boot() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { $("#fxMain").innerHTML = `<div class="card card-b" style="max-width:460px;margin:60px auto;text-align:center"><div class="card-t" style="justify-content:center">กรุณาเข้าสู่ระบบ</div>
      <p class="muted">ใช้บัญชีเดียวกับระบบ HR</p><a class="btn btn-p" href="/">ไปหน้าเข้าสู่ระบบ HR</a></div>`; return; }
  const { data: perms } = await supabase.rpc("my_permissions");
  const P = new Set((perms || []).map(p => typeof p === "string" ? p : p.perm_key || p.key));
  const name = session.user.user_metadata?.full_name || session.user.email || "";
  $("#fxUser").innerHTML = `<div class="av">${esc(ini(name))}</div><div><b>${esc(name)}</b><span>ทีม Com&amp;Ben</span></div>`;
  if (!P.has("page.work")) { $("#fxMain").innerHTML = `<div class="empty">บัญชีนี้ยังไม่มีสิทธิ์ใช้ Akara Work — ให้ Admin เพิ่มสิทธิ์ “Akara Work · ติดตามงานทีม” ที่ User Management</div>`; return; }
  try { await load(); } catch (e) { $("#fxMain").innerHTML = `<div class="card card-b"><b>โหลดข้อมูลไม่สำเร็จ</b><p class="muted">${esc(e.message)}</p></div>`; return; }
  S.calYm = today().slice(0, 7);
  window.addEventListener("hashchange", route);
  route();
  setInterval(async () => { if (document.hidden || S.open) return; try { await load(); route(true); } catch { /* ออฟไลน์ชั่วคราว */ } }, 5 * 60e3);
}
function route(keepScroll) {
  const [r, a] = location.hash.replace(/^#\/?/, "").split("/");
  const nav = r === "t" ? "my" : r === "p" ? "projects" : (r || "my");
  document.querySelectorAll("#fxNav a[data-r]").forEach(x => x.classList.toggle("on", x.dataset.r === nav));
  ({ my: myPage, team: teamPage, cal: calPage, projects: projectsPage, p: () => projectPage(+a), routines: routinesPage, settings: settingsPage,
     t: () => { myPage(); if (a && S.open !== +a) openTask(+a); } }[r || "my"] || myPage)();
  if (!keepScroll) window.scrollTo(0, 0);
}
const mine = () => S.D.tasks.filter(t => t.assignee === S.D.me);
function badge() {
  const T = today(), my = mine().map(t => W.bucket(t, T));
  const n = my.filter(b => b === "overdue" || b === "today" || b === "follow").length;
  $("#navMy").textContent = n ? String(n) : "";
  const un = S.D.tasks.filter(t => W.isOpen(t) && !t.assignee).length, od = S.D.tasks.filter(t => W.bucket(t, T) === "overdue").length;
  $("#navTeam").textContent = un + od ? String(un + od) : "";
}
const render = html => { $("#fxMain").innerHTML = html; };

// ---------------------------------------------------------------- แถวงาน
function row(t, { showWho = false } = {}) {
  const T = today(), [dl, tone] = W.dueLabel(t, T), stale = W.staleDays(t, T);
  const ckl = t.checklist || [], cd = ckl.filter(x => x.done).length;
  const k = KIND[t.kind] || KIND.adhoc, proj = t.project_id ? S.D.projects.find(p => p.id === t.project_id) : null;
  const meta = [
    t.status === "doing" ? `<span class="chip chip-blue">กำลังทำ</span>` : "",
    t.status === "waiting" ? `<span class="chip chip-amb">รอ ${esc(t.waiting_on || "")}${t.follow_up ? ` · ตาม ${W.dShort(t.follow_up)}` : ""}</span>` : "",
    proj ? `<span class="chip chip-em">${esc(proj.title)}</span>` : k[0] ? `<span class="chip ${k[1]}">${k[0]}</span>` : "",
    t.category !== "general" ? `<span class="lock">${I.lock}${CAT[t.category]}</span>` : "",
    ckl.length ? `<span>☑ ${cd}/${ckl.length}</span>` : "",
    t.n_comment ? `<span>💬 ${t.n_comment}</span>` : "",
    stale ? `<span class="chip chip-gray">ไม่ขยับ ${stale} วัน</span>` : "",
  ].filter(Boolean).join("");
  return `<div class="task ${t.status === "done" ? "done" : t.status === "cancelled" ? "cancelled" : ""}" data-t="${t.id}">
    <button class="ck" data-ck="${t.id}" title="${t.status === "done" ? "ทำต่อ" : "เสร็จแล้ว"}">${I.ck}</button>
    <div class="body"><div class="tt">${t.priority === 1 && W.isOpen(t) ? '<span class="pri">ด่วน · </span>' : ""}${esc(t.title)}</div>${meta ? `<div class="meta">${meta}</div>` : ""}</div>
    <div class="right">${dl ? `<span class="due ${tone}">${dl}</span>` : ""}${showWho ? av(t.assignee) : ""}</div></div>`;
}
const list = (ts, o) => ts.length ? `<div class="tl-list">${W.sortTasks(ts).map(t => row(t, o)).join("")}</div>` : "";
function wireRows(root = $("#fxMain")) {
  root.querySelectorAll("[data-ck]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const t = S.D.tasks.find(x => x.id === +b.dataset.ck); if (!t) return;
    const to = t.status === "done" ? "todo" : "done";
    try { await rpc("work_task_save", { p_row: { id: t.id, ver: t.ver, status: to } }); await load(); route(true);
      toast(to === "done" ? "เสร็จแล้ว ✓" : "กลับมาทำต่อ", "success"); } catch (err) { toast(err.message, "error"); }
  });
  root.querySelectorAll("[data-t]").forEach(el => el.onclick = () => openTask(+el.dataset.t));
}

// ---------------------------------------------------------------- เพิ่มงานเร็ว
const quickAdd = (o = {}) => `<form class="qa" id="qa">
  <input class="inp t" name="title" placeholder="+ เพิ่มงาน… พิมพ์แล้วกด Enter" autocomplete="off" required>
  <input class="inp" type="date" name="due" title="วันส่ง" value="${o.due || ""}">
  <select class="inp" name="assignee" title="ผู้รับผิดชอบ">${userOpts(o.assignee ?? S.D.me)}</select>
  ${S.D.cats.length > 1 ? `<select class="inp" name="category" title="หมวด">${catOpts("general")}</select>` : ""}
  <button class="btn btn-p">${I.plus}เพิ่ม</button></form>`;
function wireQuick(extra = {}) {
  const f = $("#qa"); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    if (!d.title.trim()) return;
    try { await rpc("work_task_save", { p_row: { ...d, ...extra, due: d.due || null, assignee: d.assignee || null } });
      await load(); route(true); toast("เพิ่มงานแล้ว", "success"); $("#qa [name=title]")?.focus(); } catch (err) { toast(err.message, "error"); }
  };
}

// ---------------------------------------------------------------- งานของฉัน
function myPage() {
  const T = today(), my = mine(), by = {};
  for (const t of my) (by[W.bucket(t, T)] ||= []).push(t);
  const un = S.D.tasks.filter(t => W.isOpen(t) && !t.assignee);
  const stale = my.filter(t => W.staleDays(t, T)).length;
  const k = (id, lb, n, tone) => `<button class="wk-kpi ${n ? tone : "zero"}" data-go="${id}"><span>${lb}</span><b>${n}</b></button>`;
  const doneRecent = (by.done || []).filter(t => t.status === "done" && W.bkk(t.done_at || t.updated_at) >= W.addDays(T, -14));
  const tone = { overdue: "red", follow: "amb", today: "amb" };
  const sec = (id, lb, ts, extra = "") => ts?.length ? `<div class="grp-h ${tone[id] || ""}" id="g-${id}">${lb}<span class="n">${ts.length}</span>${extra}</div>${list(ts)}` : "";
  render(`${head("AKARA WORK", "งานของฉัน", `${W.dow(T)} ${W.dLong(T)} · ${my.filter(W.isOpen).length} งานที่เปิดอยู่${stale ? ` · <b>${stale}</b> งานไม่ขยับเกิน ${W.STALE_DAYS} วัน` : ""}`,
      `<button class="btn btn-g" id="newT">${I.plus}งานใหม่ (ละเอียด)</button>`)}
    ${quickAdd()}
    <div class="wk-kpis">${k("overdue", "เลยกำหนด", (by.overdue || []).length, "red")}${k("follow", "ถึงวันตามต่อ", (by.follow || []).length, "amb")}
      ${k("today", "ต้องเสร็จวันนี้", (by.today || []).length, "amb")}${k("week", "7 วันข้างหน้า", (by.week || []).length, "blue")}
      ${k("waiting", "รอคนอื่น", (by.waiting || []).length, "blue")}${k("un", "ทีม: ยังไม่มีคนรับ", un.length, "amb")}</div>
    ${sec("overdue", "🔴 เลยกำหนด", by.overdue)}${sec("follow", "⏰ ถึงวันตามต่อ — ทวงหรืออัปเดต", by.follow)}${sec("today", "วันนี้", by.today)}
    ${sec("week", "7 วันข้างหน้า", by.week)}${sec("later", "ถัดไป", by.later)}${sec("nodate", "ยังไม่กำหนดวันส่ง", by.nodate)}
    ${sec("waiting", "⏸ รอคนอื่น", by.waiting)}
    ${un.length ? `<div class="grp-h amb" id="g-un">ทีม: ยังไม่มีคนรับ<span class="n">${un.length}</span><span class="hint">กดเข้าไปแล้วเลือกผู้รับผิดชอบ</span></div>${list(un, { showWho: true })}` : ""}
    ${my.filter(W.isOpen).length || un.length ? "" : `<div class="card mt"><div class="empty">ไม่มีงานค้าง 🎉 — เพิ่มงานด้านบน หรือตั้ง <a href="#/routines">งานประจำ</a> ให้ระบบสร้างให้ทุกเดือน</div></div>`}
    ${doneRecent.length ? `<div class="grp-h" id="g-done">✓ เสร็จใน 14 วัน<span class="n">${doneRecent.length}</span><button class="btn btn-sm btn-ghost" id="tgDone">${S.show.done ? "ซ่อน" : "แสดง"}</button></div>
      ${S.show.done ? list(doneRecent) : ""}` : ""}`);
  wireQuick(); wireRows();
  $("#newT").onclick = () => openTask(null);
  document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => document.getElementById("g-" + b.dataset.go)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  const tg = $("#tgDone"); if (tg) tg.onclick = () => { S.show.done = !S.show.done; myPage(); };
}

// ---------------------------------------------------------------- ทั้งทีม
function teamPage() {
  const T = today(), open = S.D.tasks.filter(W.isOpen);
  const stat = uid => { const ts = open.filter(t => (t.assignee || "") === uid), b = ts.map(t => W.bucket(t, T));
    return { n: ts.length, od: b.filter(x => x === "overdue").length, wk: b.filter(x => x === "today" || x === "week").length, wt: b.filter(x => x === "waiting" || x === "follow").length }; };
  const card = (uid, name) => { const s = stat(uid);
    return `<div class="pcard ${S.who === uid ? "on" : ""}" data-who="${esc(uid)}"><div class="who"><div class="a">${uid ? esc(ini(name)) : "?"}</div><div><b>${esc(name)}</b><span>${s.n} งานเปิดอยู่</span></div></div>
      <div class="st"><div class="${s.od ? "red" : ""}"><b>${s.od}</b><span>เลยกำหนด</span></div><div class="${s.wk ? "amb" : ""}"><b>${s.wk}</b><span>7 วันนี้</span></div>
      <div><b>${s.wt}</b><span>รอคนอื่น</span></div><div><b>${s.n - s.od - s.wk - s.wt}</b><span>อื่น ๆ</span></div></div></div>`; };
  const cards = S.D.team.map(u => card(u.uid, u.name)).join("") + (stat("").n ? card("", "ยังไม่มีคนรับ") : "");
  const shown = S.who === "*" ? open : open.filter(t => (t.assignee || "") === S.who);
  const by = {}; for (const t of shown) (by[W.bucket(t, T)] ||= []).push(t);
  render(`${head("AKARA WORK", "งานทั้งทีม", "กดการ์ดคนเพื่อดูเฉพาะงานของคนนั้น · กดอีกครั้งเพื่อดูทั้งทีม", "")}
    <div class="people">${cards}</div>
    ${W.BUCKETS.filter(([id]) => id !== "done" && by[id]?.length).map(([id, lb]) =>
      `<div class="grp-h ${id === "overdue" ? "red" : id === "follow" ? "amb" : ""}">${lb}<span class="n">${by[id].length}</span></div>${list(by[id], { showWho: true })}`).join("")
      || `<div class="card mt"><div class="empty">ไม่มีงานค้าง</div></div>`}`);
  document.querySelectorAll("[data-who]").forEach(c => c.onclick = () => { S.who = S.who === c.dataset.who ? "*" : c.dataset.who; teamPage(); });
  wireRows();
}

// ---------------------------------------------------------------- ปฏิทิน
function calPage() {
  const T = today(), ym = S.calYm, days = W.monthGrid(ym), mode = S.show.calAll ? "all" : "me";
  const ts = S.D.tasks.filter(t => t.due && t.status !== "cancelled" && (mode === "all" || t.assignee === S.D.me));
  const on = d => W.sortTasks(ts.filter(t => t.due.slice(0, 10) === d));
  const [y, m] = ym.split("-").map(Number), mv = k => { const t = y * 12 + m - 1 + k; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };
  render(`${head("AKARA WORK", "ปฏิทินวันส่ง", "กดวันว่างเพื่อเพิ่มงานวันนั้น · กดงานเพื่อเปิดดู",
      `<div class="seg"><button data-m="me" class="${mode === "me" ? "on" : ""}">ของฉัน</button><button data-m="all" class="${mode === "all" ? "on" : ""}">ทั้งทีม</button></div>
       <button class="btn btn-sm" data-mv="-1">${I.l}</button><b style="min-width:120px;text-align:center">${W.dLong(ym + "-01").replace(/^1 /, "")}</b><button class="btn btn-sm" data-mv="1">${I.r}</button>
       <button class="btn btn-sm" data-mv="0">วันนี้</button>`)}
    <div class="cal">${["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."].map(d => `<div class="dh">${d}</div>`).join("")}
    ${days.map(d => { const e = on(d);
      return `<div class="day ${d.slice(0, 7) !== ym ? "out" : ""} ${d === T ? "td" : ""}" data-day="${d}"><div class="dn">${+d.slice(8)}</div>
        ${e.slice(0, 4).map(t => `<div class="ev ${!W.isOpen(t) ? "done" : d < T ? "red" : ""}" data-t="${t.id}" title="${esc(t.title)} · ${esc(nameOf(t.assignee))}">${mode === "all" ? esc(ini(nameOf(t.assignee))) + " · " : ""}${esc(t.title)}</div>`).join("")}
        ${e.length > 4 ? `<div class="more">+${e.length - 4} งาน</div>` : ""}</div>`; }).join("")}</div>`);
  document.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { S.show.calAll = b.dataset.m === "all"; calPage(); });
  document.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { S.calYm = b.dataset.mv === "0" ? T.slice(0, 7) : mv(+b.dataset.mv); calPage(); });
  document.querySelectorAll("[data-t]").forEach(el => el.onclick = e => { e.stopPropagation(); openTask(+el.dataset.t); });
  document.querySelectorAll("[data-day]").forEach(el => el.onclick = () => openTask(null, { due: el.dataset.day }));
}

// ---------------------------------------------------------------- โปรเจกต์
function projectsPage() {
  const ps = S.D.projects, act = ps.filter(p => p.status === "active"), other = ps.filter(p => p.status !== "active");
  const card = p => { const pct = p.n ? Math.round(p.n_done / p.n * 100) : 0, open = S.D.tasks.filter(t => t.project_id === p.id && W.isOpen(t));
    const od = open.filter(t => W.bucket(t, today()) === "overdue").length;
    return `<a class="proj" href="#/p/${p.id}"><b>${esc(p.title)}</b><div class="hint">${esc(nameOf(p.owner))}${p.due ? ` · ส่ง ${W.dLong(p.due)}` : ""}${p.category !== "general" ? ` · 🔒 ${CAT[p.category]}` : ""}</div>
      <div class="prog"><i style="width:${pct}%"></i></div><div class="hint">${p.n_done}/${p.n} งานเสร็จ (${pct}%)${od ? ` · <span style="color:var(--red-600);font-weight:600">${od} เลยกำหนด</span>` : ""}
      ${p.status !== "active" ? ` · ${p.status === "done" ? "ปิดโปรเจกต์แล้ว" : "ยกเลิก"}` : ""}</div></a>`; };
  render(`${head("AKARA WORK", "โปรเจกต์", "งานใหญ่ที่มีหลายขั้น เช่น โบนัสประจำปี · ล.ย.01 ประจำปี · ปรับระบบ", `<button class="btn btn-g" id="newP">${I.plus}โปรเจกต์ใหม่</button>`)}
    ${act.length ? `<div class="projs">${act.map(card).join("")}</div>` : `<div class="card"><div class="empty">ยังไม่มีโปรเจกต์</div></div>`}
    ${other.length ? `<div class="grp-h">ปิด / ยกเลิกแล้ว<span class="n">${other.length}</span></div><div class="projs">${other.map(card).join("")}</div>` : ""}`);
  $("#newP").onclick = () => projectDrawer(null);
}
function projectPage(id) {
  const p = S.D.projects.find(x => x.id === id);
  if (!p) { render(`<div class="empty">ไม่พบโปรเจกต์ <a href="#/projects">กลับ</a></div>`); return; }
  const ts = S.D.tasks.filter(t => t.project_id === id && t.status !== "cancelled");
  const cols = [["todo", "ยังไม่เริ่ม"], ["doing", "กำลังทำ"], ["waiting", "รอคนอื่น"], ["done", "เสร็จ"]];
  const pct = p.n ? Math.round(p.n_done / p.n * 100) : 0;
  render(`${head(`<a href="#/projects">โปรเจกต์</a>`, esc(p.title), `${esc(nameOf(p.owner))}${p.due ? ` · ส่ง ${W.dLong(p.due)}` : ""} · ${p.n_done}/${p.n} งานเสร็จ (${pct}%)${p.note ? `<div class="note-pre" style="margin-top:6px">${esc(p.note)}</div>` : ""}`,
      `<button class="btn" id="editP">แก้โปรเจกต์</button>`)}
    <div class="prog" style="margin-top:-6px"><i style="width:${pct}%"></i></div>
    ${quickAdd({})}
    <div class="board mt">${cols.map(([st, lb]) => { const c = W.sortTasks(ts.filter(t => t.status === st));
      return `<div class="col" data-col="${st}"><h4>${lb}<span class="hint">${c.length}</span></h4>${c.map(t => { const [dl, tone] = W.dueLabel(t, today());
        return `<div class="card-t2" draggable="true" data-t="${t.id}" data-drag="${t.id}"><b>${t.priority === 1 && W.isOpen(t) ? '<span class="pri">ด่วน · </span>' : ""}${esc(t.title)}</b>
          <div class="meta"><span class="due ${tone}">${dl}</span>${av(t.assignee)}</div></div>`; }).join("")}</div>`; }).join("")}</div>
    <p class="hint mt">ลากการ์ดไปคอลัมน์อื่นเพื่อเปลี่ยนสถานะ · ย้ายไป "รอคนอื่น" จะเปิดงานให้ใส่ว่ารอใครและวันตามต่อ</p>`);
  wireQuick({ project_id: id });
  $("#editP").onclick = () => projectDrawer(p);
  document.querySelectorAll("[data-t]").forEach(el => el.onclick = () => openTask(+el.dataset.t));
  document.querySelectorAll("[data-drag]").forEach(el => el.ondragstart = e => { S.dragId = +el.dataset.drag; e.dataTransfer.effectAllowed = "move"; });
  document.querySelectorAll("[data-col]").forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add("over"); };
    col.ondragleave = () => col.classList.remove("over");
    col.ondrop = async e => {
      e.preventDefault(); col.classList.remove("over");
      const t = S.D.tasks.find(x => x.id === S.dragId), st = col.dataset.col; S.dragId = null;
      if (!t || t.status === st) return;
      if (st === "waiting") { openTask(t.id, { status: "waiting" }); return; }
      try { await rpc("work_task_save", { p_row: { id: t.id, ver: t.ver, status: st } }); await load(); projectPage(id); } catch (err) { toast(err.message, "error"); }
    };
  });
}
function projectDrawer(p) {
  const n = !p; p = p || { status: "active", category: "general", owner: S.D.me };
  $("#fxDrawer").innerHTML = `<div class="dr-bg" data-x></div><div class="dr"><div class="dr-h"><button class="x" data-x>×</button>
      <div class="s">${n ? "โปรเจกต์ใหม่" : "แก้โปรเจกต์"}</div><input class="ttl" id="pT" value="${esc(p.title || "")}" placeholder="ชื่อโปรเจกต์"></div>
    <div class="dr-b"><div class="grid-f">
      <label class="fld"><span>เจ้าของโปรเจกต์</span><select class="inp" id="pO">${userOpts(p.owner, "—")}</select></label>
      <label class="fld"><span>กำหนดเสร็จ</span><input class="inp" type="date" id="pD" value="${(p.due || "").slice(0, 10)}"></label>
      <label class="fld"><span>หมวด</span><select class="inp" id="pC">${catOpts(p.category)}</select></label>
      ${n ? "" : `<label class="fld"><span>สถานะ</span><select class="inp" id="pS">${[["active", "กำลังทำ"], ["done", "ปิดโปรเจกต์ (เสร็จ)"], ["cancelled", "ยกเลิก"]].map(([v, l]) => `<option value="${v}" ${p.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`}
    </div><div class="sec"><div class="lb">รายละเอียด / เป้าหมาย</div><textarea class="inp" id="pN">${esc(p.note || "")}</textarea></div></div>
    <div class="dr-f">${n ? "" : `<button class="btn btn-ghost" id="pDel" style="margin-right:auto;color:var(--red-600)">ลบโปรเจกต์</button>`}<button class="btn" data-x>ปิด</button><button class="btn btn-p" id="pSave">บันทึก</button></div></div>`;
  $("#fxDrawer").querySelectorAll("[data-x]").forEach(x => x.onclick = () => { $("#fxDrawer").innerHTML = ""; });
  $("#pSave").onclick = async () => {
    try { const r = await rpc("work_project_save", { p_row: { id: p.id, title: $("#pT").value, owner: $("#pO").value || null, due: $("#pD").value || null,
        category: $("#pC").value, note: $("#pN").value, status: $("#pS")?.value || "active" } });
      $("#fxDrawer").innerHTML = ""; await load(); location.hash = `#/p/${r.id}`; route(true); toast("บันทึกแล้ว", "success"); } catch (err) { toast(err.message, "error"); }
  };
  const d = $("#pDel"); if (d) d.onclick = async () => { if (!confirm("ลบโปรเจกต์นี้? (ต้องไม่มีงานเหลืออยู่)")) return;
    try { await rpc("work_project_delete", { p_id: p.id }); $("#fxDrawer").innerHTML = ""; await load(); location.hash = "#/projects"; } catch (err) { toast(err.message, "error"); } };
}

// ---------------------------------------------------------------- ลิ้นชักงาน
async function openTask(id, preset = {}) {
  const t0 = id ? S.D.tasks.find(x => x.id === id) : null;
  if (id && !t0) { toast("ไม่พบงานนี้ (อาจปิดไปนานแล้ว หรือไม่มีสิทธิ์หมวดนี้)", "error"); return; }
  const t = t0 ? { ...t0, ...preset, checklist: (t0.checklist || []).map(x => ({ ...x })) }
    : { status: "todo", priority: 2, category: "general", assignee: S.D.me, checklist: [], ...preset };
  if (t.status === "waiting" && !t.follow_up) t.follow_up = W.addDays(today(), 3);
  S.open = id || -1;
  const tp = t.template_id ? S.D.templates.find(x => x.id === t.template_id) : null;
  const src = t.kind === "auto" ? "ระบบสร้างจากข้อมูลจริง — ระบบปิดให้เองเมื่อข้อมูลเรียบร้อย" : t.kind === "routine" ? `งานประจำ: ${esc(tp?.title || "")}${tp ? " · " + W.freqText(tp) : ""}` : "";
  const draw = () => {
    $("#fxDrawer").innerHTML = `<div class="dr-bg" data-x></div><div class="dr">
      <div class="dr-h"><button class="x" data-x>×</button><div class="s">${id ? `งาน #${id}${src ? " · " + src : ""}` : "งานใหม่"}</div>
        <input class="ttl" id="tT" value="${esc(t.title || "")}" placeholder="ชื่องาน">
        <div class="sts">${Object.entries(ST).map(([k, l]) => `<button data-st="${k}" class="${t.status === k ? "on " + k : ""}">${l}</button>`).join("")}</div></div>
      <div class="dr-b">
        <div class="grid-f">
          <label class="fld"><span>ผู้รับผิดชอบ</span><select class="inp" id="tA">${userOpts(t.assignee)}</select></label>
          <label class="fld"><span>วันส่ง</span><input class="inp" type="date" id="tD" value="${(t.due || "").slice(0, 10)}"></label>
          <label class="fld"><span>ความสำคัญ</span><select class="inp" id="tP">${[1, 2, 3].map(v => `<option value="${v}" ${+t.priority === v ? "selected" : ""}>${PRI[v]}</option>`).join("")}</select></label>
          ${S.D.cats.length > 1 ? `<label class="fld"><span>หมวด</span><select class="inp" id="tC">${catOpts(t.category)}</select></label>` : ""}
          <label class="fld"><span>โปรเจกต์</span><select class="inp" id="tJ">${projOpts(t.project_id)}</select></label>
        </div>
        ${t.status === "waiting" ? `<div class="wait-box"><div class="grid-f">
          <label class="fld"><span>รอใคร / รออะไร *</span><input class="inp" id="tW" value="${esc(t.waiting_on || "")}" placeholder="เช่น บัญชีส่งยอด · K.Owin เซ็น"></label>
          <label class="fld"><span>วันที่จะตามต่อ *</span><input class="inp" type="date" id="tF" value="${(t.follow_up || "").slice(0, 10)}"></label></div>
          <div class="hint" style="margin-top:6px">ถึงวันตามต่อ งานจะเด้งขึ้นกลุ่ม "ถึงวันตามต่อ" ในหน้างานของฉัน</div></div>` : ""}
        <div class="sec"><div class="lb">เช็กลิสต์ <span class="hint">${t.checklist.filter(x => x.done).length}/${t.checklist.length}</span></div>
          <div class="ckl">${t.checklist.map((x, i) => `<label class="${x.done ? "dn" : ""}"><input type="checkbox" data-ci="${i}" ${x.done ? "checked" : ""}>
            <input type="text" data-ct="${i}" value="${esc(x.t)}"><button class="rm" data-cr="${i}" title="ลบ">×</button></label>`).join("")}
            <label><span class="hint">+</span><input type="text" id="cNew" placeholder="เพิ่มขั้นตอน แล้วกด Enter"></label></div></div>
        <div class="sec"><div class="lb">รายละเอียด</div><textarea class="inp" id="tN" placeholder="รายละเอียด / ไฟล์อยู่ที่ไหน / ข้อตกลง">${esc(t.note || "")}</textarea></div>
        <div class="sec"><div class="lb">ลิงก์ ${t.link ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">${I.link} เปิด</a>` : ""}</div>
          <input class="inp" id="tL" style="width:100%" value="${esc(t.link || "")}" placeholder="/fund/#/alerts หรือ https://…"></div>
        ${id ? `<div class="sec"><div class="lb">ความเห็น & ประวัติ</div>
          <div class="cm"><textarea class="inp" id="cmT" placeholder="เขียนความเห็น / อัปเดตความคืบหน้า"></textarea><button class="btn" id="cmS">${I.cmt}ส่ง</button></div>
          <div id="tLog"><div class="hint mt">กำลังโหลด…</div></div></div>` : ""}
      </div>
      <div class="dr-f">${id ? `<button class="btn btn-ghost" id="tDel" style="margin-right:auto;color:var(--red-600)">${t.kind === "routine" || t.kind === "auto" ? "ยกเลิกงานนี้" : "ลบงาน"}</button>` : ""}
        <button class="btn" data-x>ปิด</button><button class="btn btn-p" id="tSave">บันทึก</button></div></div>`;
    wireDrawer();
  };
  const grab = () => {          // เก็บค่าที่พิมพ์ไว้ก่อนวาดใหม่ (กดสถานะ/เช็กลิสต์)
    t.title = $("#tT").value; t.assignee = $("#tA").value || null; t.due = $("#tD").value || null; t.priority = +$("#tP").value;
    if ($("#tC")) t.category = $("#tC").value;
    t.project_id = $("#tJ").value ? +$("#tJ").value : null; t.note = $("#tN").value; t.link = $("#tL").value;
    if ($("#tW")) { t.waiting_on = $("#tW").value; t.follow_up = $("#tF").value || null; }
    document.querySelectorAll("[data-ct]").forEach(i => { t.checklist[+i.dataset.ct].t = i.value; });
  };
  const close = () => { $("#fxDrawer").innerHTML = ""; S.open = null; if (location.hash.startsWith("#/t/")) history.replaceState(null, "", "#/my"); };
  const wireDrawer = () => {
    $("#fxDrawer").querySelectorAll("[data-x]").forEach(x => x.onclick = close);
    document.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { grab(); t.status = b.dataset.st;
      if (t.status === "waiting" && !t.follow_up) t.follow_up = W.addDays(today(), 3); draw(); if (t.status === "waiting") $("#tW")?.focus(); });
    document.querySelectorAll("[data-ci]").forEach(c => c.onchange = () => { grab(); t.checklist[+c.dataset.ci].done = c.checked; draw(); });
    document.querySelectorAll("[data-cr]").forEach(c => c.onclick = e => { e.preventDefault(); grab(); t.checklist.splice(+c.dataset.cr, 1); draw(); });
    $("#cNew").onkeydown = e => { if (e.key !== "Enter") return; e.preventDefault(); const v = e.target.value.trim(); if (!v) return;
      grab(); t.checklist.push({ t: v, done: false }); draw(); $("#cNew").focus(); };
    $("#tSave").onclick = async () => {
      grab();
      const row = { title: t.title, assignee: t.assignee, due: t.due, priority: t.priority, category: t.category, project_id: t.project_id,
        note: t.note, link: t.link, checklist: t.checklist, status: t.status, waiting_on: t.waiting_on || null, follow_up: t.follow_up || null };
      if (id) Object.assign(row, { id, ver: t0.ver });
      try { await rpc("work_task_save", { p_row: row }); close(); await load(); route(true); toast("บันทึกแล้ว", "success"); }
      catch (err) { toast(err.message, "error"); }
    };
    const del = $("#tDel"); if (del) del.onclick = async () => {
      if (!confirm(t.kind === "routine" || t.kind === "auto" ? "ยกเลิกงานนี้? (งานรอบนี้จะไม่ถูกสร้างซ้ำ)" : "ลบงานนี้ถาวร?")) return;
      try { await rpc("work_task_delete", { p_id: id }); close(); await load(); route(true); toast("เรียบร้อย", "success"); } catch (err) { toast(err.message, "error"); }
    };
    if (id) {
      $("#cmS").onclick = async () => { const v = $("#cmT").value.trim(); if (!v) return;
        try { await rpc("work_comment", { p_id: id, p_text: v }); $("#cmT").value = ""; await loadLog(); const x = S.D.tasks.find(z => z.id === id); if (x) x.n_comment = (x.n_comment || 0) + 1; }
        catch (err) { toast(err.message, "error"); } };
      loadLog();
    }
    if (!id) $("#tT").focus();
  };
  const loadLog = async () => {
    try { const L = await rpc("work_task_log", { p_id: id }); const el = $("#tLog"); if (!el) return;
      el.innerHTML = L.map(x => `<div class="log-i ${x.action === "comment" ? "c" : ""}"><div class="d"></div><div><b>${esc(x.by_name || "ระบบ")}</b> <span class="when">${bkkTs(x.at)}</span>
        <div class="${x.action === "comment" ? "note-pre" : "hint"}">${esc(x.detail)}</div></div></div>`).join("") || `<div class="hint mt">ยังไม่มีประวัติ</div>`; }
    catch (err) { const el = $("#tLog"); if (el) el.innerHTML = `<div class="hint">${esc(err.message)}</div>`; }
  };
  draw();
}

// ---------------------------------------------------------------- งานประจำ (แม่แบบ)
function routinesPage() {
  const tp = S.D.templates;
  render(`${head("ตั้งค่า", "งานประจำ", "ตั้งครั้งเดียว ระบบสร้างงานให้ทุกรอบ (ชื่องานต่อท้ายด้วยรอบ เช่น “ส่งไฟล์ PVD · ธ.ค. 2569”) — ถ้าพลาดรอบไหน งานยังค้างให้เห็นจนกว่าจะปิด",
      `<button class="btn btn-g" id="newR">${I.plus}เพิ่มงานประจำ</button>`)}
    ${tp.length ? `<div class="tl-list">${tp.map(x => `<div class="rt ${x.active ? "" : "off"}" data-r="${x.id}"><span class="ico ico-blue">${I.rep}</span>
      <div class="body"><b>${esc(x.title)}</b><div class="hint">${W.freqText(x)} · ${esc(nameOf(x.assignee))}${x.category !== "general" ? ` · 🔒 ${CAT[x.category]}` : ""}${(x.checklist || []).length ? ` · เช็กลิสต์ ${x.checklist.length} ข้อ` : ""}${x.active ? "" : " · ปิดใช้"}</div></div></div>`).join("")}</div>`
      : `<div class="card"><div class="empty">ยังไม่มีงานประจำ — เช่น Payroll, PVD, ประกันสังคม, ภ.ง.ด.1, ค่ากะ, เบี้ยขยัน, รายงานโอที, ค่าจ้างเหมา, ใบแจ้งยอดโรงอาหาร, รายงานกำลังคน</div></div>`}`);
  $("#newR").onclick = () => routineDrawer(null);
  document.querySelectorAll("[data-r]").forEach(el => el.onclick = () => routineDrawer(S.D.templates.find(x => x.id === +el.dataset.r)));
}
function routineDrawer(x) {
  const n = !x; const tp = x ? { ...x, checklist: (x.checklist || []).map(c => ({ ...c })) } : { freq: "monthly", day: 25, lead: 5, priority: 2, category: "general", assignee: S.D.me, active: true, checklist: [] };
  const D = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"], M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const grab = () => { tp.title = $("#rT").value; tp.freq = $("#rF").value; tp.day = +($("#rD")?.value || 0); tp.month = +($("#rM")?.value || 0) || null;
    tp.lead = +$("#rL").value || 0; tp.assignee = $("#rA").value || null; tp.priority = +$("#rP").value; if ($("#rC")) tp.category = $("#rC").value;
    tp.note = $("#rN").value; tp.link = $("#rK").value; tp.active = $("#rOn").checked;
    tp.checklist = $("#rCk").value.split("\n").map(s => s.trim()).filter(Boolean).map(s => ({ t: s, done: false })); };
  const draw = () => {
    const dayFld = tp.freq === "weekly"
      ? `<label class="fld"><span>วัน</span><select class="inp" id="rD">${D.slice(1).map((d, i) => `<option value="${i + 1}" ${+tp.day === i + 1 ? "selected" : ""}>${d}</option>`).join("")}</select></label>`
      : `<label class="fld"><span>วันที่ครบกำหนด</span><select class="inp" id="rD">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${+tp.day === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}
          <option value="0" ${!+tp.day ? "selected" : ""}>วันสุดท้ายของเดือน</option></select></label>`;
    const monFld = tp.freq === "yearly" ? `<label class="fld"><span>เดือน</span><select class="inp" id="rM">${M.map((m, i) => `<option value="${i + 1}" ${+tp.month === i + 1 ? "selected" : ""}>${m}</option>`).join("")}</select></label>`
      : tp.freq === "quarterly" ? `<label class="fld"><span>เดือนที่ของไตรมาส</span><select class="inp" id="rM">${[1, 2, 3].map(v => `<option value="${v}" ${(+tp.month || 1) === v ? "selected" : ""}>เดือนที่ ${v}</option>`).join("")}</select></label>` : "";
    $("#fxDrawer").innerHTML = `<div class="dr-bg" data-x></div><div class="dr"><div class="dr-h"><button class="x" data-x>×</button>
        <div class="s">${n ? "งานประจำใหม่" : "แก้งานประจำ"}</div><input class="ttl" id="rT" value="${esc(tp.title || "")}" placeholder="ชื่องาน เช่น ส่งไฟล์ PVD ให้กองทุน"></div>
      <div class="dr-b"><div class="grid-f">
        <label class="fld"><span>ความถี่</span><select class="inp" id="rF">${[["weekly", "ทุกสัปดาห์"], ["monthly", "ทุกเดือน"], ["quarterly", "ทุกไตรมาส"], ["yearly", "ทุกปี"]].map(([v, l]) => `<option value="${v}" ${tp.freq === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${monFld}${dayFld}
        <label class="fld"><span>ให้งานโผล่ก่อน (วัน)</span><input class="inp" type="number" min="0" max="90" id="rL" value="${+tp.lead || 0}"></label>
        <label class="fld"><span>ผู้รับผิดชอบ</span><select class="inp" id="rA">${userOpts(tp.assignee)}</select></label>
        <label class="fld"><span>ความสำคัญ</span><select class="inp" id="rP">${[1, 2, 3].map(v => `<option value="${v}" ${+tp.priority === v ? "selected" : ""}>${PRI[v]}</option>`).join("")}</select></label>
        ${S.D.cats.length > 1 ? `<label class="fld"><span>หมวด</span><select class="inp" id="rC">${catOpts(tp.category)}</select></label>` : ""}
      </div>
      <div class="sec"><div class="lb">เช็กลิสต์ (บรรทัดละขั้นตอน — ติดไปกับงานทุกรอบ)</div><textarea class="inp" id="rCk" placeholder="ดึงไฟล์เงินเดือนจาก TigerSoft&#10;ตรวจยอดกับทะเบียน&#10;ส่งไฟล์ให้กองทุน">${esc((tp.checklist || []).map(c => c.t).join("\n"))}</textarea></div>
      <div class="sec"><div class="lb">รายละเอียด</div><textarea class="inp" id="rN">${esc(tp.note || "")}</textarea></div>
      <div class="sec"><div class="lb">ลิงก์</div><input class="inp" id="rK" style="width:100%" value="${esc(tp.link || "")}" placeholder="/fund/ หรือ https://…"></div>
      <label class="sec" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rOn" ${tp.active ? "checked" : ""}> เปิดใช้ (ปิด = หยุดสร้างงานรอบใหม่)</label>
      <div class="card card-b mt hint" id="rPrev"></div></div>
      <div class="dr-f">${n ? "" : `<button class="btn btn-ghost" id="rDel" style="margin-right:auto;color:var(--red-600)">ลบ</button>`}<button class="btn" data-x>ปิด</button><button class="btn btn-p" id="rSave">บันทึก</button></div></div>`;
    $("#rPrev").textContent = "สรุป: " + W.freqText(tp) + " · งานแรกจะเริ่มจากรอบที่ครบกำหนดตั้งแต่วันนี้เป็นต้นไป";
    $("#fxDrawer").querySelectorAll("[data-x]").forEach(b => b.onclick = () => { $("#fxDrawer").innerHTML = ""; });
    $("#rF").onchange = () => { grab(); if (tp.freq === "weekly" && !(tp.day >= 1 && tp.day <= 7)) tp.day = 5; if (tp.freq === "yearly" && !tp.month) tp.month = 12; draw(); };
    ["#rD", "#rM", "#rL"].forEach(s => { const e = $(s); if (e) e.onchange = () => { grab(); $("#rPrev").textContent = "สรุป: " + W.freqText(tp); }; });
    $("#rSave").onclick = async () => { grab();
      try { await rpc("work_template_save", { p_row: { ...tp, id: x?.id } }); $("#fxDrawer").innerHTML = ""; await load(); routinesPage(); toast("บันทึกงานประจำแล้ว — งานรอบที่ถึงเวลาจะขึ้นในหน้างาน", "success"); }
      catch (err) { toast(err.message, "error"); } };
    const d = $("#rDel"); if (d) d.onclick = async () => { if (!confirm("ลบงานประจำนี้? (ถ้าเคยสร้างงานไปแล้ว จะเป็นปิดใช้แทน งานเดิมยังอยู่)")) return;
      try { const r = await rpc("work_template_delete", { p_id: x.id }); $("#fxDrawer").innerHTML = ""; await load(); routinesPage(); toast(r.disabled ? "ปิดใช้แล้ว (มีงานที่สร้างไปแล้ว)" : "ลบแล้ว", "success"); }
      catch (err) { toast(err.message, "error"); } };
  };
  draw();
}

// ---------------------------------------------------------------- งานที่ระบบเตือน
function settingsPage() {
  const src = S.D.auto_src, own = S.D.auto_owner, T = today();
  const cnt = k => S.D.tasks.filter(t => t.kind === "auto" && (t.auto_key || "").startsWith(k + ":") && W.isOpen(t)).length;
  const HOW = { probation: "โผล่ก่อนครบวันที่ 119 สิบสี่วัน (ครบกำหนด = วันที่ 119)", contract: "ผู้รับจ้างเหมาที่สัญญาหมดใน 45 วัน · ครบกำหนดก่อนหมด 14 วัน · ต่อสัญญาแล้วงานปิดเอง",
    pvd: "งานเดียวรวมทุกคน · ปิดเองเมื่อทุกคนอยู่ในทะเบียน (สมัคร หรือบันทึก 'ไม่สมัคร')", tax50: "คนที่ออกไม่เกิน 45 วัน · ครบกำหนด 1 เดือนหลังออก · ปิดเองเมื่อ 50 ทวิ ลงนามแล้ว · 🔒 หมวดเงินเดือน",
    taxret: "ปิดเองเมื่อไม่มีใบที่ถูกส่งคืน · 🔒 หมวดเงินเดือน", af: "ผู้รับผลประโยชน์บริษัท / ล.ย.01 ที่ยังไม่รับเรื่อง · ปิดเองเมื่อรับครบ",
    fund: "รวม PVD จาก HR Self-Service · ปิดเองเมื่อรับครบ", dil: "ครบกำหนดวันที่ 10 · ปิดเองเมื่อบันทึกเดือนนั้นในหน้าเบี้ยขยัน",
    payroll: "โผล่ตั้งแต่วันที่ 15 ครบกำหนดวันที่ 25 · ปิดเองเมื่อบันทึก Payroll Register เดือนนั้น · 🔒 หมวดเงินเดือน" };
  render(`${head("ตั้งค่า", "งานที่ระบบเตือน", "ระบบดูข้อมูลจริงในระบบ HR แล้วสร้างงานให้เอง กันลืม — เลือกคนรับผิดชอบเริ่มต้นของแต่ละเรื่อง (ว่าง = ขึ้นที่ “ยังไม่มีคนรับ” ให้ทั้งทีมเห็น)",
      `<button class="btn btn-p" id="saveO">บันทึก</button>`)}
    <div class="tl-list">${Object.entries(src).map(([k, l]) => `<div class="rt" style="cursor:default"><span class="ico ico-gold">${I.bolt}</span>
      <div class="body"><b>${esc(l)}</b>${cnt(k) ? ` <span class="chip chip-amb">${cnt(k)} งานเปิดอยู่</span>` : ""}<div class="hint">${HOW[k] || ""}</div></div>
      <select class="inp" data-own="${k}" style="width:200px">${userOpts(own[k], "— ยังไม่กำหนด —")}</select></div>`).join("")}</div>
    <p class="hint mt">วันที่ของงานระบบเป็นค่าตั้งต้น แก้วันส่ง/ผู้รับผิดชอบในงานได้ ระบบจะไม่เขียนทับ · งานหมวดเงินเดือนเห็นเฉพาะคนที่มีสิทธิ์ “ดูเงินเดือน”</p>`);
  $("#saveO").onclick = async () => {
    const o = {}; document.querySelectorAll("[data-own]").forEach(s => { if (s.value) o[s.dataset.own] = s.value; });
    try { await rpc("work_auto_owner_save", { p_owners: o }); await load(); settingsPage(); toast("บันทึกแล้ว", "success"); } catch (err) { toast(err.message, "error"); }
  };
}

boot();

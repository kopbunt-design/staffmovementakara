import { supabase } from "./supabase-config.js";
import { logout } from "./auth.js";
import { loadMasterData, masterDivisions, masterDepartments, masterSections, masterTeams, masterPositions, masterJobLevels } from "./masterdata-admin.js";
import { comboHTML, bindCombo, setComboItems, toItems } from "./combobox.js";
import { runChecks, checksPanelHTML } from "./data-checks.js";

// ===== SHARED STATE =====
export let currentUser = null;
export let userRole = "user";
// เลขรุ่นของหน้าแต่ละเมนู — เปลี่ยนตอน build (azure-app/build.sh) ให้เบราว์เซอร์โหลดไฟล์ใหม่หลัง deploy
// (หน้าเมนูโหลดทีหลังด้วย import() จึงไม่ถูกรีเฟรชตอนกดโหลดหน้าใหม่ — เคยค้างหน้าเก่าทั้งที่ deploy แล้ว 2026-11-05)
// ยกเว้น hr-letters / masterdata-admin / shift-allowance ที่ไฟล์อื่น import ตรง ๆ ด้วย — ใส่ ?v= จะได้สำเนาที่สองที่ข้อมูลไม่ตรงกัน
const PAGE_V = "dev";
export let allMovements = [];
export let allEmployees = [];
export let allPosQuota = [];   // Approved Headcount Plan (ตาราง position_quota) — ว่างได้ถ้ายังไม่ตั้งแผน

// ===== สิทธิ์ (RBAC) =====
// รายการสิทธิ์ของผู้ใช้คนนี้ ดึงจาก RPC my_permissions() ตอน login
// อย่าเช็ค userRole ตรง ๆ ในโค้ดใหม่ — ใช้ can() แทน ไม่งั้น role ที่แอดมินสร้างเองจะใช้ไม่ได้
export let myPerms = new Set();
export const can = key => myPerms.has(key);

// ใช้เมื่อ RPC ล้มเหลว (ยังไม่ได้รัน sql/schema_rbac.sql หรือเน็ตหลุด)
// ค่าตรงกับที่ seed ไว้ในไฟล์ SQL — แอปจะทำงานเหมือนเดิมทุกประการ
const LEGACY_PERMS = {
  admin: "*",
  hr: ["page.dashboard","page.employees","page.movements","page.vacancy","page.workforce",
       "page.headcount","page.movreport","page.analytics","page.payroll","page.payrollexp",
       "page.shiftallow",
       "data.employee.read","data.employee.write","data.movement.read","data.movement.create",
       "data.movement.manage_any","data.quota.write","data.masterdata.write",
       "data.shiftallow.write","data.payroll.read","data.payroll.write","field.salary.read"],
  user: ["page.dashboard","page.employees","page.movements","page.vacancy","page.workforce",
         "page.headcount","page.movreport","page.analytics",
         "data.employee.read","data.movement.read","data.movement.create"],
};
const ALL_PERMS = [...new Set([...LEGACY_PERMS.hr, ...LEGACY_PERMS.user,
  "page.users","page.settings","data.roles.manage"])];

// หน้าที่ถูกเปิดก่อนโหลดสิทธิ์เสร็จ (เน็ตช้า/เซิร์ฟเวอร์ช้า) ต้องรอสิทธิ์ก่อน ไม่งั้นขึ้น "ไม่มีสิทธิ์เข้าถึง" ทั้งที่มีสิทธิ์
let permsLoaded;
const permsReady = new Promise(r => permsLoaded = r);
async function loadMyPermissions() {
  try { await loadMyPermissions_(); } finally { permsLoaded(); }
}
async function loadMyPermissions_() {
  const { data, error } = await supabase.rpc("my_permissions");
  if (!error && Array.isArray(data) && data.length) {
    myPerms = new Set(data);
    return;
  }
  // ไม่มีตารางสิทธิ์ / เรียกไม่ได้ -> ถอยไปใช้กติกาเดิม แอปจะไม่พังและสิทธิ์ไม่หลุด
  if (error) console.warn("[perm] ใช้สิทธิ์สำรองตามกติกาเดิม:", error.message);
  const legacy = LEGACY_PERMS[userRole];
  myPerms = new Set(legacy === "*" ? ALL_PERMS : (legacy || LEGACY_PERMS.user));
}

// ===== UTILS =====
export const esc = s => (s||"").replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// หน้าเหล่านี้ render ใหม่ทั้งหน้าเวลาค้นหา ซึ่งทำลาย <input> เดิมทิ้ง โฟกัสเลยหลุดทุกตัวอักษร
// (ต้องเอาเมาส์ไปคลิกช่องใหม่ก่อนพิมพ์ตัวถัดไป) — ห่อ render ด้วยตัวนี้เพื่อคืนโฟกัส+ตำแหน่งเคอร์เซอร์
// ช่องที่จะให้คืนโฟกัสได้ ต้องมี id
export function keepFocus(render){
  const el = document.activeElement;
  const id = el?.id, s = el?.selectionStart, e = el?.selectionEnd;
  render();
  if(!id) return;
  const next = document.getElementById(id);
  if(!next) return;
  next.focus();
  // ช่องบางชนิด (date/number) ไม่รองรับ setSelectionRange — โฟกัสอย่างเดียวก็พอ
  if(s!=null && next.setSelectionRange) { try { next.setSelectionRange(s,e); } catch {} }
}
export const fmtDate = d => d ? String(d).substring(0,10) : "-";
// เดือนของ movement: ใช้วันที่มีผล (date) ก่อน ถ้าไม่มีใช้วันที่บันทึก
export const movYM = m => (m.date || m.created_at || "").substring(0,7);

// ===== กฎการนับเดือนของรายงาน — นิยามเดียว ใช้ร่วมทุกหน้า (เดิมก๊อปไว้ 4 ไฟล์จนหลุดจากกัน) =====
// end_date (พนักงาน) / date (movement) = "วันแรกที่พ้นสภาพ" (termination date)
// เดือนที่นับการพ้นสภาพ = เดือนของ "วันทำงานวันสุดท้าย" = termination date ลบ 1 วัน (sepYM)
// และคนคนนั้นจะหลุดจาก Headcount ตั้งแต่เดือนเดียวกันนั้น — ใช้ sepYM ตัวเดียวกันทั้งสองที่
// จึงรับประกันว่า ยกมา + เข้าใหม่ − พ้นสภาพ = ยกไป เสมอ
// ตัวอย่าง termination 2026-08-01 -> ทำงานถึง 31 ก.ค. -> พ้นสภาพนับเดือน ก.ค. และไม่อยู่ใน Headcount ก.ค. (ยังอยู่ใน มิ.ย.)
// ยืนยันกับผู้ใช้ 2026-08-03
export const lastDayOfMonth = ym => {
  const [y,m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(d).padStart(2,"0")}`;
};
// ===== หน่วยงาน ณ วันที่ (user 2026-10-16: "แยก division/department/section/team ให้ยึดวันที่มีผล") =====
// ทะเบียนพนักงานเก็บแค่หน่วยงานปัจจุบัน — รายงานย้อนหลังต้องย้อนกลับด้วยรายการ Transfer/Promotion/Demotion/Secondment
// ที่มีผล "หลัง" วันที่ถาม: วันที่มีผล = วันแรกที่อยู่หน่วยงานใหม่ ก่อนหน้านั้นยังนับที่หน่วยงานเดิม
// movement.org_from (บันทึกตั้งแต่ 2026-10-16) = หน่วยงานก่อนย้ายครบทุกช่อง · รายการเก่ามีแค่ from_dept "แผนก / ตำแหน่ง"
//   → ย้อนได้เฉพาะ department + position (division เดาจาก master department · section/team ไม่รู้ = ว่าง)
// เปลี่ยนเฉพาะช่องหน่วยงาน — job_level ไม่ย้อน (ตารางหลักแยกตามระดับจะได้ไม่ขยับ)
export const ORG_KEYS = ["division","department","section","team","position"];
export const ORG_MOV_TYPES = ["Transfer","Promotion","Demotion","Secondment"];
export function makeOrgAt(movs, depts = []) {
  const by = new Map();
  for (const m of movs || []) {
    if (!m.emp_code || !m.date || !ORG_MOV_TYPES.includes(m.type)) continue;
    (by.get(m.emp_code) || by.set(m.emp_code, []).get(m.emp_code)).push(m);
  }
  // ใหม่ → เก่า (วันเดียวกันใช้ลำดับที่บันทึก) เพื่อย้อนทีละรายการ
  for (const l of by.values()) l.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at || "").localeCompare(String(a.created_at || "")));
  const divOf = dep => { const d = depts.find(x => x.name === dep); return d?.master_divisions?.name || d?.division || ""; };
  return (e, iso) => {
    const l = e && by.get(e.emp_code);
    if (!l || !iso) return e;
    const later = l.filter(m => String(m.date).slice(0, 10) > iso);
    if (!later.length) return e;
    const s = { ...e };
    for (const m of later) {
      const of = m.org_from && typeof m.org_from === "object" ? m.org_from : null;
      if (of) { for (const k of ORG_KEYS) if (k in of) s[k] = of[k] ?? ""; continue; }
      const [dep, pos] = String(m.from_dept || "").split(" / ").map(x => x.trim());
      if (dep && dep !== s.department) { s.department = dep; s.division = divOf(dep) || s.division; s.section = ""; s.team = ""; }
      if (pos) s.position = pos;
    }
    return s;
  };
}
// หน่วยงานของพนักงานตอนนี้ ไว้เก็บเป็น org_from ตอนบันทึก movement
export const orgSnapshot = e => e ? Object.fromEntries([...ORG_KEYS, "job_level"].map(k => [k, e[k] ?? null])) : null;
export const sepYM = dateStr => {
  if (!dateStr) return "";
  const d = new Date(String(dateStr).substring(0,10) + "T00:00:00Z");
  if (isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() - 1);             // ถอย 1 วัน = วันทำงานวันสุดท้าย
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}`;
};
export function isActiveAtMonthEnd(e, ym) {
  const jd = (e.join_date||"").substring(0,10);
  if (jd && jd > lastDayOfMonth(ym)) return false;   // ยังไม่เริ่มงาน ณ สิ้นเดือนนั้น
  const sm = sepYM(e.end_date);
  if (sm && sm <= ym) return false;                  // พ้นสภาพในเดือนนั้นหรือก่อนหน้า
  return true;
}
export const hcAtMonthEnd = (emps, ym) => emps.filter(e => isActiveAtMonthEnd(e, ym));
// ===== ตรวจข้อมูล "เอ๊ะใจ" (js/data-checks.js) — Headcount / Movement Report / Staff Movement ใช้ชุดเดียวกัน =====
export function dataChecksHTML(ym, opts = {}) {
  const d = new Date(), today = new Date(d - d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
  const res = runChecks({ employees: allEmployees, movements: allMovements, today, ym,
    masters: { departments: masterDepartments, sections: masterSections, teams: masterTeams } },
    { sepYM, movYM, lastDayOfMonth, hcAtMonthEnd, orgAt: makeOrgAt(allMovements, masterDepartments) });
  return checksPanelHTML(res, opts);
}
// ปุ่มในแผงตรวจ: เปิดทะเบียนพนักงาน / เปิดรายการ Movement ที่ต้องแก้ (ต่อสายครั้งเดียวต่อหน้า)
export function wireDataChecks(root) {
  if (!root || root._chkWired) return; root._chkWired = true;
  root.addEventListener("click", ev => {
    const e = ev.target.closest("[data-chk-emp]"), m = ev.target.closest("[data-chk-mov]");
    if (e) { ev.preventDefault(); import("./employee-profile.js").then(x => x.openEmployee(e.dataset.chkEmp)); }
    if (m) { ev.preventDefault(); const id = m.dataset.chkMov; navigate("movements"); setTimeout(() => { const mv = allMovements.find(x => String(x.id) === String(id)); if (mv) openMovModal(mv); }, 300); }
  });
}
export const initials = n => { const p=(n||"").trim().split(/\s+/); return ((p[0]||"")[0]||"").toUpperCase()+((p[1]||"")[0]||"").toUpperCase()||"?"; };
export const avatarColor = n => { const pal=["#2B5AC7","#0D7C4B","#6D28D9","#C0392B","#D97706","#1A3E9A"]; let h=0; for(const c of (n||"")) h=(h*31+c.charCodeAt(0))>>>0; return pal[h%pal.length]; };
export const timeAgo = ts => { const s=Math.floor((Date.now()-new Date(ts).getTime())/1000); if(s<60) return "เมื่อสักครู่"; if(s<3600) return Math.floor(s/60)+" นาทีที่แล้ว"; if(s<86400) return Math.floor(s/3600)+" ชม.ที่แล้ว"; return Math.floor(s/86400)+" วันที่แล้ว"; };

export function toast(msg, type="info") {
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.innerHTML = `<div class="toast-msg">${esc(msg)}</div>`;
  document.getElementById("toastContainer").appendChild(el);
  setTimeout(() => { el.style.transition="opacity 0.3s"; el.style.opacity="0"; setTimeout(()=>el.remove(),300); }, 4000);
}

// ===== NOTIFICATIONS (กระดิ่งแจ้งเตือน) =====
// เก็บใน Supabase (ตาราง notifications) + realtime — ทุก user เห็นรายการเดียวกัน
// (เดิมเก็บใน localStorage ซึ่งแยกเครื่อง/แยกเบราว์เซอร์ user คนอื่นจึงไม่เห็นสิ่งที่คนอื่นเพิ่ม)
let notifItems = [];
let notifUnread = 0;
// "อ่านล่าสุดเมื่อไหร่" เป็นเรื่องส่วนตัวของผู้ดูแต่ละคน จึงยังเก็บต่อเบราว์เซอร์ได้ (ต่างจากตัวรายการที่ต้อง shared)
const NOTIF_SEEN_KEY = "hr_notif_last_seen";
let notifLastSeen = localStorage.getItem(NOTIF_SEEN_KEY) || "";

const NOTIF_ICON = {
  employee: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>`,
  movement: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><path d="M7 16V4m0 0L3 8m4-4 4 4M17 8v12m0 0 4-4m-4 4-4-4"/></svg>`,
  quota: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a4 4 0 0 0-8 0v2"/></svg>`,
  master: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/></svg>`,
  alert: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>`,
  default: `<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>`,
};

// บันทึกแจ้งเตือนลงกระดิ่ง (shared ทุกคนผ่าน Supabase) + toast ให้ตัวเองทันที (ใช้เมื่อ "เพิ่ม" รายการใหม่)
// dedupKey: ใส่เมื่อไม่อยากให้เกิดแถวซ้ำถ้าหลายเครื่องคำนวณเจอ alert เดียวกันพร้อมกัน (unique constraint ที่ DB)
export async function notify(title, detail = "", opts = {}) {
  const { type = "success", category = "default", toastMsg, silent = false, dedupKey = null, link = null } = opts;
  if (!silent) toast(toastMsg || (detail ? `${title} — ${detail}` : title), type);
  // link = ปลายทางเมื่อกดรายการในกระดิ่ง ("page" หรือ "page?key=value") — ส่งเฉพาะเมื่อมี เผื่อยังไม่ได้รัน SQL เพิ่มคอลัมน์
  const row = { title, detail, category, dedup_key: dedupKey, created_by: currentUser?.id || null, ...(link ? { link } : {}) };
  const { error } = dedupKey
    ? await supabase.from("notifications").upsert(row, { onConflict: "dedup_key" })
    : await supabase.from("notifications").insert(row);
  if (error) console.error("บันทึกแจ้งเตือนไม่สำเร็จ:", error.message);
  // ไม่ต้อง push เข้า notifItems เอง — realtime (startRealtime) จะรับ event INSERT มา render ให้ทุกเครื่อง รวมเครื่องนี้ด้วย
}

// แจ้งเตือนที่ลิงก์ไปเว็บย่อยที่มีสิทธิ์แยก (เช่น HR Self-Service) เห็นเฉพาะคนที่มีสิทธิ์หน้านั้น
const NOTIF_PERM = [["/connect/", "page.annual"], ["/work/", "page.work"], ["/?econtract=", "data.empcontract.write"]];
const notifVisible = n => NOTIF_PERM.every(([pre, perm]) => !String(n.link || "").startsWith(pre) || can(perm));
async function loadNotifications() {
  const [{ data }] = await Promise.all([supabase.from("notifications").select("*").order("created_at", { ascending:false }).limit(80), permsReady]);
  notifItems = (data || []).filter(notifVisible).slice(0, 60);
  notifUnread = notifItems.filter(n => n.created_at > notifLastSeen).length;
  renderNotifBell();
  renderNotifPanel();
}

// รับแจ้งเตือนใหม่จาก realtime (ของตัวเองหรือ user อื่นก็ได้) มาต่อบนสุดของรายการ
function pushNotification(row) {
  if (notifItems.some(n => n.id === row.id) || !notifVisible(row)) return; // กันซ้ำ / ไม่มีสิทธิ์หน้านั้น
  notifItems.unshift(row);
  if (notifItems.length > 60) notifItems.length = 60;
  notifUnread++;
  renderNotifBell();
  renderNotifPanel();
}

function renderNotifBell() {
  const b = document.getElementById("notifBadge");
  if (!b) return;
  b.textContent = notifUnread > 9 ? "9+" : String(notifUnread);
  b.style.display = notifUnread > 0 ? "flex" : "none";
}

function renderNotifPanel() {
  const list = document.getElementById("notifList");
  if (!list) return;
  if (!notifItems.length) {
    list.innerHTML = `<div class="notif-empty">ยังไม่มีการแจ้งเตือน</div>`;
    return;
  }
  list.innerHTML = notifItems.map(n => `
    <div class="notif-item${notifLink(n) ? " notif-go" : ""}" data-link="${esc(notifLink(n) || "")}">
      <div class="notif-ic notif-ic-${esc(n.category)}">${NOTIF_ICON[n.category] || NOTIF_ICON.default}</div>
      <div class="notif-body">
        <div class="notif-title">${esc(n.title)}</div>
        ${n.detail ? `<div class="notif-detail">${esc(n.detail)}</div>` : ""}
        <div class="notif-time">${timeAgo(n.created_at)}</div>
      </div>
      ${notifLink(n) ? `<span class="notif-chev">›</span>` : ""}
    </div>`).join("");
  list.querySelectorAll(".notif-go").forEach(el => el.onclick = () => { toggleNotifPanel(false); openLink(el.dataset.link); });
}

// ปลายทางของแจ้งเตือน: ใช้ link ที่บันทึกไว้ · รายการเก่าที่ไม่มี link เดาจากหมวด
// (แจ้งหนังสือรออนุมัติรุ่นเก่ามีเลขที่ใน detail → เปิดฉบับนั้นจากเลขที่)
const NOTIF_PAGE = { employee: "employees", movement: "movements", quota: "vacancy", master: "settings", alert: "employees" };
function notifLink(n) {
  if (n.link) return n.link;
  if (/หนังสือ HR/.test(n.title || "") && /^[\w-]+$/.test(n.detail || "")) return `letters?letter_no=${encodeURIComponent(n.detail)}`;
  return NOTIF_PAGE[n.category] || "";
}

// เปิดหน้าตามลิงก์ "page" หรือ "page?key=value" — หน้าที่รับ query (เช่น letters?letter=12) อ่านเองจาก location.search
export function openLink(link) {
  if (String(link || "").startsWith("/")) { location.href = link; return; }   // ลิงก์ไปเว็บอื่นในโดเมนเดียวกัน เช่น /expense/#/invoice/12
  const [page, qs] = String(link || "").split("?");
  if (!pages.includes(page)) return;
  history.replaceState(null, "", qs ? `${location.pathname}?${qs}` : location.pathname);
  navigate(page);
}

function toggleNotifPanel(force) {
  const panel = document.getElementById("notifPanel");
  if (!panel) return;
  const open = force ?? panel.style.display !== "block";
  panel.style.display = open ? "block" : "none";
  if (open) {
    notifUnread = 0;
    notifLastSeen = new Date().toISOString();
    try { localStorage.setItem(NOTIF_SEEN_KEY, notifLastSeen); } catch {}
    renderNotifBell();
  }
}

(function initNotifBell() {
  document.getElementById("notifBell")?.addEventListener("click", (e) => { e.stopPropagation(); toggleNotifPanel(); });
  document.getElementById("notifClear")?.addEventListener("click", (e) => {
    e.stopPropagation();
    // "ล้าง" = ทำเครื่องหมายว่าอ่านแล้วสำหรับตัวเอง — ไม่ลบข้อมูลของทุกคน (รายการเป็น shared log)
    notifUnread = 0;
    notifLastSeen = new Date().toISOString();
    try { localStorage.setItem(NOTIF_SEEN_KEY, notifLastSeen); } catch {}
    renderNotifBell();
  });
  document.addEventListener("click", (e) => {
    const wrap = document.getElementById("notifWrap");
    if (wrap && !wrap.contains(e.target)) toggleNotifPanel(false);
  });
  renderNotifBell();
  renderNotifPanel();
})();

export const MOV_COLORS = {
  "Transfer":["#2B5AC7","#EEF3FB"],"Promotion":["#6D28D9","#EDE9FE"],"Salary Adjustment":["#B45309","#FEF3C7"],
  "Demotion":["#C0392B","#FDECEA"],"Resignation":["#C0392B","#FDECEA"],
  "Termination":["#991b1b","#fee2e2"],"New Hire":["#0D7C4B","#E6F5EE"],
  "Retirement":["#D97706","#FEF7E8"],"Secondment":["#2B5AC7","#EEF3FB"],
};
export const movBadge = type => { const [c,bg]=MOV_COLORS[type]||["#64748B","#f1f5f9"]; return `<span class="badge" style="color:${c};background:${bg};">${esc(type)}</span>`; };
// ป้ายภาษาไทยของประเภทความเคลื่อนไหว (ใช้ในหน้า Dashboard ให้ภาษาสม่ำเสมอ)
export const MOV_TH = {
  "New Hire":"เข้าใหม่","Resignation":"ลาออก","Termination":"เลิกจ้าง","Retirement":"เกษียณ",
  "Transfer":"โอนย้าย","Promotion":"เลื่อนตำแหน่ง","Demotion":"ปรับลดตำแหน่ง","Secondment":"ยืมตัว","Salary Adjustment":"ปรับเงินเดือน",
};

// ===== ROUTING =====
const pages = ["home","work","dashboard","employees","empprofile","movements","headcount","movreport","workforce","vacancy","analytics","payroll","payrollexp","payrollbuild","payrollapproval","contractpay","tax","bonus","shiftallow","shiftcompare","diligence","otaudit","otreport","uniform","sub","fundforms","pvd","annual","docregister","letters","empcontract","paf","expense","canteen","users","settings"];
let currentPage = "home";

export function navigate(page) {
  // HR Invoice Hub เป็นเว็บแยก (/expense) โดเมนเดียวกัน session เดียวกัน — ไปหน้านั้นเลย ไม่ต้อง login ซ้ำ
  if (page === "expense") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/expense/"; return; }
  if (page === "work") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/work/"; return; }
  if (page === "canteen") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/canteen/"; return; }
  // สต๊อกยูนิฟอร์มย้ายไปเป็นเว็บแยก /uniform (2026-10-14) — ฐานข้อมูลเดิม
  if (page === "uniform") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/uniform/"; return; }
  // ทะเบียนผู้รับเหมา (SUB) — เว็บแยก /sub (2026-10-15)
  if (page === "sub") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/sub/"; return; }
  // กองทุนสำรองเลี้ยงชีพ + แบบฟอร์มกองทุน → เว็บแยก Akara Fund /fund (2026-11-13) — ?fund=ID จากอีเมล/กระดิ่ง/งานค้าง ส่งต่อไป
  if (page === "fundforms") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {});
    const id = new URLSearchParams(location.search).get("fund"); location.href = `/fund/${id ? "?fund=" + encodeURIComponent(id) : ""}#/forms`; return; }
  // สัญญาจ้างงาน → เว็บแยก Akara Contract /econtract (2026-12-25) — ?econtract=ID จากอีเมล/กระดิ่ง ส่งต่อไปหน้าสัญญานั้น
  if (page === "empcontract") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {});
    const id = new URLSearchParams(location.search).get("econtract"); location.href = `/econtract/${id ? "#/c/" + encodeURIComponent(id) : ""}`; return; }
  if (page === "tax") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/tax/"; return; }
  if (page === "bonus") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/bonus/"; return; }
  if (page === "pvd") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/fund/"; return; }
  if (page === "annual") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/connect/hr.html"; return; }
  // ทะเบียนเลขที่เอกสาร → สารบัญเอกสาร เว็บแยก /docs (2026-10-16) — ตารางเดิม doc_register
  if (page === "docregister") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/docs/"; return; }
  // ค่าจ้างเหมา 3% ย้ายไปเป็นเว็บแยก /contract (2026-10-15) — ฐานข้อมูลเดิม
  if (page === "contractpay") { import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {}); location.href = "/contract/"; return; }
  currentPage = page;
  navOpen = null;
  import("./launcher.js").then(m => m.pushRecent(page)).catch(() => {});
  pages.forEach(p => {
    document.getElementById(`page${p[0].toUpperCase()+p.slice(1)}`)?.classList.toggle("active", p===page);
    document.querySelectorAll(`.nav-item[data-page="${p}"]`).forEach(el=>el.classList.toggle("active", p===page));
  });
  foldNav();
  renderPage(page);
}

// ===== แถบเมนูข้างแบบหุบ =====
// ทางหลักในการเลือกเมนูคือหน้าหลัก (การ์ดหมวด) — แถบข้างจึงเหลือแค่หัวหมวด
// กางเฉพาะหมวดของหน้าที่เปิดอยู่ หรือหมวดที่ผู้ใช้กดกางเอง (ทีละหมวด)
// หมวดที่หุบ ถ้ามีงานค้าง (.nav-badge) โชว์ผลรวมที่หัวหมวด ไม่ให้งานค้างหายไปกับการหุบ
let navOpen = null;      // null = ตามหน้าปัจจุบัน · "none" = ผู้ใช้หุบหมด · element = หมวดที่ผู้ใช้กางเอง
const sectionItems = sec => { const out = []; let n = sec.nextElementSibling;
  while (n && !n.classList.contains("nav-section")) { if (n.matches?.(".nav-item")) out.push(n); n = n.nextElementSibling; }
  return out; };
function foldNav() {
  document.querySelectorAll(".sidebar-nav .nav-section").forEach(sec => {
    const items = sectionItems(sec);
    const open = sec === navOpen || (navOpen === null && items.some(i => i.dataset.page === currentPage));
    sec.classList.toggle("open", open);
    items.forEach(i => i.classList.toggle("nav-fold", !open));
    const pending = items.reduce((t, i) => { const b = i.querySelector(".nav-badge");
      return t + (b && b.style.display !== "none" ? (+b.textContent || 0) : 0); }, 0);
    let tag = sec.querySelector(".nav-sec-badge");
    if (!tag) { tag = document.createElement("span"); tag.className = "nav-sec-badge"; sec.appendChild(tag); }
    const show = !open && pending ? "" : "none", txt = String(pending);
    if (tag.textContent !== txt) tag.textContent = txt;
    if (tag.style.display !== show) tag.style.display = show;
  });
}
document.querySelectorAll(".sidebar-nav .nav-section").forEach(sec => sec.addEventListener("click", () => {
  navOpen = sec.classList.contains("open") ? "none" : sec;
  foldNav();
}));
// ป้ายงานค้างอัปเดตจาก realtime — หัวหมวดต้องอัปเดตตาม
// เฝ้าเฉพาะป้ายในเมนู ไม่เฝ้าทั้งแถบ ไม่งั้น foldNav ที่แก้ป้ายหัวหมวดจะปลุกตัวเองวนไม่จบ
const badgeWatch = new MutationObserver(() => foldNav());
document.querySelectorAll(".sidebar-nav .nav-badge").forEach(b =>
  badgeWatch.observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["style"] }));

// หน้าที่ไม่มี permission key ของตัวเอง ใช้สิทธิ์ของหน้าที่เป็นทางเข้าแทน
// ⚠️ ต้องใช้ตารางนี้ทั้งตอนซ่อนเมนูและตอนกันเข้าหน้า ไม่งั้นเมนูหายแต่ router ปล่อยผ่าน (หรือกลับกัน)
const PERM_ALIAS = { empprofile: "page.employees", shiftcompare: "page.shiftallow", otaudit: "page.shiftallow", otreport: "page.shiftallow",
                     payrollapproval: "page.payrollexp",
                     payrollbuild: "page.payrollexp" };
const pagePerm = page => PERM_ALIAS[page] || "page." + page;
// หน้าหลักเป็นแค่สารบัญ — ทุกคนที่ login เข้าได้ การ์ดข้างในกรองตามสิทธิ์อยู่แล้ว
const OPEN_PAGES = new Set(["home"]);
const canPage = page => OPEN_PAGES.has(page) || can(pagePerm(page));

// ซ่อน/แสดงเมนูตามสิทธิ์ · หัวข้อกลุ่มจะซ่อนเองถ้าไม่เหลือเมนูในกลุ่ม
function applyNavPermissions() {
  document.querySelectorAll(".nav-item[data-page]").forEach(el => {
    el.style.display = canPage(el.dataset.page) ? "flex" : "none";
  });
  // หัวข้อกลุ่ม (.nav-section) คุมเมนูที่อยู่ถัดจากมันจนถึงหัวข้อถัดไป
  document.querySelectorAll(".sidebar-nav .nav-section").forEach(sec => {
    let n = sec.nextElementSibling, visible = false;
    while (n && !n.classList.contains("nav-section")) {
      if (n.classList.contains("nav-item") && n.style.display !== "none") visible = true;
      n = n.nextElementSibling;
    }
    sec.style.display = visible ? "" : "none";
  });
}

function denyPage(page, label) {
  const el = document.getElementById(`page${page[0].toUpperCase()+page.slice(1)}`);
  if (el) el.innerHTML = `<div class="empty-state" style="padding-top:80px;">
    <div class="empty-title">ไม่มีสิทธิ์เข้าถึง</div>
    <div class="empty-sub">บัญชีของคุณไม่ได้รับสิทธิ์เปิดหน้า “${esc(label||page)}”<br>
      ติดต่อผู้ดูแลระบบถ้าคิดว่าควรเข้าได้</div></div>`;
}

// ===== ตรวจว่ามีเวอร์ชันใหม่ขึ้นเว็บแล้ว =====
// แท็บที่เปิดค้างไว้ข้ามการ deploy: หน้าย่อยโหลดโค้ดใหม่ (import ตอนเปิดหน้า) แต่ CSS ยังเป็นของเก่า → หน้าเพี้ยน
// เช็ก index.html ทุกครั้งที่เปลี่ยนหน้า (ห่างกันอย่างน้อย 2 นาที) ถ้าเลขเวอร์ชัน CSS เปลี่ยน:
// เปลี่ยน CSS ให้ทันที + แถบแจ้งให้รีเฟรช (app.js ที่อยู่ในหน่วยความจำยังเป็นตัวเก่า)
const cssLink = () => document.querySelector('link[rel="stylesheet"][href*="css/style.css"]');
const cssVer = href => (String(href || "").match(/style\.css\?v=(\d+)/) || [])[1] || "";
let verCheckedAt = 0;
async function checkNewVersion() {
  if (Date.now() - verCheckedAt < 120000) return;
  verCheckedAt = Date.now();
  try {
    const html = await (await fetch("/", { cache: "no-store" })).text();
    const live = cssVer(html), link = cssLink();
    if (!live || !link || live === cssVer(link.getAttribute("href"))) return;
    link.setAttribute("href", `css/style.css?v=${live}`);
    if (document.getElementById("updBar")) return;
    const bar = document.createElement("div");
    bar.id = "updBar"; bar.className = "upd-bar";
    bar.innerHTML = `<span>มีระบบเวอร์ชันใหม่ — รีเฟรชเพื่อใช้งานเต็มรูปแบบ</span><button class="btn btn-primary btn-sm">รีเฟรช</button>`;
    bar.querySelector("button").onclick = () => location.reload();
    document.body.appendChild(bar);
  } catch {}
}

async function renderPage(page) {
  checkNewVersion();
  // กันเข้าหน้าตรง ๆ ทั้งที่เมนูถูกซ่อน — เมนูซ่อนอย่างเดียวไม่พอ
  if (!OPEN_PAGES.has(page)) await permsReady;
  if (!canPage(page)) { denyPage(page); return; }
  if(page==="home") (await import("./launcher.js")).renderHome();
  else if(page==="dashboard") renderDashboard();
  else if(page==="employees") (await import("./employees.js")).renderEmployees();
  else if(page==="empprofile") (await import("./employee-profile.js")).renderEmployeeProfile();
  else if(page==="movements") renderMovements();
  else if(page==="headcount") (await import(`./headcount.js?v=${PAGE_V}`)).renderHeadcount();
  else if(page==="movreport") (await import(`./movement-report.js?v=${PAGE_V}`)).renderMovementReport();
  else if(page==="workforce") (await import(`./workforce-overview.js?v=${PAGE_V}`)).renderWorkforceOverview();
  else if(page==="vacancy") (await import(`./vacancy.js?v=${PAGE_V}`)).renderVacancy();
  else if(page==="analytics") renderAnalytics();
  else if(page==="payroll") renderPayroll();
  else if(page==="payrollexp") (await import(`./payroll-summary.js?v=${PAGE_V}`)).renderPayrollExpense();
  else if(page==="payrollbuild") (await import(`./payroll-build-ui.js?v=${PAGE_V}`)).renderPayrollBuild();
  else if(page==="payrollapproval") (await import(`./payroll-approval.js?v=${PAGE_V}`)).renderPayrollApproval();
  else if(page==="fundforms") (await import(`./fund-forms.js?v=${PAGE_V}`)).renderFundForms();
  else if(page==="letters") (await import("./hr-letters.js")).renderLetters();
  else if(page==="paf") (await import(`./paf.js?v=${PAGE_V}`)).renderPaf();
  else if(page==="shiftallow") (await import("./shift-allowance.js")).renderShiftAllowance();
  else if(page==="diligence") (await import(`./diligence.js?v=${PAGE_V}`)).renderDiligence();
  else if(page==="otaudit") (await import(`./otaudit.js?v=${PAGE_V}`)).renderOtAudit();
  else if(page==="otreport") (await import(`./otreport.js?v=${PAGE_V}`)).renderOtReport();
  else if(page==="shiftcompare") (await import(`./shift-compare.js?v=${PAGE_V}`)).renderShiftCompare();
  else if(page==="users") (await import(`./users.js?v=${PAGE_V}`)).renderUsers();
  else if(page==="settings") (await import("./masterdata-admin.js")).renderSettings();
}

document.querySelectorAll(".nav-item[data-page]").forEach(el =>
  el.addEventListener("click", () => navigate(el.dataset.page))
);

// ===== สลับภาษา ไทย/EN =====
// ตอนนี้แปลเฉพาะเปลือกแอป (ป้ายเมนู/หัวกลุ่มที่ติด data-i18n) — เนื้อหาในหน้ายังเป็นไทย
// ถ้าจะแปลทั้งแอปต้องไล่ติด data-i18n ทุกหน้า ซึ่งเป็นงานอีกก้อน (จดไว้ใน TODO.md)
const I18N = {
  th: { "nav.home":"หน้าหลัก", "nav.work":"Akara Work · ติดตามงาน", "grp.work":"งานทีม", "nav.dashboard":"ภาพรวม", "nav.shiftallow":"คำนวณค่ากะ", "nav.shiftcompare":"เทียบค่ากะรายคน", "nav.diligence":"เบี้ยขยัน", "nav.otaudit":"ตรวจโอที", "nav.otreport":"รายงานโอที & เบี้ยขยัน", "nav.payrollexp":"ค่าใช้จ่ายเงินเดือน", "nav.payrollapproval":"ใบอนุมัติเงินเดือน", "nav.payrollbuild":"สร้าง Payroll Register", "nav.contractpay":"ค่าจ้างเหมา", "nav.tax":"ทะเบียนรายได้และภาษี (50 ทวิ)", "nav.bonus":"โบนัสประจำปี · สรุปลา/เวลา",
        "grp.records":"ทะเบียนพนักงาน", "nav.uniform":"สต๊อกยูนิฟอร์ม", "nav.sub":"ทะเบียนผู้รับเหมา (SUB)", "nav.empcontract":"สัญญาจ้างงาน", "nav.paf":"Personnel Action Form", "grp.sub":"ผู้รับเหมา (SUB)", "nav.fundforms":"แบบฟอร์มกองทุน", "nav.pvd":"กองทุนสำรองเลี้ยงชีพ", "nav.annual":"HR Self-Service · อัปเดตข้อมูลประจำปี", "grp.fund":"กองทุน", "grp.pay":"เงินเดือน · ค่าตอบแทน", "grp.reports":"รายงานกำลังคน",
        "grp.plan":"วางแผนอัตรากำลัง", "grp.docs":"งานเอกสาร HR", "nav.docregister":"สารบัญเอกสาร", "nav.letters":"ออกหนังสือ HR", "nav.expense":"HR Invoice Hub · ใบแจ้งหนี้", "nav.canteen":"ค่าอาหารโรงอาหาร · ใบแจ้งยอด", "grp.system":"ระบบ" },
  en: { "nav.home":"Home", "nav.work":"Akara Work · Task Tracker", "grp.work":"Team Work", "nav.dashboard":"Dashboard", "nav.shiftallow":"Shift Allowance", "nav.shiftcompare":"Compare Months", "nav.diligence":"Diligence Allowance", "nav.otaudit":"OT Audit", "nav.otreport":"OT & Diligence Report", "nav.payrollexp":"Payroll Expense", "nav.payrollapproval":"Payroll Approval", "nav.payrollbuild":"Build Payroll Register", "nav.contractpay":"Contract Payroll", "nav.tax":"Income & Tax Register (50 Tawi)", "nav.bonus":"Annual Bonus · Leave & Time",
        "grp.records":"Employee Records", "nav.uniform":"Uniform Stock", "nav.sub":"Contractor Register (SUB)", "nav.empcontract":"Employment Agreement", "nav.paf":"Personnel Action Form", "grp.sub":"Contractors (SUB)", "nav.fundforms":"Fund Forms", "nav.pvd":"Provident Fund", "nav.annual":"HR Self-Service · Annual Update", "grp.fund":"Funds", "grp.pay":"Payroll & Compensation", "grp.reports":"Workforce Reports",
        "grp.plan":"Headcount Planning", "grp.docs":"HR Documents", "nav.docregister":"Document Index", "nav.letters":"HR Letters", "nav.expense":"HR Invoice Hub · Invoices", "nav.canteen":"Canteen Meals · Daily Report", "grp.system":"System" },
};
export let appLang = localStorage.getItem("app_lang") || "th";
function applyLang(lang) {
  if (!I18N[lang]) lang = "th";
  appLang = lang;
  try { localStorage.setItem("app_lang", lang); } catch {}
  document.querySelectorAll("[data-i18n]").forEach(el => {
    const v = I18N[lang][el.dataset.i18n];
    if (v) el.textContent = v;
  });
  document.querySelectorAll("#langToggle .lang-btn").forEach(b =>
    b.classList.toggle("active", b.dataset.lang === lang));
  document.documentElement.lang = lang;
}
document.querySelectorAll("#langToggle .lang-btn").forEach(b =>
  b.addEventListener("click", () => {
    applyLang(b.dataset.lang);
    // หน้าหลักวาดข้อความเอง (คำอธิบาย/คำทักทาย) — ต้องวาดใหม่ ไม่งั้นค้างภาษาเดิม
    if (currentPage === "home") import("./launcher.js").then(m => m.renderHome());
  }));
applyLang(appLang);

// ===== DATA LOADING =====
async function loadMovements() {
  const { data } = await supabase.from("movements").select("*").order("created_at", {ascending:false});
  allMovements = data || [];
  const today = new Date().toDateString();
  const newToday = allMovements.filter(m => new Date(m.created_at).toDateString()===today).length;
  document.getElementById("movNavBadge").textContent = newToday||"";
  document.getElementById("movNavBadge").style.display = newToday?"inline":"none";
}

export async function loadEmployees() {
  const { data } = await supabase.from("employees").select("*").order("emp_code");
  allEmployees = data || [];
  // ตัวเลขข้างเมนู Employees = นับตาม "สถานะ Active ปัจจุบัน" ซึ่งคนละนิยามกับ Headcount บน Dashboard
  // (Dashboard นับตามวันที่ ณ สิ้นเดือนที่เลือก) จึงอาจไม่เท่ากันได้ — ใส่ title อธิบายไว้กันเข้าใจผิด
  const active = allEmployees.filter(e=>e.status==="Active"||!e.status).length;
  const navCount = document.getElementById("empNavCount");
  navCount.textContent = active||"";
  navCount.title = `พนักงานสถานะ Active ปัจจุบัน ${active} คน (Dashboard นับตามวันที่ ณ สิ้นเดือนที่เลือก จึงอาจต่างกัน)`;
  checkProactiveAlerts();
}

// Approved Headcount Plan — ถ้าโหลดไม่ได้ (ยังไม่ตั้งแผน/สิทธิ์ไม่ถึง) ให้เป็น [] แล้ว Dashboard จะแสดง empty state
async function loadPosQuota() {
  try {
    const { data, error } = await supabase.from("position_quota").select("*");
    allPosQuota = error ? [] : (data || []);
  } catch { allPosQuota = []; }
}

// ===== PROACTIVE ALERTS (สัญญาใกล้หมดอายุ / พ้นทดลองงาน / ใกล้เกษียณ) =====
// เกณฑ์วัน: อ้างอิงจากที่คุยกับผู้ใช้ (2026-07-15) — ไม่ใช่ค่ามาตรฐานสากล ปรับได้ตามนโยบายบริษัท
const PROBATION_DAYS = 119; // มาตรฐานที่บริษัทไทยส่วนใหญ่ใช้ เพื่อให้ต่ำกว่าเกณฑ์ 120 วันตามกฎหมายแรงงาน
const CONTRACT_ALERT_DAYS = [60, 30]; // แจ้งสองระดับ: เหลือ ≤60 วัน และ ≤30 วัน
const RETIRE_ALERT_DAYS = 90;
const RETIRE_AGE = 60;

const ALERT_SEEN_KEY = "hr_alert_seen";
const ALERT_SEEDED_KEY = "hr_alert_seeded"; // ธงว่าเคยรันรอบแรกแล้ว (กัน toast ท่วมจอตอนเปิดครั้งแรก/เครื่องใหม่)
let alertSeen = new Set();
try { alertSeen = new Set(JSON.parse(localStorage.getItem(ALERT_SEEN_KEY) || "[]")); } catch { alertSeen = new Set(); }
function markAlertSeen(key) {
  alertSeen.add(key);
  try { localStorage.setItem(ALERT_SEEN_KEY, JSON.stringify([...alertSeen])); } catch {}
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date(); today.setUTCHours(0,0,0,0);
  const target = new Date(String(dateStr).substring(0,10) + "T00:00:00Z");
  if (isNaN(target)) return null;
  return Math.round((target - today) / 86400000);
}

function empDisplayName(e) {
  return `${e.firstname_th||e.firstname_en||""} ${e.lastname_th||e.lastname_en||""}`.trim() || e.emp_code;
}

// ตรวจพนักงาน active ทุกคน หาเหตุการณ์ที่ "กำลังจะเกิด" แล้วยิงแจ้งเตือนครั้งเดียวต่อคน/ต่อเกณฑ์ (กันแจ้งซ้ำด้วย alertSeen)
function checkProactiveAlerts() {
  // รอบแรก (หรือเครื่องใหม่ที่ยังไม่เคยรัน): เก็บ alert ที่ค้างอยู่เข้ากระดิ่งเงียบ ๆ ไม่ยิง toast ท่วมจอ
  const firstRun = !localStorage.getItem(ALERT_SEEDED_KEY);
  const active = allEmployees.filter(e => e.status==="Active" || !e.status);
  for (const e of active) {
    const name = empDisplayName(e);

    // พ้นทดลองงาน: join_date + PROBATION_DAYS วัน (เฉพาะ contract_type = Probation)
    if (e.contract_type === "Probation" && e.join_date) {
      const end = new Date(e.join_date.substring(0,10) + "T00:00:00Z");
      end.setUTCDate(end.getUTCDate() + PROBATION_DAYS);
      const endStr = end.toISOString().substring(0,10);
      const d = daysUntil(endStr);
      const key = `probation-${e.emp_code}-${endStr}`; // ใส่วันที่ใน key → เข้างานใหม่/ต่อโปร = แจ้งใหม่ได้
      if (d !== null && d >= 0 && d <= 14 && !alertSeen.has(key)) {
        notify(`ใกล้พ้นทดลองงาน — ${name}`, `ครบ ${PROBATION_DAYS} วัน ในอีก ${d} วัน (${endStr})`, {category:"alert", silent:firstRun, dedupKey:key, toastMsg:`${name} ใกล้พ้นทดลองงานในอีก ${d} วัน`});
        markAlertSeen(key);
      }
    }

    // สัญญาใกล้หมดอายุ: end_date, ไม่ใช่ Permanent — ยิงเฉพาะ "ระดับที่ใกล้สุด" ที่เข้าเกณฑ์ (กันเด้งซ้อน 2 อัน)
    if (e.end_date && e.contract_type !== "Permanent") {
      const d = daysUntil(e.end_date);
      if (d !== null && d >= 0) {
        const endStr = String(e.end_date).substring(0,10);
        const band = [...CONTRACT_ALERT_DAYS].sort((a,b)=>a-b).find(t => d <= t); // เกณฑ์วันน้อยสุดที่ยังครอบคลุม
        if (band != null) {
          const key = `contract-${e.emp_code}-${endStr}-${band}`; // ผูกกับ end_date + band → ต่อสัญญาใหม่ = แจ้งใหม่, ข้ามจาก 60→30 = แจ้งอีกครั้ง
          if (!alertSeen.has(key)) {
            notify(`สัญญาใกล้หมดอายุ — ${name}`, `หมดอายุ ${fmtDate(e.end_date)} (อีก ${d} วัน)`, {category:"alert", silent:firstRun, dedupKey:key, toastMsg:`สัญญา ${name} ใกล้หมดอายุในอีก ${d} วัน`});
            markAlertSeen(key);
          }
        }
      }
    }

    // ใกล้เกษียณ: dob + RETIRE_AGE ปี
    if (e.dob) {
      const dob = new Date(e.dob.substring(0,10) + "T00:00:00Z");
      if (!isNaN(dob)) {
        const retireDate = new Date(dob);
        retireDate.setUTCFullYear(retireDate.getUTCFullYear() + RETIRE_AGE);
        const retStr = retireDate.toISOString().substring(0,10);
        const d = daysUntil(retStr);
        const key = `retire-${e.emp_code}-${retStr}`;
        if (d !== null && d >= 0 && d <= RETIRE_ALERT_DAYS && !alertSeen.has(key)) {
          notify(`ใกล้เกษียณอายุ — ${name}`, `ครบ ${RETIRE_AGE} ปี วันที่ ${retStr} (อีก ${d} วัน)`, {category:"alert", silent:firstRun, dedupKey:key, toastMsg:`${name} ใกล้เกษียณอายุในอีก ${d} วัน`});
          markAlertSeen(key);
        }
      }
    }
  }
  if (firstRun) { try { localStorage.setItem(ALERT_SEEDED_KEY, "1"); } catch {} }
}

// ===== REALTIME =====
let realtimeChannel = null; // subscribe ครั้งเดียวต่อ session — onAuthStateChange ยิงซ้ำได้ (token refresh/สลับแท็บ) จึงต้องกัน subscribe ซ้ำ
function startRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = supabase.channel("db-changes")
    .on("postgres_changes", {event:"*", schema:"public", table:"movements"}, async () => {
      await loadMovements();
      if(currentPage==="dashboard") renderDashboard();
      if(currentPage==="movements") renderMovements();
      if(currentPage==="analytics") renderAnalytics();
      if(currentPage==="empprofile") (await import("./employee-profile.js")).renderEmployeeProfile();
    })
    .on("postgres_changes", {event:"*", schema:"public", table:"employees"}, async () => {
      await loadEmployees();
      if(currentPage==="dashboard") renderDashboard();
      if(currentPage==="employees") (await import("./employees.js")).renderEmployees();
      if(currentPage==="empprofile") (await import("./employee-profile.js")).renderEmployeeProfile();
    })
    .on("postgres_changes", {event:"INSERT", schema:"public", table:"notifications"}, (payload) => {
      pushNotification(payload.new); // เฉพาะ INSERT — upsert ซ้ำ dedup_key เดิมจะเป็น UPDATE ซึ่งไม่ต้องเด้งซ้ำ
      if (currentPage === "home") import("./launcher.js").then(m => m.refreshTasks()).catch(() => {});
    })
    .subscribe();
}

// ===== AUTH =====
let appBooted = false; // boot (โหลดข้อมูล+ตั้งหน้า) ครั้งเดียวต่อ session
supabase.auth.onAuthStateChange(async (_event, session) => {
  if (!session?.user) { appBooted = false; return; }
  currentUser = session.user; // อัปเดต token เสมอ
  if (appBooted) return;      // token refresh/สลับแท็บ = ไม่ต้อง re-init และไม่เด้งกลับ dashboard
  appBooted = true;

  const name = session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "";

  // ดึง role — ถ้า query ล้มเหลวจะไม่ทับ role เดิม
  const { data: roleData, error: roleError } = await supabase.from("user_roles").select("role").eq("user_id", session.user.id).single();
  if (roleData) {
    userRole = roleData.role || "user";
    await supabase.from("user_roles").update({ name, email: session.user.email }).eq("user_id", session.user.id);
  } else if (!roleError || roleError.code === "PGRST116") {
    // PGRST116 = ไม่พบแถว = user ใหม่จริง ๆ (ไม่ใช่ error อื่น)
    const emailKey = (session.user.email||"").toLowerCase().replace(/[.#$[\]]/g,"_");
    const { data: pending } = await supabase.from("pending_roles").select("role").eq("email_key", emailKey).single();
    const assignedRole = pending?.role || "user";
    // ใช้ insert ไม่ใช่ upsert เพื่อป้องกันทับ role เดิมถ้าแถวมีอยู่แล้ว
    await supabase.from("user_roles").insert({ user_id: session.user.id, name, email: session.user.email, role: assignedRole }).single();
    if (pending) await supabase.from("pending_roles").delete().eq("email_key", emailKey);
    userRole = assignedRole;
  }

  await loadMyPermissions();

  // ชื่อ role ที่แสดง — ดึงจากตาราง app_roles เพื่อให้ role ที่แอดมินสร้างเองมีชื่อไทยด้วย
  let roleLabel = {admin:"Admin",hr:"HR",user:"User"}[userRole] || userRole || "User";
  const { data: roleRow } = await supabase.from("app_roles").select("label").eq("key", userRole).maybeSingle();
  if (roleRow?.label) roleLabel = roleRow.label;

  // update sidebar
  document.getElementById("sidebarName").textContent = name;
  document.getElementById("sidebarRole").textContent = roleLabel;
  document.getElementById("sidebarAvatar").textContent = initials(name);
  document.getElementById("sidebarAvatar").style.background = avatarColor(name);

  applyNavPermissions();

  await Promise.all([loadMovements(), loadEmployees(), loadMasterData(), loadNotifications(), loadPosQuota()]);
  startRealtime();
  // ลิงก์จากอีเมลขออนุมัติหนังสือ (?letter=ID) → เปิดหน้าออกหนังสือ (หน้านั้นเปิดฉบับที่ระบุเอง)
  const qp = new URLSearchParams(location.search);
  navigate(qp.get("letter") || qp.get("letter_no") || qp.get("letter_new") ? "letters" : qp.get("fund") ? "fundforms" : qp.get("econtract") ? "empcontract" : qp.get("paf") ? "paf" : "home");
  if (session.user.user_metadata?.must_change_password) openPwModal(true);
});

document.getElementById("logoutBtn")?.addEventListener("click", logout);

// ===== เปลี่ยนรหัสผ่านเอง =====
// ยืนยันรหัสเดิมก่อนทุกครั้ง (กันคนอื่นมาเปลี่ยนตอนเครื่องเปิดค้างไว้) — บัญชีที่เข้าด้วย Google
// ไม่มีรหัสเดิม จึงตั้งรหัสผ่านใหม่ได้เลย (ใช้ล็อกอินด้วยอีเมลได้อีกทาง)
// forced = แอดมินเพิ่งรีเซ็ตให้ (ธง must_change_password) → ต้องตั้งรหัสใหม่ก่อนใช้งาน ปิดหน้าต่างไม่ได้
//   ไม่ถามรหัสเดิม เพราะเพิ่งเข้าด้วยรหัสชั่วคราวมาเมื่อครู่
function openPwModal(forced = false) {
  const providers = currentUser?.app_metadata?.providers || [currentUser?.app_metadata?.provider].filter(Boolean);
  const hasPw = !forced && providers.includes("email");
  const el = document.createElement("div");
  el.className = "modal-overlay";
  el.innerHTML = `<div class="modal" style="max-width:420px;"><div class="modal-header"><div class="modal-title">${forced ? "ตั้งรหัสผ่านใหม่" : "เปลี่ยนรหัสผ่าน"}</div>
    ${forced ? "" : `<button class="modal-close" data-x>✕</button>`}</div>
    <form class="modal-body" id="pwForm" style="display:flex;flex-direction:column;gap:10px;">
      <div class="text-muted" style="font-size:12.5px;">${esc(currentUser?.email || "")}${forced ? "" : hasPw ? "" : " · บัญชีนี้เข้าด้วย Google — ตั้งรหัสผ่านไว้ใช้เข้าด้วยอีเมลได้อีกทาง"}</div>
      ${forced ? `<div style="padding:10px 12px;background:var(--blue-light);border-radius:8px;font-size:12.5px;color:var(--blue-dark);line-height:1.6;">รหัสผ่านนี้เป็นรหัสชั่วคราวที่แอดมินรีเซ็ตให้ กรุณาตั้งรหัสผ่านของคุณเองก่อนใช้งาน</div>` : ""}
      ${hasPw ? `<label class="form-label">รหัสผ่านปัจจุบัน<input class="form-control" type="password" id="pwOld" autocomplete="current-password" required></label>` : ""}
      <label class="form-label">รหัสผ่านใหม่ <span class="text-muted">(อย่างน้อย 8 ตัว)</span><input class="form-control" type="password" id="pwNew" autocomplete="new-password" minlength="8" required></label>
      <label class="form-label">ยืนยันรหัสผ่านใหม่<input class="form-control" type="password" id="pwNew2" autocomplete="new-password" minlength="8" required></label>
      <div id="pwErr" style="color:var(--red);font-size:13px;min-height:18px;"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">${forced ? `<button type="button" class="btn btn-secondary" id="pwOut">ออกจากระบบ</button>` : `<button type="button" class="btn btn-secondary" data-x>ยกเลิก</button>`}
        <button type="submit" class="btn btn-primary" id="pwOk">บันทึกรหัสผ่านใหม่</button></div>
    </form></div>`;
  document.getElementById("modalPortal").appendChild(el);
  el.querySelectorAll("[data-x]").forEach(b => b.onclick = () => el.remove());
  const $ = id => el.querySelector("#" + id), err = m => { $("pwErr").textContent = m; };
  if (forced) $("pwOut").onclick = () => { el.remove(); logout(); };
  (hasPw ? $("pwOld") : $("pwNew")).focus();
  $("pwForm").onsubmit = async e => {
    e.preventDefault(); err("");
    const old = hasPw ? $("pwOld").value : "", nw = $("pwNew").value, nw2 = $("pwNew2").value;
    if (nw.length < 8) return err("รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัว");
    if (nw !== nw2) return err("ยืนยันรหัสผ่านใหม่ไม่ตรงกัน");
    if (hasPw && nw === old) return err("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม");
    $("pwOk").disabled = true; $("pwOk").textContent = "กำลังบันทึก…";
    if (hasPw) {
      const { error } = await supabase.auth.signInWithPassword({ email: currentUser.email, password: old });
      if (error) { $("pwOk").disabled = false; $("pwOk").textContent = "บันทึกรหัสผ่านใหม่"; return err("รหัสผ่านปัจจุบันไม่ถูกต้อง"); }
    }
    const { error } = await supabase.auth.updateUser(forced ? { password: nw, data: { must_change_password: false } } : { password: nw });
    if (error) {
      $("pwOk").disabled = false; $("pwOk").textContent = "บันทึกรหัสผ่านใหม่";
      return err(/weak|pwned|leaked/i.test(error.message) ? "รหัสผ่านนี้ไม่ปลอดภัย (เดาง่ายหรือเคยรั่ว) — ลองรหัสอื่น" : error.message);
    }
    el.remove(); toast("เปลี่ยนรหัสผ่านแล้ว — ครั้งหน้าใช้รหัสใหม่เข้าระบบ", "success");
  };
}
document.getElementById("pwBtn")?.addEventListener("click", () => openPwModal());

// ===== DASHBOARD =====
let dashMonth = ""; // "" = เดือนปัจจุบัน
// การพ้นสภาพนับในเดือนของ end_date / movement date เอง (ดูกฎที่ hcAtMonthEnd ด้านบน)
function getMonthStats(ym) {
  const movMonth = allMovements.filter(m => movYM(m) === ym);
  const movJoinCodes = new Set(movMonth.filter(m=>m.type==="New Hire").map(m=>m.emp_code));
  const empJoined = allEmployees.filter(e=>(e.join_date||"").substring(0,7)===ym && !movJoinCodes.has(e.emp_code));
  const movResignCodes = new Set(allMovements.filter(m=>sepYM(m.date)===ym&&["Resignation","Termination","Retirement"].includes(m.type)).map(m=>m.emp_code));
  const empResigned = allEmployees.filter(e=>sepYM(e.end_date)===ym && ["Resigned","Terminated","Retired"].includes(e.status) && !movResignCodes.has(e.emp_code));
  return { joined: movJoinCodes.size + empJoined.length, resigned: movResignCodes.size + empResigned.length };
}
// ปีงบประมาณ: เริ่ม ก.ค. (ก.ค. 2025 - มิ.ย. 2026 = FY2026) — ตรงกับหน้า Position Quota
const dashFY = ym => { const [y,m]=ym.split("-").map(Number); return m>=7 ? y+1 : y; };
const prevYMof = ym => { const [y,m]=ym.split("-").map(Number); return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,"0")}`; };
const thMonth = (ym,opt={month:"long",year:"numeric"}) => {
  const [y,m]=ym.split("-").map(Number);
  return new Date(y,m-1,1).toLocaleDateString("th-TH",opt);
};
// เกณฑ์สถานะแผนกำลังคน (อธิบายบนหน้าจอ): ครบแผน = Healthy, ขาด ≤10% = Watch, ขาด >10% = Critical
const planStatus = (actual, plan) => {
  if(!plan) return null;
  if(actual >= plan) return {key:"healthy", label:"ครบตามแผน", c:"var(--exec-pos)", bg:"var(--exec-pos-soft)"};
  const shortPct = (plan-actual)/plan*100;
  return shortPct <= 10
    ? {key:"watch", label:"เฝ้าระวัง", c:"var(--exec-warn)", bg:"var(--exec-warn-soft)"}
    : {key:"critical", label:"วิกฤต", c:"var(--exec-neg)", bg:"var(--exec-neg-soft)"};
};

function renderDashboard() {
  const pg = document.getElementById("pageDashboard");
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;
  const ym = dashMonth || currentYM;
  const pYM = prevYMof(ym);

  // list เดือนย้อนหลัง 12 เดือน
  const monthOpts = [];
  for(let i=0;i<12;i++){
    const d=new Date(); d.setMonth(d.getMonth()-i);
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    monthOpts.push({key,lbl:thMonth(key)});
  }
  const selectedLabel = thMonth(ym);

  // ===== Headcount ณ สิ้นเดือน (กฎกลาง hcAtMonthEnd) =====
  const hcList  = hcAtMonthEnd(allEmployees, ym);
  const total   = hcList.length;
  const prevHC  = hcAtMonthEnd(allEmployees, pYM).length;
  const dHC     = total - prevHC;
  const dHCpct  = prevHC ? (dHC/prevHC*100) : null;

  const {joined,resigned} = getMonthStats(ym);
  const prevStats = getMonthStats(pYM);
  const dJoin = joined - prevStats.joined;
  const dExit = resigned - prevStats.resigned;
  const turnover = total ? (resigned/total*100) : 0;
  const prevTurnover = prevHC ? (prevStats.resigned/prevHC*100) : 0;
  const dTurnover = turnover - prevTurnover;

  // ===== Approved Headcount Plan (position_quota ของปีงบนั้น) =====
  const fy = dashFY(ym);
  const planRows = allPosQuota.filter(q=>Number(q.fiscal_year)===fy);
  const hasPlan = planRows.length > 0;
  const planTotal = planRows.reduce((s,q)=>s+(Number(q.quota)||0),0);
  const planPct = hasPlan && planTotal ? Math.min(100, total/planTotal*100) : 0;
  const planGap = hasPlan ? planTotal - total : 0;

  // ===== แผนก: Actual / Plan / Gap =====
  const actualByDept = {};
  hcList.forEach(e=>{ const d=e.department||"ไม่ระบุแผนก"; actualByDept[d]=(actualByDept[d]||0)+1; });
  const planByDept = {};
  planRows.forEach(q=>{ const d=q.department||"ไม่ระบุแผนก"; planByDept[d]=(planByDept[d]||0)+(Number(q.quota)||0); });
  const deptRows = [...new Set([...Object.keys(actualByDept),...Object.keys(planByDept)])].map(d=>{
    const actual=actualByDept[d]||0, plan=planByDept[d]||0;
    return {name:d, actual, plan, gap:plan-actual, st:planStatus(actual,plan)};
  }).sort((a,b)=> hasPlan ? (b.gap-a.gap)||(b.actual-a.actual) : b.actual-a.actual).slice(0,6);
  const maxDeptBase = Math.max(...deptRows.map(d=>Math.max(d.actual,d.plan)),1);
  const topGapDept = hasPlan ? deptRows.filter(d=>d.gap>0).sort((a,b)=>b.gap-a.gap)[0] : null;

  // ===== แนวโน้ม 6 เดือน =====
  const trend = [];
  for(let i=5;i>=0;i--){
    const [yy,mm]=ym.split("-").map(Number);
    const d=new Date(yy,mm-1-i,1);
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
    const st=getMonthStats(key);
    const kfy=dashFY(key);
    const kplan=allPosQuota.filter(q=>Number(q.fiscal_year)===kfy).reduce((s,q)=>s+(Number(q.quota)||0),0);
    trend.push({ym:key, lbl:thMonth(key,{month:"short"}), hc:hcAtMonthEnd(allEmployees,key).length,
      j:st.joined, r:st.resigned, plan:kplan||null});
  }
  const maxBar = Math.max(...trend.flatMap(t=>[t.j,t.r]),1);
  const lineVals = [...trend.map(t=>t.hc), ...(hasPlan?trend.map(t=>t.plan).filter(v=>v):[])];
  const lMin = Math.min(...lineVals), lMax = Math.max(...lineVals);
  const lSpan = (lMax-lMin)||1;
  const yOf = v => 70 - ((v-lMin)/lSpan)*58;          // แปลงค่าเป็นพิกัด y (70=ล่าง, 12=บน)
  const xOf = i => ((i+0.5)/trend.length)*100;

  // ===== Waterfall: ยกมา + เข้าใหม่ − พ้นสภาพ = ยกไป =====
  const wfCalc = prevHC + joined - resigned;
  const wfDiff = total - wfCalc;   // ถ้าไม่ 0 = ข้อมูลไม่สอดคล้อง (แจ้งให้เห็น ไม่กลบ)
  const wfMax = Math.max(prevHC, total, 1);

  // ===== พนักงานที่กำลังพ้นสภาพ (นับจากวันนี้) =====
  const upcoming = allEmployees
    .map(e=>({e, d:daysUntil(e.end_date)}))
    .filter(x=>x.d!==null && x.d>=0 && isActiveAtMonthEnd(x.e, currentYM));
  const up30=upcoming.filter(x=>x.d<=30).length;
  const up60=upcoming.filter(x=>x.d<=60).length;
  const up90=upcoming.filter(x=>x.d<=90).length;

  // ===== ประเภทสัญญา =====
  const byContract={}; hcList.forEach(e=>{ const c=e.contract_type||"Permanent"; byContract[c]=(byContract[c]||0)+1; });
  const contractRows = Object.entries(byContract).sort((a,b)=>b[1]-a[1]);

  // ===== ความเคลื่อนไหวล่าสุดของเดือนที่เลือก =====
  const recent = allMovements.filter(m=>movYM(m)===ym)
    .sort((a,b)=>String(b.date||b.created_at||"").localeCompare(String(a.date||a.created_at||"")))
    .slice(0,6);

  // ป้ายเปรียบเทียบเดือนก่อน — สีแดงเฉพาะค่าลบ/สิ่งที่ต้องเตือน (warn=true คือ "เพิ่มขึ้นแล้วไม่ดี")
  const pill = (v, {suffix="", warn=false, hero=false}={}) => {
    const good = warn ? v<0 : v>0;
    const bad  = warn ? v>0 : v<0;
    const cls = hero ? "dsh-delta-hero" : good ? "up" : bad ? "down" : "flat";
    const arrow = v>0 ? "▲" : v<0 ? "▼" : "—";
    const num = v>0 ? `+${v}` : `${v}`;
    return `<span class="dsh-delta ${cls}">${arrow} ${num}${suffix} <span style="font-weight:500;opacity:.8;">เทียบเดือนก่อน</span></span>`;
  };
  const emptyBox = (title, sub) => `<div class="dsh-empty">
    <div class="dsh-empty-i"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg></div>
    <div class="dsh-empty-t">${esc(title)}</div><div class="dsh-empty-s">${esc(sub)}</div></div>`;

  const hcPts = trend.map((t,i)=>`${xOf(i)},${yOf(t.hc)}`).join(" ");
  const planPts = hasPlan ? trend.map((t,i)=>`${xOf(i)},${yOf(t.plan||lMin)}`).join(" ") : "";

  pg.innerHTML = `
  <div class="dsh">
    <div class="dsh-head">
      <div>
        <div class="dsh-title">ภาพรวมกำลังคน</div>
        <div class="dsh-sub">อัครา รีซอร์สเซส · ข้อมูล ณ สิ้นเดือน${selectedLabel} · นับพนักงานที่เริ่มงานแล้วและยังไม่พ้นสภาพ ณ สิ้นเดือนนั้น</div>
      </div>
      <select class="dsh-month" aria-label="เลือกเดือน" onchange="window._dashMonth(this.value)">
        ${monthOpts.map(m=>`<option value="${m.key}" ${m.key===ym?"selected":""}>${m.lbl}</option>`).join("")}
      </select>
    </div>

    <!-- แถว 1: Executive KPI -->
    <div class="dsh-kpi">
      <div class="dsh-hero">
        <div>
          <div class="dsh-hero-l" title="นับพนักงานที่วันเริ่มงาน ≤ สิ้นเดือน และยังไม่พ้นสภาพ ณ สิ้นเดือนนั้น">กำลังคน ณ สิ้นเดือน</div>
          <div class="dsh-hero-v">${total.toLocaleString("th-TH")}<span class="dsh-hero-u">คน</span></div>
          ${pill(dHC,{suffix:` คน${dHCpct!==null?` (${dHCpct>0?"+":""}${dHCpct.toFixed(1)}%)`:""}`,hero:true})}
        </div>
        <div class="dsh-plan">
          ${hasPlan ? `
          <div class="dsh-plan-row">
            <span>เทียบแผนอัตรากำลัง (ปีงบ ${fy})</span>
            <span style="color:#fff;font-weight:700;">${total.toLocaleString("th-TH")} / ${planTotal.toLocaleString("th-TH")}</span>
          </div>
          <div class="dsh-plan-bar"><div class="dsh-plan-fill" style="width:${planPct.toFixed(1)}%;"></div></div>
          <div class="dsh-plan-row" style="margin:7px 0 0;">
            <span>${planGap>0?`ต่ำกว่าแผน ${planGap.toLocaleString("th-TH")} คน`:planGap<0?`เกินแผน ${Math.abs(planGap).toLocaleString("th-TH")} คน`:"เป็นไปตามแผน"}</span>
            <span>${planPct.toFixed(1)}%</span>
          </div>` : `
          <div class="dsh-plan-row"><span>ยังไม่ได้ตั้งแผนอัตรากำลังของปีงบ ${fy}</span></div>
          <div class="dsh-plan-row" style="margin:0;"><span style="color:rgba(255,255,255,.55);">ตั้งได้ที่เมนู “อัตรากำลังที่อนุมัติ”</span></div>`}
        </div>
      </div>

      <div class="dsh-kpi-card">
        <div class="dsh-kpi-l">เข้าใหม่</div>
        <div><div class="dsh-kpi-v" style="color:var(--exec-pos);">${joined}</div>${pill(dJoin,{suffix:" คน"})}</div>
      </div>
      <div class="dsh-kpi-card">
        <div class="dsh-kpi-l">พ้นสภาพ</div>
        <div><div class="dsh-kpi-v" style="color:${resigned>0?"var(--exec-neg)":"var(--exec-ink)"};">${resigned}</div>${pill(dExit,{suffix:" คน",warn:true})}</div>
      </div>
      <div class="dsh-kpi-card">
        <div class="dsh-kpi-l">อัตราการลาออก</div>
        <div><div class="dsh-kpi-v">${turnover.toFixed(2)}<span style="font-size:17px;font-weight:600;color:var(--exec-muted);">%</span></div>${pill(Number(dTurnover.toFixed(2)),{suffix:"%",warn:true})}</div>
      </div>
    </div>

    <!-- แถว 2: ข้อมูลเชิงลึก + การแจ้งเตือน -->
    <div class="dsh-2">
      <div class="dsh-card">
        <div class="dsh-card-t">ข้อมูลเชิงลึกกำลังคน</div>
        <div class="dsh-card-s">สรุปจากข้อมูลจริงของเดือน${selectedLabel}</div>
        <div class="dsh-insight">
          <div class="dsh-ic" style="background:${dHC>=0?"var(--exec-pos-soft)":"var(--exec-neg-soft)"};color:${dHC>=0?"var(--exec-pos)":"var(--exec-neg)"};">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${dHC>=0?"M3 17l6-6 4 4 8-8":"M3 7l6 6 4-4 8 8"}"/></svg></div>
          <div><div class="dsh-insight-t">${dHC===0?"กำลังคนเท่าเดิมกับเดือนก่อน":dHC>0?`กำลังคนเพิ่มขึ้น ${dHC} คน`:`กำลังคนลดลง ${Math.abs(dHC)} คน`}</div>
            <div class="dsh-insight-s">${prevHC.toLocaleString("th-TH")} คน (${thMonth(pYM)}) → ${total.toLocaleString("th-TH")} คน</div></div>
        </div>
        ${hasPlan ? `
        <div class="dsh-insight">
          <div class="dsh-ic" style="background:${planGap>0?"var(--exec-warn-soft)":"var(--exec-pos-soft)"};color:${planGap>0?"var(--exec-warn)":"var(--exec-pos)"};">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></div>
          <div><div class="dsh-insight-t">${planGap>0?`ต่ำกว่าแผน ${planGap} คน`:planGap<0?`เกินแผน ${Math.abs(planGap)} คน`:"กำลังคนเป็นไปตามแผน"}</div>
            <div class="dsh-insight-s">คิดเป็น ${planPct.toFixed(1)}% ของแผนอัตรากำลังปีงบ ${fy} (${planTotal.toLocaleString("th-TH")} คน)</div></div>
        </div>
        ${topGapDept ? `
        <div class="dsh-insight">
          <div class="dsh-ic" style="background:var(--exec-navy-soft);color:var(--exec-navy);">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14"/></svg></div>
          <div><div class="dsh-insight-t">แผนกที่ขาดมากที่สุด: ${esc(topGapDept.name)}</div>
            <div class="dsh-insight-s">มีจริง ${topGapDept.actual} คน จากแผน ${topGapDept.plan} คน (ขาด ${topGapDept.gap} คน)</div></div>
        </div>` : ""}` : `
        <div class="dsh-insight">
          <div class="dsh-ic" style="background:var(--exec-navy-soft);color:var(--exec-muted);">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg></div>
          <div><div class="dsh-insight-t">ยังเทียบกับแผนอัตรากำลังไม่ได้</div>
            <div class="dsh-insight-s">ยังไม่มีข้อมูลแผนของปีงบ ${fy} — เพิ่มได้ที่เมนู “อัตรากำลังที่อนุมัติ”</div></div>
        </div>`}
        <div class="dsh-insight">
          <div class="dsh-ic" style="background:var(--exec-navy-soft);color:var(--exec-navy);">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 16V4m0 0L3 8m4-4 4 4M17 8v12m0 0 4-4m-4 4-4-4"/></svg></div>
          <div><div class="dsh-insight-t">เข้าใหม่ ${joined} คน · พ้นสภาพ ${resigned} คน</div>
            <div class="dsh-insight-s">สุทธิ ${joined-resigned>0?"+":""}${joined-resigned} คน ในเดือน${selectedLabel}</div></div>
        </div>
      </div>

      <div class="dsh-card">
        <div class="dsh-card-t">กำลังพ้นสภาพ</div>
        <div class="dsh-card-s">นับจากวันนี้ (สะสม) · อ้างอิงวันที่มีผลพ้นสภาพ</div>
        ${upcoming.length===0 ? emptyBox("ไม่มีพนักงานที่กำลังพ้นสภาพ","ยังไม่มีใครมีวันที่มีผลพ้นสภาพในอีก 90 วันข้างหน้า") : `
        <div class="dsh-alert-row"><span class="dsh-alert-l">ภายใน 30 วัน</span><span class="dsh-alert-n" style="color:${up30?"var(--exec-neg)":"var(--exec-muted)"};">${up30}</span></div>
        <div class="dsh-alert-row"><span class="dsh-alert-l">ภายใน 60 วัน</span><span class="dsh-alert-n" style="color:${up60?"var(--exec-warn)":"var(--exec-muted)"};">${up60}</span></div>
        <div class="dsh-alert-row"><span class="dsh-alert-l">ภายใน 90 วัน</span><span class="dsh-alert-n" style="color:var(--exec-navy);">${up90}</span></div>`}
      </div>
    </div>

    <!-- แถว 3: แนวโน้มกำลังคน -->
    <div class="dsh-card" style="margin-top:16px;">
      <div class="dsh-card-t">แนวโน้มกำลังคน 6 เดือน</div>
      <div class="dsh-card-s">เส้น = กำลังคนสิ้นเดือน · แท่ง = เข้าใหม่/พ้นสภาพ${hasPlan?" · เส้นประ = แผนที่อนุมัติ":""}</div>
      <div class="dsh-legend">
        <span class="dsh-lg"><span class="dsh-lg-s" style="background:var(--exec-navy);"></span>กำลังคน</span>
        <span class="dsh-lg"><span class="dsh-lg-s" style="background:var(--exec-pos);"></span>เข้าใหม่</span>
        <span class="dsh-lg"><span class="dsh-lg-s" style="background:var(--exec-neg);"></span>พ้นสภาพ</span>
        ${hasPlan?`<span class="dsh-lg"><span class="dsh-lg-s" style="background:var(--exec-gold);"></span>แผนที่อนุมัติ</span>`:""}
      </div>
      <div class="dsh-chart">
        <svg class="dsh-chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="dshHcGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style="stop-color:var(--exec-navy);stop-opacity:.16"/>
            <stop offset="100%" style="stop-color:var(--exec-navy);stop-opacity:0"/>
          </linearGradient></defs>
          <polygon points="${xOf(0)},89.5 ${hcPts} ${xOf(trend.length-1)},89.5" fill="url(#dshHcGrad)"/>
          ${hasPlan?`<polyline points="${planPts}" fill="none" style="stroke:var(--exec-gold);" stroke-width="1.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`:""}
          <polyline points="${hcPts}" fill="none" style="stroke:var(--exec-navy);" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        </svg>
        <div class="dsh-cols">
          ${trend.map((t,i)=>`<div class="dsh-col">
            <div class="dsh-tip">
              <div style="font-weight:700;margin-bottom:3px;">${t.lbl} ${t.ym.split("-")[0]}</div>
              <div class="dsh-tip-r"><span class="dsh-tip-k">กำลังคน</span><span>${t.hc.toLocaleString("th-TH")} คน</span></div>
              <div class="dsh-tip-r"><span class="dsh-tip-k">เข้าใหม่</span><span>${t.j} คน</span></div>
              <div class="dsh-tip-r"><span class="dsh-tip-k">พ้นสภาพ</span><span>${t.r} คน</span></div>
              ${t.plan?`<div class="dsh-tip-r"><span class="dsh-tip-k">แผน</span><span>${t.plan.toLocaleString("th-TH")} คน</span></div>`:""}
            </div>
            <span style="position:absolute;top:${yOf(t.hc)}%;left:50%;transform:translate(-50%,-50%);width:9px;height:9px;border-radius:50%;background:#fff;border:2.5px solid var(--exec-navy);"></span>
            <div class="dsh-bars">
              <div class="dsh-bar" style="height:${Math.round(t.j/maxBar*72)}px;background:var(--exec-pos);opacity:.9;"></div>
              <div class="dsh-bar" style="height:${Math.round(t.r/maxBar*72)}px;background:var(--exec-neg);opacity:.9;"></div>
            </div>
            <div class="dsh-xl">${t.lbl}</div>
          </div>`).join("")}
        </div>
      </div>
    </div>

    <!-- แถว 4: วิเคราะห์กำลังคน -->
    <div class="dsh-4">
      <div class="dsh-card">
        <div class="dsh-card-t">การเปลี่ยนแปลงกำลังคน</div>
        <div class="dsh-card-s">ยกมา + เข้าใหม่ − พ้นสภาพ = ยกไป</div>
        <div class="dsh-wf">
          <div class="dsh-wf-row"><span class="dsh-wf-l">ยกมา</span>
            <div class="dsh-wf-track"><div class="dsh-wf-fill" style="left:0;width:${(prevHC/wfMax*100).toFixed(1)}%;background:var(--exec-navy);opacity:.85;"></div></div>
            <span class="dsh-wf-v">${prevHC.toLocaleString("th-TH")}</span></div>
          <div class="dsh-wf-row"><span class="dsh-wf-l">เข้าใหม่</span>
            <div class="dsh-wf-track"><div class="dsh-wf-fill" style="left:0;width:${Math.max(joined/wfMax*100,joined?2:0).toFixed(1)}%;background:var(--exec-pos);"></div></div>
            <span class="dsh-wf-v" style="color:var(--exec-pos);">+${joined}</span></div>
          <div class="dsh-wf-row"><span class="dsh-wf-l">พ้นสภาพ</span>
            <div class="dsh-wf-track"><div class="dsh-wf-fill" style="left:0;width:${Math.max(resigned/wfMax*100,resigned?2:0).toFixed(1)}%;background:var(--exec-neg);"></div></div>
            <span class="dsh-wf-v" style="color:${resigned?"var(--exec-neg)":"var(--exec-ink)"};">−${resigned}</span></div>
          <div class="dsh-wf-row" style="border-top:1px solid var(--exec-line);padding-top:11px;"><span class="dsh-wf-l" style="font-weight:700;color:var(--exec-ink);">ยกไป</span>
            <div class="dsh-wf-track"><div class="dsh-wf-fill" style="left:0;width:${(total/wfMax*100).toFixed(1)}%;background:var(--exec-navy);"></div></div>
            <span class="dsh-wf-v">${total.toLocaleString("th-TH")}</span></div>
        </div>
        ${wfDiff!==0?`<div style="margin-top:10px;font-size:11px;color:var(--exec-warn);line-height:1.5;">หมายเหตุ: ยกมา+เข้าใหม่−พ้นสภาพ = ${wfCalc.toLocaleString("th-TH")} ต่างจากยกไป ${Math.abs(wfDiff)} คน — อาจมีพนักงานที่วันที่ไม่ครบหรือสถานะไม่ตรงกับวันที่</div>`:""}
      </div>

      <div class="dsh-card">
        <div class="dsh-card-t">กำลังคนรายแผนก</div>
        <div class="dsh-card-s">${hasPlan?"มีจริง / แผน · เรียงตามจำนวนที่ขาดมากสุด":"มีจริง · เรียงตามจำนวนมากสุด"}</div>
        ${deptRows.length===0 ? emptyBox("ยังไม่มีข้อมูลแผนก","ยังไม่มีพนักงานที่ระบุแผนกในเดือนนี้") : `
        <div class="dsh-dept">
          ${deptRows.map(d=>`<div>
            <div class="dsh-dept-h">
              <span class="dsh-dept-n">${esc(d.name)}</span>
              <span class="dsh-dept-m">${d.actual}${d.plan?` / ${d.plan}`:""} คน${d.st?` <span class="dsh-pill" style="color:${d.st.c};background:${d.st.bg};">${d.st.label}</span>`:""}</span>
            </div>
            <div class="dsh-dept-track">
              ${d.plan?`<div class="dsh-dept-fill" style="width:${(d.plan/maxDeptBase*100).toFixed(1)}%;background:var(--exec-navy);opacity:.14;position:absolute;"></div>`:""}
              <div class="dsh-dept-fill" style="width:${(d.actual/maxDeptBase*100).toFixed(1)}%;background:${d.st?d.st.c:"var(--exec-navy)"};position:absolute;"></div>
            </div>
          </div>`).join("")}
        </div>
        ${hasPlan?`<div style="margin-top:12px;font-size:10.5px;color:var(--exec-muted);line-height:1.6;">เกณฑ์: ครบตามแผน = มีจริง ≥ แผน · เฝ้าระวัง = ขาด ≤ 10% · วิกฤต = ขาด &gt; 10%</div>`:""}`}
      </div>

      <div class="dsh-card">
        <div class="dsh-card-t">ประเภทสัญญาจ้าง</div>
        <div class="dsh-card-s">สัดส่วนของกำลังคน ${total.toLocaleString("th-TH")} คน</div>
        ${contractRows.length===0 ? emptyBox("ยังไม่มีข้อมูลสัญญาจ้าง","ยังไม่มีพนักงานในเดือนที่เลือก") : `
        <div class="dsh-ct">
          ${contractRows.map(([t,n],i)=>{
            const p = total? n/total*100 : 0;
            const shades=["var(--exec-navy)","var(--exec-navy-2)","var(--exec-gold)","var(--exec-muted)"];
            return `<div>
              <div class="dsh-ct-h"><span style="font-weight:600;color:var(--exec-ink);">${esc(t)}</span>
                <span style="color:var(--exec-muted);">${n.toLocaleString("th-TH")} คน · ${p.toFixed(1)}%</span></div>
              <div class="dsh-dept-track"><div class="dsh-dept-fill" style="width:${p.toFixed(1)}%;background:${shades[i%shades.length]};"></div></div>
            </div>`;
          }).join("")}
        </div>`}
      </div>
    </div>

    <!-- แถว 5: ความเคลื่อนไหวล่าสุด -->
    <div class="dsh-card dsh-tl">
      <div class="dsh-tl-head">
        <div>
          <div class="dsh-card-t">ความเคลื่อนไหวล่าสุด</div>
          <div class="dsh-card-s" style="margin-bottom:0;">รายการของเดือน${selectedLabel}</div>
        </div>
        <button class="dsh-btn" onclick="window._dashGoMovements()">ดูความเคลื่อนไหวทั้งหมด</button>
      </div>
      ${recent.length===0 ? emptyBox("ยังไม่มีความเคลื่อนไหวในเดือนนี้","เมื่อมีการบันทึกการเข้าใหม่ โอนย้าย เลื่อนตำแหน่ง หรือพ้นสภาพ รายการจะแสดงที่นี่") : `
      <div class="dsh-tl-list" style="margin-top:8px;">
        ${recent.map(m=>{
          const [c,bg]=MOV_COLORS[m.type]||["#64748B","#F2F4F7"];
          const av=avatarColor(m.name||"");
          const where=[m.from_dept,m.to_dept].filter(Boolean).join(" → ");
          return `<div class="dsh-tl-item">
            <div class="dsh-tl-dot" style="background:${av}1A;color:${av};">${initials(m.name||"")}</div>
            <div class="dsh-tl-b">
              <div class="dsh-tl-n">${esc(m.name||"-")}<span class="dsh-pill" style="color:${c};background:${bg};">${esc(MOV_TH[m.type]||m.type||"")}</span></div>
              <div class="dsh-tl-m">${esc(where||m.reason||"ไม่ระบุรายละเอียด")}</div>
            </div>
            <div class="dsh-tl-d">${m.date?fmtDate(m.date):"—"}</div>
          </div>`;
        }).join("")}
      </div>`}
    </div>
  </div>`;
  window._dashMonth = v => { dashMonth = v; renderDashboard(); };
  window._dashGoMovements = () => navigate("movements");
}

// ===== MOVEMENTS =====
let movFilter="", movFilterType="", movFilterMonth="";
const MOV_TYPES = ["Transfer","Promotion","Demotion","Resignation","Termination","New Hire","Retirement","Secondment","Salary Adjustment"];
// ประเภทที่ทำให้พ้นสภาพ — คนหนึ่งมีได้ครั้งเดียว (ใช้กันบันทึกซ้ำ)
const SEPARATION_TYPES = ["Resignation","Termination","Retirement"];
const SEP_STATUS = { Resignation:"Resigned", Termination:"Terminated", Retirement:"Retired" };
const todayLocal = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*6e4).toISOString().slice(0,10); };
// รอยืนยันการพ้นสภาพ — มีคอลัมน์ sep_confirmed_at แล้วเท่านั้น (ยังไม่รัน sql/schema_movement_confirm.sql = ไม่มีรายการรอ)
const pendingSeps = () => allMovements.some(m=>"sep_confirmed_at" in m)
  ? allMovements.filter(m=>SEPARATION_TYPES.includes(m.type) && !m.sep_confirmed_at).sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))) : [];
// ฟอร์ม: ตารางหน่วยงานปัจจุบัน/ใหม่ (user 2026-10-16 — แยก Division / Department / Section / Team)
const MV_ORG_ROWS = [["division","Division · ฝ่าย"],["department","Department"],["section","Section · แผนก"],["team","Team · ทีม"],["position","ตำแหน่ง"],["job_level","Job Level"]];
const MV_ORG_FORM_TYPES = [...ORG_MOV_TYPES, "New Hire"];
const MV_ORG_LEVELS = ["division","department","section","team"];
// ช่องที่ต้องแก้ในทะเบียนจากตารางเดิม/ใหม่ — ฝ่าย/แผนก/แผนกย่อย/ทีม: ว่าง = ล้าง (ย้ายแล้วไม่มีแผนกย่อย) · ตำแหน่ง/ระดับ: ว่าง = ไม่เปลี่ยน
const orgEmpFields = (from, to) => Object.fromEntries(MV_ORG_ROWS
  .filter(([k])=>MV_ORG_LEVELS.includes(k) ? (to[k]||"")!==(from[k]||"") : to[k] && to[k]!==(from[k]||"")).map(([k])=>[k, to[k]||null]));
// โอนย้าย/เลื่อนตำแหน่งที่บันทึกล่วงหน้า (user 2026-10-30: ยังไม่ถึงวันที่มีผล ทะเบียนเปลี่ยนไปแล้ว)
//   วันที่มีผลยังไม่ถึง → ไม่แตะทะเบียน · ธงอยู่ใน org_to._pending (ไม่ต้องเพิ่มคอลัมน์) → ขึ้น "รอปรับทะเบียน"
//   ถึงวันที่มีผล HR กด "ปรับทะเบียน" → แก้ทะเบียน + org_to._applied_at / _applied_by
// PAF ที่ปรับแค่เงินเดือน (Salary Adjustment) ก็รอได้ · org_to._salary = ปรับเงินเดือนตาม movement.salary ตอนกดปรับทะเบียน
const PEND_TYPES = [...ORG_MOV_TYPES, "Salary Adjustment"];
const isOrgPending = m => PEND_TYPES.includes(m.type) && !!m.org_to?._pending;
const pendingOrgs = () => allMovements.filter(isOrgPending).sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")));
// บันทึกก่อนมีขั้นนี้: วันที่มีผลยังไม่ถึง แต่ทะเบียนเปลี่ยนเป็นหน่วยงานใหม่ไปแล้ว → ให้ย้อนกลับไปรอได้
const orgChanged = m => { const f = m.org_from||{}, t = m.org_to||{}; return [...ORG_KEYS,"job_level"].filter(k=>t[k] && (t[k]||"")!==(f[k]||"")); };
const earlyOrgs = () => { const today = todayLocal(); return allMovements.filter(m => {
  if(!ORG_MOV_TYPES.includes(m.type) || !m.date || String(m.date).slice(0,10) <= today || m.org_to?._pending || m.org_to?._applied_at || !m.org_from) return false;
  const e = allEmployees.find(x=>x.emp_code===m.emp_code), ch = orgChanged(m);
  return e && ch.length && ch.every(k => String(e[k]||"").trim()===String(m.org_to[k]||"").trim());
}); };
// ทะเบียนกลับเป็นหน่วยงานเดิม — เฉพาะช่องที่ยังเป็นค่าใหม่ของรายการนี้ (ช่องที่มีคนแก้ไปแล้วไม่ทับ)
const orgRevertFields = (e, m) => Object.fromEntries(orgChanged(m).filter(k=>String(e?.[k]||"").trim()===String(m.org_to[k]||"").trim()).map(k=>[k, m.org_from[k]??null]));

// object อัปเดตพนักงานตามประเภท movement (ใช้ร่วมทั้งฟอร์มและ import bulk)
// jobLevel: ระดับใหม่ (optional) — ถ้ามีจะอัปเดต job_level ให้สำหรับประเภทที่ยังทำงานอยู่
function empUpdateFromMovement(type, toDept, date, jobLevel) {
  const upd = {};
  if(["Resignation","Termination","Retirement"].includes(type)){
    // ไม่เปลี่ยนสถานะตอนบันทึก (user 2026-10-16) — เก็บแค่วันพ้นสภาพ · สถานะเปลี่ยนตอน HR กดยืนยันใน "รอยืนยันการพ้นสภาพ"
    // รายงานกำลังคนนับจาก end_date อยู่แล้ว ตัวเลขจึงไม่ขึ้นกับสถานะ
    if(date) upd.end_date = date;
  } else if(type==="Transfer"){
    if(toDept) upd.department = toDept;
    if(date) upd.effective_date = date;
    if(jobLevel) upd.job_level = jobLevel;
  } else if(type==="Promotion"||type==="Demotion"){
    if(toDept) upd.position = toDept;
    if(date) upd.effective_date = date;
    if(jobLevel) upd.job_level = jobLevel;
  } else if(type==="New Hire"){
    upd.status = "Active";
    if(date) upd.join_date = date;
    if(jobLevel) upd.job_level = jobLevel;
  }
  return upd;
}

export function renderMovements() {
  const pg = document.getElementById("pageMovements");
  const filtered = allMovements.filter(m => {
    if(movFilterType && m.type!==movFilterType) return false;
    if(movFilterMonth && movYM(m)!==movFilterMonth) return false;
    if(movFilter){ const h=[m.emp_code,m.name,m.from_dept,m.to_dept,m.reason,m.recorded_by].join(" ").toLowerCase(); if(!h.includes(movFilter.toLowerCase())) return false; }
    return true;
  });
  const months=[...new Set(allMovements.map(m=>movYM(m)))].filter(Boolean).sort().reverse();

  pg.innerHTML=`
  <div class="page-header">
    <div><div class="page-heading">Staff Movement</div><div class="page-sub">${filtered.length} รายการ</div></div>
    <div class="header-actions">
      ${can("data.employee.write")?`
      <input type="file" id="movFile" accept=".xlsx,.xls" style="display:none;" onchange="window._movImport(this)">
      <button class="btn btn-secondary" onclick="window._movTemplate()">📄 Template</button>
      <button class="btn btn-secondary" onclick="document.getElementById('movFile').click()">📥 Import Excel</button>`:""}
      <button class="btn btn-primary" onclick="window._openMovModal()">+ บันทึกรายการ</button>
    </div>
  </div>
  ${(()=>{ const pend = pendingSeps(), today = todayLocal(), due = pend.filter(m=>m.date && m.date<=today), w = can("data.movement.create");
    if(!pend.length) return "";
    const left = d => Math.round((Date.parse(d)-Date.parse(today))/864e5);
    return `<div class="section" style="padding-top:12px;padding-bottom:0;"><div class="card sep-pend"><div class="card-body">
      <div class="sep-h"><div><b>รอยืนยันการพ้นสภาพ (${pend.length})</b><span>บันทึกไว้แล้ว — สถานะพนักงานยังเป็น Active จนกว่า HR กดยืนยัน · กดยืนยันได้ตั้งแต่วันที่มีผล</span></div>
        ${w&&due.length>1?`<button class="btn btn-primary btn-sm" onclick="window._confirmSepAll()">ยืนยันทั้งหมดที่ถึงกำหนด (${due.length})</button>`:""}</div>
      <table class="data-table"><thead><tr><th>รหัส</th><th>ชื่อ</th><th>ประเภท</th><th>วันที่มีผล</th><th>บันทึกโดย</th><th></th></tr></thead><tbody>
      ${pend.map(m=>{ const ok = m.date && m.date<=today;
        return `<tr><td><b style="color:var(--blue);font-size:12px;">${esc(m.emp_code||"-")}</b></td><td style="font-weight:600;">${esc(m.name||"-")}</td><td>${movBadge(m.type)}</td>
          <td>${fmtDate(m.date)} ${m.date?(ok?`<span class="sep-due">ถึงกำหนดแล้ว</span>`:`<span class="sep-wait">อีก ${left(m.date)} วัน</span>`):`<span class="sep-wait">ไม่มีวันที่มีผล</span>`}</td>
          <td class="text-muted">${esc(m.recorded_by||"-")}</td>
          <td style="white-space:nowrap;">${w?`<button class="btn btn-sm ${ok?"btn-primary":"btn-secondary"}" ${ok?"":"disabled"} title="${ok?"เปลี่ยนสถานะพนักงานเป็น "+esc(SEP_STATUS[m.type]):"ยังไม่ถึงวันที่มีผล"}" onclick="window._confirmSep('${m.id}')">ยืนยัน</button>
            <button class="btn btn-secondary btn-sm" onclick="window._withdrawSep('${m.id}')" title="พนักงานเปลี่ยนใจ / บันทึกผิด">ยกเลิกการ${esc(MOV_TH[m.type]||"พ้นสภาพ")}</button>`:""}</td></tr>`; }).join("")}
      </tbody></table></div></div></div>`; })()}
  ${(()=>{ const pend = pendingOrgs(), early = earlyOrgs(), today = todayLocal(), w = can("data.movement.create");
    if(!pend.length && !early.length) return "";
    const due = pend.filter(m=>m.date && m.date<=today);
    const left = d => Math.round((Date.parse(d)-Date.parse(today))/864e5);
    const LBL = Object.fromEntries([...MV_ORG_ROWS.map(([k,l])=>[k,l.split(" · ")[0]])]);
    const diff = m => { const ch = orgChanged(m);
      return ch.length ? ch.map(k=>`<span class="op-chg"><i>${esc(LBL[k]||k)}</i><s>${esc(m.org_from?.[k]||"—")}</s><span class="op-arw">→</span><b>${esc(m.org_to[k])}</b></span>`).join("")
        : m.org_to?._salary ? "" : `<span class="op-chg"><i>ใหม่</i><b>${esc(m.to_dept||"-")}</b>${m.job_level?` · <b>${esc(m.job_level)}</b>`:""}</span>`; };
    const sal = m => m.org_to?._salary ? `<span class="op-chg"><i>เงินเดือน</i><b>${can("field.salary.read") && m.salary!=null ? Number(m.salary).toLocaleString("en-US")+" บาท" : "ปรับตาม PAF"}</b></span>` : "";
    const tile = d => { const x = new Date(String(d).slice(0,10)+"T00:00:00");
      return `<div class="op-cal"><b>${x.getDate()}</b><span>${x.toLocaleDateString("th-TH",{month:"short",year:"2-digit"})}</span></div>`; };
    const row = (m, early) => { const ok = !early && m.date && m.date<=today;
      return `<div class="op-row${early?" op-early":""}">
        ${m.date?tile(m.date):`<div class="op-cal"><b>?</b><span>ไม่มีวันที่</span></div>`}
        <div class="op-who"><div><b>${esc(m.name||"-")}</b> ${movBadge(m.type)}</div><span>${esc(m.emp_code||"")} · บันทึกโดย ${esc(m.recorded_by||"-")}</span></div>
        <div class="op-diff">${diff(m)}${sal(m)}</div>
        <div class="op-st">${early?`<span class="op-pill op-bad">ทะเบียนเปลี่ยนก่อนกำหนด</span>`:ok?`<span class="op-pill op-due">ถึงกำหนดแล้ว</span>`:`<span class="op-pill">อีก ${left(m.date)} วัน</span>`}</div>
        <div class="op-act">${!w?"":early
          ? `<button class="btn btn-primary btn-sm" onclick="window._deferOrg('${m.id}')" title="ทะเบียนกลับเป็นหน่วยงานเดิม แล้วรอวันที่มีผล">ย้อนทะเบียน · รอวันมีผล</button>`
          : `<button class="btn btn-sm ${ok?"btn-primary":"btn-secondary"}" ${ok?"":"disabled"} title="${ok?"แก้ทะเบียนพนักงานเป็นหน่วยงานใหม่":"กดได้ตั้งแต่ "+esc(fmtDate(m.date))}" onclick="window._applyOrg('${m.id}')">ปรับทะเบียน</button>
             <button class="btn btn-secondary btn-sm" onclick="window._editMov('${m.id}')">แก้ไข</button>
             <button class="btn btn-secondary btn-sm" onclick="window._withdrawOrg('${m.id}')" title="ยกเลิกการ${esc(MOV_TH[m.type]||m.type)} — ทะเบียนไม่เปลี่ยน">ยกเลิก</button>`}</div>
      </div>`; };
    return `<div class="section" style="padding-top:12px;padding-bottom:0;"><div class="card org-pend"><div class="card-body">
      <div class="sep-h"><div><b>รอปรับทะเบียน · โอนย้าย / เลื่อนตำแหน่ง / ปรับเงินเดือน (${pend.length+early.length})</b><span>บันทึกไว้ล่วงหน้า — ทะเบียนพนักงานยังเป็นหน่วยงานเดิมจนกว่า HR กด “ปรับทะเบียน” · กดได้ตั้งแต่วันที่มีผล</span></div>
        ${w&&due.length>1?`<button class="btn btn-primary btn-sm" onclick="window._applyOrgAll()">ปรับทะเบียนทั้งหมดที่ถึงกำหนด (${due.length})</button>`:""}</div>
      <div class="op-list">${early.map(m=>row(m,true)).join("")}${pend.map(m=>row(m,false)).join("")}</div>
    </div></div></div>`; })()}
  <div class="section" style="padding-top:12px;padding-bottom:0;">${dataChecksHTML(null, { scope:"ทะเบียนพนักงาน + รายการ Movement ทั้งหมด", open:false })}</div>
  <div class="search-bar">
    <div class="search-input-wrap">
      <svg class="search-icon" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      <input id="movSearchBox" class="search-input" placeholder="ค้นหาชื่อ / รหัส / แผนก..." value="${esc(movFilter)}" oninput="window._movSearch(this.value)">
    </div>
    <select class="filter-select" onchange="window._movType(this.value)">
      <option value="">ทุกประเภท</option>
      ${MOV_TYPES.map(t=>`<option value="${t}" ${t===movFilterType?"selected":""}>${t}</option>`).join("")}
    </select>
    <select class="filter-select" onchange="window._movMonth(this.value)">
      <option value="">ทุกเดือน</option>
      ${months.map(m=>{const [y,mo]=m.split("-");const l=new Date(Number(y),Number(mo)-1).toLocaleDateString("th-TH",{month:"long",year:"numeric"});return `<option value="${m}" ${m===movFilterMonth?"selected":""}>${l}</option>`;}).join("")}
    </select>
    <button class="btn btn-secondary btn-sm" onclick="window._exportMovCSV()">📤 Export CSV</button>
  </div>
  <div class="section mt-4 pb-4"><div class="card"><div class="table-wrap">
    <table class="data-table">
      <thead><tr><th>รหัส</th><th>ชื่อ</th><th>ประเภท</th><th>แผนกเดิม</th><th>แผนกใหม่</th><th>วันที่มีผล</th><th>เหตุผล</th><th>บันทึกโดย</th><th>วันที่บันทึก</th><th></th></tr></thead>
      <tbody>${filtered.length===0?`<tr><td colspan="10" class="text-center text-muted" style="padding:36px;">ไม่พบรายการ</td></tr>`:
      filtered.map(m=>`<tr>
        <td><b style="color:var(--blue);font-size:12px;">${esc(m.emp_code||"-")}</b></td>
        <td style="font-weight:600;">${esc(m.name||"-")}${m.attachment_path?` <button onclick="window._movDoc('${esc(m.attachment_path)}')" title="เปิดเอกสารแนบ: ${esc(m.attachment_name||"")}" style="border:none;background:none;cursor:pointer;padding:0 2px;font-size:13px;">📎</button>`:""}</td>
        <td>${movBadge(m.type)}</td>
        <td class="text-muted">${esc(m.from_dept||"-")}</td>
        <td class="text-muted">${esc(m.to_dept||"-")}</td>
        <td class="text-muted">${fmtDate(m.date)}</td>
        <td class="text-muted" style="max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.reason||"-")}</td>
        <td class="text-muted">${esc(m.recorded_by||"-")}</td>
        <td class="text-muted">${fmtDate(m.created_at)}</td>
        <td style="white-space:nowrap;">${(m.created_by===currentUser?.id||can("data.movement.manage_any"))?`<button class="btn btn-secondary btn-sm" onclick="window._editMov('${m.id}')">แก้ไข</button> <button class="btn btn-danger btn-sm" onclick="window._delMovRow('${m.id}')">ลบ</button>`:""}</td>
      </tr>`).join("")}</tbody>
    </table>
  </div></div></div>`;

  window._movSearch = v => { movFilter=v; keepFocus(renderMovements); };
  window._movType = v => { movFilterType=v; renderMovements(); };
  window._movMonth = v => { movFilterMonth=v; renderMovements(); };
  wireDataChecks(pg);
  window._openMovModal = () => openMovModal(null);
  // ยืนยันการพ้นสภาพ → สถานะพนักงานเปลี่ยน (Resigned / Terminated / Retired) + วันพ้นสภาพ
  const confirmOne = async m => {
    const who = currentUser?.user_metadata?.full_name||currentUser?.email||"";
    const { error } = await supabase.from("movements").update({ sep_confirmed_at: new Date().toISOString(), sep_confirmed_by: who }).eq("id", m.id);
    if(error) return error;
    if(m.emp_code){
      const upd = { status: SEP_STATUS[m.type], updated_at: new Date().toISOString(), ...(m.date ? { end_date: m.date } : {}) };
      const { error: e2 } = await supabase.from("employees").update(upd).eq("emp_code", m.emp_code);
      if(e2) return e2;
      const e = allEmployees.find(x=>x.emp_code===m.emp_code); if(e) Object.assign(e, upd);
    }
    Object.assign(m, { sep_confirmed_at: new Date().toISOString(), sep_confirmed_by: who });
    return null;
  };
  window._confirmSep = async id => {
    const m = allMovements.find(x=>String(x.id)===String(id)); if(!m) return;
    if(m.date && m.date > todayLocal()) return toast("ยังไม่ถึงวันที่มีผล","error");
    if(!confirm(`ยืนยัน${MOV_TH[m.type]||m.type}ของ ${m.name}? สถานะพนักงานจะเปลี่ยนเป็น ${SEP_STATUS[m.type]} (พ้นสภาพ ${fmtDate(m.date)})`)) return;
    const err = await confirmOne(m); if(err) return toast("ยืนยันไม่สำเร็จ: "+err.message,"error");
    toast(`ยืนยันแล้ว — ${m.name} เป็น ${SEP_STATUS[m.type]}`,"success"); renderMovements();
  };
  window._confirmSepAll = async () => {
    const due = pendingSeps().filter(m=>m.date && m.date<=todayLocal());
    if(!due.length || !confirm(`ยืนยันการพ้นสภาพ ${due.length} รายการที่ถึงกำหนดแล้ว?\n${due.map(m=>`· ${m.name} (${MOV_TH[m.type]||m.type} ${fmtDate(m.date)})`).join("\n")}`)) return;
    let n = 0; for(const m of due){ const err = await confirmOne(m); if(err){ toast(`${m.name}: ${err.message}`,"error"); break; } n++; }
    toast(`ยืนยันแล้ว ${n} รายการ`,"success"); renderMovements();
  };
  // เปลี่ยนใจ / บันทึกผิด: ลบรายการ + ล้างวันพ้นสภาพที่บันทึกไว้จากรายการนี้
  window._withdrawSep = async id => {
    const m = allMovements.find(x=>String(x.id)===String(id)); if(!m) return;
    if(!confirm(`ยกเลิกการ${MOV_TH[m.type]||"พ้นสภาพ"}ของ ${m.name}?\nรายการนี้จะถูกลบ และล้างวันพ้นสภาพ (${fmtDate(m.date)}) ออกจากทะเบียนพนักงาน`)) return;
    const { error } = await supabase.from("movements").delete().eq("id", m.id);
    if(error) return toast("ไม่สำเร็จ: "+error.message,"error");
    const e = allEmployees.find(x=>x.emp_code===m.emp_code);
    if(e && (!e.end_date || e.end_date===m.date)){
      const upd = { end_date: null, status: "Active", updated_at: new Date().toISOString() };
      await supabase.from("employees").update(upd).eq("emp_code", m.emp_code); Object.assign(e, upd);
    }
    toast(`ยกเลิกแล้ว — ${m.name} ยังเป็นพนักงาน Active`,"success");
  };
  // ปรับทะเบียนตามรายการโอนย้าย/เลื่อนตำแหน่งที่รอวันที่มีผล
  const applyOrgOne = async m => {
    const who = currentUser?.user_metadata?.full_name||currentUser?.email||"";
    const e = allEmployees.find(x=>x.emp_code===m.emp_code);
    const to = m.org_to||{}, hasOrg = MV_ORG_ROWS.some(([k])=>k in to);
    // PAF ที่ปรับเงินเดือน: เงินเดือนใหม่เข้าทะเบียนพร้อมกันตอนนี้ (ไม่ใช่ตอนอนุมัติ)
    if(to._salary && (!can("field.salary.read") || m.salary==null)) return { message: "รายการนี้มีปรับเงินเดือน — ต้องให้ผู้ที่มีสิทธิ์ดูเงินเดือนเป็นคนกดปรับทะเบียน" };
    const upd = { ...(hasOrg ? orgEmpFields(m.org_from||orgSnapshot(e)||{}, to) : empUpdateFromMovement(m.type, m.to_dept, m.date, m.job_level)),
      ...(to._salary ? { salary: Number(m.salary) } : {}),
      ...(m.date ? { effective_date: m.date } : {}), updated_at: new Date().toISOString() };
    const { error } = await supabase.from("employees").update(upd).eq("emp_code", m.emp_code);
    if(error) return error;
    const { _pending, ...rest } = to;
    const org_to = { ...rest, _applied_at: new Date().toISOString(), _applied_by: who };
    const { error: e2 } = await supabase.from("movements").update({ org_to }).eq("id", m.id);
    if(e2) return e2;
    if(e) Object.assign(e, upd);
    m.org_to = org_to;
    return null;
  };
  window._applyOrg = async id => {
    const m = allMovements.find(x=>String(x.id)===String(id)); if(!m) return;
    if(m.date && m.date > todayLocal()) return toast("ยังไม่ถึงวันที่มีผล","error");
    if(!confirm(`ปรับทะเบียนของ ${m.name} เป็นหน่วยงานใหม่ (${MOV_TH[m.type]||m.type} มีผล ${fmtDate(m.date)})?`)) return;
    const err = await applyOrgOne(m); if(err) return toast("ปรับทะเบียนไม่สำเร็จ: "+err.message,"error");
    toast(`ปรับทะเบียนแล้ว — ${m.name}`,"success"); renderMovements();
  };
  window._applyOrgAll = async () => {
    const due = pendingOrgs().filter(m=>m.date && m.date<=todayLocal());
    if(!due.length || !confirm(`ปรับทะเบียน ${due.length} รายการที่ถึงวันที่มีผลแล้ว?\n${due.map(m=>`· ${m.name} (${MOV_TH[m.type]||m.type} ${fmtDate(m.date)})`).join("\n")}`)) return;
    let n = 0; for(const m of due){ const err = await applyOrgOne(m); if(err){ toast(`${m.name}: ${err.message}`,"error"); break; } n++; }
    toast(`ปรับทะเบียนแล้ว ${n} รายการ`,"success"); renderMovements();
  };
  // บันทึกก่อนมีขั้นรอ: ทะเบียนเปลี่ยนไปแล้ว → ย้อนกลับเป็นหน่วยงานเดิม แล้วรอวันที่มีผล
  window._deferOrg = async id => {
    const m = allMovements.find(x=>String(x.id)===String(id)); if(!m) return;
    const e = allEmployees.find(x=>x.emp_code===m.emp_code), back = orgRevertFields(e, m);
    if(!confirm(`ย้อนทะเบียนของ ${m.name} กลับเป็นหน่วยงานเดิม แล้วรอปรับวันที่ ${fmtDate(m.date)}?\n${Object.keys(back).map(k=>`· ${k}: ${m.org_to[k]} → ${back[k]||"(ว่าง)"}`).join("\n")}`)) return;
    if(Object.keys(back).length){
      const upd = { ...back, updated_at: new Date().toISOString() };
      const { error } = await supabase.from("employees").update(upd).eq("emp_code", m.emp_code);
      if(error) return toast("ไม่สำเร็จ: "+error.message,"error");
      Object.assign(e, upd);
    }
    const org_to = { ...m.org_to, _pending: true };
    const { error } = await supabase.from("movements").update({ org_to }).eq("id", m.id);
    if(error) return toast("ไม่สำเร็จ: "+error.message,"error");
    m.org_to = org_to;
    toast(`ย้อนแล้ว — ${m.name} อยู่หน่วยงานเดิมจนถึงวันที่มีผล`,"success"); renderMovements();
  };
  window._withdrawOrg = async id => {
    const m = allMovements.find(x=>String(x.id)===String(id)); if(!m) return;
    if(!confirm(`ยกเลิกการ${MOV_TH[m.type]||m.type}ของ ${m.name} (มีผล ${fmtDate(m.date)})?\nรายการนี้จะถูกลบ — ทะเบียนพนักงานไม่เปลี่ยน`)) return;
    const { error } = await supabase.from("movements").delete().eq("id", m.id);
    if(error) return toast("ไม่สำเร็จ: "+error.message,"error");
    toast(`ยกเลิกแล้ว — ${m.name}`,"success");
  };
  window._editMov = id => openMovModal(allMovements.find(m=>m.id===id));
  window._exportMovCSV = exportMovCSV;
  window._movTemplate = movTemplate;
  window._movImport = movImport;
  window._delMovRow = async (id) => {
    if(!confirm("ลบรายการนี้?")) return;
    const { error } = await supabase.from("movements").delete().eq("id", id);
    if(error){ toast("ลบไม่สำเร็จ: "+error.message,"error"); return; }
    toast("ลบเรียบร้อย","info"); // realtime จะรีเฟรชตารางให้เอง
  };
}

// รวม "แผนกใหม่ + ตำแหน่งใหม่" เป็นค่าเดียวสำหรับคอลัมน์ to_dept (รูปแบบเดิม "แผนก / ตำแหน่ง")
// ปรับแค่ตำแหน่งโดยไม่ย้ายแผนก = เว้นช่องแผนกว่างได้ ระบบเติมแผนกเดิมให้เอง
// (ถ้าไม่เติม จะได้ประวัติเป็นชื่อตำแหน่งลอย ๆ อ่านย้อนหลังไม่รู้ว่าอยู่แผนกไหน)
export function combineToDept(toDept, toPos, fromDept){
  const dept = String(toDept||"").trim() || (String(toPos||"").trim()
    ? String(fromDept||"").split(" / ")[0].trim() : "");
  return [dept, String(toPos||"").trim()].filter(Boolean).join(" / ");
}

// เพิ่มตำแหน่งใหม่เข้า master_positions แล้วคืน item ให้ combobox เลือกต่อทันที
// รหัสตั้งให้อัตโนมัติเพราะคอลัมน์ code เป็น unique not null — เปลี่ยนเป็นรหัสจริงได้ที่หน้า Settings
export async function addMasterPosition(name){
  const clean = String(name||"").trim();
  if(!clean) return null;
  // รหัสขึ้นต้น POS- = ตำแหน่งที่เพิ่มในระบบนี้เอง ยังไม่มีรหัสใน TigerSoft — HR ไล่ดูได้ว่าตัวไหนต้องไปเปิดใน TigerSoft
  // แล้วเปลี่ยนเป็นรหัสจริงได้ที่หน้า Settings · เลขเรียงต่อกัน (POS-001, POS-002 …) · ชนกัน (เพิ่มพร้อมกัน) → ขยับเลขแล้วลองใหม่
  const { data: pc } = await supabase.from("master_positions").select("code").like("code", "POS-%");
  let n = Math.max(0, ...(pc || []).map(r => +(/^POS-(\d+)$/.exec(r.code) || [])[1] || 0));
  let code, error;
  for (let i = 0; i < 3; i++) {
    code = `POS-${String(++n).padStart(3, "0")}`;
    ({ error } = await supabase.from("master_positions").insert({ code, name: clean, sort_order: 999 }));
    if (!error || !/duplicate|unique/i.test(error.message)) break;
  }
  if(error){
    toast(error.message.includes("row-level security")
      ? "ไม่มีสิทธิ์เพิ่มตำแหน่ง (เฉพาะ Admin)" : "เพิ่มตำแหน่งไม่สำเร็จ: "+error.message, "error");
    return null;
  }
  masterPositions.push({ code, name: clean, sort_order: 999, is_active: true });
  toast(`เพิ่มตำแหน่ง "${clean}" เข้า Master Data แล้ว (รหัส ${code}) — แก้รหัส/ชื่อไทยได้ที่หน้า Settings`, "success");
  return { value: clean, label: clean };
}

function openMovModal(entry=null) {
  const isEdit = !!entry?.id;
  // to_dept เก็บรวมเป็น "แผนก / ตำแหน่ง" มาแต่เดิม -> รายการเก่าที่ไม่มี org_to แยกกลับมาใส่ 2 ช่อง
  const [toDept="", toPos=""] = String(entry?.to_dept||"").split(" / ");
  // หน่วยงาน "ปัจจุบัน" (ก่อนรายการนี้) กับ "ใหม่" — แก้รายการเดิม: ใช้ที่บันทึกไว้ (org_from / org_to) ก่อน
  const empNow = allEmployees.find(e=>e.emp_code&&e.emp_code===entry?.emp_code);
  // รายการเก่าไม่มี org_from: ย้อนหน่วยงานของพนักงาน ณ วันก่อนวันที่มีผลของรายการนี้ (ทะเบียนตอนนี้เป็นหน่วยงานหลังย้ายแล้ว)
  const dayBefore = d => new Date(Date.parse(String(d).slice(0,10)+"T00:00:00Z")-864e5).toISOString().slice(0,10);
  let orgCur = entry?.org_from || orgSnapshot(entry?.date && empNow ? makeOrgAt(allMovements, masterDepartments)(empNow, dayBefore(entry.date)) : empNow) || {};
  const orgNew = { ...orgCur, ...(entry?.org_to || (entry ? { ...(toDept?{department:toDept}:{}), ...(toPos?{position:toPos}:{}), ...(entry.job_level?{job_level:entry.job_level}:{}) } : {})) };
  // รายชื่อสำหรับช่องค้นหา — เตรียมข้อความที่ใช้ค้นไว้ล่วงหน้า จะได้กรองเร็วแม้พนักงานหลายร้อยคน
  const empPick = allEmployees.filter(e=>e.status==="Active"||!e.status).map(e=>{
    const nameTh=((e.firstname_th||"")+" "+(e.lastname_th||"")).trim();
    const nameEn=((e.firstname_en||"")+" "+(e.lastname_en||"")).trim();
    return {
      code:e.emp_code||"", name:nameTh||nameEn,
      dept:e.department||"", pos:e.position||"", sec:e.section||"", jl:e.job_level||"",
      q:[e.emp_code,nameTh,nameEn,e.department,e.section,e.position].filter(Boolean).join(" ").toLowerCase(),
    };
  });

  document.getElementById("modalPortal").innerHTML = `<div class="modal-overlay" id="movModal">
    <div class="modal">
      <div class="modal-header">
        <div class="modal-title">${isEdit?"แก้ไขรายการ":"บันทึก Staff Movement"}</div>
        <button class="modal-close" onclick="document.getElementById('movModal').remove()">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="form-group col-span-2">
            <label class="form-label">เลือกพนักงาน <span style="font-weight:400;color:var(--muted);">(พิมพ์รหัส ชื่อ หรือแผนก แล้วเลือกจากรายการ)</span></label>
            <div style="position:relative;">
              <input id="mv_search" class="form-control" autocomplete="off" placeholder="🔍 พิมพ์ค้นหา เช่น AKR23 หรือ สมชาย หรือ Mining"
                     value="${esc(entry?.emp_code?`${entry.emp_code} - ${entry.name||""}`:"")}">
              <div id="mv_sugg" class="emp-sugg" style="display:none;"></div>
            </div>
          </div>
          <div class="form-group"><label class="form-label">รหัสพนักงาน</label><input id="mv_code" class="form-control" value="${esc(entry?.emp_code||"")}" placeholder="AKR001"></div>
          <div class="form-group"><label class="form-label">ชื่อพนักงาน *</label><input id="mv_name" class="form-control" value="${esc(entry?.name||"")}" required></div>
          <div class="form-group"><label class="form-label">ประเภท *</label>
            <select id="mv_type" class="form-control">${MOV_TYPES.map(t=>`<option ${t===(entry?.type||"Transfer")?"selected":""}>${t}</option>`).join("")}</select>
          </div>
          <div class="form-group"><label class="form-label">วันที่มีผล</label><input id="mv_date" type="date" class="form-control" value="${esc(entry?.date||"")}"></div>
          <div class="form-group col-span-2 mv-org" id="mv_orgWrap">
            <div class="mv-org-h"><b>หน่วยงาน / ตำแหน่ง</b><span>ช่อง “ใหม่” ตั้งต้นเท่าค่าปัจจุบัน — แก้เฉพาะที่เปลี่ยน · ทุกช่องเปลี่ยนพร้อมกันในวันที่มีผล</span></div>
            <table class="mv-org-t"><thead><tr><th></th><th>ปัจจุบัน</th><th>ใหม่</th></tr></thead><tbody>
              ${MV_ORG_ROWS.map(([k,l])=>`<tr data-org="${k}"><th>${l}</th><td id="mv_cur_${k}">—</td><td>${k==="job_level"
                ? `<select id="mv_new_job_level" class="form-control"><option value="">—</option>${[...new Set([...masterJobLevels.map(j=>j.name),orgNew.job_level].filter(Boolean))].map(n=>`<option value="${esc(n)}" ${n===orgNew.job_level?"selected":""}>${esc(n)}</option>`).join("")}</select>`
                : comboHTML(`mv_new_${k}`, [], orgNew[k]||"", k==="position"&&can("data.masterdata.write")?"พิมพ์ค้นหา · ไม่มีในลิสต์กดเพิ่มได้":"พิมพ์ค้นหา…")}</td></tr>`).join("")}
            </tbody></table>
            <input type="hidden" id="mv_from" value="${esc(entry?.from_dept||"")}">
          </div>
          <div class="form-group col-span-2"><label class="form-label">เหตุผล / หมายเหตุ</label><textarea id="mv_reason" class="form-control">${esc(entry?.reason||"")}</textarea></div>
          ${can("field.salary.read")?`
          <div class="form-group"><label class="form-label">เงินเดือน/อัตราใหม่ (บาท)</label><input id="mv_sal" type="number" class="form-control" value="${entry?.salary||""}"></div>
          <div class="form-group"><label class="form-label">Cost Center</label><input id="mv_cc" class="form-control" value="${esc(entry?.cost_center||"")}"></div>`:""}
          ${can("data.movement.create")?`
          <div class="form-group col-span-2">
            <label class="form-label">เอกสารแนบ <span style="font-weight:400;color:var(--muted);">(เช่น ใบลาออก หนังสืออนุมัติ — PDF/รูป/Word ไม่เกิน 10 MB)</span></label>
            ${entry?.attachment_path?`<div id="mv_curDoc" style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--blue-light);border-radius:var(--radius-sm);margin-bottom:8px;font-size:12.5px;">
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">📎 ${esc(entry.attachment_name||"เอกสารแนบ")}</span>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window._movDoc('${esc(entry.attachment_path)}')">เปิดดู</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window._movDocRemove()" title="ลบไฟล์แนบออกจากรายการนี้">ลบไฟล์</button>
            </div>`:""}
            <input type="hidden" id="mv_docPath" value="${esc(entry?.attachment_path||"")}">
            <input type="hidden" id="mv_docName" value="${esc(entry?.attachment_name||"")}">
            <input type="file" id="mv_file" class="form-control" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx">
          </div>`:""}
        </div>
      </div>
      <div class="modal-footer">
        ${isEdit&&(entry?.created_by===currentUser?.id||can("data.movement.manage_any"))?`<button class="btn btn-danger" onclick="window._delMov('${entry.id}')">ลบ</button>`:""}
        <button class="btn btn-secondary" onclick="document.getElementById('movModal').remove()">ยกเลิก</button>
        <button class="btn btn-primary" onclick="window._saveMov('${entry?.id||""}')">บันทึก</button>
      </div>
    </div>
  </div>`;

  // ===== หน่วยงานใหม่: Division → Department → Section → Team เลือกแบบไล่ลำดับ (ลิสต์แคบลงตามช่องก่อนหน้า) =====
  // พิมพ์ค่าที่ไม่มีในลิสต์ได้ (allowFree) · ตำแหน่งที่ไม่มี admin กดเพิ่มเข้า master ได้
  const nv = k => document.getElementById(`mv_new_${k}`)?.value?.trim()||"";
  const orgItems = {
    division:  () => toItems(masterDivisions),
    department:() => toItems(masterDepartments.filter(d=>!nv("division")||!d.master_divisions?.name||d.master_divisions.name===nv("division"))),
    section:   () => toItems(masterSections.filter(s=>!nv("department")||!s.master_departments?.name||s.master_departments.name===nv("department"))),
    team:      () => toItems(masterTeams.filter(t=>!nv("section")||!t.master_sections?.name||t.master_sections.name===nv("section"))),
    position:  () => toItems(masterPositions),
  };
  const NEXT = { division:"department", department:"section", section:"team" };
  const paintOrg = () => {
    for(const [k] of MV_ORG_ROWS){
      const tr = document.querySelector(`#mv_orgWrap tr[data-org="${k}"]`); if(!tr) continue;
      const cur = String(orgCur[k]||""), now = k==="job_level" ? (document.getElementById("mv_new_job_level")?.value||"") : nv(k);
      document.getElementById(`mv_cur_${k}`).textContent = cur || "—";
      tr.classList.toggle("chg", MV_ORG_LEVELS.includes(k) ? now !== cur : !!now && now !== cur);
    }
  };
  const bindOrg = k => bindCombo(`mv_new_${k}`, orgItems[k](), () => {
    // เปลี่ยนช่องบน → ลิสต์ช่องล่างแคบลง (ค่าเดิมที่ไม่อยู่ในลิสต์ใหม่จะถูกล้าง)
    let parentCleared = !nv(k);
    for(let c = NEXT[k]; c; c = NEXT[c]){
      const items = orgItems[c](), keep = !parentCleared && items.some(it=>it.value===nv(c));
      parentCleared = !keep;
      setComboItems(`mv_new_${c}`, items, nv(c));
      // ช่องนี้พิมพ์เองได้ (allowFree) ตัวช่องจะคืนข้อความเดิมให้ — ค่าที่ไม่อยู่ใต้ช่องบนใหม่ต้องล้างทั้งค่าและข้อความ
      if(!keep){ const h=document.getElementById(`mv_new_${c}`), t=document.getElementById(`mv_new_${c}_txt`); if(h) h.value=""; if(t) t.value=""; document.getElementById(`mv_new_${c}_cbx`)?.classList.remove("has-val"); }
    }
    paintOrg();
  }, { allowFree:true, ...(k==="position" ? { onCreate: can("data.masterdata.write") ? addMasterPosition : null } : {}) });
  for(const [k] of MV_ORG_ROWS) if(k!=="job_level") bindOrg(k);
  // ลิสต์ช่องล่างคำนวณใหม่ทุกครั้งที่กดช่อง (capture → ทำก่อนตัวค้นหาของช่อง) — เผื่อช่องบนพิมพ์เองไม่ได้เลือกจากลิสต์
  for(const k of ["department","section","team"]) document.getElementById(`mv_new_${k}_cbx`)?.addEventListener("focus", () => setComboItems(`mv_new_${k}`, orgItems[k](), nv(k)), true);
  document.getElementById("mv_new_job_level")?.addEventListener("change", paintOrg);
  // ตั้งค่าหน่วยงานปัจจุบัน/ใหม่ตามพนักงานที่เลือก
  const setOrg = (cur, nw) => {
    orgCur = cur || {};
    for(const [k] of MV_ORG_ROWS){
      if(k==="job_level"){ const s=document.getElementById("mv_new_job_level"); if(s){ if(nw[k]&&![...s.options].some(o=>o.value===nw[k])) s.add(new Option(nw[k],nw[k])); s.value=nw[k]||""; } continue; }
      setComboItems(`mv_new_${k}`, orgItems[k](), "");
      const h=document.getElementById(`mv_new_${k}`), t=document.getElementById(`mv_new_${k}_txt`);
      if(h) h.value = nw[k]||""; if(t) t.value = nw[k]||"";
      document.getElementById(`mv_new_${k}_cbx`)?.classList.toggle("has-val", !!nw[k]);
    }
    document.getElementById("mv_from").value = [orgCur.department, orgCur.position].filter(Boolean).join(" / ");
    paintOrg();
  };
  // แสดงตารางหน่วยงานเฉพาะประเภทที่เกี่ยวกับหน่วยงาน (ลาออก/เลิกจ้าง/เกษียณ/ปรับเงินเดือน ไม่ต้อง)
  const syncType = () => { const t=document.getElementById("mv_type").value; document.getElementById("mv_orgWrap").style.display = MV_ORG_FORM_TYPES.includes(t) ? "" : "none"; };
  document.getElementById("mv_type").addEventListener("change", syncType); syncType();
  setOrg(orgCur, orgNew);

  // ===== ช่องค้นหาพนักงาน (พิมพ์แล้วเลือกจากรายการ) =====
  // เดิมเป็น <select> ยาวหลายร้อยรายการ ซึ่งพิมพ์ค้นหาไม่ได้จริง ต้องไล่คลิกทีละตัว
  (() => {
    const box = document.getElementById("mv_search");
    const sugg = document.getElementById("mv_sugg");
    if(!box || !sugg) return;
    const MAX = 50;               // แสดงมากกว่านี้ก็เลื่อนหาไม่ไหว ให้พิมพ์ให้แคบลงแทน
    let list = [], active = -1;

    const close = () => { sugg.style.display="none"; list=[]; active=-1; };
    const pick = i => {
      const e = list[i]; if(!e) return;
      document.getElementById("mv_code").value = e.code;
      document.getElementById("mv_name").value = e.name;
      const emp = allEmployees.find(x=>x.emp_code===e.code), snap = orgSnapshot(emp) || {};
      setOrg(snap, { ...snap });
      box.value = `${e.code} - ${e.name}`;
      close();
    };
    // ไฮไลต์ตัวอักษรที่ตรงกับที่พิมพ์ ให้เห็นว่าแมตช์ตรงไหน
    const hl = (text, terms) => {
      let out = esc(text);
      for(const t of terms){
        if(!t) continue;
        const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")})`, "ig");
        out = out.replace(re, "<mark>$1</mark>");
      }
      return out;
    };
    let terms = [];
    const paint = () => {
      sugg.innerHTML = list.length ? list.map((e,i)=>`
        <div data-i="${i}" class="emp-row${i===active?" active":""}">
          <div class="emp-line">
            <span class="emp-code">${hl(e.code, terms)}</span>
            <span class="emp-name">${hl(e.name, terms)}</span>
          </div>
          ${e.dept||e.pos?`<div class="emp-meta">${hl([e.dept,e.sec,e.pos].filter(Boolean).join(" · "), terms)}</div>`:""}
        </div>`).join("")
        : `<div class="emp-empty">ไม่พบพนักงานที่ตรงกับ “${esc(box.value.trim())}”</div>`;
      sugg.style.display = "block";
    };
    const search = () => {
      // ทุกคำต้องเจอ (AND) -> พิมพ์ "mining s2" หรือ "สมชาย ผลิต" ก็แคบลงได้
      terms = box.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      list = (terms.length ? empPick.filter(e=>terms.every(t=>e.q.includes(t))) : empPick).slice(0,MAX);
      active = list.length ? 0 : -1;
      paint();
    };

    box.addEventListener("input", search);
    box.addEventListener("focus", search);
    box.addEventListener("keydown", ev => {
      if(ev.key==="ArrowDown"||ev.key==="ArrowUp"){
        if(!list.length) return;
        ev.preventDefault();
        active = (active + (ev.key==="ArrowDown"?1:-1) + list.length) % list.length;
        paint();
        sugg.children[active]?.scrollIntoView({block:"nearest"});
      } else if(ev.key==="Enter"){
        if(active>=0){ ev.preventDefault(); pick(active); }
      } else if(ev.key==="Escape"){ close(); }
    });
    // ใช้ mousedown ไม่ใช่ click — กัน blur ปิดรายการก่อนที่คลิกจะทำงาน
    sugg.addEventListener("mousedown", ev => {
      const el = ev.target.closest("[data-i]"); if(!el) return;
      ev.preventDefault(); pick(Number(el.dataset.i));
    });
    box.addEventListener("blur", () => setTimeout(close, 120));
  })();

  window._saveMov = async (existId) => {
    const g = id => document.getElementById(id)?.value?.trim()||"";
    const name = g("mv_name"); if(!name){ toast("กรุณากรอกชื่อ","error"); return; }
    const type = g("mv_type"), empCode = g("mv_code");
    // หน่วยงานเดิม/ใหม่จากตาราง (เฉพาะประเภทที่เกี่ยวกับหน่วยงาน)
    const entry0 = existId ? allMovements.find(m=>String(m.id)===String(existId)) : null;
    const orgForm = MV_ORG_FORM_TYPES.includes(type);
    const orgFrom = Object.fromEntries(MV_ORG_ROWS.map(([k])=>[k, (document.getElementById(`mv_cur_${k}`)?.textContent||"").replace(/^—$/,"")]));
    const orgTo = Object.fromEntries(MV_ORG_ROWS.map(([k])=>[k, k==="job_level" ? (document.getElementById("mv_new_job_level")?.value||"") : g(`mv_new_${k}`)]));

    // กันบันทึกการพ้นสภาพซ้ำ — คนหนึ่งพ้นสภาพได้ครั้งเดียว
    if(empCode && SEPARATION_TYPES.includes(type)){
      const dup = allMovements.find(m =>
        m.emp_code === empCode && SEPARATION_TYPES.includes(m.type) && String(m.id) !== String(existId));
      if(dup){
        toast(`บันทึกไม่ได้: ${name} มีรายการ${MOV_TH[dup.type]||dup.type}อยู่แล้ว (มีผล ${fmtDate(dup.date)} · บันทึกโดย ${dup.recorded_by||"-"}) — ถ้าต้องแก้ ให้เปิดรายการเดิมแล้วกดแก้ไข`,"error");
        return;
      }
    }

    const data = {
      emp_code: empCode, name, type,
      date: g("mv_date")||null, from_dept: orgForm ? g("mv_from") : (entry0?.from_dept||null),
      // to_dept "แผนก / ตำแหน่ง" ยังเก็บไว้ (รายงาน/ส่งออกเดิมอ่านช่องนี้) · ครบทุกช่องอยู่ใน org_to
      to_dept: orgForm ? combineToDept(orgTo.department, orgTo.position, g("mv_from")) : (entry0?.to_dept||null),
      reason: g("mv_reason"),
      job_level: orgForm && orgTo.job_level && orgTo.job_level !== (orgFrom.job_level||"") ? orgTo.job_level : null,   // ระดับใหม่ — ไม่เปลี่ยน = ว่าง
      ...(orgForm ? { org_to: orgTo } : {}),
      recorded_by: currentUser?.user_metadata?.full_name||currentUser?.email?.split("@")[0]||"",
      created_by: currentUser?.id,
      ...(can("field.salary.read") ? { salary: Number(document.getElementById("mv_sal")?.value)||null, cost_center: g("mv_cc") } : {})
    };

    // อัปโหลดเอกสารแนบ (ถ้าเลือกไฟล์ใหม่) — ทำก่อนบันทึก เพื่อไม่ให้มีรายการที่อ้างไฟล์ที่อัปโหลดไม่สำเร็จ
    if(can("data.movement.create")){
      const fileEl = document.getElementById("mv_file");
      const file = fileEl?.files?.[0];
      if(file){
        if(file.size > 10*1024*1024){ toast("ไฟล์ใหญ่เกิน 10 MB กรุณาย่อขนาดก่อน","error"); return; }
        const safe = file.name.replace(/[^\w.\-]/g,"_");
        const path = `${empCode||"no-code"}/${Date.now()}-${safe}`;
        const { error: upErr } = await supabase.storage.from("movement-docs").upload(path, file);
        if(upErr){ toast("อัปโหลดเอกสารไม่สำเร็จ: "+upErr.message,"error"); return; }
        data.attachment_path = path;
        data.attachment_name = file.name;
      } else {
        data.attachment_path = g("mv_docPath")||null;   // คงไฟล์เดิม หรือ null ถ้ากดลบไฟล์
        data.attachment_name = g("mv_docName")||null;
      }
    }

    // หน่วยงานก่อนย้าย (ครบทุกช่อง) — รายงานย้อนหลังใช้ย้อนว่าก่อนวันที่มีผลอยู่หน่วยงานไหน · เก็บตอนบันทึกครั้งแรกเท่านั้น
    if(!existId && orgForm && empCode) data.org_from = orgFrom;
    // วันที่มีผลยังไม่ถึง → เก็บไว้รอ ไม่แก้ทะเบียน (กด "ปรับทะเบียน" ได้ตั้งแต่วันที่มีผล)
    const defer = orgForm && ORG_MOV_TYPES.includes(type) && !!empCode && !!data.date && data.date > todayLocal();
    if(defer) data.org_to = { ...orgTo, _pending: true };
    const write = d => existId
      ? supabase.from("movements").update({...d, updated_at: new Date().toISOString()}).eq("id", existId)
      : supabase.from("movements").insert(d);
    let { error } = await write(data);
    // ยังไม่ได้รัน sql/schema_movement_org.sql → บันทึกแบบเดิมไปก่อน (รายงานย้อนได้แค่แผนก/ตำแหน่งจาก from_dept)
    if(error && /org_from|org_to/.test(error.message)){ delete data.org_from; delete data.org_to; ({ error } = await write(data)); }
    // ยังไม่ได้รัน sql/schema_movement_joblevel.sql → บันทึกรายการได้ก่อน (ไม่มีคอลัมน์ job_level) แต่ยังอัปเดตระดับพนักงานให้
    if(error && /job_level/.test(error.message)){ const { job_level, ...rest } = data; ({ error } = await write(rest)); if(!error) toast("บันทึกแล้ว — แต่ยังไม่ได้เก็บ Job Level ในรายการนี้ (รัน sql/schema_movement_joblevel.sql)","info"); }
    if(error){ toast("บันทึกไม่สำเร็จ: "+error.message,"error"); return; }
    // ใบลาออกที่แนบมา → ลงรับในทะเบียนสารบรรณ (/docs) อัตโนมัติ (ครั้งเดียวต่อรายการ · user 2026-11-03)
    if(data.type==="Resignation" && data.attachment_path){
      supabase.rpc("dms_from_movement",{ p_path: data.attachment_path }).then(({data:x})=>{ if(x?.doc_no) toast(`ลงรับใบลาออกในสารบรรณแล้ว · ${x.doc_no}`,"info"); });
    }
    if(defer){
      // แก้รายการที่ทะเบียนเปลี่ยนไปก่อนแล้ว → ทะเบียนกลับเป็นหน่วยงานเดิม รอวันที่มีผล
      const e = allEmployees.find(x=>x.emp_code===empCode);
      if(entry0 && !isOrgPending(entry0) && entry0.org_from && e){
        const back = orgRevertFields(e, { ...entry0, org_to: orgTo });
        if(Object.keys(back).length) await supabase.from("employees").update({ ...back, updated_at: new Date().toISOString() }).eq("emp_code", empCode);
      }
    } else if(data.emp_code){
      // อัปเดตข้อมูลพนักงานอัตโนมัติตามประเภท movement
      // ประเภทที่เกี่ยวกับหน่วยงาน: อัปเดตเฉพาะช่องที่เปลี่ยนจากตาราง (เดิมใส่ "แผนก / ตำแหน่ง" ทั้งก้อนลงช่องเดียว)
      const empUpdate = { updated_at: new Date().toISOString(),
        ...(orgForm ? { ...(type==="New Hire" ? empUpdateFromMovement(type, "", data.date, null) : (data.date ? { effective_date: data.date } : {})),
              ...orgEmpFields(orgFrom, orgTo) }
          : empUpdateFromMovement(data.type, data.to_dept, data.date, data.job_level)) };
      if(Object.keys(empUpdate).length>1){
        // เดิมไม่ได้เช็กผล — ปรับทะเบียนไม่ผ่าน (สิทธิ์/ข้อมูล) แล้วเงียบ Movement บันทึกแต่ตำแหน่งในทะเบียนไม่เปลี่ยน (AKR26041350, 2026-11-04)
        const { error: empErr } = await supabase.from("employees").update(empUpdate).eq("emp_code",data.emp_code);
        if(empErr){ toast(`บันทึก Movement แล้ว แต่ปรับทะเบียนพนักงานไม่สำเร็จ: ${empErr.message} — แจ้ง Admin`,"error"); return; }
        const e = allEmployees.find(x=>x.emp_code===data.emp_code); if(e) Object.assign(e, empUpdate);
      }
    }
    document.getElementById("modalPortal").innerHTML="";
    if(defer) toast(`บันทึกแล้ว — ทะเบียนพนักงานยังไม่เปลี่ยน · รอปรับทะเบียนเมื่อถึงวันที่มีผล ${fmtDate(data.date)}`,"success");
    if(existId){ if(!defer) toast("บันทึกสำเร็จ","success"); }
    else notify("เพิ่มรายการเคลื่อนไหว", `${name} · ${data.type||"-"}`, {category:"movement"});
  };
  // เปิดเอกสารแนบ — bucket เป็น private จึงต้องขอ signed URL อายุสั้นทุกครั้ง
  window._movDoc = async (path) => {
    const { data, error } = await supabase.storage.from("movement-docs").createSignedUrl(path, 60);
    if(error||!data?.signedUrl){ toast("เปิดเอกสารไม่ได้: "+(error?.message||"ไม่พบไฟล์"),"error"); return; }
    window.open(data.signedUrl, "_blank");
  };
  // ถอดไฟล์ออกจากรายการ (ไฟล์ยังอยู่ใน storage เผื่อกู้คืน — ไม่ลบทิ้งทันที)
  window._movDocRemove = () => {
    document.getElementById("mv_docPath").value="";
    document.getElementById("mv_docName").value="";
    document.getElementById("mv_curDoc")?.remove();
    toast("ถอดไฟล์แนบออกแล้ว — กดบันทึกเพื่อยืนยัน","info");
  };
  window._delMov = async (id) => {
    if(!confirm("ลบรายการนี้?")) return;
    await supabase.from("movements").delete().eq("id",id);
    document.getElementById("modalPortal").innerHTML="";
    toast("ลบเรียบร้อย","info");
  };
}

function exportMovCSV() {
  const filtered = allMovements.filter(m => {
    if(movFilterType && m.type!==movFilterType) return false;
    if(movFilterMonth && movYM(m)!==movFilterMonth) return false;
    if(movFilter){ const h=[m.emp_code,m.name,m.from_dept,m.to_dept,m.reason].join(" ").toLowerCase(); if(!h.includes(movFilter.toLowerCase())) return false; }
    return true;
  });
  const rows=[["Employee Code","Name","Type","From","To","Date","Reason","Recorded By","Created At"],...filtered.map(m=>[m.emp_code||"",m.name,m.type,m.from_dept||"",m.to_dept||"",m.date||"",m.reason||"",m.recorded_by||"",fmtDate(m.created_at)])];
  const csv=rows.map(r=>r.map(v=>`"${String(v||"").replace(/"/g,'""')}"`).join(",")).join("\n");
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"})); a.download=`movements_${new Date().toISOString().slice(0,10)}.csv`; a.click();
}

// ===== BULK IMPORT (\u0E1B\u0E23\u0E31\u0E1A\u0E15\u0E33\u0E41\u0E2B\u0E19\u0E48\u0E07\u0E2B\u0E25\u0E32\u0E22\u0E04\u0E19) =====
// \u0E2D\u0E48\u0E32\u0E19\u0E04\u0E48\u0E32\u0E08\u0E32\u0E01 row \u0E42\u0E14\u0E22\u0E25\u0E2D\u0E07\u0E2B\u0E25\u0E32\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E04\u0E2D\u0E25\u0E31\u0E21\u0E19\u0E4C (\u0E44\u0E17\u0E22/\u0E2D\u0E31\u0E07\u0E01\u0E24\u0E29)
const movPick = (row, keys) => { for(const k of keys){ if(k in row && String(row[k]).trim()!=="") return String(row[k]).trim(); } return ""; };
// normalize \u0E27\u0E31\u0E19\u0E17\u0E35\u0E48 -> 'YYYY-MM-DD' (\u0E23\u0E31\u0E1A serial \u0E02\u0E2D\u0E07 Excel \u0E17\u0E31\u0E49\u0E07\u0E41\u0E1A\u0E1A number \u0E41\u0E25\u0E30 string, YYYY-MM-DD, DD/MM/YYYY)
function movNormDate(v){
  if(v===""||v==null) return "";
  const s=String(v).trim();
  // serial \u0E02\u0E2D\u0E07 Excel \u2014 \u0E2D\u0E32\u0E08\u0E21\u0E32\u0E40\u0E1B\u0E47\u0E19 number \u0E2B\u0E23\u0E37\u0E2D string \u0E15\u0E31\u0E27\u0E40\u0E25\u0E02\u0E25\u0E49\u0E27\u0E19 (\u0E21\u0E35 . \u0E44\u0E14\u0E49) \u0E40\u0E0A\u0E48\u0E19 "46234" \u0E15\u0E49\u0E2D\u0E07\u0E41\u0E1B\u0E25\u0E07\u0E01\u0E48\u0E2D\u0E19
  if(/^\d+(\.\d+)?$/.test(s) && window.XLSX?.SSF){
    const n=Number(s);
    if(n>=1 && n<600000){ const o=window.XLSX.SSF.parse_date_code(n); if(o&&o.y) return `${o.y}-${String(o.m).padStart(2,"0")}-${String(o.d).padStart(2,"0")}`; }
  }
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if(m) return `${m[1]}-${String(+m[2]).padStart(2,"0")}-${String(+m[3]).padStart(2,"0")}`;
  m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if(m) return `${m[3]}-${String(+m[2]).padStart(2,"0")}-${String(+m[1]).padStart(2,"0")}`;
  return "";
}

function movTemplate(){
  if(!window.XLSX){ toast("\u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E42\u0E2B\u0E25\u0E14 library","error"); return; }
  const h=["\u0E23\u0E2B\u0E31\u0E2A\u0E1E\u0E19\u0E31\u0E01\u0E07\u0E32\u0E19","\u0E0A\u0E37\u0E48\u0E2D-\u0E2A\u0E01\u0E38\u0E25","\u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17","\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E21\u0E35\u0E1C\u0E25","\u0E08\u0E32\u0E01","\u0E40\u0E1B\u0E47\u0E19","\u0E23\u0E30\u0E14\u0E31\u0E1A\u0E43\u0E2B\u0E21\u0E48","\u0E40\u0E2B\u0E15\u0E38\u0E1C\u0E25"];
  const ex1=["AKR001","(\u0E40\u0E27\u0E49\u0E19\u0E27\u0E48\u0E32\u0E07\u0E44\u0E14\u0E49 \u0E23\u0E30\u0E1A\u0E1A\u0E14\u0E36\u0E07\u0E08\u0E32\u0E01\u0E23\u0E30\u0E1A\u0E1A)","Promotion","2026-08-01","Officer","Senior Officer","O1","\u0E40\u0E25\u0E37\u0E48\u0E2D\u0E19\u0E15\u0E33\u0E41\u0E2B\u0E19\u0E48\u0E07\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E1B\u0E35"];
  const ex2=["AKR002","","Transfer","2026-08-01","Mining","Processing","","\u0E22\u0E49\u0E32\u0E22\u0E15\u0E32\u0E21\u0E42\u0E04\u0E23\u0E07\u0E2A\u0E23\u0E49\u0E32\u0E07"];
  const ws=window.XLSX.utils.aoa_to_sheet([h,ex1,ex2]); ws["!cols"]=h.map(()=>({wch:22}));
  const wb=window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb,ws,"Template");
  window.XLSX.writeFile(wb,"movement_import_template.xlsx");
  toast("\u0E14\u0E32\u0E27\u0E19\u0E4C\u0E42\u0E2B\u0E25\u0E14 Template \u0E41\u0E25\u0E49\u0E27 \u00B7 \"\u0E40\u0E1B\u0E47\u0E19\"=\u0E41\u0E1C\u0E19\u0E01/\u0E15\u0E33\u0E41\u0E2B\u0E19\u0E48\u0E07\u0E43\u0E2B\u0E21\u0E48 \u00B7 \"\u0E23\u0E30\u0E14\u0E31\u0E1A\u0E43\u0E2B\u0E21\u0E48\"=job level (\u0E40\u0E27\u0E49\u0E19\u0E27\u0E48\u0E32\u0E07=\u0E44\u0E21\u0E48\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19)","success");
}

async function movImport(inputEl){
  const file = inputEl.files?.[0]; inputEl.value="";
  if(!file) return;
  if(!window.XLSX){ toast("\u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E42\u0E2B\u0E25\u0E14 library","error"); return; }
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const wb = window.XLSX.read(ev.target.result,{type:"binary"});
      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:"",raw:true});
      if(!rows.length){ toast("\u0E44\u0E1F\u0E25\u0E4C\u0E27\u0E48\u0E32\u0E07","error"); return; }
      const empByCode = new Map(allEmployees.map(e=>[String(e.emp_code||"").trim(), e]));
      const batch=[]; let skipped=0; const errors=[];
      rows.forEach((r,i)=>{
        const emp_code = movPick(r,["\u0E23\u0E2B\u0E31\u0E2A\u0E1E\u0E19\u0E31\u0E01\u0E07\u0E32\u0E19","emp_code","Employee_ID","\u0E23\u0E2B\u0E31\u0E2A"]);
        const type = movPick(r,["\u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17","type","Type"]);
        if(!emp_code || !type){ skipped++; return; }
        if(!MOV_TYPES.includes(type)){ errors.push(`\u0E41\u0E16\u0E27 ${i+2}: \u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17 "${type}" \u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07`); skipped++; return; }
        let name = movPick(r,["\u0E0A\u0E37\u0E48\u0E2D-\u0E2A\u0E01\u0E38\u0E25","\u0E0A\u0E37\u0E48\u0E2D","name","Name"]);
        if(!name){ const e=empByCode.get(emp_code); name = e?`${e.firstname_th||""} ${e.lastname_th||""}`.trim():emp_code; }
        batch.push({
          emp_code, name, type,
          date: movNormDate(movPick(r,["\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E21\u0E35\u0E1C\u0E25","date","Date","\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48"]))||null,
          from_dept: movPick(r,["\u0E08\u0E32\u0E01","from","from_dept","\u0E41\u0E1C\u0E19\u0E01\u0E40\u0E14\u0E34\u0E21"]),
          to_dept: movPick(r,["\u0E40\u0E1B\u0E47\u0E19","to","to_dept","\u0E41\u0E1C\u0E19\u0E01\u0E43\u0E2B\u0E21\u0E48","\u0E15\u0E33\u0E41\u0E2B\u0E19\u0E48\u0E07\u0E43\u0E2B\u0E21\u0E48"]),
          job_level: movPick(r,["\u0E23\u0E30\u0E14\u0E31\u0E1A\u0E43\u0E2B\u0E21\u0E48","job_level","Job Level","\u0E23\u0E30\u0E14\u0E31\u0E1A"]).toUpperCase(),
          reason: movPick(r,["\u0E40\u0E2B\u0E15\u0E38\u0E1C\u0E25","reason","Reason","\u0E2B\u0E21\u0E32\u0E22\u0E40\u0E2B\u0E15\u0E38"]) || "\u0E19\u0E33\u0E40\u0E02\u0E49\u0E32\u0E08\u0E32\u0E01 Excel",
          recorded_by: currentUser?.user_metadata?.full_name||currentUser?.email?.split("@")[0]||"Import",
          created_by: currentUser?.id,
        });
      });
      if(!batch.length){ toast("\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07"+(errors.length?": "+errors[0]:""),"error"); return; }
      // เก็บ Job Level ใหม่ไว้ในรายการด้วย — ถ้ายังไม่ได้รัน sql/schema_movement_joblevel.sql (ไม่มีคอลัมน์) ตัดออกแล้วนำเข้าแบบเดิม
      // หน่วยงานก่อนย้าย — ใส่ได้ถูกเฉพาะคนที่มีรายการย้ายรายการเดียวในไฟล์ (หลายรายการ: ย้อนจาก from_dept แทน)
      const nOrg = {}; batch.forEach(m=>{ if(ORG_MOV_TYPES.includes(m.type)) nOrg[m.emp_code]=(nOrg[m.emp_code]||0)+1; });
      batch.forEach(m=>{ const cur = nOrg[m.emp_code]===1 && allEmployees.find(e=>e.emp_code===m.emp_code); if(cur) m.org_from = orgSnapshot(cur); });
      if(batch.some(m=>m.org_from)){ const t = await supabase.from("movements").select("org_from").limit(1); if(t.error) batch.forEach(m=>{ delete m.org_from; }); }
      // วันที่มีผลยังไม่ถึง → รอปรับทะเบียน (เหมือนบันทึกจากฟอร์ม) · ปรับทีหลังจาก to_dept / job_level
      const today = todayLocal();
      batch.forEach(m=>{ if(ORG_MOV_TYPES.includes(m.type) && m.date && m.date > today) m.org_to = { _pending: true }; });
      let { error } = await supabase.from("movements").insert(batch.map(m=>({...m, job_level: m.job_level||null})));
      if(error && /job_level/.test(error.message)) ({ error } = await supabase.from("movements").insert(batch.map(({job_level, ...m})=>m)));
      if(error){ toast("Import \u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08: "+error.message,"error"); return; }
      // \u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15\u0E1E\u0E19\u0E31\u0E01\u0E07\u0E32\u0E19 \u2014 \u0E40\u0E23\u0E35\u0E22\u0E07\u0E15\u0E32\u0E21\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48 (\u0E40\u0E01\u0E48\u0E32->\u0E43\u0E2B\u0E21\u0E48) \u0E43\u0E2B\u0E49\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E25\u0E48\u0E32\u0E2A\u0E38\u0E14\u0E17\u0E31\u0E1A
      let updated=0;
      const ordered=[...batch].sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")));
      for(const m of ordered){
        if(m.org_to?._pending) continue;
        const upd = empUpdateFromMovement(m.type, m.to_dept, m.date, m.job_level);
        if(Object.keys(upd).length){ upd.updated_at=new Date().toISOString(); const {error:ue}=await supabase.from("employees").update(upd).eq("emp_code",m.emp_code); if(!ue) updated++; }
      }
      if(errors.length) console.warn("Movement import errors:", errors);
      const warn=(skipped?` \u00B7 \u0E02\u0E49\u0E32\u0E21 ${skipped}`:"")+(errors.length?` (${errors.length} error \u2014 \u0E14\u0E39 console)`:"");
      notify("\u0E19\u0E33\u0E40\u0E02\u0E49\u0E32\u0E01\u0E32\u0E23\u0E1B\u0E23\u0E31\u0E1A\u0E15\u0E33\u0E41\u0E2B\u0E19\u0E48\u0E07", `${batch.length} \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 \u00B7 \u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15\u0E1E\u0E19\u0E31\u0E01\u0E07\u0E32\u0E19 ${updated}${warn}`, {category:"movement", toastMsg:`Import \u0E40\u0E2A\u0E23\u0E47\u0E08: ${batch.length} \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23${warn}`});
    } catch(err){ toast("\u0E2D\u0E48\u0E32\u0E19\u0E44\u0E1F\u0E25\u0E4C\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49: "+err.message,"error"); }
  };
  reader.readAsBinaryString(file);
}

// ===== ANALYTICS =====
function renderAnalytics() {
  const pg = document.getElementById("pageAnalytics");
  const byType={};
  allMovements.forEach(m=>byType[m.type]=(byType[m.type]||0)+1);
  const maxT=Math.max(...Object.values(byType),1);
  pg.innerHTML=`
  <div class="page-header"><div><div class="page-heading">Analytics</div><div class="page-sub">ข้อมูลเชิงลึก</div></div></div>
  <div class="section mt-4 grid-2 pb-4">
    <div class="card card-body">
      <div class="card-title">สัดส่วนประเภท Movement</div>
      ${Object.entries(byType).sort((a,b)=>b[1]-a[1]).map(([t,n])=>{ const [c]=MOV_COLORS[t]||["#64748B"]; return `<div class="hbar-row"><div class="hbar-label">${esc(t)}</div><div class="hbar-track"><div class="hbar-fill" style="width:${Math.round(n/maxT*100)}%;background:${c};"></div></div><div class="hbar-val">${n}</div></div>`; }).join("")||`<div class="empty-state"><div class="empty-title">ยังไม่มีข้อมูล</div></div>`}
    </div>
    <div class="card card-body">
      <div class="card-title">สรุป</div>
      <div class="stat-row"><span class="stat-label">รายการทั้งหมด</span><span class="stat-val">${allMovements.length}</span></div>
      <div class="stat-row"><span class="stat-label">พนักงาน Active</span><span class="stat-val">${allEmployees.filter(e=>e.status==="Active"||!e.status).length}</span></div>
      <div class="stat-row"><span class="stat-label">พนักงานทั้งหมด</span><span class="stat-val">${allEmployees.length}</span></div>
      <div class="stat-row"><span class="stat-label">ประเภทที่พบมากสุด</span><span class="stat-val">${Object.entries(byType).sort((a,b)=>b[1]-a[1])[0]?.[0]||"-"}</span></div>
    </div>
  </div>`;
}

// ===== PAYROLL =====
function renderPayroll() {
  if(!can("page.payroll")){
    document.getElementById("pagePayroll").innerHTML=`<div class="empty-state" style="padding-top:80px;"><div class="empty-title">ไม่มีสิทธิ์เข้าถึง</div><div class="empty-sub">เฉพาะ HR และ Admin</div></div>`;
    return;
  }
  const months=[...new Set(allMovements.map(m=>movYM(m)))].filter(Boolean).sort().reverse();
  let selMonth=months[0]||"";

  const getRows = m => allMovements.filter(mv => !m||(movYM(mv)===m));

  const pg = document.getElementById("pagePayroll");
  pg.innerHTML=`
  <div class="page-header">
    <div><div class="page-heading">รายงานเงินเดือน</div><div class="page-sub" id="payrollSub"></div></div>
    <div class="header-actions">
      <select class="filter-select" id="payrollMonthSel" onchange="window._payrollMonth(this.value)">
        <option value="">ทุกเดือน</option>
        ${months.map(m=>{const [y,mo]=m.split("-");const l=new Date(Number(y),Number(mo)-1).toLocaleDateString("th-TH",{month:"long",year:"numeric"});return `<option value="${m}" ${m===selMonth?"selected":""}>${l}</option>`;}).join("")}
      </select>
      <button class="btn btn-gold" onclick="window._exportPayroll()">📤 Export Excel</button>
    </div>
  </div>
  <div class="section mt-4 pb-4"><div class="card"><div class="table-wrap">
    <table class="data-table">
      <thead><tr><th>รหัส</th><th>ชื่อ</th><th>ประเภท</th><th>วันที่มีผล</th><th>แผนกเดิม</th><th>แผนกใหม่</th><th>เงินเดือนใหม่</th><th>Cost Center</th><th>บันทึกโดย</th></tr></thead>
      <tbody id="payrollBody"></tbody>
    </table>
  </div></div></div>`;

  const updateTable = m => {
    const rows=getRows(m);
    document.getElementById("payrollSub").textContent=`${rows.length} รายการ · รวม ${rows.reduce((s,r)=>s+(Number(r.salary)||0),0).toLocaleString("th-TH")} บาท`;
    document.getElementById("payrollBody").innerHTML=rows.length===0?`<tr><td colspan="9" class="text-center text-muted" style="padding:32px;">ไม่มีรายการ</td></tr>`:
    rows.map(m=>`<tr><td><b>${esc(m.emp_code||"-")}</b></td><td>${esc(m.name)}</td><td>${movBadge(m.type)}</td><td>${fmtDate(m.date)}</td><td class="text-muted">${esc(m.from_dept||"-")}</td><td class="text-muted">${esc(m.to_dept||"-")}</td><td>${m.salary?Number(m.salary).toLocaleString("th-TH"):"-"}</td><td class="text-muted">${esc(m.cost_center||"-")}</td><td class="text-muted">${esc(m.recorded_by||"-")}</td></tr>`).join("");
  };
  updateTable(selMonth);
  window._payrollMonth = m => { selMonth=m; updateTable(m); };
  window._exportPayroll = () => {
    if(!window.XLSX){ toast("กรุณารอโหลด library","error"); return; }
    const rows=getRows(selMonth);
    const h=["รหัส","ชื่อ","ประเภท","วันที่มีผล","แผนกเดิม","แผนกใหม่","เงินเดือนใหม่","Cost Center","บันทึกโดย"];
    const ws=window.XLSX.utils.aoa_to_sheet([h,...rows.map(m=>[m.emp_code||"",m.name,m.type,m.date||"",m.from_dept||"",m.to_dept||"",m.salary||"",m.cost_center||"",m.recorded_by||""])]);
    ws["!cols"]=h.map(()=>({wch:16}));
    const wb=window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb,ws,"Payroll");
    window.XLSX.writeFile(wb,`payroll_${selMonth||"all"}.xlsx`);
    toast("Export เสร็จสิ้น","success");
  };
}

// ===== Akara Work — กติกาล้วนของหน้า /work (จัดกลุ่มงาน · งานนิ่ง · ป้ายวันที่) · เทส test/work.test.js =====
// ห้าม import js/app.js
export const OPEN = ["todo", "doing", "waiting"];
export const isOpen = t => OPEN.includes(t.status);

export const addDays = (iso, n) => { const t = new Date(Date.parse(iso.slice(0, 10) + "T00:00:00Z") + n * 864e5); return t.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10) + "T00:00:00Z") - Date.parse(a.slice(0, 10) + "T00:00:00Z")) / 864e5);

// กลุ่มของงานในหน้า "งานของฉัน" — ลำดับ = ลำดับที่แสดง
export const BUCKETS = [
  ["overdue", "เลยกำหนด"], ["follow", "ถึงวันตามต่อ"], ["today", "วันนี้"], ["week", "7 วันข้างหน้า"],
  ["later", "ถัดไป"], ["nodate", "ยังไม่กำหนดวันส่ง"], ["waiting", "รอคนอื่น"], ["done", "เสร็จแล้ว"],
];
export function bucket(t, today) {
  if (!isOpen(t)) return "done";
  const due = (t.due || "").slice(0, 10), fu = (t.follow_up || "").slice(0, 10);
  if (t.status === "waiting") {
    if (due && due < today) return "overdue";          // รอคนอื่นแต่เลยวันส่งแล้ว = ยังเป็นงานเลยกำหนดของเรา
    return fu && fu <= today ? "follow" : "waiting";
  }
  if (!due) return "nodate";
  if (due < today) return "overdue";
  if (due === today) return "today";
  return due <= addDays(today, 7) ? "week" : "later";
}

// งานนิ่ง: เปิดอยู่ ไม่ได้รอใคร และไม่มีใครแตะเกิน n วัน (กันงานค้างเงียบ ๆ)
export const STALE_DAYS = 7;
export function staleDays(t, today, n = STALE_DAYS) {
  if (!isOpen(t) || t.status === "waiting" || !t.updated_at) return 0;
  const d = daysBetween(bkk(t.updated_at), today);
  return d > n ? d : 0;
}
// เวลาที่เก็บเป็น UTC → วันที่กรุงเทพ
export const bkk = v => { const d = new Date(v); return isNaN(d) ? String(v || "").slice(0, 10) : new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10); };

const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_D = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
export const dShort = iso => iso ? `${+iso.slice(8, 10)} ${TH_M[+iso.slice(5, 7) - 1]}` : "";
export const dLong = iso => iso ? `${+iso.slice(8, 10)} ${TH_M[+iso.slice(5, 7) - 1]} ${+iso.slice(0, 4) + 543}` : "-";
export const dow = iso => TH_D[new Date(Date.parse(iso.slice(0, 10) + "T00:00:00Z")).getUTCDay()];

// ป้ายวันส่ง: [ข้อความ, โทน] — โทน red/amber/blue/gray
export function dueLabel(t, today) {
  const due = (t.due || "").slice(0, 10);
  if (!due) return ["", "gray"];
  if (!isOpen(t)) return [dShort(due), "gray"];
  const n = daysBetween(today, due);
  if (n < 0) return [`เลย ${-n} วัน`, "red"];
  if (n === 0) return ["วันนี้", "amber"];
  if (n === 1) return ["พรุ่งนี้", "amber"];
  if (n <= 6) return [`${dow(due)} ${dShort(due)}`, "blue"];
  return [dShort(due), "gray"];
}

// เรียงในกลุ่ม: ด่วนก่อน แล้ววันส่ง แล้วชื่อ
export const sortTasks = list => [...list].sort((a, b) =>
  (a.priority || 2) - (b.priority || 2) || String(a.due || "9999").localeCompare(String(b.due || "9999")) || String(a.title).localeCompare(String(b.title), "th"));

// ตารางปฏิทินเดือน (เริ่มวันจันทร์) → 6 แถว × 7 วัน ของ ISO date
export function monthGrid(ym) {
  const first = `${ym}-01`, wd = (new Date(Date.parse(first + "T00:00:00Z")).getUTCDay() + 6) % 7;
  const start = addDays(first, -wd);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

// คำอธิบายรอบของงานประจำ
export function freqText(tp) {
  const D = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
  const day = +tp.day || 0, dd = day ? `วันที่ ${day}` : "วันสุดท้ายของเดือน";
  const s = tp.freq === "weekly" ? `ทุกวัน${D[day] || "ศุกร์"}`
    : tp.freq === "monthly" ? `ทุกเดือน ${dd}`
    : tp.freq === "quarterly" ? `ทุกไตรมาส เดือนที่ ${tp.month || 1} ${dd}`
    : `ทุกปี ${day ? day + " " : "สิ้นเดือน "}${TH_M[(+tp.month || 12) - 1]}`;
  return s + (+tp.lead ? ` · โผล่ก่อน ${tp.lead} วัน` : "");
}

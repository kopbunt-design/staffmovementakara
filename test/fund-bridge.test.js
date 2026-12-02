// เทสการโยงคำขอ PVD เข้าทะเบียน (bridgeData ใน fund/fx.js) — ฉบับล่าสุดต่อเรื่องต่อคน (HR Self-Service ส่งแยกเรื่อง, 2026-12-02)
// รัน:  osascript -l JavaScript test/fund-bridge.test.js
ObjC.import('Foundation');
const read = p => $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null).js;
const ROOT = $.NSFileManager.defaultManager.currentDirectoryPath.js;
const src = read(`${ROOT}/fund/fx.js`);
const fnSrc = src.slice(src.indexOf("function bridgeData()"), src.indexOf("async function boot()"));
const P = new Function(read(`${ROOT}/js/pvd-calc.js`).replace(/^export /gm, "").replace(/^import.*$/gm, "") + "; return { barred };")();
let P_ = 0, F = 0; const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) P_++; else { F++; console.log("FAIL " + m + "\n got=" + JSON.stringify(a) + "\n want=" + JSON.stringify(b)); } };
function run(subs, members, emps = {}) {
  const S = { subs, invites: [], E: new Map(Object.entries(emps)) };
  const mem = c => members[c] || null, today = () => "2026-12-02", DONE = new Set(["accepted", "received", "approved", "sent"]);
  const B = new Function("S", "mem", "today", "DONE", "P", fnSrc + "; return bridgeData();")(S, mem, today, DONE, P);
  return { apply: B.apply.map(a => [a.x.id, a.rate, a.policy]), rate: B.rate.map(a => [a.x.id, a.rate]), policy: B.policy.map(a => [a.x.id, a.policy]), blocked: B.blocked.map(a => a.x.id) };
}
const sub = (id, code, status, payload) => ({ id, form_type: "pvd", emp_code: code, status, payload });
// newest first, like the page's query
let r = run([sub(3, "A", "accepted", { requests: ["beneficiary"], beneficiaries: [] }), sub(2, "A", "accepted", { requests: ["rate"], rate: 8 })], { A: { status: "active", emp_rate: 0.05, policy: "PF1103" } });
eq(r.rate, [[2, 0.08]], "rate request still shows when a later beneficiary request exists (the bug)");
r = run([sub(5, "A", "accepted", { requests: ["rate"], rate: 10 }), sub(4, "A", "approved", { requests: ["rate"], rate: 8 })], { A: { status: "active", emp_rate: 0.05 } });
eq(r.rate, [[5, 0.1]], "newest rate request wins");
r = run([sub(6, "A", "submitted", { requests: ["rate"], rate: 9 }), sub(4, "A", "approved", { requests: ["rate"], rate: 8 })], { A: { status: "active", emp_rate: 0.05 } });
eq(r.rate, [[4, 0.08]], "not-yet-accepted request ignored, accepted one used");
r = run([sub(7, "A", "accepted", { requests: ["rate"], rate: 5 })], { A: { status: "active", emp_rate: 0.05 } });
eq(r.rate, [], "same rate as register → nothing to do");
r = run([sub(8, "B", "accepted", { requests: ["apply"], rate: 6, policy: "PF4103", beneficiaries: [] })], {});
eq(r.apply, [[8, 0.06, "PF4103"]], "new applicant → register from application");
r = run([sub(9, "B", "accepted", { requests: ["apply"], rate: 6, policy: "PF4103" })], { B: { status: "declined" } });
eq(r.apply.length, 1, "declined earlier → can register");
r = run([sub(10, "C", "accepted", { requests: ["apply"], rate: 6, policy: "PF4103" })], { C: { status: "left" } }, { C: { end_date: null } });
eq(r.blocked, [10], "left the fund while employed → blocked");
r = run([sub(12, "D", "accepted", { requests: ["beneficiary"] }), sub(11, "D", "accepted", { requests: ["apply"], rate: 7, policy: "PF6103" })], { D: { status: "active", emp_rate: 0.07, policy: null } });
eq([r.apply, r.rate, r.policy], [[], [], [[11, "PF6103"]]], "member already active: apply's policy fills an empty register policy");
r = run([sub(13, "E", "cancelled", { requests: ["rate"], rate: 9 })], { E: { status: "active", emp_rate: 0.05 } });
eq(r.rate, [], "cancelled ignored");
r = run([sub(14, "F", "accepted", { requests: ["apply", "beneficiary", "rate"], rate: 4, policy: "PF1103" })], { F: { status: "active", emp_rate: 0.03, policy: "PF1103" } });
eq([r.rate, r.policy], [[[14, 0.04]], []], "old combined fund.html form still works");
console.log(F === 0 ? `ผ่านทั้งหมด ${P_} เคส` : `ผ่าน ${P_} · ตก ${F}`); "";

// ============================================================================
// Azure build of js/supabase-config.js — same `supabase` object the pages already use, but every call goes to
// this App Service (/api/*) instead of Supabase. build.sh copies this file over the Supabase one, so no page changes.
//   supabase.from(t)…      → POST /api/rest            (Azure SQL, row security per signed-in user)
//   supabase.rpc(name)     → POST /api/rpc/<name>
//   supabase.auth.*        → Microsoft login (App Service Authentication)
//   supabase.storage.*     → /api/storage/<bucket>/…   (Azure Blob Storage)
//   supabase.functions.*   → POST /api/fn/<name>       (e-mail etc.)
//   supabase.channel()     → light polling instead of realtime
// Returns {data, error, count} exactly like supabase-js, so existing `if (error)` checks keep working.
// ============================================================================

// Email-link pages (approve/sign by token) need no login, so they send no login cookie either — a leftover or
// foreign Microsoft session in the approver's browser must not get the request refused.
const post = async (url, body, anon = false) => {
  let r;
  try {
    r = await fetch(url, { method: "POST", credentials: anon ? "omit" : "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  } catch (e) { return { data: null, error: { message: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่", code: "NETWORK" } }; }
  if (r.status === 401 && !anon) { location.href = "/.auth/login/aad?post_login_redirect_uri=" + encodeURIComponent(location.pathname + location.search + location.hash); return new Promise(() => {}); }
  const t = await r.text();
  try { return JSON.parse(t); } catch {
    // not our app's JSON → refused before reaching it (login layer, proxy, firewall); say who answered so a screenshot is enough
    const by = r.headers.get("server") === "gunicorn" ? "app" : (r.headers.get("server") || "ไม่ใช่เซิร์ฟเวอร์ระบบ");
    const id = r.headers.get("x-ms-middleware-request-id") || r.headers.get("x-ms-request-id") || "";
    return { data: null, error: { message: `${r.status} ${t.slice(0, 300)} [${by}${id ? " · " + id : ""} · ${new Date().toISOString()}]`, code: String(r.status) } };
  }
};
const LINK_RPC = /_link_(get|decide)$|^tax_my_certs$|^af_my_|^ec_emp_(open|sign|download|setpin)$|^ec_kd_/;   // หน้าที่ไม่ต้อง login (ลิงก์อีเมล · หน้าพนักงานโหลด 50 ทวิ)
const isLinkCall = b => Object.keys(b || {}).some(k => /_token$/.test(k) && b[k]);

// ---------------------------------------------------------------- tables
class Query {
  constructor(table) { this.q = { table, method: "GET", select: "*", filters: [], or: [], order: [] }; }
  select(cols = "*", opts = {}) {
    if (this.q.method === "GET") { this.q.select = cols; if (opts.count) this.q.count = opts.count; if (opts.head) this.q.head = true; }
    else this.q.returning = true;          // .insert(...).select() → give the rows back
    return this;
  }
  insert(values, opts = {}) { Object.assign(this.q, { method: "POST", values }); if (opts.count) this.q.count = opts.count; return this; }
  upsert(values, opts = {}) {
    Object.assign(this.q, { method: "POST", values, upsert: { onConflict: opts.onConflict || null, ignoreDuplicates: !!opts.ignoreDuplicates } });
    return this;
  }
  update(values, opts = {}) { Object.assign(this.q, { method: "PATCH", values }); if (opts.count) this.q.count = opts.count; return this; }
  delete(opts = {}) { this.q.method = "DELETE"; if (opts.count) this.q.count = opts.count; return this; }
  _f(col, op, val) { this.q.filters.push([col, op, val === undefined ? null : val]); return this; }
  eq(c, v) { return this._f(c, "eq", v); }
  neq(c, v) { return this._f(c, "neq", v); }
  gt(c, v) { return this._f(c, "gt", v); }
  gte(c, v) { return this._f(c, "gte", v); }
  lt(c, v) { return this._f(c, "lt", v); }
  lte(c, v) { return this._f(c, "lte", v); }
  like(c, v) { return this._f(c, "like", v); }
  ilike(c, v) { return this._f(c, "ilike", v); }
  is(c, v) { return this._f(c, "is", v); }
  in(c, v) { return this._f(c, "in", v); }
  contains(c, v) { return this._f(c, "cs", v); }
  not(c, op, v) { return this._f(c, "not." + op, v); }
  filter(c, op, v) { return this._f(c, op, v); }
  match(obj) { for (const [k, v] of Object.entries(obj)) this.eq(k, v); return this; }
  or(s) { this.q.or.push(s); return this; }
  order(c, opts = {}) { this.q.order.push([c, opts.ascending !== false, opts.nullsFirst ?? null]); return this; }
  limit(n) { this.q.limit = n; return this; }
  range(a, b) { this.q.offset = a; this.q.limit = b - a + 1; return this; }
  single() { this.q.single = "one"; return this; }
  maybeSingle() { this.q.single = "maybe"; return this; }
  abortSignal() { return this; }
  throwOnError() { this.q.throw = true; return this; }
  then(ok, bad) {
    return post("/api/rest", this.q).then(r => {
      if (this.q.throw && r.error) throw Object.assign(new Error(r.error.message), r.error);
      return r;
    }).then(ok, bad);
  }
}

// ---------------------------------------------------------------- auth (Microsoft login)
const msLogin = () => { location.href = "/.auth/login/aad?post_login_redirect_uri=" + encodeURIComponent(location.pathname + location.search + location.hash); return new Promise(() => {}); };
// Server restarting (e.g. right after a deploy) answers 502/503 for a minute — wait and retry instead of showing
// the old e-mail/password form; not signed in (401) → straight to the Microsoft login.
async function fetchSession() {
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch("/api/auth/session", { credentials: "same-origin" });
      if (r.status === 401) return msLogin();
      if (r.status === 403) { const j = await r.json().catch(() => ({})); if (j?.detail?.code === "not_registered") return notRegistered(j.detail.email); }
      if (r.ok) { const j = await r.json(); return j?.user ? { user: j.user, access_token: "azure" } : null; }
    } catch (_) { /* network blip — retry */ }
    await new Promise(res => setTimeout(res, 3000));
  }
  return null;
}
// Signed in to Microsoft but not added on User Management (only HR use the system — user 2026-11-03)
function notRegistered(email) {
  const esc = t => String(t || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  document.title = "ไม่มีสิทธิ์ใช้งาน · Akara HR";
  document.body.innerHTML = `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F7F8FA;font-family:'IBM Plex Sans Thai','Sarabun',system-ui,sans-serif;padding:16px">
    <div style="max-width:440px;width:100%;background:#fff;border:1px solid #E4E8EE;border-radius:16px;padding:32px;text-align:center;box-shadow:0 2px 8px -2px rgba(18,25,38,.08)">
      <img src="/assets/logo.png" alt="Akara Resources" style="height:44px;margin-bottom:18px">
      <h1 style="font-size:20px;margin:0 0 8px;color:#121926">บัญชีนี้ยังไม่มีสิทธิ์ใช้ระบบ HR</h1>
      <p style="color:#4B5565;font-size:14px;line-height:1.7;margin:0 0 6px">${esc(email)}</p>
      <p style="color:#6B7585;font-size:13.5px;line-height:1.7;margin:0 0 22px">ระบบนี้ใช้ได้เฉพาะฝ่ายบุคคล · ถ้าต้องใช้งาน ติดต่อผู้ดูแลระบบ HR ให้เพิ่มบัญชีที่หน้า User Management</p>
      <a href="/.auth/logout?post_logout_redirect_uri=/" style="display:inline-block;background:#2B5DA8;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-size:14px">ออกจากระบบ / ใช้บัญชีอื่น</a>
    </div></div>`;
  return new Promise(() => {});
}
let sessionP = null;
const loadSession = () => sessionP ||= fetchSession();

const auth = {
  async getSession() { return { data: { session: await loadSession() }, error: null }; },
  async getUser() { const s = await loadSession(); return { data: { user: s?.user || null }, error: null }; },
  onAuthStateChange(cb) {
    loadSession().then(s => cb(s ? "SIGNED_IN" : "SIGNED_OUT", s));
    return { data: { subscription: { unsubscribe() {} } } };
  },
  async signOut() { location.href = "/.auth/logout?post_logout_redirect_uri=/"; return { error: null }; },
  async signInWithOAuth() { return msLogin(); },
  async signInWithPassword() { return msLogin(); },   // the old form's button now goes to the Microsoft login
  async signUp() { return { data: null, error: { message: "ระบบนี้เข้าด้วยบัญชี Microsoft ของบริษัท — ไม่ต้องสมัคร" } }; },
  async updateUser() { return { data: null, error: { message: "รหัสผ่านจัดการที่บัญชี Microsoft ของบริษัท" } }; },
};

// ---------------------------------------------------------------- storage (Azure Blob through the app)
const enc = p => p.split("/").map(encodeURIComponent).join("/");
const storage = {
  from(bucket) {
    return {
      async upload(path, file, opts = {}) {
        const r = await fetch(`/api/storage/${bucket}/${enc(path)}${opts.upsert ? "?upsert=1" : ""}`, {
          method: "PUT", credentials: "same-origin", body: file,
          headers: { "Content-Type": opts.contentType || file?.type || "application/octet-stream" } });
        const j = await r.json().catch(() => ({}));
        return r.ok ? { data: { path }, error: null } : { data: null, error: { message: j.detail || `อัปโหลดไม่สำเร็จ (${r.status})` } };
      },
      async download(path) {
        const r = await fetch(`/api/storage/${bucket}/${enc(path)}`, { credentials: "same-origin" });
        return r.ok ? { data: await r.blob(), error: null } : { data: null, error: { message: `เปิดไฟล์ไม่ได้ (${r.status})` } };
      },
      async createSignedUrl(path, _secs, opts = {}) {
        const j = await post(`/api/storage-sign/${bucket}`, { path, download: opts.download || null });
        return j.error ? { data: null, error: j.error } : { data: { signedUrl: j.data.url }, error: null };
      },
      async remove(paths) {
        const j = await post(`/api/storage-remove/${bucket}`, { paths });
        return j.error ? { data: null, error: j.error } : { data: j.data, error: null };
      },
    };
  },
};

// ---------------------------------------------------------------- realtime → polling
// The pages subscribe to employees/movements/notifications changes; poll a cheap "what changed" endpoint instead.
const channels = [];
let pollT = null, since = null, sigs = null;
async function poll() {
  const tables = [...new Set(channels.flatMap(c => c.subs.map(s => s.table)))];
  if (!tables.length) return;
  const r = await post("/api/changes", { tables, since });
  if (r.error || !r.data) return;
  if (sigs) for (const t of tables) {
    const changed = r.data.sigs[t] !== sigs[t], ins = r.data.inserted?.[t] || [];
    for (const c of channels) for (const s of c.subs) {
      if (s.table !== t) continue;
      if (s.event === "INSERT") ins.forEach(row => s.cb({ eventType: "INSERT", new: row }));
      else if (changed) s.cb({ eventType: "*" });
    }
  }
  sigs = r.data.sigs; since = r.data.now;
}
function channel(name) {
  const c = {
    name, subs: [],
    on(_type, f, cb) { this.subs.push({ table: f.table, event: f.event || "*", cb }); return this; },
    subscribe() { channels.push(this); if (!pollT) { poll(); pollT = setInterval(() => document.hidden || poll(), 20000); } return this; },
    unsubscribe() { channels.splice(channels.indexOf(this), 1); return Promise.resolve("ok"); },
  };
  return c;
}

export const supabase = {
  from: t => new Query(t),
  rpc: (name, args = {}) => ({ then: (ok, bad) => post(`/api/rpc/${name}`, args, LINK_RPC.test(name)).then(ok, bad) }),
  auth,
  storage,
  functions: { invoke: (name, opts = {}) => post(`/api/fn/${name}`, opts.body || {}, isLinkCall(opts.body)) },
  channel,
  removeChannel: c => c?.unsubscribe?.(),
};

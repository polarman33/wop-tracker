// A stand-in for Supabase, for trying the app on this PC without a real database.
//   node tests/fake_supabase.js [port]
// It runs the REAL supabase/*.sql on PGlite (Postgres in WebAssembly), so every rule, total and lock behaves exactly
// as it will on Supabase. It answers the small part of Supabase's API the app uses (sign-in, tables, views, functions),
// builds a test copy of the website into .tmp/web-test pointed at itself, and serves it at http://127.0.0.1:<port>/
// Test logins: james / omar / akbar, password "test1234". "stranger" / "test1234" is a login that isn't a member.
// Nothing is saved: closing it forgets everything.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, ".."), PORT = +(process.argv[2] || 5610), WEB = path.join(ROOT, ".tmp", "web-test");
const built = spawnSync(process.execPath, [path.join(ROOT, "tools", "build_web.js"), "--out", WEB, "--url", "http://127.0.0.1:" + PORT, "--key", "sb_publishable_localtest"], { stdio: "inherit" });
if (built.status !== 0) process.exit(1);

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const TABLES = new Set(["members", "customers", "sales", "sale_items", "payments", "products", "sale_summary", "customer_summary", "product_summary", "item_sales"]);
const FUNCS = new Set(["save_sale", "import_products"]);
const ID = /^[a-z_][a-z0-9_]*$/;
const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };

(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  // answer like Supabase does: numbers as numbers, dates as "YYYY-MM-DD" text
  const db = new PGlite({ parsers: { 1700: (v) => Number(v), 20: (v) => Number(v), 1082: (v) => v, 1114: (v) => v, 1184: (v) => v } });
  await db.exec(fs.readFileSync(path.join(__dirname, "supabase_stubs.sql"), "utf8"));
  const users = ["james", "omar", "akbar", "stranger"].map((n) => ({ id: crypto.randomUUID(), email: n + "@cgbudgeting.app", password: "test1234" }));
  for (const u of users) await db.query("insert into auth.users (id, email) values ($1, $2)", [u.id, u.email]);
  await db.exec(fs.readFileSync(path.join(ROOT, "supabase", "01_setup.sql"), "utf8"));
  await db.exec(fs.readFileSync(path.join(ROOT, "supabase", "02_add_members.sql"), "utf8"));
  await db.query("delete from public.members where name = 'Stranger'");
  const tokens = new Map();

  // run one request's SQL as that person (role "authenticated" + their id), like PostgREST
  let queue = Promise.resolve();
  const asUser = (uid, q, params) => {
    const run = () => db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || ""]);
      await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
      return tx.query(q, params);
    });
    const p = queue.then(run, run); queue = p.catch(() => {}); return p;
  };

  function send(res, code, body, type = "application/json") {
    res.writeHead(code, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "Cache-Control": "no-store" });
    res.end(body === undefined ? "" : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  // PostgREST-style filters: col=eq.x, gte, lt, ..., is.null; order=a.desc,b.asc; limit=n
  function where(params, args) {
    const parts = [];
    for (const [k, v] of params) {
      if (["select", "order", "limit", "offset"].includes(k)) continue;
      if (!ID.test(k)) throw new Error("bad column " + k);
      const dot = v.indexOf("."), op = v.slice(0, dot), val = v.slice(dot + 1);
      if (op === "is") { parts.push(`${k} is ${val === "null" ? "null" : val === "true" ? "true" : "false"}`); continue; }
      if (!OPS[op]) throw new Error("bad operator " + op);
      args.push(val); parts.push(`${k} ${OPS[op]} $${args.length}`);
    }
    return parts.length ? " where " + parts.join(" and ") : "";
  }
  const pgError = (res, e) => {
    const code = e.code || "";
    const status = code === "23505" || code === "23503" ? 409 : code === "42501" ? 403 : 400;
    send(res, status, { code, message: e.message, details: null, hint: null });
  };

  http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      if (req.method === "OPTIONS") return send(res, 204);
      const json = () => { try { return JSON.parse(body || "{}"); } catch (_) { return {}; } };
      // ---------------- auth
      if (u.pathname === "/auth/v1/token") {
        const b = json();
        let user;
        if (u.searchParams.get("grant_type") === "password") user = users.find((x) => x.email === b.email && x.password === b.password);
        else { const t = tokens.get("r:" + b.refresh_token); user = t && users.find((x) => x.id === t); }
        if (!user) return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
        const at = crypto.randomUUID(), rt = crypto.randomUUID(); tokens.set(at, user.id); tokens.set("r:" + rt, user.id);
        return send(res, 200, { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: user.id, email: user.email } });
      }
      const uid = tokens.get(String(req.headers.authorization || "").replace(/^Bearer /, "")) || null;
      if (u.pathname === "/auth/v1/logout") return send(res, 204);
      if (u.pathname === "/auth/v1/user") {
        if (!uid) return send(res, 401, { msg: "JWT expired" });
        users.find((x) => x.id === uid).password = json().password; return send(res, 200, { id: uid });
      }
      // ---------------- database
      const fn = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname);
      const m = /^\/rest\/v1\/(\w+)$/.exec(u.pathname);
      if (fn || m) {
        if (String(req.headers.authorization || "").startsWith("Bearer ") && !uid) return send(res, 401, { message: "JWT expired" });
        try {
          if (fn) {
            if (!FUNCS.has(fn[1])) return send(res, 404, { message: "function not found" });
            const r = await asUser(uid, `select public.${fn[1]}($1::jsonb) as r`, [JSON.stringify(json().p || {})]);
            return send(res, 200, JSON.stringify(r.rows[0].r));
          }
          const t = m[1];
          if (!TABLES.has(t)) return send(res, 404, { code: "42P01", message: `relation "public.${t}" does not exist` });
          const args = [];
          if (req.method === "GET") {
            const sel = u.searchParams.get("select") || "*";
            if (sel !== "*" && !sel.split(",").every((c) => ID.test(c))) throw new Error("bad select");
            let q = `select ${sel} from public.${t}` + where(u.searchParams, args);
            const order = u.searchParams.get("order");
            if (order) q += " order by " + order.split(",").map((o) => { const [c, d] = o.split("."); if (!ID.test(c)) throw new Error("bad order"); return c + (d === "desc" ? " desc" : " asc"); }).join(", ");
            const limit = u.searchParams.get("limit");
            if (limit) q += " limit " + Math.max(0, parseInt(limit, 10) || 0);
            const offset = u.searchParams.get("offset");
            if (offset) q += " offset " + Math.max(0, parseInt(offset, 10) || 0);
            return send(res, 200, (await asUser(uid, q, args)).rows);
          }
          if (req.method === "POST") {
            const b = json(), cols = Object.keys(b).filter((c) => ID.test(c));
            const q = `insert into public.${t} (${cols.join(", ")}) values (${cols.map((c, i) => "$" + (i + 1)).join(", ")}) returning *`;
            return send(res, 201, (await asUser(uid, q, cols.map((c) => b[c]))).rows);
          }
          if (req.method === "PATCH") {
            const b = json(), cols = Object.keys(b).filter((c) => ID.test(c));
            cols.forEach((c) => args.push(b[c]));
            const q = `update public.${t} set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")}` + where(u.searchParams, args) + " returning *";
            return send(res, 200, (await asUser(uid, q, args)).rows);
          }
          if (req.method === "DELETE") { await asUser(uid, `delete from public.${t}` + where(u.searchParams, args), args); return send(res, 204); }
        } catch (e) { return pgError(res, e); }
      }
      // ---------------- the website files
      const f = path.join(WEB, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname));
      if (!f.startsWith(WEB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, "not found", "text/plain");
      send(res, 200, fs.readFileSync(f), TYPES[path.extname(f)] || "application/octet-stream");
    });
  }).listen(PORT, "127.0.0.1", () => console.log(`Wop Tracker test server (real SQL on PGlite) on http://127.0.0.1:${PORT}/  (logins: james / omar / akbar, password test1234)`));
})();

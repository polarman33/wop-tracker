/* WOP TRACKER data layer: talks straight to Supabase (sign-in + the REST API), the same way Leafline's web engine does.
   Only the PUBLISHABLE key is ever here (public by design; row level security protects the data). */
"use strict";
(function () {
  const C = window.CG_CONFIG || {};
  const SB = String(C.url || "").replace(/\/+$/, ""), KEY = String(C.key || "");
  const DOMAIN = String(C.loginDomain || "cgbudgeting.app");
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } },
  };

  class DbError extends Error { constructor(msg, kind) { super(msg); this.kind = kind || "error"; } }
  const offline = () => new DbError("You're offline. Check your internet connection and try again.", "offline");
  const signedOut = () => new DbError("You were signed out. Please sign in again.", "auth");

  let session = LS.get("cg_session", null);

  // ------------------------------------------------------------------ sign-in
  async function authPost(grant, body) {
    try { return await fetch(`${SB}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
    catch (e) { throw offline(); }
  }
  function takeSession(j) {
    session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
      uid: (j.user && j.user.id) || (session && session.uid) || "", email: (j.user && j.user.email) || (session && session.email) || "" };
    LS.set("cg_session", session);
  }
  function dropSession() { session = null; LS.del("cg_session"); }

  let refreshing = null;
  function refresh() {
    if (!session) return Promise.reject(signedOut());
    if (!refreshing) refreshing = (async () => {
      try {
        const r = await authPost("refresh_token", { refresh_token: session.refresh_token });
        if ([400, 401, 403].includes(r.status)) { dropSession(); throw signedOut(); }
        if (!r.ok) throw new DbError("Couldn't reach the database (" + r.status + ").");
        takeSession(await r.json());
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  async function token() {
    if (!session) throw signedOut();
    if (session.expires_at - 60 < Date.now() / 1000) await refresh();
    return session.access_token;
  }

  // a plain username becomes username@loginDomain; a full email is used as typed
  const toEmail = (u) => { u = String(u || "").trim().toLowerCase(); return u.includes("@") ? u : u + "@" + DOMAIN; };

  async function signIn(user, password) {
    if (!configured()) throw new DbError("This copy of the app isn't connected to a database yet (config.json is empty).");
    const r = await authPost("password", { email: toEmail(user), password: String(password || "") });
    if (r.status === 400 || r.status === 401) throw new DbError("Wrong username or password.", "auth");
    if (r.status === 429) throw new DbError("Too many tries. Wait a minute and try again.");
    if (!r.ok) throw new DbError("Couldn't sign in (" + r.status + ").");
    takeSession(await r.json());
    return session.uid;
  }
  async function signOut() {
    const t = session && session.access_token;
    dropSession();
    if (t) { try { await fetch(SB + "/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + t } }); } catch (e) { } }
  }
  async function changePassword(pw) {
    if (String(pw || "").length < 8) throw new DbError("Use at least 8 characters.");
    await call("PUT", "/auth/v1/user", { body: { password: String(pw) } });
  }

  // ------------------------------------------------------------------ REST
  async function call(method, path, { params, body, prefer, retry = true } = {}) {
    const h = { apikey: KEY, Authorization: "Bearer " + (await token()), "Content-Type": "application/json" };
    if (prefer) h.Prefer = prefer;
    const q = params ? "?" + new URLSearchParams(params).toString() : "";
    let r;
    try { r = await fetch(SB + path + q, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch (e) { throw offline(); }
    if (r.status === 401 && retry) { await refresh(); return call(method, path, { params, body, prefer, retry: false }); }
    const txt = await r.text();
    let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
    if (r.status >= 400) {
      const m = (j && (j.message || j.msg || j.error_description)) || ("HTTP " + r.status);
      const code = j && j.code;
      if (code === "P0001") throw new DbError(m);                                   // the database's own plain-English messages
      if (code === "42P01" || code === "PGRST205" || /relation .* does not exist|Could not find the (table|function)/i.test(m))
        throw new DbError("The database isn't set up yet. Run supabase/01_setup.sql in Supabase (see SETUP.md).");
      if (code === "23505") throw new DbError(/products_name_key/.test(m) ? "That product (same name and type) is already in Stock." : "That name is already used by someone else.");
      if (code === "23503") throw new DbError("That can't be removed while other records still use it.");
      if (code === "23514") throw new DbError("Something in that isn't allowed (check the amounts and dates).");
      if (r.status === 403 || code === "42501" || /row-level security/i.test(m)) throw new DbError("Your login isn't allowed to change this. Ask an admin to add you as a member.", "forbidden");
      throw new DbError("The database said: " + m);
    }
    return j;
  }
  const one = (rows) => (Array.isArray(rows) ? rows[0] : rows);
  const rep = "return=representation";
  const SALE_COLS = "id,customer_id,customer_name,sold_on,due_on,note,sold_by,created_at,total,paid,owed,items_text,item_count,last_paid_on";
  const CUSTOMER_COLS = "id,name,phone,notes,created_at,sales_count,total,paid,owed,last_sale";

  // ------------------------------------------------------------------ the data the app uses
  const members = () => call("GET", "/rest/v1/members", { params: { select: "user_id,name", order: "name.asc" } });
  const customers = () => call("GET", "/rest/v1/customer_summary", { params: { select: CUSTOMER_COLS, order: "name.asc" } });

  // sales with sold_on in [from, to)  (dates as YYYY-MM-DD)
  const salesBetween = (from, to) => call("GET", "/rest/v1/sale_summary", {
    params: [["select", SALE_COLS], ["sold_on", "gte." + from], ["sold_on", "lt." + to], ["order", "sold_on.desc,created_at.desc"]],
  });
  const owingSales = () => call("GET", "/rest/v1/sale_summary", { params: { select: SALE_COLS, owed: "gt.0", order: "sold_on.asc,created_at.asc" } });
  const latestSales = (n) => call("GET", "/rest/v1/sale_summary", { params: { select: SALE_COLS, order: "sold_on.desc,created_at.desc", limit: String(n) } });
  const customerSales = (customerId) => call("GET", "/rest/v1/sale_summary", { params: { select: SALE_COLS, customer_id: "eq." + customerId, order: "sold_on.desc,created_at.desc" } });
  const sale = async (id) => one(await call("GET", "/rest/v1/sale_summary", { params: { select: SALE_COLS, id: "eq." + id } })) || null;
  const saleItems = (saleId) => call("GET", "/rest/v1/sale_items", { params: { select: "id,name,qty,unit_price,position,product_id", sale_id: "eq." + saleId, order: "position.asc" } });
  const salePayments = (saleId) => call("GET", "/rest/v1/payments", { params: { select: "id,amount,paid_on,method,received_by,note,created_at", sale_id: "eq." + saleId, order: "paid_on.asc,created_at.asc" } });
  // money received in [from, to): for "collected this month"
  const paymentsBetween = (from, to) => call("GET", "/rest/v1/payments", { params: [["select", "id,amount,paid_on"], ["paid_on", "gte." + from], ["paid_on", "lt." + to]] });
  // names and prices sold before, newest first: suggestions when typing an item
  const pastItems = () => call("GET", "/rest/v1/sale_items", { params: { select: "name,unit_price,created_at", order: "created_at.desc", limit: "400" } });

  // a whole sale (customer, items, and what they paid right away) is saved in one go by the database
  const saveSale = (p) => call("POST", "/rest/v1/rpc/save_sale", { body: { p } });
  const deleteSale = (id) => call("DELETE", "/rest/v1/sales", { params: { id: "eq." + id } });
  const addPayment = async (p) => one(await call("POST", "/rest/v1/payments", {
    body: { sale_id: p.sale_id, amount: p.amount, paid_on: p.paid_on, method: p.method, note: p.note || "" }, prefer: rep }));
  const deletePayment = (id) => call("DELETE", "/rest/v1/payments", { params: { id: "eq." + id } });
  async function saveCustomer(c) {
    const body = { name: c.name, phone: c.phone || "", notes: c.notes || "" };
    if (c.id) return one(await call("PATCH", "/rest/v1/customers", { params: { id: "eq." + c.id }, body, prefer: rep }));
    return one(await call("POST", "/rest/v1/customers", { body, prefer: rep }));
  }
  const deleteCustomer = (id) => call("DELETE", "/rest/v1/customers", { params: { id: "eq." + id } });

  // stock
  const PRODUCT_COLS = "id,name,kind,price,in_stock,notes,created_at,sold,cost";
  const products = () => call("GET", "/rest/v1/product_summary", { params: { select: PRODUCT_COLS, order: "kind.asc,name.asc" } });
  async function saveProduct(x) {
    const body = { name: x.name, kind: x.kind || "", price: x.price, cost: x.cost == null ? null : x.cost, in_stock: x.in_stock, notes: x.notes || "" };
    if (x.id) return one(await call("PATCH", "/rest/v1/products", { params: { id: "eq." + x.id }, body, prefer: rep }));
    return one(await call("POST", "/rest/v1/products", { body, prefer: rep }));
  }
  // one price (and/or cost) for every product of a type: { price?, cost? }
  const setTypePrice = (kind, body) => call("PATCH", "/rest/v1/products", { params: { kind: "eq." + kind }, body });
  const deleteProduct = (id) => call("DELETE", "/rest/v1/products", { params: { id: "eq." + id } });
  // a whole list at once: { mode: "add" | "set", products: [{ name, kind, price, in_stock, cost }] } -> { added, updated }
  const importProducts = (p) => call("POST", "/rest/v1/rpc/import_products", { body: { p } });

  // every item sold with sold_on in [from, to) (or ever, with no dates), with what it cost: for the Profits page
  // (read 1000 at a time: Supabase hands out at most 1000 rows per request)
  async function itemsSold(from, to) {
    const all = [];
    for (let off = 0; off < 200000; off += 1000) {
      const rows = await call("GET", "/rest/v1/item_sales", {
        params: [["select", "id,sale_id,sold_on,name,qty,unit_price,unit_cost,product_id,total,cost_total"], ["order", "id.asc"], ["limit", "1000"], ["offset", String(off)]]
          .concat(from ? [["sold_on", "gte." + from], ["sold_on", "lt." + to]] : []),
      });
      all.push(...(rows || []));
      if (!rows || rows.length < 1000) break;
    }
    return all;
  }

  function configured() { return /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SB) && KEY.length > 10; }

  window.CG_DB = {
    configured, signIn, signOut, changePassword,
    signedIn: () => !!session, uid: () => (session && session.uid) || "", email: () => (session && session.email) || "",
    members, customers, salesBetween, owingSales, latestSales, customerSales, sale, saleItems, salePayments, paymentsBetween, pastItems,
    saveSale, deleteSale, addPayment, deletePayment, saveCustomer, deleteCustomer,
    products, saveProduct, setTypePrice, deleteProduct, importProducts, itemsSold,
  };
})();

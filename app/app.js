/* WOP TRACKER app logic: who bought what from you, what they paid, and what they still owe.
   The database (supabase/01_setup.sql) does the money maths and the rules; this file shows it and sends changes.
   The look lives in style.css + index.html; this file only uses element ids, classes it adds itself, and data-* attributes.
   Motion follows Leafline's motion system. */
"use strict";
(function () {
  const C = window.CG_CONFIG || {};
  const DB = window.CG_DB;
  const UPD = window.cgDesktop || window.cgWeb;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let fmt;
  try { fmt = new Intl.NumberFormat("en-CA", { style: "currency", currency: C.currency || "CAD" }); } catch (e) { fmt = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }); }
  const num = (v) => Number(v || 0);
  const money = (n) => fmt.format(Math.round(num(n) * 100) / 100);
  const qtyText = (q) => { const n = num(q); return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100); };
  const METHODS = { cash: "Cash", etransfer: "E-transfer", card: "Card", other: "Other" };

  // ------------------------------------------------------------------ money maths in cents (matches the database exactly)
  // "12", "12.5", "$1,200.00" -> cents; null if it isn't a plain amount with at most 2 decimals
  function toCents(v, { allowZero = false, max = 1e10 } = {}) {
    const s = String(v == null ? "" : v).replace(/[\s$,]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    const [w, f = ""] = s.split(".");
    const c = Number(w) * 100 + Number((f + "00").slice(0, 2));
    if (!Number.isSafeInteger(c) || c >= max || (!allowZero && c === 0)) return null;
    return c;
  }
  // a line's total: round(qty x price, 2), the same as the database's round() for positive numbers
  const lineCents = (qtyC, priceC) => Math.round((qtyC * priceC) / 100);
  const centsToNum = (c) => c / 100;

  // ------------------------------------------------------------------ motion (same curves and timings as Leafline)
  const REDUCE = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
  // items slide up one after another (only the ones on screen; at most 14)
  function stagger(els, o = {}) {
    if (REDUCE) return;
    let i = 0; const H = innerHeight + 40;
    for (const e of els) {
      if (i >= (o.max || 14)) break;
      const r = e.getBoundingClientRect();
      if (!r.height || r.top > H) continue;
      e.animate([{ opacity: 0, transform: `translateY(${o.y || 12}px) scale(.985)` }, { opacity: 1, transform: "none" }],
        { duration: o.d || 380, delay: (o.base || 30) + i * (o.step || 34), easing: EASE_OUT, fill: "backwards" });
      i++;
    }
  }
  // money amounts count up to their value (from 0 when a screen opens, from the old value when it changes)
  const shown = {}, runs = {};
  function countTo(el, key, to, fromZero) {
    if (!el) return;
    const from = fromZero ? 0 : (key in shown ? shown[key] : to);
    shown[key] = to;
    const run = (runs[key] = (runs[key] || 0) + 1);          // a newer count for the same number stops this one
    if (REDUCE || from === to || document.hidden) { el.textContent = money(to); return; }
    const t0 = performance.now(), ms = fromZero ? 900 : 600;
    // safety net: if the page is hidden mid-count (animation frames pause), the real amount is still put in place
    setTimeout(() => { if (runs[key] === run) { runs[key]++; el.textContent = money(to); } }, ms + 150);
    (function f(t) {
      if (runs[key] !== run) return;
      const k = Math.min(1, Math.max(0, (t - t0) / ms)), v = from + (to - from) * (1 - Math.pow(1 - k, 3));
      el.textContent = money(k < 1 ? v : to);
      if (k < 1) requestAnimationFrame(f);
    })(t0);
  }
  const raf2 = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

  // ------------------------------------------------------------------ light / dark mode (saved on this device)
  const DARK_Q = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  const theme = () => { const t = LS.get("cg_theme", "system"); return ["system", "light", "dark"].includes(t) ? t : "system"; };
  const isDark = (t) => (t === "system" ? !!(DARK_Q && DARK_Q.matches) : t === "dark");
  let themeT = null;
  function applyTheme(t, animate) {
    const root = document.documentElement;
    if (animate && !REDUCE) {
      root.classList.add("theme-anim");
      clearTimeout(themeT); themeT = setTimeout(() => root.classList.remove("theme-anim"), 520);
    }
    if (t === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
    LS.set("cg_theme", t);
    showTheme(animate);
  }
  function showTheme(spin) {
    const t = theme(), dark = isDark(t);
    $$('meta[name="theme-color"]').forEach((m) => { m.setAttribute("content", dark ? "#0B0D12" : "#F4F5F7"); });
    const btn = $("#themeBtn");
    btn.innerHTML = `<svg class="ic${spin && !REDUCE ? " spin" : ""}"><use href="#i-${dark ? "sun" : "moon"}"/></svg>`;
    btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    btn.title = btn.getAttribute("aria-label");
    $$('#themeSeg input[name="theme"]').forEach((r) => { r.checked = r.value === t; });
  }
  if (DARK_Q) {
    const onSystem = () => { if (theme() === "system") showTheme(false); };
    if (DARK_Q.addEventListener) DARK_Q.addEventListener("change", onSystem); else if (DARK_Q.addListener) DARK_Q.addListener(onSystem);
  }

  // ------------------------------------------------------------------ dates (the phone's / computer's own time zone)
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const today = () => ymd(new Date());
  const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
  const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
  const monthName = (d) => d.toLocaleDateString("en-CA", { month: "long", year: "numeric" });
  const toDate = (s) => { const [y, m, dd] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, dd); };
  const dayName = (s) => toDate(s).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric" });
  const shortDay = (s) => toDate(s).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: String(s).slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric" });

  // ------------------------------------------------------------------ state
  const TABS = ["home", "sales", "stock", "prices", "profits", "people", "settings"];
  const S = {
    tab: LS.get("wt_tab", "home"), month: monthStart(new Date()),
    members: [], customers: [], monthSales: [], nowSales: [], owing: [], recent: [], nowPayments: [], me: null,
    loading: false, loadedOnce: false, fresh: "", barWidths: {},
    search: "", status: "all", seller: "all", peopleSearch: "", peopleFilter: "all",
    pastItems: null, openSaleId: "", openCustomerId: "", sale: null, saleItems: [], salePayments: [], editing: null,
    products: [], stockSearch: "", stockFilter: "all", kindFilter: "all", openProductId: "", editOrig: {},
    priceSearch: "", priceType: "all", priceSort: LS.get("wt_psort", "type"),
    profitPeriod: LS.get("wt_pperiod", "month"), profitView: "sold", profitItems: null, profitKey: "", profitLoading: false,
  };
  if (!["month", "last", "year", "all"].includes(S.profitPeriod)) S.profitPeriod = "month";
  if (!["type", "name", "price-asc", "price-desc"].includes(S.priceSort)) S.priceSort = "type";
  if (!TABS.includes(S.tab)) S.tab = "home";
  const memberName = (id) => { const m = S.members.find((x) => x.user_id === id); return m ? m.name : "Someone"; };
  const isOverdue = (s) => num(s.owed) > 0 && s.due_on && String(s.due_on).slice(0, 10) < today();
  function status(s) {
    const owed = num(s.owed);
    if (owed <= 0) return { cls: "paid", text: "Paid" };
    if (isOverdue(s)) return { cls: "overdue", text: "Overdue · " + money(owed) };
    return { cls: num(s.paid) > 0 ? "part" : "owes", text: "Owes " + money(owed) };
  }
  // stock: "Dragonfruit blue razz - 22k"; running low at 3 or fewer
  const LOW = 3;
  const productLabel = (p) => (String(p.kind || "").trim() ? p.name + " - " + p.kind : p.name);
  const stockState = (p) => (num(p.in_stock) <= 0 ? "out" : num(p.in_stock) <= LOW ? "low" : "in");
  const lc = (v) => String(v == null ? "" : v).trim().toLowerCase();
  const findProduct = (label) => { const k = lc(label); return k ? S.products.find((p) => lc(productLabel(p)) === k) || null : null; };
  const findByNameKind = (name, kind) => S.products.find((p) => lc(p.name) === lc(name) && lc(p.kind) === lc(kind)) || null;

  let toastT = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg; t.classList.remove("out"); t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.classList.add("out"); toastT = setTimeout(() => { t.hidden = true; t.classList.remove("out"); }, 170); }, 3200);
  }
  function banner(msg) { const b = $("#banner"); b.textContent = msg || ""; b.hidden = !msg; }
  const say = (el, text) => { el.textContent = ""; void el.offsetWidth; el.textContent = text; };   // replays the error nudge

  // ------------------------------------------------------------------ screens
  function show(id) { ["#signin", "#notMember", "#app"].forEach((s) => { $(s).hidden = s !== id; }); }
  function loadingScreen() { show("#app"); $$(".tab").forEach((t) => { t.hidden = true; }); $("#skeleton").hidden = false; }

  async function start() {
    if (!DB.configured()) {
      show("#signin");
      $("#signinMsg").textContent = "This copy isn't connected to a database yet. Fill in config.json (see SETUP.md), then publish again.";
      $("#signinForm button").disabled = true;
      return;
    }
    if (!DB.signedIn()) { show("#signin"); return; }
    loadingScreen();
    await load(true);
  }

  // enter: the screen is opening (numbers count up from zero, rows slide in)
  async function load(first, enter) {
    if (S.loading) return;
    S.loading = true;
    try {
      const now = monthStart(new Date()), nowFrom = ymd(now), nowTo = ymd(addMonths(now, 1));
      const [members, customers, monthSales, nowSales, owing, recent, nowPayments, products] = await Promise.all([
        DB.members(), DB.customers(), DB.salesBetween(ymd(S.month), ymd(addMonths(S.month, 1))), DB.salesBetween(nowFrom, nowTo),
        DB.owingSales(), DB.latestSales(6), DB.paymentsBetween(nowFrom, nowTo), DB.products()]);
      Object.assign(S, { members: members || [], customers: customers || [], monthSales: monthSales || [], nowSales: nowSales || [],
        owing: owing || [], recent: recent || [], nowPayments: nowPayments || [], products: products || [] });
      S.me = S.members.find((m) => m.user_id === DB.uid()) || null;
      if (S.me && S.tab === "profits") await loadProfits();
      $("#skeleton").hidden = true;
      if (!S.me) { $("#notMemberEmail").textContent = DB.email() || "this login"; show("#notMember"); return; }
      S.loadedOnce = true;
      banner("");
      show("#app");
      render(first || enter);
    } catch (e) {
      $("#skeleton").hidden = true;
      if (e.kind === "auth") { show("#signin"); $("#signinMsg").textContent = e.message; return; }
      if (S.loadedOnce) { banner(e.message); show("#app"); render(false); }
      else if (first) { show("#signin"); $("#signinMsg").textContent = e.message; }
      else banner(e.message);
    } finally { S.loading = false; }
  }

  // ------------------------------------------------------------------ render
  function render(enter) {
    $$(".tabs [data-tab]").forEach((b) => { if (b.dataset.tab === S.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    $$(".tab").forEach((t) => { t.hidden = t.id !== "tab-" + S.tab; });
    $("#avatarBtn").textContent = S.me ? S.me.name.slice(0, 1).toUpperCase() : "";
    if (S.tab === "home") renderHome(enter);
    if (S.tab === "sales") renderSales(enter);
    if (S.tab === "stock") renderStock(enter);
    if (S.tab === "prices") renderPrices(enter);
    if (S.tab === "profits") renderProfits(enter);
    if (S.tab === "people") renderPeople(enter);
    if (S.tab === "settings") renderSettings(enter);
    if (S.fresh) { $$(`[data-sale="${CSS.escape(S.fresh)}"]`).forEach((li) => li.classList.add("fresh")); S.fresh = ""; }
  }
  function goTab(tab) {
    if (!TABS.includes(tab)) return;
    if (tab === S.tab) { window.scrollTo(0, 0); return; }
    // Profits adds up item costs from the database. Invalidate it on every visit so a cost change made on another
    // page shows up here straight away instead of being read from an old snapshot.
    if (tab === "profits") { S.profitItems = null; S.profitKey = ""; }
    S.tab = tab; LS.set("wt_tab", tab);
    render(true); window.scrollTo(0, 0);
  }

  const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  function saleRow(s, withDate) {
    const st = status(s);
    const sub = [s.items_text || "No items", memberName(s.sold_by)].concat(withDate ? [shortDay(s.sold_on)] : []).join(" · ");
    return `<li class="click" data-sale="${esc(s.id)}" tabindex="0"><span class="ini">${esc(initials(s.customer_name))}</span>
      <div class="grow"><div class="title">${esc(s.customer_name)}</div><div class="sub">${esc(sub)}</div></div>
      <div class="right"><div class="amt">${money(s.total)}</div><span class="status ${st.cls}">${esc(st.text)}</span></div></li>`;
  }
  function personRow(c) {
    const owed = num(c.owed);
    const sub = [num(c.sales_count) === 1 ? "1 sale" : num(c.sales_count) + " sales", "bought " + money(c.total)].concat(c.phone ? [c.phone] : []).join(" · ");
    const late = S.owing.some((s) => s.customer_id === c.id && isOverdue(s));
    const pill = owed > 0 ? `<span class="status ${late ? "overdue" : "owes"}">${late ? "Overdue · " : "Owes "}${money(owed)}</span>`
      : num(c.sales_count) ? `<span class="status paid">Paid up</span>` : `<span class="status">No sales yet</span>`;
    return `<li class="click" data-customer="${esc(c.id)}" tabindex="0"><span class="ini">${esc(initials(c.name))}</span>
      <div class="grow"><div class="title">${esc(c.name)}</div><div class="sub">${esc(sub)}</div></div><div class="right">${pill}</div></li>`;
  }
  const sumOf = (list, key) => list.reduce((a, x) => a + num(x[key]), 0);

  function renderHome(enter) {
    const owedAll = sumOf(S.customers, "owed"), paidAll = sumOf(S.customers, "paid");
    const overdue = S.owing.filter(isOverdue), overdueAmt = sumOf(overdue, "owed");
    const owingPeople = S.customers.filter((c) => num(c.owed) > 0);
    $("#hello").textContent = (S.me ? "Hi " + S.me.name + " · " : "") + new Date().toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" });
    countTo($("#owedTotal"), "owed", owedAll, enter);
    $("#owedSub").textContent = owingPeople.length
      ? (owingPeople.length === 1 ? "1 person owes you" : owingPeople.length + " people owe you") + (overdue.length ? " · " + (overdue.length === 1 ? "1 sale" : overdue.length + " sales") + " overdue" : "")
      : "Nobody owes you anything right now.";

    // the bar: money collected (green), still owed (amber), overdue (red), across every sale ever made
    const parts = [
      { key: "paid", label: "Collected", value: paidAll, color: "var(--pos)" },
      { key: "owed", label: "Still owed", value: owedAll - overdueAmt, color: "var(--warn)" },
      { key: "late", label: "Overdue", value: overdueAmt, color: "var(--neg)" },
    ];
    const barTotal = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
    const live = parts.filter((p) => p.value > 0 && barTotal > 0);
    const bar = $("#moneyBar");
    bar.innerHTML = live.map((p) => `<i data-k="${p.key}" style="background:${p.color};width:${enter ? 0 : (S.barWidths[p.key] || 0)}%" title="${esc(p.label)}: ${esc(money(p.value))}"></i>`).join("");
    const widths = {};
    live.forEach((p) => { widths[p.key] = ((p.value / barTotal) * 100).toFixed(2); });
    S.barWidths = widths;
    raf2(() => $$("i", bar).forEach((i) => { i.style.width = widths[i.dataset.k] + "%"; }));
    bar.setAttribute("aria-label", parts.map((p) => p.label + " " + money(p.value)).join(", "));
    $("#moneyLegend").innerHTML = parts.map((p) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.label)}<b>${money(p.value)}</b></li>`).join("");

    countTo($("#monthSold"), "monthSold", sumOf(S.nowSales, "total"), enter);
    countTo($("#monthCollected"), "monthCollected", sumOf(S.nowPayments, "amount"), enter);
    $("#monthCount").textContent = String(S.nowSales.length);

    const top = owingPeople.slice().sort((a, b) => num(b.owed) - num(a.owed)).slice(0, 6);
    $("#owingList").innerHTML = top.map(personRow).join("") || `<li class="empty">Nobody owes you anything. Nice.</li>`;
    $("#recentList").innerHTML = S.recent.map((s) => saleRow(s, true)).join("") || `<li class="empty">No sales yet. Tap New sale to add the first one.</li>`;
    if (enter) stagger([".hero", ".big-btn", ".stat", "#owingList li", "#recentList li"].flatMap((s) => $$("#tab-home " + s)));
  }

  function filteredSales() {
    const q = S.search.trim().toLowerCase();
    return S.monthSales.filter((s) =>
      (!q || String(s.customer_name).toLowerCase().includes(q) || String(s.items_text).toLowerCase().includes(q) || String(s.note || "").toLowerCase().includes(q)) &&
      (S.status === "all" || (S.status === "owing" ? num(s.owed) > 0 : num(s.owed) <= 0)) &&
      (S.seller === "all" || s.sold_by === S.seller));
  }
  function renderSales(enter) {
    // small phones get the short month ("Nov 2026") so it fits next to the New sale button
    $("#monthLabel").textContent = innerWidth < 380 ? S.month.toLocaleDateString("en-CA", { month: "short", year: "numeric" }) : monthName(S.month);
    $("#monthLabel").title = monthName(S.month);
    const sel = $("#sellerFilter");
    sel.innerHTML = `<option value="all">Anyone</option>` + S.members.map((m) => `<option value="${esc(m.user_id)}">${esc(m.name)}</option>`).join("");
    if (S.seller !== "all" && !S.members.some((m) => m.user_id === S.seller)) S.seller = "all";
    sel.value = S.seller; $("#statusFilter").value = S.status;
    const list = filteredSales();
    $("#monthSummary").innerHTML = list.length ? [
      `<span class="chip">Sold <b>${money(sumOf(list, "total"))}</b></span>`,
      `<span class="chip pos">Paid <b>${money(sumOf(list, "paid"))}</b></span>`,
      `<span class="chip neg">Still owed <b>${money(sumOf(list, "owed"))}</b></span>`,
      `<span class="chip">${list.length === 1 ? "1 sale" : list.length + " sales"}</span>`,
    ].join("") : "";
    if (!list.length) {
      $("#saleList").innerHTML = `<p class="hint">${S.monthSales.length ? "No sales match that." : "No sales in " + esc(monthName(S.month)) + "."}</p>`;
      return;
    }
    let html = "", day = "";
    list.forEach((s) => {
      if (s.sold_on !== day) { if (day) html += "</ul>"; day = s.sold_on; html += `<p class="day">${esc(dayName(day))}</p><ul class="list">`; }
      html += saleRow(s, false);
    });
    $("#saleList").innerHTML = html + "</ul>";
    if (enter) stagger($$("#monthSummary .chip, #saleList li"));
  }

  function renderPeople(enter) {
    const q = S.peopleSearch.trim().toLowerCase();
    $("#peopleFilter").value = S.peopleFilter;
    let list = S.customers.filter((c) => (!q || c.name.toLowerCase().includes(q) || String(c.phone || "").toLowerCase().includes(q)) && (S.peopleFilter === "all" || num(c.owed) > 0));
    if (S.peopleFilter === "owing") list = list.slice().sort((a, b) => num(b.owed) - num(a.owed));
    $("#peopleList").innerHTML = list.map(personRow).join("") ||
      `<li class="empty">${S.customers.length ? "Nobody matches that." : "No one yet. People are added when you make a sale, or with Add."}</li>`;
    if (enter) stagger($$("#peopleList li"));
  }

  // ---------------------------------------------- the Stock page
  const kindKey = (k) => lc(k) || "-";                         // "-" = products with no type
  function stockSorted() {
    return S.products.slice().sort((a, b) => {
      const ka = lc(a.kind), kb = lc(b.kind);
      if (ka !== kb) return !ka ? 1 : !kb ? -1 : ka.localeCompare(kb, undefined, { numeric: true });
      return lc(a.name).localeCompare(lc(b.name), undefined, { numeric: true });
    });
  }
  function productRow(p) {
    const st = stockState(p), left = num(p.in_stock);
    const each = profitEach(p);
    const sub = [String(p.kind || "").trim() || null, num(p.sold) ? "sold " + qtyText(p.sold) : null,
      each == null ? null : (each < 0 ? "loses " + money(-each / 100) : "profit " + money(each / 100)) + " each", p.notes || null].filter(Boolean).join(" · ") || "No type";
    const pill = st === "out" ? `<span class="status overdue">Out of stock</span>` : st === "low" ? `<span class="status owes">Running low</span>` : "";
    return `<li class="click" data-product="${esc(p.id)}" tabindex="0"><span class="count ${st}" title="${esc(left)} in stock">${esc(left)}</span>
      <div class="grow"><div class="title">${esc(p.name)}</div><div class="sub">${esc(sub)}</div></div>
      <div class="right"><div class="amt">${money(p.price)}</div>${pill}</div></li>`;
  }
  function renderStock(enter) {
    const groups = new Map();
    stockSorted().forEach((p) => { const k = kindKey(p.kind); if (!groups.has(k)) groups.set(k, String(p.kind || "").trim() || "No type"); });
    if (S.kindFilter !== "all" && !groups.has(S.kindFilter)) S.kindFilter = "all";
    $("#kindFilter").innerHTML = `<option value="all">All</option>` + Array.from(groups).map(([k, label]) => `<option value="${esc(k)}">${esc(label)}</option>`).join("");
    $("#kindFilter").value = S.kindFilter; $("#stockFilter").value = S.stockFilter;
    const q = lc(S.stockSearch);
    const list = stockSorted().filter((p) =>
      (!q || lc(productLabel(p)).includes(q) || lc(p.notes).includes(q)) &&
      (S.kindFilter === "all" || kindKey(p.kind) === S.kindFilter) &&
      (S.stockFilter === "all" || (S.stockFilter === "in" ? num(p.in_stock) > 0 : stockState(p) === S.stockFilter)));
    const units = list.reduce((a, p) => a + num(p.in_stock), 0);
    const worthC = list.reduce((a, p) => a + Math.round(num(p.price) * 100) * num(p.in_stock), 0);
    const outN = list.filter((p) => stockState(p) === "out").length, lowN = list.filter((p) => stockState(p) === "low").length;
    $("#stockSummary").innerHTML = list.length ? [
      `<span class="chip">${list.length === 1 ? "1 product" : list.length + " products"}</span>`,
      `<span class="chip">In stock <b>${units}</b></span>`,
      `<span class="chip pos">Worth <b>${money(worthC / 100)}</b></span>`,
    ].concat(lowN ? [`<span class="chip">Running low <b>${lowN}</b></span>`] : [], outN ? [`<span class="chip neg">Out <b>${outN}</b></span>`] : []).join("") : "";
    if (!list.length) {
      $("#stockList").innerHTML = `<p class="hint">${S.products.length ? "Nothing matches that." : "Nothing in Stock yet. Tap <b>Add</b> for one product, or <b>Paste a list</b> to add them all at once."}</p>`;
      return;
    }
    let html = "", key = null;
    list.forEach((p) => {
      const k = kindKey(p.kind);
      if (k !== key) {
        if (key !== null) html += "</ul>";
        key = k;
        const inGroup = list.filter((x) => kindKey(x.kind) === k), left = inGroup.reduce((a, x) => a + num(x.in_stock), 0);
        const tp = typePrices(k);
        const btn = k === "-" ? "" : `<button type="button" class="link type-price" data-action="typePrice" data-kind="${esc(k)}">${
          tp.priceSame ? esc((tp.costSame ? "Pay " + money(tp.cost / 100) + " · " : "") + "Sell " + money(tp.price / 100)) : "Set price"}</button>`;
        html += `<p class="day"><span class="kname">${esc(groups.get(k))}</span><span>· ${inGroup.length === 1 ? "1 product" : inGroup.length + " products"} · ${left} in stock</span>${btn}</p><ul class="list">`;
      }
      html += productRow(p);
    });
    $("#stockList").innerHTML = html + "</ul>";
    if (enter) stagger($$("#stockSummary .chip, #stockList li"));
  }

  // ---------------------------------------------- the Prices page (what to show a customer: names and prices only)
  const priceName = (a, b) => lc(productLabel(a)).localeCompare(lc(productLabel(b)), undefined, { numeric: true });
  const priceCents = (p) => cents(p.price);
  function pricesFiltered() {
    const q = lc(S.priceSearch);
    return S.products.filter((p) =>
      (!q || lc(productLabel(p)).includes(q)) &&
      (S.priceType === "all" || kindKey(p.kind) === S.priceType));
  }
  function pricesSorted(list) {
    const rows = list.slice();
    if (S.priceSort === "price-asc") return rows.sort((a, b) => priceCents(a) - priceCents(b) || priceName(a, b));
    if (S.priceSort === "price-desc") return rows.sort((a, b) => priceCents(b) - priceCents(a) || priceName(a, b));
    if (S.priceSort === "name") return rows.sort(priceName);
    return rows.sort((a, b) => {
      const ka = lc(a.kind), kb = lc(b.kind);
      if (ka !== kb) return !ka ? 1 : !kb ? -1 : ka.localeCompare(kb, undefined, { numeric: true });
      return priceName(a, b);
    });
  }
  function priceRow(p) {
    const kind = String(p.kind || "").trim();
    return `<li><div class="grow"><div class="title">${esc(p.name)}</div>${kind ? `<div class="sub">${esc(kind)}</div>` : ""}</div>
      <div class="right"><div class="amt price-tag">${money(p.price)}</div></div></li>`;
  }
  function renderPrices(enter) {
    const groups = new Map();
    stockSorted().forEach((p) => { const k = kindKey(p.kind); if (!groups.has(k)) groups.set(k, String(p.kind || "").trim() || "No type"); });
    if (S.priceType !== "all" && !groups.has(S.priceType)) S.priceType = "all";
    $("#priceType").innerHTML = `<option value="all">All</option>` + Array.from(groups).map(([k, label]) => `<option value="${esc(k)}">${esc(label)}</option>`).join("");
    $("#priceType").value = S.priceType;
    $("#priceSort").value = S.priceSort;
    const list = pricesSorted(pricesFiltered());
    $("#pricesNote").textContent = list.length
      ? (list.length === 1 ? "1 product" : list.length + " products") + " · prices only, so you can show a customer."
      : (S.products.length ? "Nothing matches that." : "Nothing in Stock yet. Add products in Stock, and their prices show here.");
    if (!list.length) { $("#priceList").innerHTML = ""; return; }
    let html = "";
    if (S.priceSort === "type") {
      let key = null;
      list.forEach((p) => {
        const k = kindKey(p.kind);
        if (k !== key) { if (key !== null) html += "</ul>"; key = k; html += `<p class="day">${esc(groups.get(k))}</p><ul class="list card">`; }
        html += priceRow(p);
      });
      html += "</ul>";
    } else {
      html = `<ul class="list card">` + list.map(priceRow).join("") + `</ul>`;
    }
    $("#priceList").innerHTML = html;
    if (enter) stagger($$("#priceList li"));
  }

  // ---------------------------------------------- the Profits page
  // profit = what items sold for - what they cost you. Only items with a known cost count (picked from Stock, with a
  // cost entered); the rest are listed so the cost can be added. Counted when the sale is made, paid or not.
  const cents = (v) => Math.round(num(v) * 100);
  const profitEach = (p) => (p.cost == null ? null : cents(p.price) - cents(p.cost));
  const pctText = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) + "%" : "-");
  const PERIODS = { month: "this month", last: "last month", year: "this year", all: "all time" };
  function profitRange() {
    const now = monthStart(new Date()), y = now.getFullYear();
    if (S.profitPeriod === "last") return [ymd(addMonths(now, -1)), ymd(now)];
    if (S.profitPeriod === "year") return [ymd(new Date(y, 0, 1)), ymd(new Date(y + 1, 0, 1))];
    if (S.profitPeriod === "all") return [null, null];
    return [ymd(now), ymd(addMonths(now, 1))];
  }
  const profitKey = () => S.profitPeriod + ":" + profitRange().join("-");
  async function loadProfits() {
    const key = profitKey(), [from, to] = profitRange();
    const rows = await DB.itemsSold(from, to);
    if (key === profitKey()) { S.profitItems = rows || []; S.profitKey = key; }
  }
  function profitGroups() {
    const groups = new Map();
    for (const it of S.profitItems || []) {
      const pr = it.product_id ? S.products.find((x) => x.id === it.product_id) : null;
      const key = pr ? "p:" + pr.id : "n:" + lc(it.name);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, product: pr, label: pr ? productLabel(pr) : String(it.name).trim(), qty: 0, salesC: 0, knownQty: 0, knownSalesC: 0, costC: 0, unknownQty: 0, unknownC: 0 }));
      const t = cents(it.total);
      g.qty += num(it.qty); g.salesC += t;
      if (it.cost_total == null) { g.unknownQty += num(it.qty); g.unknownC += t; }
      else { g.knownQty += num(it.qty); g.knownSalesC += t; g.costC += cents(it.cost_total); }
    }
    return Array.from(groups.values()).map((g) => Object.assign(g, { profitC: g.knownSalesC - g.costC }));
  }
  function renderProfits(enter) {
    $("#profitPeriod").value = S.profitPeriod;
    $$('#profitView input[name="pview"]').forEach((r) => { r.checked = r.value === S.profitView; });
    if (S.profitKey !== profitKey() || !S.profitItems) {
      $("#profitTotal").textContent = "…"; $("#profitSub").textContent = "Adding it up…";
      ["#profitSales", "#profitCost", "#profitPct"].forEach((id) => { $(id).textContent = "…"; });
      $("#profitMissing").hidden = true; $("#profitList").innerHTML = "";
      if (!S.profitLoading) {
        S.profitLoading = true;
        loadProfits().then(() => { if (S.tab === "profits") renderProfits(true); })
          .catch((e) => { $("#profitSub").textContent = e.message; $("#profitTotal").textContent = "-"; })
          .finally(() => { S.profitLoading = false; });
      }
      return;
    }
    const groups = profitGroups();
    const knownSales = groups.reduce((a, g) => a + g.knownSalesC, 0), cost = groups.reduce((a, g) => a + g.costC, 0), profit = knownSales - cost;
    const units = groups.reduce((a, g) => a + (g.qty - g.unknownQty), 0);
    const missing = groups.filter((g) => g.unknownQty > 0), missingC = missing.reduce((a, g) => a + g.unknownC, 0);
    $("#profitLabel").textContent = "Profit " + PERIODS[S.profitPeriod];
    countTo($("#profitTotal"), "profit", profit / 100, enter);
    $("#profitTotal").className = "big" + (profit < 0 ? " neg" : profit > 0 ? " pos" : "");
    $("#profitSub").textContent = units ? `From ${units === 1 ? "1 item" : qtyText(units) + " items"} sold for ${money(knownSales / 100)}, which cost you ${money(cost / 100)}.`
      : (S.profitItems.length ? "None of the items sold " + PERIODS[S.profitPeriod] + " have a cost yet." : "Nothing sold " + PERIODS[S.profitPeriod] + ".");
    countTo($("#profitSales"), "profitSales", knownSales / 100, enter);
    countTo($("#profitCost"), "profitCost", cost / 100, enter);
    $("#profitPct").textContent = pctText(profit, knownSales);
    const mb = $("#profitMissing");
    mb.hidden = !missing.length;
    if (missing.length) {
      const fromStock = missing.filter((g) => g.product), byHand = missing.filter((g) => !g.product);
      mb.innerHTML = `<b>${money(missingC / 100)} of sales isn't counted</b> because the cost isn't known: ` + esc(missing.slice(0, 6).map((g) => g.label).join(", ")) + (missing.length > 6 ? ` and ${missing.length - 6} more` : "") + ". "
        + (fromStock.length ? "Tap one below to add what you pay for it; its earlier sales fill in by themselves. " : "")
        + (byHand.length ? "Items typed into a sale by hand (not picked from Stock) don't have a cost." : "");
    }

    let html = "";
    if (S.profitView === "sold") {
      const list = groups.slice().sort((a, b) => (b.knownSalesC ? 1 : 0) - (a.knownSalesC ? 1 : 0) || b.profitC - a.profitC || b.salesC - a.salesC);
      html = list.length ? `<ul class="list card m">` + list.map((g) => {
        const known = g.knownQty > 0, kq = g.qty - g.unknownQty;
        // per item (an average if it sold at different prices): "$30.00 each, cost $20.00"
        const sub = money(g.salesC / 100 / g.qty) + " each" + (known && kq > 0 ? ", cost " + money(g.costC / 100 / kq) : "")
          + (g.unknownQty && known ? " · " + qtyText(g.unknownQty) + " with no cost" : "");
        const right = known ? `<div class="amt ${g.profitC < 0 ? "neg" : "pos"}">${g.profitC < 0 ? "−" : "+"}${money(Math.abs(g.profitC) / 100)}</div><span class="pct">${pctText(g.profitC, g.knownSalesC)}${kq !== g.qty ? " of " + qtyText(kq) : ""}</span>`
          : `<span class="status owes">${g.product ? "Add cost" : "No cost"}</span>`;
        return `<li${g.product ? ` class="click" data-product="${esc(g.product.id)}" tabindex="0"` : ""}><span class="count">${esc(qtyText(g.qty))}</span>
          <div class="grow"><div class="title">${esc(g.label)}</div><div class="sub">${esc(sub)}</div></div><div class="right">${right}</div></li>`;
      }).join("") + `</ul>` : `<p class="hint m">Nothing sold ${esc(PERIODS[S.profitPeriod])}. Profits show up here once you sell things from Stock.</p>`;
      if (list.length) html += `<p class="hint small m">Counted when a sale is made, even if they still owe you for it.</p>`;
    } else {
      // every product: what you pay, what you sell it for, and what's left for you
      const all = stockSorted();
      const withCost = all.filter((p) => p.cost != null), noCost = all.length - withCost.length;
      const stockCost = withCost.reduce((a, p) => a + cents(p.cost) * num(p.in_stock), 0);
      const stockWorth = withCost.reduce((a, p) => a + cents(p.price) * num(p.in_stock), 0);
      html = all.length ? `<div class="chips m">` + [
        `<span class="chip">Stock cost you <b>${money(stockCost / 100)}</b></span>`,
        `<span class="chip">Sells for <b>${money(stockWorth / 100)}</b></span>`,
        `<span class="chip pos">Profit if all sold <b>${money((stockWorth - stockCost) / 100)}</b></span>`,
      ].concat(noCost ? [`<span class="chip neg">No cost yet <b>${noCost}</b></span>`] : []).join("") + `</div>` : "";
      let key = null;
      all.forEach((p) => {
        const k = kindKey(p.kind);
        if (k !== key) { if (key !== null) html += "</ul>"; key = k; html += `<p class="day">${esc(String(p.kind || "").trim() || "No type")}</p><ul class="list">`; }
        const each = profitEach(p);
        const sub = (p.cost == null ? "No cost yet" : "Pay " + money(p.cost)) + " · sell " + money(p.price);
        const right = each == null ? `<span class="status owes">Add cost</span>`
          : `<div class="amt ${each < 0 ? "neg" : "pos"}">${each < 0 ? "−" : "+"}${money(Math.abs(each) / 100)}</div><span class="pct">each · ${pctText(each, cents(p.price))}</span>`;
        html += `<li class="click" data-product="${esc(p.id)}" tabindex="0"><span class="count ${stockState(p)}" title="${esc(num(p.in_stock))} in stock">${esc(num(p.in_stock))}</span>
          <div class="grow"><div class="title">${esc(p.name)}</div><div class="sub">${esc(sub)}</div></div><div class="right">${right}</div></li>`;
      });
      if (key !== null) html += "</ul>";
      if (!all.length) html = `<p class="hint m">Nothing in Stock yet. Add your products in Stock with what you pay and what you sell them for.</p>`;
      else html += `<p class="hint small m">The number on the left is how many you have. Tap a product to change its cost or price.</p>`;
    }
    $("#profitList").innerHTML = html;
    if (enter) stagger($$("#tab-profits .hero, #tab-profits .stat, #profitList .chip, #profitList li"));
  }

  async function renderSettings(enter) {
    $("#meName").textContent = S.me ? S.me.name : "";
    $("#meEmail").textContent = DB.email() ? "(" + DB.email() + ")" : "";
    if (enter) stagger($$("#tab-settings .card"));
    try {
      const info = UPD ? await UPD.appInfo() : { version: C.version, platform: "web" };
      $("#appVersion").textContent = info.version || C.version || "";
      $("#appPlatform").textContent = info.platform === "desktop" ? "(desktop app)" : "(website)";
      if (UPD) showUpdate(await UPD.status());
    } catch (e) { }
  }

  function showUpdate(s) {
    if (!s) return;
    const txt = {
      idle: "", checking: "Checking for updates...", none: "You have the newest version.",
      downloading: "Downloading update " + (s.latest || "") + (s.percent ? " (" + Math.round(s.percent) + "%)" : "..."),
      building: "A new version is still being built online. It will try again in a few minutes.",
      ready: "Version " + (s.latest || "") + " is ready.", error: s.error || "Couldn't check for updates.",
    }[s.state] || "";
    $("#updStatus").textContent = txt;
    $("#installBtn").hidden = s.state !== "ready";
    $("#installBtn").textContent = window.cgDesktop ? "Restart & update" : "Reload to update";
  }
  if (UPD) UPD.onUpdate(showUpdate);

  // ------------------------------------------------------------------ dialogs (slide up on phones, pop in on computers)
  const getRadio = (form, name) => { const r = form.querySelector(`input[name="${name}"]:checked`); return r ? r.value : ""; };
  const setRadio = (form, name, value) => { form.querySelectorAll(`input[name="${name}"]`).forEach((r) => { r.checked = r.value === value; }); };
  function openDlg(d) { d.classList.remove("closing"); if (!d.open) d.showModal(); }
  function closeDlg(d) {
    if (!d || !d.open || d.classList.contains("closing")) return;
    if (REDUCE) { d.close(); return; }
    d.classList.add("closing");
    setTimeout(() => { d.classList.remove("closing"); d.close(); }, 270);
  }
  $$("dialog").forEach((d) => {
    d.addEventListener("cancel", (ev) => { ev.preventDefault(); closeDlg(d); });
    d.addEventListener("click", (ev) => { if (ev.target === d) closeDlg(d); });
    d.addEventListener("close", () => {
      if (d.id === "saleDialog") S.openSaleId = "";
      if (d.id === "customerDialog") S.openCustomerId = "";
      if (d.id === "saleFormDialog") { S.editing = null; S.editOrig = {}; }
      if (d.id === "productDialog") S.openProductId = "";
    });
  });
  // after any change: reload everything, then refresh whichever pages are open
  async function refreshAll() {
    await load(false);
    if (S.openSaleId) await fillSale(S.openSaleId, false);
    if (S.openCustomerId) await fillCustomer(S.openCustomerId);
    if (S.openProductId) fillProduct(S.openProductId);
  }

  // ---------------------------------------------- the sale form
  const saleForm = $("#saleForm");
  async function itemMemory() {
    if (!S.pastItems) { try { S.pastItems = await DB.pastItems(); } catch (e) { S.pastItems = []; } }
    const seen = new Map();
    for (const it of S.pastItems) { const k = String(it.name).trim().toLowerCase(); if (k && !seen.has(k)) seen.set(k, it); }
    return seen;    // newest first: name -> its most recent price
  }
  function itemRowHtml(it) {
    return `<div class="item-row" data-pid="${esc(it && it.product_id ? it.product_id : "")}">
      <label class="field iname"><span class="sr">Item</span><input data-f="name" list="itemNames" placeholder="Item" maxlength="80" autocomplete="off" value="${esc(it ? it.name : "")}"></label>
      <label class="field iqty"><span class="sr">How many</span><input data-f="qty" inputmode="decimal" placeholder="Qty" autocomplete="off" value="${esc(it ? qtyText(it.qty) : "1")}"></label>
      <label class="field iprice"><span class="sr">Price each</span><input data-f="price" inputmode="decimal" placeholder="Price" autocomplete="off" value="${esc(it ? num(it.unit_price).toFixed(2) : "")}"></label>
      <button type="button" class="icon-btn row-x" data-action="removeItemRow" aria-label="Remove this item"><svg class="ic"><use href="#i-x"/></svg></button>
      <span class="line-total"></span></div>`;
  }
  // reads the item rows: { items, totalCents, error }
  function readItems() {
    const items = [], need = {}; let total = 0, error = "";
    const avail = (pr) => num(pr.in_stock) + (S.editOrig[pr.id] || 0);      // when editing, this sale's own items count as available
    $$("#itemRows .item-row").forEach((row, i) => {
      const name = $('[data-f="name"]', row).value.trim(), qv = $('[data-f="qty"]', row).value.trim(), pv = $('[data-f="price"]', row).value.trim();
      const lt = $(".line-total", row);
      if (!name && !pv) { lt.textContent = ""; return; }          // an empty row is just ignored
      const q = toCents(qv, { max: 1e7 }), p = toCents(pv, { allowZero: true, max: 1e9 });
      if (!name && !error) error = `Item ${i + 1} needs a name.`;
      if (q == null && !error) error = `Check "how many" on item ${i + 1} (like 1 or 2.5).`;
      if (p == null && !error) error = `Check the price on item ${i + 1} (like 15 or 15.00).`;
      const pid = row.dataset.pid || "", pr = pid ? S.products.find((x) => x.id === pid) : null;
      if (pr && q != null && q % 100 !== 0 && !error) error = `"${productLabel(pr)}" is from Stock, so how many must be a whole number.`;
      if (pr && q != null) need[pid] = (need[pid] || 0) + q / 100;
      const stockNote = pr ? `<span class="stock-note${need[pid] > avail(pr) ? " bad" : ""}">From Stock · ${esc(avail(pr))} in stock</span>` : "";
      if (q != null && p != null) {
        const c = lineCents(q, p); total += c;
        const calc = q === 100 ? "" : `${qtyText(q / 100)} × ${money(p / 100)} = ${money(c / 100)}`;
        lt.innerHTML = esc(calc) + (calc && stockNote ? " · " : "") + stockNote;
        if (name) items.push({ name: (pr ? productLabel(pr) : name).slice(0, 80), qty: centsToNum(q), unit_price: centsToNum(p), product_id: pid || null });
      } else lt.innerHTML = stockNote;
    });
    for (const pid of Object.keys(need)) {
      const pr = S.products.find((x) => x.id === pid), have = avail(pr);
      if (need[pid] > have && !error) error = have <= 0 ? `"${productLabel(pr)}" is out of stock.` : `Only ${have} of "${productLabel(pr)}" left in stock.`;
    }
    if (!items.length && !error) error = "Add at least one item.";
    return { items, totalCents: total, error };
  }
  function updateSaleForm() {
    const { totalCents } = readItems();
    $("#saleFormTotal").textContent = money(totalCents / 100);
    $$("#itemRows .row-x").forEach((b) => { b.hidden = $$("#itemRows .item-row").length < 2; });
    const mode = getRadio(saleForm, "paid_now");
    $("#partBox").hidden = mode !== "part";
    $("#methodBox").hidden = mode === "none";
    $("#dueBox").hidden = mode === "full" && !S.editing;
    let owes = 0;
    if (mode === "none") owes = totalCents;
    if (mode === "part") { const up = toCents(saleForm.elements.upfront_amount.value, { allowZero: true }); owes = up == null ? null : totalCents - up; }
    const line = $("#owesLine");
    line.hidden = S.editing || mode === "full" || owes == null || totalCents === 0;
    if (owes != null) { line.textContent = owes > 0 ? "They'll owe you " + money(owes / 100) : owes === 0 ? "That's the full amount: nothing owed." : "That's more than the total."; line.classList.toggle("bad", owes < 0); }
    // who bought it: say whether it's someone new
    const name = saleForm.elements.customer_name.value.trim(), hint = $("#customerHint");
    const match = name && S.customers.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
    hint.hidden = !name;
    hint.textContent = match ? (num(match.owed) > 0 ? `Already owes you ${money(match.owed)} from before.` : "Someone you've sold to before.") : "New person: they'll be added to People.";
  }
  async function openSaleForm(sale, customerName, product) {
    S.editing = sale || null; S.editOrig = {};
    saleForm.reset();
    $("#saleFormMsg").textContent = "";
    $("#saleFormTitle").textContent = sale ? "Edit sale" : "New sale";
    $("#customerNames").innerHTML = S.customers.map((c) => `<option value="${esc(c.name)}"></option>`).join("");
    const mem = await itemMemory();
    // suggestions: everything in Stock first (with price and how many are left), then other things sold before
    const labels = new Set(S.products.map((x) => lc(productLabel(x))));
    $("#itemNames").innerHTML = stockSorted().map((x) => `<option value="${esc(productLabel(x))}">${esc(money(x.price) + " · " + (num(x.in_stock) > 0 ? x.in_stock + " in stock" : "out of stock"))}</option>`).join("")
      + Array.from(mem.values()).filter((it) => !labels.has(lc(it.name))).slice(0, 150).map((it) => `<option value="${esc(it.name)}">${esc(money(it.unit_price))}</option>`).join("");
    let items = [];
    if (sale) { try { items = await DB.saleItems(sale.id); } catch (e) { toast(e.message); S.editing = null; return; } }
    items.forEach((it) => { if (it.product_id) S.editOrig[it.product_id] = (S.editOrig[it.product_id] || 0) + num(it.qty); });
    if (!sale && product) items = [{ name: productLabel(product), qty: 1, unit_price: product.price, product_id: product.id }];
    $("#itemRows").innerHTML = (items.length ? items : [null]).map(itemRowHtml).join("");
    saleForm.elements.customer_name.value = sale ? sale.customer_name : (customerName || "");
    saleForm.elements.sold_on.value = sale ? String(sale.sold_on).slice(0, 10) : today();
    saleForm.elements.due_on.value = sale && sale.due_on ? String(sale.due_on).slice(0, 10) : "";
    saleForm.elements.note.value = sale ? sale.note || "" : "";
    setRadio(saleForm, "paid_now", "full");
    setRadio(saleForm, "upfront_method", "cash");
    $("#payNowBox").hidden = !!sale;                    // payments on an existing sale are handled on its page
    $("#editPayHint").hidden = !sale;
    $("#sellerPicker").innerHTML = S.members.map((m) => `<label><input type="radio" name="sold_by" value="${esc(m.user_id)}"><span>${esc(m.name)}</span></label>`).join("");
    setRadio(saleForm, "sold_by", sale && sale.sold_by ? sale.sold_by : DB.uid());
    updateSaleForm();
    openDlg($("#saleFormDialog"));
    setTimeout(() => { const f = sale ? null : (saleForm.elements.customer_name.value || product ? (product ? saleForm.elements.customer_name : $('#itemRows [data-f="name"]')) : saleForm.elements.customer_name); if (f) f.focus(); }, 80);
  }
  async function saveSaleForm(ev) {
    ev.preventDefault();
    const msg = $("#saleFormMsg");
    const name = saleForm.elements.customer_name.value.trim();
    if (!name) { say(msg, "Type who bought it."); return; }
    const { items, totalCents, error } = readItems();
    if (error) { say(msg, error); return; }
    const sold_on = saleForm.elements.sold_on.value;
    if (!sold_on) { say(msg, "Pick the date it was sold."); return; }
    const mode = S.editing ? "edit" : getRadio(saleForm, "paid_now");
    let upfront = 0;
    if (mode === "full") upfront = totalCents;
    if (mode === "part") {
      const up = toCents(saleForm.elements.upfront_amount.value, { allowZero: true });
      if (up == null) { say(msg, "Type how much they paid now, like 20 or 20.00."); return; }
      if (up > totalCents) { say(msg, "They can't pay more than the total (" + money(totalCents / 100) + ")."); return; }
      upfront = up;
    }
    let due_on = saleForm.elements.due_on.value || "";
    if (mode === "full" || (mode === "part" && upfront === totalCents)) due_on = "";
    if (due_on && due_on < sold_on) { say(msg, "The pay-by date can't be before the date it was sold."); return; }
    const sold_by = getRadio(saleForm, "sold_by") || DB.uid();
    const p = { customer_name: name, sold_on, due_on, note: saleForm.elements.note.value.trim().slice(0, 500), sold_by, items };
    if (S.editing) p.id = S.editing.id;
    else if (upfront > 0) { p.upfront_amount = centsToNum(upfront); p.upfront_method = getRadio(saleForm, "upfront_method") || "cash"; }
    const btn = saleForm.querySelector("[type=submit]"); btn.disabled = true;
    try {
      const id = await DB.saveSale(p);
      S.fresh = typeof id === "string" ? id : (S.editing ? S.editing.id : "");
      S.pastItems = null;                                // learn the new item names / prices
      const owes = totalCents - upfront;
      const known = S.customers.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());   // show their name as saved
      toast(S.editing ? "Sale saved." : `Sale to ${known ? known.name : name} saved: ${money(totalCents / 100)}` + (owes > 0 ? `, owes ${money(owes / 100)}` : ", paid"));
      closeDlg($("#saleFormDialog"));
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btn.disabled = false; }
  }

  // ---------------------------------------------- one sale's page
  const payForm = $("#payForm");
  async function fillSale(id, isOpening) {
    let sale, items, pays;
    try { [sale, items, pays] = await Promise.all([DB.sale(id), DB.saleItems(id), DB.salePayments(id)]); }
    catch (e) { toast(e.message); return false; }
    if (!sale) { if (!isOpening) closeDlg($("#saleDialog")); toast("That sale was deleted."); return false; }
    S.sale = sale; S.saleItems = items || []; S.salePayments = pays || []; S.openSaleId = id;
    const st = status(sale), owed = num(sale.owed);
    $("#saleCustomer").textContent = sale.customer_name;
    $("#saleMeta").textContent = "Sold " + dayName(sale.sold_on) + " by " + memberName(sale.sold_by);
    const pill = $("#saleStatus"); pill.className = "status " + st.cls; pill.textContent = st.text;
    $("#saleItems").innerHTML = S.saleItems.map((it) => {
      const lc = lineCents(Math.round(num(it.qty) * 100), Math.round(num(it.unit_price) * 100));
      return `<tr><td>${esc(it.name)}</td><td class="muted">${esc(qtyText(it.qty))} × ${money(it.unit_price)}</td><td class="num">${money(lc / 100)}</td></tr>`;
    }).join("");
    $("#saleTotal").textContent = money(sale.total);
    $("#salePaid").textContent = money(sale.paid);
    const ow = $("#saleOwed"); ow.textContent = money(owed); ow.className = owed > 0 ? "neg" : "pos";
    const due = $("#saleDue");
    due.className = "small" + (isOverdue(sale) ? " neg" : " muted");
    due.textContent = owed > 0 && sale.due_on ? (isOverdue(sale) ? "Overdue: was due " : "To be paid by ") + dayName(sale.due_on) : "";
    const note = $("#saleNote"); note.hidden = !sale.note; note.textContent = sale.note || "";
    $("#salePayments").innerHTML = S.salePayments.map((p) => `<li><span class="ini pay">$</span>
      <div class="grow"><div class="title">${money(p.amount)} · ${esc(METHODS[p.method] || p.method)}</div>
      <div class="sub">${esc(shortDay(p.paid_on))} · received by ${esc(memberName(p.received_by))}${p.note ? " · " + esc(p.note) : ""}</div></div>
      <button type="button" class="icon-btn" data-action="deletePayment" data-id="${esc(p.id)}" aria-label="Remove this payment"><svg class="ic"><use href="#i-x"/></svg></button></li>`).join("")
      || `<li class="empty">No payments yet.</li>`;
    payForm.hidden = owed <= 0;
    if (isOpening || owed <= 0) { payForm.reset(); setRadio(payForm, "method", "cash"); }
    payForm.elements.amount.placeholder = money(owed);
    if (!payForm.elements.paid_on.value) payForm.elements.paid_on.value = today();
    $("#payRestBtn").textContent = "Paid the rest (" + money(owed) + ")";
    if (isOpening) $("#payMsg").textContent = "";
    return true;
  }
  async function openSale(id) {
    if (!id) return;
    if (await fillSale(id, true)) openDlg($("#saleDialog"));
  }
  async function addPayment(cents) {
    const msg = $("#payMsg"), sale = S.sale;
    if (!sale) return;
    const owedC = Math.round(num(sale.owed) * 100);
    if (cents == null) { say(msg, "Type the amount, like 20 or 20.00."); return; }
    if (cents > owedC) { say(msg, "That's more than they owe (" + money(owedC / 100) + ")."); return; }
    const paid_on = payForm.elements.paid_on.value || today();
    const btns = $$("button", payForm); btns.forEach((b) => { b.disabled = true; });
    try {
      await DB.addPayment({ sale_id: sale.id, amount: centsToNum(cents), paid_on, method: getRadio(payForm, "method") || "cash" });
      toast(cents === owedC ? sale.customer_name + " is all paid up for this sale." : "Payment of " + money(cents / 100) + " added. Still owes " + money((owedC - cents) / 100) + ".");
      payForm.reset(); setRadio(payForm, "method", "cash"); payForm.elements.paid_on.value = today();
      msg.textContent = "";
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btns.forEach((b) => { b.disabled = false; }); }
  }

  // ---------------------------------------------- one person's page
  const custForm = $("#customerForm");
  async function fillCustomer(id) {
    const c = S.customers.find((x) => x.id === id);
    if (!c) { closeDlg($("#customerDialog")); return false; }
    let sales = [];
    try { sales = await DB.customerSales(id); } catch (e) { toast(e.message); }
    S.openCustomerId = id;
    $("#customerTitle").textContent = c.name;
    $("#customerStats").hidden = false;
    $("#custTotal").textContent = money(c.total);
    $("#custPaid").textContent = money(c.paid);
    const o = $("#custOwed"); o.textContent = money(c.owed); o.className = num(c.owed) > 0 ? "neg" : "pos";
    if (document.activeElement && custForm.contains(document.activeElement) && document.activeElement.tagName === "INPUT") { /* keep what's being typed */ }
    else { custForm.elements.name.value = c.name; custForm.elements.phone.value = c.phone || ""; custForm.elements.notes.value = c.notes || ""; }
    $("#customerSaveBtn").textContent = "Save changes";
    $("#custSaleBtn").hidden = false;
    $("#customerSalesBox").hidden = false;
    $("#customerSales").innerHTML = (sales || []).map((s) => saleRow(s, true)).join("") || `<li class="empty">No sales yet.</li>`;
    $("#customerDelete").hidden = num(c.sales_count) > 0;    // someone with sales can't be deleted (delete their sales first)
    return true;
  }
  async function openCustomer(id) {
    custForm.reset(); $("#customerMsg").textContent = "";
    if (id) { if (!(await fillCustomer(id))) return; }
    else {
      S.openCustomerId = "";
      $("#customerTitle").textContent = "Add a person";
      $("#customerStats").hidden = true; $("#customerSalesBox").hidden = true; $("#custSaleBtn").hidden = true; $("#customerDelete").hidden = true;
      $("#customerSaveBtn").textContent = "Add person";
    }
    openDlg($("#customerDialog"));
    if (!id) setTimeout(() => custForm.elements.name.focus(), 80);
  }
  async function saveCustomer(ev) {
    ev.preventDefault();
    const msg = $("#customerMsg"), name = custForm.elements.name.value.trim();
    if (!name) { say(msg, "Type their name."); return; }
    const btn = $("#customerSaveBtn"); btn.disabled = true;
    try {
      const saved = await DB.saveCustomer({ id: S.openCustomerId || undefined, name: name.slice(0, 80), phone: custForm.elements.phone.value.trim().slice(0, 40), notes: custForm.elements.notes.value.trim().slice(0, 500) });
      msg.textContent = "";
      toast(S.openCustomerId ? "Saved." : name + " added.");
      if (saved && saved.id) S.openCustomerId = saved.id;
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btn.disabled = false; }
  }

  // ---------------------------------------------- one price for a whole type ("all 2.5k sell for $20, we pay $10")
  // A type's price is the price its products have (the most common one if they differ); new products of that type take it.
  function typePrices(k) {
    const ps = S.products.filter((p) => kindKey(p.kind) === k);
    const common = (vals) => { const m = new Map(); vals.forEach((v) => m.set(v, (m.get(v) || 0) + 1)); let best = null, n = 0; m.forEach((c, v) => { if (c > n) { n = c; best = v; } }); return { value: best, one: m.size === 1 }; };
    const pr = common(ps.map((p) => cents(p.price))), withCost = ps.filter((p) => p.cost != null), co = common(withCost.map((p) => cents(p.cost)));
    return { ps, price: pr.value, cost: co.value, priceSame: ps.length > 0 && pr.one, costSame: ps.length > 0 && withCost.length === ps.length && co.one };
  }
  const typeForm = $("#typeForm");
  function openTypePrice(k) {
    const t = typePrices(k);
    if (!t.ps.length) return;
    S.typeKey = k;
    const label = String(t.ps[0].kind || "").trim();
    typeForm.reset(); $("#typeMsg").textContent = "";
    $("#typeTitle").textContent = "Price for all " + label;
    const f = typeForm.elements;
    if (t.price != null) f.price.value = (t.price / 100).toFixed(2);
    if (t.cost != null) f.cost.value = (t.cost / 100).toFixed(2);
    const n = t.ps.length;
    $("#typeHint").textContent = (n === 1 ? "Sets it for the 1 product in " + label : "Sets it for all " + n + " products in " + label) + ". New " + label + " products get it too."
      + (!t.priceSame || (t.cost != null && !t.costSame) ? " Right now they don't all match; saving gives every one these prices." : "")
      + " Sales already made keep their prices.";
    updateTypeProfit();
    openDlg($("#typeDialog"));
  }
  function updateTypeProfit() {
    const f = typeForm.elements, line = $("#typeProfit");
    const cost = toCents(f.cost.value, { allowZero: true, max: 1e9 }), price = toCents(f.price.value, { allowZero: true, max: 1e9 });
    line.className = "profit-line";
    if (!f.cost.value.trim() || cost == null || price == null) { line.textContent = f.cost.value.trim() ? "" : "Type what you pay for one to see your profit."; return; }
    const each = price - cost, t = typePrices(S.typeKey), count = t.ps.reduce((a, p) => a + num(p.in_stock), 0);
    line.classList.add(each < 0 ? "neg" : "pos");
    line.textContent = (each < 0 ? `You lose ${money(-each / 100)} on each one.` : `Profit: ${money(each / 100)} on each one (${pctText(each, price)} of the price).`)
      + (count > 1 && each > 0 ? ` ${money((each * count) / 100)} on the ${count} you have.` : "");
  }
  async function saveTypePrice(ev) {
    ev.preventDefault();
    const msg = $("#typeMsg"), f = typeForm.elements, t = typePrices(S.typeKey);
    if (!t.ps.length) { closeDlg($("#typeDialog")); return; }
    const price = toCents(f.price.value, { allowZero: true, max: 1e9 });
    if (price == null) { say(msg, "Type what you sell one for, like 20 or 20.00."); return; }
    const costTxt = f.cost.value.trim(), cost = costTxt ? toCents(costTxt, { allowZero: true, max: 1e9 }) : null;
    if (costTxt && cost == null) { say(msg, "Type what you pay for one, like 10 or 10.00 (or leave it empty)."); return; }
    const body = { price: centsToNum(price) };
    if (cost != null) body.cost = centsToNum(cost);
    const btn = $("#typeSaveBtn"); btn.disabled = true;
    try {
      for (const kind of new Set(t.ps.map((p) => p.kind))) await DB.setTypePrice(kind, body);   // each spelling of the type ("2.5k", "2.5K")
      msg.textContent = "";
      closeDlg($("#typeDialog"));
      const label = String(t.ps[0].kind || "").trim();
      toast(`All ${label} now sell for ${money(price / 100)}` + (cost != null ? ` (you pay ${money(cost / 100)}).` : "."));
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btn.disabled = false; }
  }
  // adding a product: fill in its type's price and cost (unless you've typed your own)
  function fillFromType() {
    if (S.openProductId) return;
    const f = prodForm.elements, k = kindKey(f.kind.value.trim());
    const t = k === "-" ? null : typePrices(k);
    [["price", t && t.price], ["cost", t && t.cost]].forEach(([n, v]) => {
      const el = f[n], auto = el.dataset.auto || "";
      if (el.value.trim() && el.value !== auto) return;              // typed by hand: keep it
      el.value = v == null ? "" : (v / 100).toFixed(2);
      el.dataset.auto = el.value;
    });
  }

  // ---------------------------------------------- one product: add or change it
  const prodForm = $("#productForm");
  function fillProduct(id) {
    const p = S.products.find((x) => x.id === id);
    if (!p) { closeDlg($("#productDialog")); return false; }
    S.openProductId = id;
    $("#productTitle").textContent = productLabel(p);
    $("#productStats").hidden = false;
    const left = $("#prodLeft"); left.textContent = String(num(p.in_stock)); left.className = stockState(p) === "out" ? "neg" : stockState(p) === "low" ? "warn" : "";
    $("#prodSold").textContent = qtyText(p.sold);
    $("#prodWorth").textContent = money(Math.round(num(p.price) * 100) * num(p.in_stock) / 100);
    if (!(document.activeElement && prodForm.contains(document.activeElement) && document.activeElement.tagName === "INPUT")) {
      const f = prodForm.elements;
      f.name.value = p.name; f.kind.value = p.kind || ""; f.price.value = num(p.price).toFixed(2); f.in_stock.value = String(num(p.in_stock)); f.notes.value = p.notes || "";
      f.cost.value = p.cost == null ? "" : num(p.cost).toFixed(2);
    }
    updateProdProfit();
    $("#productSaveBtn").textContent = "Save changes";
    $("#productDelete").hidden = false;
    $("#prodSaleBtn").hidden = num(p.in_stock) <= 0;
    return true;
  }
  function openProduct(id) {
    prodForm.reset(); $("#productMsg").textContent = "";
    prodForm.elements.price.dataset.auto = ""; prodForm.elements.cost.dataset.auto = "";
    const kinds = Array.from(new Set(S.products.map((x) => String(x.kind || "").trim()).filter(Boolean)));
    $("#kindNames").innerHTML = kinds.map((k) => `<option value="${esc(k)}"></option>`).join("");
    if (id) { if (!fillProduct(id)) return; }
    else {
      S.openProductId = "";
      $("#productTitle").textContent = "Add a product";
      $("#productStats").hidden = true; $("#productDelete").hidden = true; $("#prodSaleBtn").hidden = true;
      $("#productSaveBtn").textContent = "Add product";
      prodForm.elements.in_stock.value = "0";
      updateProdProfit();
      if (S.kindFilter !== "all" && S.kindFilter !== "-") { const k = kinds.find((x) => kindKey(x) === S.kindFilter); if (k) prodForm.elements.kind.value = k; }
      fillFromType(); updateProdProfit();
    }
    openDlg($("#productDialog"));
    if (!id) setTimeout(() => prodForm.elements.name.focus(), 80);
  }
  // under the cost and price: what you make on each one (and on what's in stock)
  function updateProdProfit() {
    const f = prodForm.elements, line = $("#prodProfit");
    const cost = toCents(f.cost.value, { allowZero: true, max: 1e9 }), price = toCents(f.price.value, { allowZero: true, max: 1e9 });
    const p = S.openProductId ? S.products.find((x) => x.id === S.openProductId) : null;
    const later = p && num(p.sold) && p.cost != null ? " Changing the cost doesn't change sales already made." : "";
    line.className = "profit-line";
    if (!f.cost.value.trim()) { line.textContent = "Type what you pay for one to see your profit." + (p && num(p.sold) ? " Its earlier sales will use it too." : ""); return; }
    if (cost == null || price == null) { line.textContent = ""; return; }
    const each = price - cost, count = wholeCount(f.in_stock.value) || 0;
    line.classList.add(each < 0 ? "neg" : "pos");
    line.textContent = (each < 0 ? `You lose ${money(-each / 100)} on each one.` : `Profit: ${money(each / 100)} on each one (${pctText(each, price)} of the price).`)
      + (count > 1 && each > 0 ? ` ${money((each * count) / 100)} on the ${count} you have.` : "") + later;
  }
  const wholeCount = (v) => { const t = String(v == null ? "" : v).trim().replace(/,/g, ""); return /^\d+$/.test(t) && Number(t) < 1e6 ? Number(t) : null; };
  function stepStock(by) {
    const f = prodForm.elements.in_stock, n = wholeCount(f.value);
    f.value = String(Math.max(0, (n == null ? 0 : n) + by));
    updateProdProfit();
  }
  async function saveProduct(ev) {
    ev.preventDefault();
    const msg = $("#productMsg"), f = prodForm.elements, name = f.name.value.trim(), kind = f.kind.value.trim();
    if (!name) { say(msg, "Type the product's name."); return; }
    const price = toCents(f.price.value, { allowZero: true, max: 1e9 });
    if (price == null) { say(msg, "Type the price, like 30 or 30.00."); return; }
    const costTxt = f.cost.value.trim(), cost = costTxt ? toCents(costTxt, { allowZero: true, max: 1e9 }) : null;
    if (costTxt && cost == null) { say(msg, "Type what you pay for one, like 20 or 20.00 (or leave it empty)."); return; }
    const count = wholeCount(f.in_stock.value);
    if (count == null) { say(msg, "Type how many you have, as a whole number (like 12)."); return; }
    const same = findByNameKind(name, kind);
    if (same && same.id !== S.openProductId) { say(msg, `"${productLabel(same)}" is already in Stock. Open it from the list to change it.`); return; }
    const btn = $("#productSaveBtn"); btn.disabled = true;
    try {
      const saved = await DB.saveProduct({ id: S.openProductId || undefined, name: name.slice(0, 80), kind: kind.slice(0, 40), price: centsToNum(price), cost: cost == null ? null : centsToNum(cost), in_stock: count, notes: f.notes.value.trim().slice(0, 300) });
      msg.textContent = "";
      const label = kind ? name + " - " + kind : name;
      toast(S.openProductId ? "Saved." : `${label} added to Stock (${count} in stock).`);
      if (saved && saved.id) S.openProductId = saved.id;
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btn.disabled = false; }
  }

  // ---------------------------------------------- paste a list of products
  // A line is "name - type - price - how many" (type and how many optional), or spreadsheet columns.
  // "Dragonfruit blue razz - 22k- $30", "Skywalker og - Cart - $25 - 8", "Mango ice	20	5"
  const importForm = $("#importForm");
  const QTY_RES = [/^(?:x|qty|stock|count|left)\s*[:=]?\s*(\d[\d,]*)$/i, /^(\d[\d,]*)\s*(?:x|left|in stock|pcs?|units?|qty|count)$/i];
  const PRICE_RE = /^\$\s*(\d[\d,]*(?:\.\d{1,2})?)$|^(\d[\d,]*(?:\.\d{1,2})?)\s*\$$/;
  const PLAIN_RE = /^\d[\d,]*(?:\.\d{1,2})?$/;
  // what you pay for one: "cost $20", "cost: 20", "paid $18.50", "$20 cost"
  const COST_RES = [/^(?:our\s+)?(?:cost|costs|paid|buy|bought(?:\s+for)?)\s*[:=]?\s*\$?\s*([\d,.]+)\s*\$?$/i, /^\$?\s*([\d,.]+)\s*\$?\s*(?:cost|to buy)$/i];
  function parseLine(raw) {
    const line = raw.replace(/^\s*(?:[•*·]|\d+[.)])\s+/, "").replace(/^\s*[-–—]\s+/, "").trim();
    if (!line) return null;
    const parts = (line.includes("\t") ? line.split("\t") : line.includes("|") ? line.split("|") : line.split(/\s+[-–—]+\s*|\s*[-–—]+\s+|\s*[-–—]+(?=\$)/))
      .map((x) => x.trim()).filter(Boolean);
    const name = parts.shift() || "";
    const hasDollar = parts.some((x) => PRICE_RE.test(x));
    let price = null, qty = null, cost = null, error = "", plain = "";
    const kinds = [];
    for (const part of parts) {
      if (error) break;
      const pm = PRICE_RE.exec(part), qm = QTY_RES.map((re) => re.exec(part)).find(Boolean), cm = COST_RES.map((re) => re.exec(part)).find(Boolean);
      if (cm) {
        if (cost != null) error = "it has two costs";
        else if ((cost = toCents(cm[1], { allowZero: true, max: 1e9 })) == null) error = `check the cost "${part}" (like cost $20)`;
      } else if (pm) {
        if (price != null) error = "it has two prices (write what you pay like cost $20)";
        else if ((price = toCents(pm[1] || pm[2], { allowZero: true, max: 1e9 })) == null) error = `check the price "${part}"`;
      } else if (qm) {
        if (qty != null) error = "it has two counts";
        else if ((qty = wholeCount(qm[1])) == null) error = `check the count "${part}"`;
      } else if (PLAIN_RE.test(part)) {
        if (!hasDollar && price == null) { price = toCents(part, { allowZero: true, max: 1e9 }); plain = part; }
        else if (qty == null && wholeCount(part) != null) qty = wholeCount(part);
        else error = `"${part}" doesn't look like a price or a count`;
      } else if (/^(?:our\s+)?(?:cost|costs|paid)\b/i.test(part)) error = `check the cost "${part}" (like cost $20)`;
      else if (/^\$|\$$/.test(part)) error = `check the price "${part}" (like $30 or $12.50)`;
      else kinds.push(part);
    }
    const kind = kinds.join(" - ");
    if (!error && name.length > 80) error = "the name is too long (80 letters at most)";
    if (!error && kind.length > 40) error = "the type is too long (40 letters at most)";
    return { name, kind, price, qty, cost, error, plain };
  }
  function readImport() {
    const mode = getRadio(importForm, "mode") === "set" ? "set" : "add";
    const bad = [], merged = new Map();
    String(importForm.elements.list.value || "").split(/\r?\n/).forEach((raw, i) => {
      const r = parseLine(raw);
      if (!r) return;
      const existing = findByNameKind(r.name, r.kind);
      // the type has a price: "Blue razz - 2.5k - 10" means 10 of them at the 2.5k price
      const t = r.error || !lc(r.kind) ? null : typePrices(kindKey(r.kind));
      if (t && t.price != null) {
        if (r.plain && r.qty == null && wholeCount(r.plain) != null) { r.qty = wholeCount(r.plain); r.price = null; }
        if (r.price == null && !existing) { r.price = t.price; r.typePrice = true; }
        if (r.cost == null && !existing && t.cost != null) r.cost = t.cost;
      }
      if (!r.error && r.price == null && !existing) r.error = "no price (like $30)";
      if (r.error) { bad.push({ n: i + 1, raw: raw.trim(), error: r.error }); return; }
      const key = lc(r.name) + "|" + lc(r.kind), was = merged.get(key);
      if (was) {                                         // the same product twice in the list: one row
        if (r.price != null) was.price = r.price;
        if (r.cost != null) was.cost = r.cost;
        if (r.qty != null) was.qty = mode === "add" && was.qty != null ? was.qty + r.qty : r.qty;
      } else merged.set(key, Object.assign(r, { existing }));
    });
    return { mode, bad, rows: Array.from(merged.values()) };
  }
  function updateImport() {
    const { mode, bad, rows } = readImport();
    const newN = rows.filter((r) => !r.existing).length, updN = rows.length - newN;
    $("#importPreview").innerHTML = bad.map((b) => `<li class="bad"><div class="grow"><div class="title">Line ${b.n}: ${esc(b.error)}</div><div class="sub">${esc(b.raw)}</div></div></li>`).join("")
      + rows.map((r) => {
        const label = r.kind ? r.name + " - " + r.kind : r.name, ex = r.existing;
        const priceC = r.price != null ? r.price : cents(ex.price), costC = r.cost != null ? r.cost : ex && ex.cost != null ? cents(ex.cost) : null;
        const priceTxt = money(priceC / 100) + (r.typePrice ? " (" + r.kind + " price)" : "") + (costC == null ? "" : " · cost " + money(costC / 100) + " · " + (priceC - costC < 0 ? "loses " + money((costC - priceC) / 100) : "profit " + money((priceC - costC) / 100)));
        let countTxt;
        if (!ex) countTxt = (r.qty || 0) + " in stock";
        else if (r.qty == null) countTxt = "count stays " + num(ex.in_stock);
        else countTxt = "count " + num(ex.in_stock) + " → " + (mode === "add" ? num(ex.in_stock) + r.qty : r.qty);
        return `<li><div class="grow"><div class="title">${esc(label)}</div><div class="sub">${esc(priceTxt + " · " + countTxt)}</div></div>
          <span class="status ${ex ? "part" : "paid"}">${ex ? "Update" : "New"}</span></li>`;
      }).join("");
    const parts = [];
    if (newN) parts.push(newN === 1 ? "1 new product" : newN + " new products");
    if (updN) parts.push(updN === 1 ? "1 already in Stock (updated)" : updN + " already in Stock (updated)");
    if (bad.length) parts.push(bad.length === 1 ? "1 line to fix (in red)" : bad.length + " lines to fix (in red)");
    $("#importCount").textContent = parts.join(" · ");
    $("#importBtn").textContent = rows.length && !bad.length ? (rows.length === 1 ? "Add 1 to Stock" : "Add " + rows.length + " to Stock") : "Add to Stock";
    return { mode, bad, rows };
  }
  function openImport() {
    importForm.reset(); setRadio(importForm, "mode", "add");
    $("#importMsg").textContent = "";
    updateImport();
    openDlg($("#importDialog"));
    setTimeout(() => importForm.elements.list.focus(), 80);
  }
  async function doImport(ev) {
    ev.preventDefault();
    const msg = $("#importMsg"), { mode, bad, rows } = updateImport();
    if (bad.length) { say(msg, bad.length === 1 ? "Fix the line in red first." : "Fix the lines in red first."); return; }
    if (!rows.length) { say(msg, "Paste at least one product."); return; }
    const btn = $("#importBtn"); btn.disabled = true;
    try {
      const r = await DB.importProducts({ mode, products: rows.map((x) => ({ name: x.name, kind: x.kind, price: x.price == null ? null : centsToNum(x.price), in_stock: x.qty, cost: x.cost == null ? null : centsToNum(x.cost) })) });
      const added = r && r.added != null ? r.added : rows.filter((x) => !x.existing).length, updated = r && r.updated != null ? r.updated : rows.length - added;
      toast("Stock updated: " + [added ? added + " added" : "", updated ? updated + " updated" : ""].filter(Boolean).join(", ") + ".");
      msg.textContent = "";
      closeDlg($("#importDialog"));
      S.stockFilter = "all"; S.kindFilter = "all"; S.stockSearch = ""; $("#stockSearch").value = "";
      await refreshAll();
    } catch (err) { say(msg, err.message); } finally { btn.disabled = false; }
  }

  // ---------------------------------------------- export: stock (spreadsheet or plain text) and the price list
  const exportForm = $("#exportForm");
  const csvRows = (rows) => {
    const cell = (v) => { const s = String(v == null ? "" : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";   // the BOM makes Excel read it as UTF-8
  };
  const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "all";
  function downloadText(name, text, mime) {
    try {
      const url = URL.createObjectURL(new Blob([text], { type: mime }));
      const a = document.createElement("a");
      a.href = url; a.download = name; a.rel = "noopener"; a.style.display = "none";
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) { toast("Couldn't make the file: " + (e && e.message ? e.message : e)); return false; }
  }
  function stockCsvText(products) {
    const rows = [["Type", "Name", "Price", "Cost", "Profit each", "In stock", "Stock value"]];
    for (const p of products) {
      const priceC = cents(p.price), costC = p.cost == null ? null : cents(p.cost);
      rows.push([String(p.kind || "").trim(), p.name, (priceC / 100).toFixed(2), costC == null ? "" : (costC / 100).toFixed(2),
        costC == null ? "" : ((priceC - costC) / 100).toFixed(2), String(num(p.in_stock)), ((priceC * num(p.in_stock)) / 100).toFixed(2)]);
    }
    return csvRows(rows);
  }
  function pricesCsvText(products) {
    const rows = [["Type", "Name", "Price"]];
    for (const p of products) rows.push([String(p.kind || "").trim(), p.name, (cents(p.price) / 100).toFixed(2)]);
    return csvRows(rows);
  }
  function stockPlainText(products, label) {
    const units = products.reduce((a, p) => a + num(p.in_stock), 0);
    const worthC = products.reduce((a, p) => a + cents(p.price) * num(p.in_stock), 0);
    const out = products.filter((p) => stockState(p) === "out"), low = products.filter((p) => stockState(p) === "low");
    const L = [];
    L.push("WOP TRACKER — STOCK" + (label ? " (" + label + ")" : ""));
    L.push(toDate(today()).toLocaleDateString("en-CA", { weekday: "long", year: "numeric", month: "long", day: "numeric" }));
    L.push(products.length + (products.length === 1 ? " product" : " products") + " · " + units + " in stock · worth " + money(worthC / 100));
    if (out.length) L.push("OUT OF STOCK: " + out.map((p) => p.name).join(", "));
    if (low.length) L.push("RUNNING LOW: " + low.map((p) => p.name).join(", "));
    L.push("");
    const groups = new Map();
    products.forEach((p) => { const k = kindKey(p.kind); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
    groups.forEach((ps) => {
      L.push((String(ps[0].kind || "").trim() || "No type").toUpperCase());
      ps.forEach((p) => {
        const st = stockState(p);
        L.push("  " + p.name + " — " + money(p.price) + " — " + num(p.in_stock) + " left" + (st === "out" ? "  [OUT OF STOCK]" : st === "low" ? "  [running low]" : ""));
      });
      L.push("");
    });
    return L.join("\r\n");
  }
  // what the export dialog's choices add up to
  function exportSelection() {
    const scope = $("#exportScope").value || "all";
    let products = stockSorted(), label = "";
    if (scope === "out") { products = products.filter((p) => stockState(p) === "out"); label = "Out of stock"; }
    else if (scope === "low") { products = products.filter((p) => stockState(p) === "low"); label = "Running low"; }
    else if (scope.indexOf("kind:") === 0) {
      const k = scope.slice(5);
      products = products.filter((p) => kindKey(p.kind) === k);
      label = String((products[0] && products[0].kind) || "").trim() || "No type";
    }
    return { scope, products, label, display: label || "Everything" };
  }
  function updateExportHint() {
    const { products, display } = exportSelection();
    const fmt = getRadio(exportForm, "format") || "csv";
    const units = products.reduce((a, p) => a + num(p.in_stock), 0);
    $("#exportHint").textContent = !products.length ? "There's nothing in " + display.toLowerCase() + " to export."
      : display + ": " + products.length + (products.length === 1 ? " product" : " products") + ", " + units + " in stock. "
        + (fmt === "csv" ? "A spreadsheet with price, cost and how many." : "A plain-text list to read or paste; anything out of stock is marked.");
  }
  function openExport() {
    exportForm.reset(); setRadio(exportForm, "format", "csv");
    $("#exportMsg").textContent = "";
    const groups = new Map();
    stockSorted().forEach((p) => { const k = kindKey(p.kind); if (!groups.has(k)) groups.set(k, String(p.kind || "").trim() || "No type"); });
    const outN = S.products.filter((p) => stockState(p) === "out").length, lowN = S.products.filter((p) => stockState(p) === "low").length;
    let opts = `<option value="all">Everything (${S.products.length})</option>`;
    if (outN) opts += `<option value="out">Out of stock (${outN})</option>`;
    if (lowN) opts += `<option value="low">Running low (${lowN})</option>`;
    groups.forEach((label, k) => {
      const n = S.products.filter((p) => kindKey(p.kind) === k).length;
      opts += `<option value="kind:${esc(k)}">${esc(label)} (${n})</option>`;
    });
    $("#exportScope").innerHTML = opts;
    let want = "all";
    if (S.stockFilter === "out" && outN) want = "out";
    else if (S.stockFilter === "low" && lowN) want = "low";
    else if (S.kindFilter !== "all" && groups.has(S.kindFilter)) want = "kind:" + S.kindFilter;
    $("#exportScope").value = want;
    updateExportHint();
    openDlg($("#exportDialog"));
  }
  function doExport(ev) {
    ev.preventDefault();
    const msg = $("#exportMsg"), { products, label, display } = exportSelection();
    const fmt = getRadio(exportForm, "format") || "csv";
    if (!products.length) { say(msg, "There's nothing to export there."); return; }
    const base = "stock-" + slugify(display) + "-" + today();
    const ok = fmt === "csv"
      ? downloadText(base + ".csv", stockCsvText(products), "text/csv;charset=utf-8")
      : downloadText(base + ".txt", stockPlainText(products, label), "text/plain;charset=utf-8");
    if (!ok) return;
    msg.textContent = "";
    closeDlg($("#exportDialog"));
    toast("Exported " + (products.length === 1 ? "1 product" : products.length + " products") + " (" + (fmt === "csv" ? "spreadsheet" : "plain text") + ").");
  }
  function exportPrices() {
    const list = pricesSorted(pricesFiltered());
    if (!list.length) { toast(S.products.length ? "Nothing to export there." : "Nothing in Stock yet."); return; }
    if (downloadText("price-list-" + today() + ".csv", pricesCsvText(list), "text/csv;charset=utf-8"))
      toast("Exported " + (list.length === 1 ? "1 price" : list.length + " prices") + ".");
  }

  // ------------------------------------------------------------------ events
  const actions = {
    prevMonth: () => { S.month = addMonths(S.month, -1); load(false, true); },
    nextMonth: () => { S.month = addMonths(S.month, 1); load(false, true); },
    newSale: () => openSaleForm(null),
    newCustomer: () => openCustomer(null),
    newProduct: () => openProduct(null),
    importProducts: () => openImport(),
    exportStock: () => openExport(),
    exportPrices: () => exportPrices(),
    stockMinus: () => stepStock(-1),
    stockPlus: () => stepStock(1),
    newSaleForProduct: () => { const p = S.products.find((x) => x.id === S.openProductId); if (p) openSaleForm(null, "", p); },
    deleteProduct: async () => {
      const p = S.products.find((x) => x.id === S.openProductId);
      if (!p || !confirm(`Delete "${productLabel(p)}" from Stock? Sales that already have it keep it.`)) return;
      try { await DB.deleteProduct(p.id); S.openProductId = ""; closeDlg($("#productDialog")); toast(productLabel(p) + " deleted from Stock."); await refreshAll(); }
      catch (err) { say($("#productMsg"), err.message); }
    },
    newSaleForCustomer: () => openSaleForm(null, custForm.elements.name.value.trim()),
    peopleOwing: () => { S.peopleFilter = "owing"; S.peopleSearch = ""; $("#peopleSearch").value = ""; goTab("people"); },
    addItemRow: () => { $("#itemRows").insertAdjacentHTML("beforeend", itemRowHtml(null)); updateSaleForm(); const rows = $$("#itemRows .item-row"); $('[data-f="name"]', rows[rows.length - 1]).focus(); },
    removeItemRow: (b) => { if ($$("#itemRows .item-row").length > 1) { b.closest(".item-row").remove(); updateSaleForm(); } },
    closeDialog: (b) => closeDlg(b.closest("dialog")),
    typePrice: (b) => openTypePrice(b.dataset.kind),
    editSale: () => { if (S.sale) openSaleForm(S.sale); },
    openSaleCustomer: () => { if (S.sale) openCustomer(S.sale.customer_id); },
    payRest: () => { if (S.sale) addPayment(Math.round(num(S.sale.owed) * 100)); },
    deletePayment: async (b) => {
      const p = S.salePayments.find((x) => x.id === b.dataset.id);
      if (!p || !confirm(`Remove the ${money(p.amount)} payment from ${shortDay(p.paid_on)}? It will be owed again.`)) return;
      try { await DB.deletePayment(p.id); toast("Payment removed."); await refreshAll(); } catch (err) { say($("#payMsg"), err.message); }
    },
    deleteSale: async () => {
      const s = S.sale;
      if (!s || !confirm(`Delete this sale to ${s.customer_name} (${money(s.total)}: ${s.items_text})? Its payments are deleted too. This can't be undone.`)) return;
      try {
        await DB.deleteSale(s.id);
        S.openSaleId = "";                                 // its page is closing: don't try to refresh it
        closeDlg($("#saleDialog"));
        $$(`[data-sale="${CSS.escape(s.id)}"]`).forEach((li) => li.classList.add("out"));
        toast("Sale deleted.");
        setTimeout(refreshAll, REDUCE ? 0 : 300);
      } catch (err) { toast(err.message); }
    },
    deleteCustomer: async () => {
      const c = S.customers.find((x) => x.id === S.openCustomerId);
      if (!c || !confirm(`Delete ${c.name} from People?`)) return;
      try { await DB.deleteCustomer(c.id); S.openCustomerId = ""; closeDlg($("#customerDialog")); toast(c.name + " deleted."); await refreshAll(); }
      catch (err) { say($("#customerMsg"), err.message); }
    },
    signout: async () => { await DB.signOut(); S.loadedOnce = false; $$("dialog[open]").forEach((d) => d.close()); show("#signin"); $("#signinMsg").textContent = ""; },
    retry: () => load(true),
    checkUpdate: async () => { if (UPD) showUpdate(await UPD.checkUpdate()); },
    installUpdate: () => { if (UPD) UPD.installUpdate(); },
    toggleTheme: () => applyTheme(isDark(theme()) ? "light" : "dark", true),
  };
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-action]");
    if (a && actions[a.dataset.action]) { ev.preventDefault(); actions[a.dataset.action](a); return; }
    const tab = ev.target.closest("[data-tab]");
    if (tab) { goTab(tab.dataset.tab); return; }
    const sale = ev.target.closest("[data-sale]");
    if (sale) { openSale(sale.dataset.sale); return; }
    const person = ev.target.closest("[data-customer]");
    if (person) { openCustomer(person.dataset.customer); return; }
    const product = ev.target.closest("li[data-product]");
    if (product) openProduct(product.dataset.product);
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches("li[data-sale], li[data-customer], li[data-product]")) ev.target.click(); });
  $("#saleSearch").addEventListener("input", (ev) => { S.search = ev.target.value; renderSales(false); });
  $("#statusFilter").addEventListener("change", (ev) => { S.status = ev.target.value; renderSales(true); });
  $("#sellerFilter").addEventListener("change", (ev) => { S.seller = ev.target.value; renderSales(true); });
  $("#peopleSearch").addEventListener("input", (ev) => { S.peopleSearch = ev.target.value; renderPeople(false); });
  $("#peopleFilter").addEventListener("change", (ev) => { S.peopleFilter = ev.target.value; renderPeople(true); });
  $("#stockSearch").addEventListener("input", (ev) => { S.stockSearch = ev.target.value; renderStock(false); });
  $("#stockFilter").addEventListener("change", (ev) => { S.stockFilter = ev.target.value; renderStock(true); });
  $("#kindFilter").addEventListener("change", (ev) => { S.kindFilter = ev.target.value; renderStock(true); });
  $("#priceSearch").addEventListener("input", (ev) => { S.priceSearch = ev.target.value; renderPrices(false); });
  $("#priceType").addEventListener("change", (ev) => { S.priceType = ev.target.value; renderPrices(true); });
  $("#priceSort").addEventListener("change", (ev) => { S.priceSort = ev.target.value; LS.set("wt_psort", S.priceSort); renderPrices(true); });
  exportForm.addEventListener("input", updateExportHint);
  exportForm.addEventListener("change", updateExportHint);
  exportForm.addEventListener("submit", doExport);
  prodForm.addEventListener("submit", saveProduct);
  prodForm.addEventListener("input", (ev) => { if (ev.target.name === "kind") fillFromType(); updateProdProfit(); });
  typeForm.addEventListener("input", updateTypeProfit);
  typeForm.addEventListener("submit", saveTypePrice);
  $("#profitPeriod").addEventListener("change", (ev) => { S.profitPeriod = ev.target.value; LS.set("wt_pperiod", S.profitPeriod); renderProfits(true); });
  $("#profitView").addEventListener("change", (ev) => { if (ev.target.name === "pview") { S.profitView = ev.target.value; renderProfits(true); } });
  importForm.addEventListener("input", updateImport);
  importForm.addEventListener("change", updateImport);
  importForm.addEventListener("submit", doImport);
  $("#themeSeg").addEventListener("change", (ev) => { if (ev.target.name === "theme") applyTheme(ev.target.value, true); });
  saleForm.addEventListener("input", async (ev) => {
    // picking something from Stock links the item to it and fills in its price; another item sold before fills in its
    // last price (only if the price is still empty)
    if (ev.target.dataset && ev.target.dataset.f === "name") {
      const row = ev.target.closest(".item-row"), price = $('[data-f="price"]', row), pr = findProduct(ev.target.value);
      if (pr) { if (row.dataset.pid !== pr.id) { row.dataset.pid = pr.id; price.value = num(pr.price).toFixed(2); } }
      else {
        row.dataset.pid = "";
        const mem = await itemMemory(), it = mem.get(ev.target.value.trim().toLowerCase());
        if (it && !price.value) price.value = num(it.unit_price).toFixed(2);
      }
    }
    updateSaleForm();
  });
  saleForm.addEventListener("change", updateSaleForm);
  saleForm.addEventListener("submit", saveSaleForm);
  payForm.addEventListener("submit", (ev) => { ev.preventDefault(); addPayment(toCents(payForm.elements.amount.value)); });
  custForm.addEventListener("submit", saveCustomer);
  $("#signinForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const f = ev.target, btn = f.querySelector("button"); btn.disabled = true;
    $("#signinMsg").textContent = "";
    try { await DB.signIn(f.elements.user.value, f.elements.password.value); f.elements.password.value = ""; loadingScreen(); await load(true); }
    catch (err) { say($("#signinMsg"), err.message); } finally { btn.disabled = false; }
  });
  $("#pwForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const m = $("#pwMsg"); m.className = "msg";
    try { await DB.changePassword(ev.target.elements.pw.value); ev.target.reset(); m.className = "msg ok"; say(m, "Password changed."); }
    catch (err) { say(m, err.message); }
  });

  // the others' changes show up when you come back to the app, and every minute while it's open
  const busy = () => !!document.querySelector("dialog[open]");
  window.cgBusy = busy;   // update.js won't reload the page while a form is open
  document.addEventListener("visibilitychange", () => { if (!document.hidden && DB.signedIn() && S.loadedOnce && !busy()) load(false); });
  setInterval(() => { if (!document.hidden && DB.signedIn() && S.loadedOnce && !busy()) load(false); }, 60 * 1000);

  // for the automatic tests: the money maths
  window.__wt = { toCents, lineCents, parseLine };
  showTheme(false);
  start();
})();

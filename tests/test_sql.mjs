// Runs the real supabase/*.sql files on PGlite (Postgres in WebAssembly) and checks the Wop Tracker rules: totals,
// what's owed, payments, the members-only lock, acting as a signed-in person exactly like Supabase does.
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");
let ok = 0, bad = 0;
const check = (label, cond) => { cond ? (ok++, console.log("  PASS", label)) : (bad++, console.log("  FAIL", label)); };
const sql = (f) => fs.readFileSync(path.join(ROOT, "supabase", f), "utf8");

const db = new PGlite();
await db.exec(fs.readFileSync(path.join(HERE, "supabase_stubs.sql"), "utf8"));
const U = { james: "11111111-1111-4111-8111-111111111111", omar: "22222222-2222-4222-8222-222222222222", akbar: "33333333-3333-4333-8333-333333333333" };
for (const [n, id] of Object.entries(U)) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, n + "@cgbudgeting.app"]);

console.log("setup");
try { await db.exec(sql("01_setup.sql")); await db.exec(sql("01_setup.sql")); check("01_setup.sql runs, and runs again safely", true); }
catch (e) { check("01_setup.sql runs: " + e.message, false); process.exit(1); }
await db.exec(sql("02_add_members.sql")); await db.exec(sql("02_add_members.sql"));
check("02_add_members.sql adds every login once", (await db.query("select name from public.members order by name")).rows.map((r) => r.name).join(",") === "Akbar,James,Omar");
const stranger = "44444444-4444-4444-8444-444444444444";
await db.query("insert into auth.users (id, email) values ($1, 'stranger@x.com')", [stranger]);

async function as(uid, q, params = []) {
  try {
    return await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || ""]);
      await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
      const r = await tx.query(q, params);
      return { ok: true, rows: r.rows, affected: r.affectedRows };
    });
  } catch (e) { return { ok: false, error: e.message }; }
}
const saveSale = (uid, p) => as(uid, "select public.save_sale($1::jsonb) as id", [JSON.stringify(p)]);
const sale = async (id) => (await as(U.james, "select * from public.sale_summary where id = $1", [id])).rows[0];
const n = (v) => Number(v);
const today = new Date().toISOString().slice(0, 10);

console.log("selling");
let r = await saveSale(U.omar, { customer_name: "Jordan", sold_on: today, items: [{ name: "Blue Wop", qty: 2, unit_price: 15 }, { name: "Red Wop", qty: 1, unit_price: 20 }], upfront_amount: 50, upfront_method: "cash" });
check("a sale with two items, paid in full up front", r.ok);
const s1 = r.rows[0].id;
let s = await sale(s1);
check("its total is 2 x 15 + 20 = 50, paid 50, owes 0", n(s.total) === 50 && n(s.paid) === 50 && n(s.owed) === 0);
check("the items read 'Blue Wop x2, Red Wop'", s.items_text === "Blue Wop x2, Red Wop");
check("a new customer 'Jordan' was made, and Omar is the seller", s.customer_name === "Jordan" && s.sold_by === U.omar);
const pay1 = (await as(U.omar, "select * from public.payments where sale_id = $1", [s1])).rows[0];
check("the up-front payment is recorded on the sale day, as cash, received by the seller", pay1 && n(pay1.amount) === 50 && pay1.method === "cash" && pay1.received_by === U.omar);

r = await saveSale(U.james, { customer_name: "  jordan ", items: [{ name: "Blue Wop", qty: 3, unit_price: 15 }], due_on: "2099-01-01" });
check("selling to ' jordan ' again uses the same customer (no duplicate)", r.ok && (await sale(r.rows[0].id)).customer_id === s.customer_id);
const s2 = r.rows[0].id;
s = await sale(s2);
check("nothing paid: owes the full 45", n(s.total) === 45 && n(s.paid) === 0 && n(s.owed) === 45);

r = await saveSale(U.akbar, { customer_name: "Sam", items: [{ name: "Big Wop", qty: 1, unit_price: 100 }], upfront_amount: 40, upfront_method: "etransfer" });
const s3 = r.rows[0].id;
s = await sale(s3);
check("paid part up front (40 of 100 by e-transfer): owes 60", r.ok && n(s.paid) === 40 && n(s.owed) === 60);

console.log("paying later");
r = await as(U.james, "insert into public.payments (sale_id, amount, method) values ($1, 20, 'cash')", [s2]);
check("Jordan pays 20 towards the 45", r.ok && n((await sale(s2)).owed) === 25);
r = await as(U.james, "insert into public.payments (sale_id, amount) values ($1, 30)", [s2]);
check("paying 30 when only 25 is left is refused, with the amount left in the message", !r.ok && /25\.00 left/.test(r.error));
r = await as(U.james, "insert into public.payments (sale_id, amount) values ($1, 25)", [s2]);
check("paying the last 25 clears it", r.ok && n((await sale(s2)).owed) === 0);
check("a fully paid sale can't take another payment", !(await as(U.james, "insert into public.payments (sale_id, amount) values ($1, 1)", [s2])).ok);
const p20 = (await db.query("select id from public.payments where sale_id = $1 and amount = 20", [s2])).rows[0].id;
check("deleting a payment puts the money back on what's owed", (await as(U.omar, "delete from public.payments where id = $1", [p20])).affected === 1 && n((await sale(s2)).owed) === 20);
check("a payment can't be changed to more than the total", !(await as(U.omar, "update public.payments set amount = 999 where sale_id = $1", [s2])).ok);

console.log("per customer");
let c = (await as(U.akbar, "select * from public.customer_summary where name = 'Jordan'")).rows[0];
check("Jordan: 2 sales, bought 95, paid 75, owes 20", n(c.sales_count) === 2 && n(c.total) === 95 && n(c.paid) === 75 && n(c.owed) === 20);
c = (await as(U.akbar, "select * from public.customer_summary where name = 'Sam'")).rows[0];
check("Sam: 1 sale, owes 60", n(c.sales_count) === 1 && n(c.owed) === 60);

console.log("editing");
r = await saveSale(U.omar, { id: s3, customer_name: "Sam", items: [{ name: "Big Wop", qty: 1, unit_price: 90 }], note: "discount" });
s = await sale(s3);
check("lowering Sam's price to 90 keeps the 40 paid: owes 50", r.ok && n(s.total) === 90 && n(s.owed) === 50 && s.note === "discount");
check("editing doesn't add another up-front payment", (await db.query("select count(*)::int c from public.payments where sale_id = $1", [s3])).rows[0].c === 1);
r = await saveSale(U.omar, { id: s3, customer_name: "Sam", items: [{ name: "Big Wop", qty: 1, unit_price: 10 }] });
check("lowering the total below what's already paid is refused", !r.ok && /Remove a payment first/.test(r.error));
check("...and nothing changed (still 90)", n((await sale(s3)).total) === 90);

console.log("all-or-nothing");
const before = (await db.query("select (select count(*) from public.sales)::int s, (select count(*) from public.customers)::int c")).rows[0];
r = await saveSale(U.omar, { customer_name: "Brand New Person", items: [{ name: "Wop", qty: 1, unit_price: 10 }], upfront_amount: 15 });
check("paying 15 up front on a 10 sale is refused", !r.ok);
const after = (await db.query("select (select count(*) from public.sales)::int s, (select count(*) from public.customers)::int c")).rows[0];
check("...and no half-saved sale or customer was left behind", before.s === after.s && before.c === after.c);
check("a sale needs at least one item", !(await saveSale(U.omar, { customer_name: "X", items: [] })).ok);
check("a sale needs a customer name", !(await saveSale(U.omar, { customer_name: " ", items: [{ name: "Wop", qty: 1, unit_price: 5 }] })).ok);
check("an item needs a name", !(await saveSale(U.omar, { customer_name: "X", items: [{ name: "", qty: 1, unit_price: 5 }] })).ok);
check("how many must be above zero", !(await saveSale(U.omar, { customer_name: "X", items: [{ name: "Wop", qty: 0, unit_price: 5 }] })).ok);
check("a price can't be negative", !(await saveSale(U.omar, { customer_name: "X", items: [{ name: "Wop", qty: 1, unit_price: -5 }] })).ok);
check("the due date can't be before the sale date", !(await saveSale(U.omar, { customer_name: "X", sold_on: "2026-11-10", due_on: "2026-11-01", items: [{ name: "Wop", qty: 1, unit_price: 5 }] })).ok);
check("payment method must be cash / etransfer / card / other", !(await as(U.omar, "insert into public.payments (sale_id, amount, method) values ($1, 1, 'bitcoin')", [s3])).ok);
r = await saveSale(U.omar, { customer_name: "Free", items: [{ name: "Sample", qty: 1, unit_price: 0 }] });
check("a free item (price 0) is allowed and owes nothing", r.ok && n((await sale(r.rows[0].id)).owed) === 0);
r = await saveSale(U.omar, { customer_name: "Pennies", items: [{ name: "Wop", qty: 3, unit_price: 3.33 }] });
check("3 x 3.33 = 9.99 exactly (no rounding drift)", r.ok && n((await sale(r.rows[0].id)).total) === 9.99);

console.log("deleting");
check("a customer with sales can't be deleted", !(await as(U.james, "delete from public.customers where name = 'Sam'")).ok);
check("deleting a sale also removes its items and payments", (await as(U.james, "delete from public.sales where id = $1", [s3])).affected === 1
  && (await db.query("select count(*)::int c from public.payments where sale_id = $1", [s3])).rows[0].c === 0
  && (await db.query("select count(*)::int c from public.sale_items where sale_id = $1", [s3])).rows[0].c === 0);
check("then Sam (no sales left) can be deleted", (await as(U.james, "delete from public.customers where name = 'Sam'")).affected === 1);

console.log("stock");
const importP = (uid, p) => as(uid, "select public.import_products($1::jsonb) as r", [JSON.stringify(p)]);
const prod = async (name, kind) => (await db.query("select * from public.product_summary where name = $1 and kind = $2", [name, kind])).rows[0];
r = await importP(U.omar, { mode: "add", products: [
  { name: "Dragonfruit blue razz", kind: "22k", price: 30, in_stock: 10 },
  { name: "Skywalker og", kind: "Cart", price: 25, in_stock: 4 },
  { name: "Mango ice", kind: "", price: 20 }] });
check("importing a list adds 3 products", r.ok && r.rows[0].r.added === 3 && r.rows[0].r.updated === 0);
let pd = await prod("Dragonfruit blue razz", "22k");
check("Dragonfruit blue razz - 22k - $30, 10 in stock", pd && n(pd.price) === 30 && n(pd.in_stock) === 10 && n(pd.sold) === 0);
check("a product without a count starts at 0", n((await prod("Mango ice", "")).in_stock) === 0);
r = await importP(U.omar, { mode: "add", products: [{ name: " DRAGONFRUIT BLUE RAZZ ", kind: "22K", price: 32, in_stock: 5 }] });
check("importing the same product again (any capitals) updates it: price 32, count 10 + 5 = 15", r.ok && r.rows[0].r.updated === 1
  && n((pd = await prod("Dragonfruit blue razz", "22k")).in_stock) === 15 && n(pd.price) === 32);
r = await importP(U.omar, { mode: "set", products: [{ name: "Dragonfruit blue razz", kind: "22k", in_stock: 12 }] });
check("'replace the count' sets it to 12 and keeps the price when none is given", r.ok && n((pd = await prod("Dragonfruit blue razz", "22k")).in_stock) === 12 && n(pd.price) === 32);
check("the same name with another type is a different product", (await importP(U.omar, { products: [{ name: "Skywalker og", kind: "22k", price: 30, in_stock: 1 }] })).rows[0].r.added === 1);
const cnt = async () => (await db.query("select count(*)::int c from public.products")).rows[0].c;
let had = await cnt();
check("an import with a bad row saves none of it", !(await importP(U.omar, { products: [{ name: "Fine one", kind: "", price: 5 }, { name: "", price: 5 }] })).ok && (await cnt()) === had);
check("a count can't be below zero", !(await importP(U.omar, { products: [{ name: "Neg", kind: "", in_stock: -1 }] })).ok);
check("two products with the same name and type can't be added by hand",
  !(await as(U.omar, "insert into public.products (name, kind) values ('skywalker OG', 'cart')")).ok);

const dfr = pd.id, sky = (await prod("Skywalker og", "Cart")).id;
r = await saveSale(U.james, { customer_name: "Stocky", items: [{ name: "Dragonfruit blue razz - 22k", qty: 3, unit_price: 32, product_id: dfr }, { name: "Lighter", qty: 1, unit_price: 2 }] });
const st1 = r.ok && r.rows[0].id;
check("selling 3 from Stock takes the count from 12 to 9", r.ok && n((pd = await prod("Dragonfruit blue razz", "22k")).in_stock) === 9 && n(pd.sold) === 3);
check("an item typed in by hand (not from Stock) is still fine", n((await sale(st1)).total) === 98);
r = await saveSale(U.james, { customer_name: "Stocky", items: [{ name: "Skywalker og - Cart", qty: 5, unit_price: 25, product_id: sky }] });
check("selling 5 when only 4 are left is refused, with how many are left", !r.ok && /Only 4 of "Skywalker og - Cart" left/.test(r.error));
check("...and the count is still 4", n((await prod("Skywalker og", "Cart")).in_stock) === 4);
check("stock items are sold in whole numbers", !(await saveSale(U.james, { customer_name: "Stocky", items: [{ name: "Sky", qty: 1.5, unit_price: 25, product_id: sky }] })).ok);
r = await saveSale(U.james, { id: st1, customer_name: "Stocky", items: [{ name: "Dragonfruit blue razz - 22k", qty: 1, unit_price: 32, product_id: dfr }] });
check("editing the sale from 3 down to 1 puts 2 back (count 11)", r.ok && n((await prod("Dragonfruit blue razz", "22k")).in_stock) === 11);
r = await saveSale(U.james, { id: st1, customer_name: "Stocky", items: [{ name: "Dragonfruit blue razz - 22k", qty: 12, unit_price: 32, product_id: dfr }] });
check("editing it to 12 works when 11 + the 1 already in the sale are there (count 0)", r.ok && n((await prod("Dragonfruit blue razz", "22k")).in_stock) === 0);
r = await saveSale(U.james, { customer_name: "Other", items: [{ name: "Dragonfruit blue razz - 22k", qty: 1, unit_price: 32, product_id: dfr }] });
check("selling one more says it's out of stock", !r.ok && /is out of stock/.test(r.error));
r = await saveSale(U.james, { id: st1, customer_name: "Stocky", items: [{ name: "Dragonfruit blue razz - 22k", qty: 13, unit_price: 32, product_id: dfr }] });
check("a failed edit changes nothing (still 12 in the sale, 0 in stock)", !r.ok && n((await prod("Dragonfruit blue razz", "22k")).in_stock) === 0
  && n((await sale(st1)).total) === 384);
check("deleting the sale puts all 12 back", (await as(U.omar, "delete from public.sales where id = $1", [st1])).affected === 1
  && n((pd = await prod("Dragonfruit blue razz", "22k")).in_stock) === 12 && n(pd.sold) === 0);
r = await saveSale(U.akbar, { customer_name: "Stocky", items: [{ name: "Skywalker og - Cart", qty: 2, unit_price: 25, product_id: sky }] });
const st2 = r.rows[0].id;
check("deleting a product keeps old sales (the item keeps its name and price)", (await as(U.omar, "delete from public.products where id = $1", [sky])).affected === 1
  && (await sale(st2)).items_text === "Skywalker og - Cart x2" && n((await sale(st2)).total) === 50);
check("...and deleting that sale afterwards still works", (await as(U.omar, "delete from public.sales where id = $1", [st2])).affected === 1);
check("selling a product that was deleted is refused", !(await saveSale(U.omar, { customer_name: "Stocky", items: [{ name: "Sky", qty: 1, unit_price: 25, product_id: sky }] })).ok);
check("the count can be changed by hand", (await as(U.akbar, "update public.products set in_stock = 7 where id = $1", [dfr])).affected === 1 && n((await prod("Dragonfruit blue razz", "22k")).in_stock) === 7);
check("...but not below zero", !(await as(U.akbar, "update public.products set in_stock = -1 where id = $1", [dfr])).ok);

console.log("profits");
const items = async (saleId) => (await as(U.james, "select * from public.item_sales where sale_id = $1 order by name", [saleId])).rows;
// Dragonfruit (count 7, price 32) has no cost yet; sell 2 of it before a cost is entered
r = await saveSale(U.james, { customer_name: "Pro", items: [{ name: "Dragonfruit blue razz - 22k", qty: 2, unit_price: 32, product_id: dfr }, { name: "Lighter", qty: 1, unit_price: 2 }] });
const pf1 = r.rows[0].id;
let it = await items(pf1);
check("a sale before any cost is entered has no cost yet", r.ok && it.every((x) => x.unit_cost === null && x.cost_total === null) && n(it[0].total) === 64);
check("entering the cost (20) fills it in on the earlier sale", (await as(U.omar, "update public.products set cost = 20 where id = $1", [dfr])).affected === 1
  && n((it = await items(pf1))[0].unit_cost) === 20 && n(it[0].cost_total) === 40 && it[1].unit_cost === null);
check("product_summary shows the cost", n((await prod("Dragonfruit blue razz", "22k")).cost) === 20);
r = await saveSale(U.akbar, { customer_name: "Pro", items: [{ name: "Dragonfruit blue razz - 22k", qty: 1, unit_price: 30, product_id: dfr }] });
const pf2 = r.rows[0].id;
check("a new sale takes the product's cost (20)", r.ok && n((await items(pf2))[0].unit_cost) === 20);
await as(U.omar, "update public.products set cost = 24 where id = $1", [dfr]);
check("changing the cost to 24 later doesn't rewrite old sales", n((await items(pf1))[0].unit_cost) === 20 && n((await items(pf2))[0].unit_cost) === 20);
r = await saveSale(U.james, { id: pf1, customer_name: "Pro", items: [{ name: "Dragonfruit blue razz - 22k", qty: 3, unit_price: 32, product_id: dfr }] });
check("editing an old sale keeps its own cost (20, not 24)", r.ok && n((it = await items(pf1))[0].unit_cost) === 20 && n(it[0].cost_total) === 60 && it.length === 1);
r = await saveSale(U.james, { customer_name: "Pro", items: [{ name: "Dragonfruit blue razz - 22k", qty: 1, unit_price: 32, product_id: dfr }] });
check("a sale made now takes the new cost (24)", r.ok && n((await items(r.rows[0].id))[0].unit_cost) === 24);
r = await importP(U.omar, { products: [{ name: "Mango ice", kind: "", cost: 12.5 }, { name: "Cost new", kind: "Pod", price: 15, cost: 9, in_stock: 3 }] });
check("a pasted list can set costs (new and existing products), price kept", r.ok && n((pd = await prod("Mango ice", "")).cost) === 12.5 && n(pd.price) === 20
  && n((await prod("Cost new", "Pod")).cost) === 9);
check("importing without a cost keeps the cost", (await importP(U.omar, { products: [{ name: "Mango ice", kind: "", price: 21 }] })).ok && n((await prod("Mango ice", "")).cost) === 12.5);
check("a cost can't be below zero", !(await importP(U.omar, { products: [{ name: "Mango ice", kind: "", cost: -1 }] })).ok
  && !(await as(U.omar, "update public.products set cost = -1 where id = $1", [dfr])).ok);
check("a cost can be cleared again", (await as(U.omar, "update public.products set cost = null where id = $1", [dfr])).affected === 1
  && (await prod("Dragonfruit blue razz", "22k")).cost === null && n((await items(pf1))[0].unit_cost) === 20);

console.log("strangers and visitors see nothing");
for (const [who, uid] of [["a login that isn't a member", stranger], ["someone not signed in", null]]) {
  const seen = [];
  for (const t of ["members", "customers", "sales", "sale_items", "payments", "products", "sale_summary", "customer_summary", "product_summary", "item_sales"]) {
    const x = await as(uid, `select * from public.${t}`); if (x.ok && x.rows.length) seen.push(t);
  }
  check(who + ": reads nothing" + (seen.length ? " (saw " + seen.join(",") + ")" : ""), seen.length === 0);
  check(who + ": can't save a sale", !(await saveSale(uid, { customer_name: "Hacker", items: [{ name: "Wop", qty: 1, unit_price: 1 }] })).ok);
  check(who + ": can't import products", !(await as(uid, "select public.import_products($1::jsonb)", [JSON.stringify({ products: [{ name: "Hack", kind: "" }] })])).ok);
  check(who + ": can't add a payment", !(await as(uid, "insert into public.payments (sale_id, amount) values ($1, 1)", [s1])).ok);
  const count = async () => (await db.query("select count(*)::int c from public.sales")).rows[0].c;
  const had2 = await count();
  await as(uid, "delete from public.sales");
  check(who + ": can't delete sales (still " + had2 + ")", had2 > 0 && (await count()) === had2);
}
check("the app can't add members", !(await as(U.omar, "insert into public.members (user_id, name) values ($1, 'X')", [stranger])).ok);

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);

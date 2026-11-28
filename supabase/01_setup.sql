-- WOP TRACKER database: sales, payments, people, stock and profits.
-- Run once: Supabase > SQL Editor > New query > paste all of this > Run. Safe to run again.
--
-- What it tracks: who bought what from you, for how much, what they've paid, and what they still owe.
--   customers   the people who buy from you (name, phone, notes)
--   sales       one sale to one customer on one day, with one or more items
--   sale_items  the items in a sale: name, how many, price each
--   payments    money received for a sale (paid up front, or later, in one go or bit by bit)
--   products    your stock: name, type (22k, Cart...), price, how many you have. Selling an item picked from Stock
--               takes it off the count; editing or deleting that sale puts it back.
--               Each product can also have a cost (what you pay for one), so the app can show your profit.
-- Profit: every item sold from Stock remembers the cost at the time of the sale, so changing a cost later doesn't
-- rewrite old profits (except sales made before any cost was entered: those take the first cost you enter).
-- A sale's total = sum of (how many x price each). Owed = total - payments. A sale can never be paid more than its total.
--
-- Who can see the data: only people listed in "members" (you, Omar and Akbar). Anyone else, even with a login,
-- sees nothing, because every table has row level security that checks the members list.
-- (If you ran an older CG BUDGETING version of this file, its "funds" and "entries" tables are simply no longer used.)

-- ---------------------------------------------------------------- people who use the app
create table if not exists public.members (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (length(name) between 1 and 40),
  created_at timestamptz not null default now()
);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid());
$$;
revoke all on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- customers
create table if not exists public.customers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  phone      text not null default '' check (length(phone) <= 40),
  notes      text not null default '' check (length(notes) <= 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- one customer per name ("omar" and "Omar " are the same person)
create unique index if not exists customers_name_key on public.customers (lower(btrim(name)));

-- ---------------------------------------------------------------- stock
create table if not exists public.products (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 80),          -- "Dragonfruit blue razz"
  kind       text not null default '' check (length(kind) <= 40),                  -- "22k", "Cart" (optional)
  price      numeric(12, 2) not null default 0 check (price >= 0 and price < 10000000),
  in_stock   integer not null default 0 check (in_stock >= 0 and in_stock < 1000000),
  notes      text not null default '' check (length(notes) <= 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- what you pay for one (empty = not entered yet)
alter table public.products add column if not exists cost numeric(12, 2) check (cost >= 0 and cost < 10000000);
-- one product per name + type ("Skywalker OG" Cart and "skywalker og " cart are the same)
create unique index if not exists products_name_key on public.products (lower(btrim(name)), lower(btrim(kind)));

-- ---------------------------------------------------------------- sales
create table if not exists public.sales (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers (id) on delete restrict,
  sold_on     date not null default current_date,
  due_on      date,                                   -- when the rest should be paid by (optional)
  note        text not null default '' check (length(note) <= 500),
  sold_by     uuid references public.members (user_id) on delete set null default auth.uid(),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint sales_due_after_sold check (due_on is null or due_on >= sold_on)
);
create index if not exists sales_sold_on on public.sales (sold_on desc);
create index if not exists sales_customer on public.sales (customer_id);

create table if not exists public.sale_items (
  id         uuid primary key default gen_random_uuid(),
  sale_id    uuid not null references public.sales (id) on delete cascade,
  name       text not null check (length(btrim(name)) between 1 and 80),
  qty        numeric(10, 2) not null check (qty > 0 and qty < 100000),
  unit_price numeric(12, 2) not null check (unit_price >= 0 and unit_price < 10000000),
  position   integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sale_items_sale on public.sale_items (sale_id);
-- the Stock product an item was picked from (empty for items typed in by hand). Deleting a product keeps the item's name.
alter table public.sale_items add column if not exists product_id uuid references public.products (id) on delete set null;
create index if not exists sale_items_product on public.sale_items (product_id);
-- what one cost you when it was sold (copied from the product; empty for items typed in by hand)
alter table public.sale_items add column if not exists unit_cost numeric(12, 2) check (unit_cost >= 0 and unit_cost < 10000000);

create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales (id) on delete cascade,
  amount      numeric(12, 2) not null check (amount > 0 and amount < 100000000),
  paid_on     date not null default current_date,
  method      text not null default 'cash' check (method in ('cash', 'etransfer', 'card', 'other')),
  received_by uuid references public.members (user_id) on delete set null default auth.uid(),
  note        text not null default '' check (length(note) <= 300),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists payments_sale on public.payments (sale_id);
create index if not exists payments_paid_on on public.payments (paid_on desc);

drop trigger if exists customers_touch on public.customers;
create trigger customers_touch before update on public.customers for each row execute function public.touch_updated_at();
drop trigger if exists sales_touch on public.sales;
create trigger sales_touch before update on public.sales for each row execute function public.touch_updated_at();
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- the stock count follows the sales
-- An item picked from Stock takes its quantity off the count; removing the item (editing or deleting the sale) puts it
-- back. You can't sell more than you have.
create or replace function public.stock_follow_items() returns trigger
language plpgsql set search_path = public as $$
declare v_have integer; v_label text;
begin
  if tg_op = 'DELETE' then
    if old.product_id is not null then
      update public.products set in_stock = in_stock + old.qty::integer where id = old.product_id;
    end if;
    return old;
  end if;
  if new.product_id is not null then
    select in_stock, name || case when kind <> '' then ' - ' || kind else '' end into v_have, v_label
      from public.products where id = new.product_id for update;            -- two people selling the last one can't both get it
    if not found then raise exception 'One of those products isn''t in Stock any more. Pick it again.'; end if;
    if new.qty <> trunc(new.qty) then
      raise exception 'Stock items are sold in whole numbers (check how many "%").', v_label;
    end if;
    if v_have < new.qty then
      if v_have = 0 then raise exception '"%" is out of stock.', v_label; end if;
      raise exception 'Only % of "%" left in stock.', v_have, v_label;
    end if;
    update public.products set in_stock = in_stock - new.qty::integer where id = new.product_id;
  end if;
  return new;
end $$;
drop trigger if exists sale_items_stock on public.sale_items;
create trigger sale_items_stock after insert or delete on public.sale_items
  for each row execute function public.stock_follow_items();

-- ---------------------------------------------------------------- profits: each item remembers its cost
-- An item picked from Stock takes the product's cost at the moment it's sold (unless the sale already had one).
create or replace function public.item_takes_cost() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.product_id is not null and new.unit_cost is null then
    select cost into new.unit_cost from public.products where id = new.product_id;
  end if;
  return new;
end $$;
drop trigger if exists sale_items_cost on public.sale_items;
create trigger sale_items_cost before insert on public.sale_items
  for each row execute function public.item_takes_cost();

-- Entering a cost for the first time also fills it in on that product's earlier sales that had no cost yet.
create or replace function public.cost_fills_old_sales() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.cost is not null then
    update public.sale_items set unit_cost = new.cost where product_id = new.id and unit_cost is null;
  end if;
  return new;
end $$;
drop trigger if exists products_cost_fill on public.products;
create trigger products_cost_fill after update of cost on public.products
  for each row when (new.cost is distinct from old.cost) execute function public.cost_fills_old_sales();

-- ---------------------------------------------------------------- a sale can't be paid more than its total
create or replace function public.check_payment() returns trigger
language plpgsql set search_path = public as $$
declare v_total numeric; v_paid numeric;
begin
  perform 1 from public.sales where id = new.sale_id for update;          -- two people paying at once can't both get through
  select coalesce(sum(round(qty * unit_price, 2)), 0) into v_total from public.sale_items where sale_id = new.sale_id;
  select coalesce(sum(amount), 0) into v_paid from public.payments where sale_id = new.sale_id and id <> new.id;
  if v_paid + new.amount > v_total then
    raise exception 'That''s more than what''s owed on this sale ($% left to pay).', to_char(greatest(v_total - v_paid, 0), 'FM999999990.00');
  end if;
  return new;
end $$;
drop trigger if exists payments_check on public.payments;
create trigger payments_check before insert or update of amount, sale_id on public.payments
  for each row execute function public.check_payment();

-- ---------------------------------------------------------------- save a whole sale in one go
-- p = { id?, customer_id? | customer_name, sold_on, due_on?, note, sold_by?, items: [{name, qty, unit_price, product_id?}],
--       upfront_amount?, upfront_method? }   (upfront_* only when creating a sale: what they paid right away)
-- Everything happens together: if any part is wrong, nothing is saved. Returns the sale's id.
create or replace function public.save_sale(p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id       uuid := nullif(p->>'id', '')::uuid;
  v_new      boolean := v_id is null;
  v_customer uuid := nullif(p->>'customer_id', '')::uuid;
  v_name     text := btrim(coalesce(p->>'customer_name', ''));
  v_sold_on  date := coalesce(nullif(p->>'sold_on', '')::date, current_date);
  v_sold_by  uuid := coalesce(nullif(p->>'sold_by', '')::uuid, auth.uid());
  v_up       numeric := coalesce(nullif(p->>'upfront_amount', '')::numeric, 0);
  v_item     jsonb;
  v_pos      integer := 0;
  v_total    numeric;
  v_paid     numeric;
  v_costs    jsonb := '{}';                           -- when editing: the cost each Stock product had in this sale
begin
  if not public.is_member() then raise exception 'Your login isn''t allowed to do this.' using errcode = '42501'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Add at least one item.';
  end if;
  if v_up < 0 then raise exception 'The amount paid can''t be below zero.'; end if;

  -- the customer: the one picked, or found by name, or a new one
  if v_customer is null then
    if v_name = '' then raise exception 'Type the customer''s name.'; end if;
    select id into v_customer from public.customers where lower(btrim(name)) = lower(v_name);
    if v_customer is null then
      insert into public.customers (name) values (v_name) returning id into v_customer;
    end if;
  end if;

  if v_new then
    insert into public.sales (customer_id, sold_on, due_on, note, sold_by)
    values (v_customer, v_sold_on, nullif(p->>'due_on', '')::date, coalesce(p->>'note', ''), v_sold_by)
    returning id into v_id;
  else
    update public.sales set customer_id = v_customer, sold_on = v_sold_on, due_on = nullif(p->>'due_on', '')::date,
           note = coalesce(p->>'note', ''), sold_by = v_sold_by
     where id = v_id;
    if not found then raise exception 'That sale no longer exists.'; end if;
    select coalesce(jsonb_object_agg(product_id::text, unit_cost), '{}') into v_costs
      from (select distinct on (product_id) product_id, unit_cost from public.sale_items
             where sale_id = v_id and product_id is not null and unit_cost is not null order by product_id, position) c;
    delete from public.sale_items where sale_id = v_id;
  end if;

  for v_item in select value from jsonb_array_elements(p->'items') loop
    insert into public.sale_items (sale_id, name, qty, unit_price, position, product_id, unit_cost)
    values (v_id, btrim(coalesce(v_item->>'name', '')), (v_item->>'qty')::numeric, (v_item->>'unit_price')::numeric, v_pos,
            nullif(v_item->>'product_id', '')::uuid, (v_costs->>(v_item->>'product_id'))::numeric);
    v_pos := v_pos + 1;
  end loop;

  select coalesce(sum(round(qty * unit_price, 2)), 0) into v_total from public.sale_items where sale_id = v_id;
  select coalesce(sum(amount), 0) into v_paid from public.payments where sale_id = v_id;
  if v_paid > v_total then
    raise exception 'This sale already has $% in payments, which is more than the new total. Remove a payment first.', to_char(v_paid, 'FM999999990.00');
  end if;

  if v_new and v_up > 0 then
    insert into public.payments (sale_id, amount, paid_on, method, received_by)
    values (v_id, v_up, v_sold_on, coalesce(nullif(p->>'upfront_method', ''), 'cash'), v_sold_by);
  end if;
  return v_id;
end $$;
revoke all on function public.save_sale(jsonb) from public, anon;
grant execute on function public.save_sale(jsonb) to authenticated;

-- ---------------------------------------------------------------- add a whole list of products at once
-- p = { mode: 'add' | 'set', products: [{name, kind, price?, in_stock?, cost?}] }
-- A product that's already in Stock (same name + type) gets the new price (and cost), and its count is added to ('add') or
-- replaced ('set'). All or nothing. Returns { added, updated }.
create or replace function public.import_products(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_add   boolean := coalesce(p->>'mode', 'add') <> 'set';
  v_row   jsonb;
  v_id    uuid;
  v_name  text;
  v_kind  text;
  v_price numeric;
  v_qty   integer;
  v_cost  numeric;
  n_new   integer := 0;
  n_upd   integer := 0;
begin
  if not public.is_member() then raise exception 'Your login isn''t allowed to do this.' using errcode = '42501'; end if;
  if jsonb_typeof(p->'products') is distinct from 'array' or jsonb_array_length(p->'products') = 0 then
    raise exception 'There''s nothing to add.';
  end if;
  if jsonb_array_length(p->'products') > 2000 then raise exception 'That''s more than 2000 products. Add them in smaller lists.'; end if;
  for v_row in select value from jsonb_array_elements(p->'products') loop
    v_name  := btrim(coalesce(v_row->>'name', ''));
    v_kind  := btrim(coalesce(v_row->>'kind', ''));
    v_price := nullif(v_row->>'price', '')::numeric;
    v_qty   := nullif(v_row->>'in_stock', '')::integer;
    v_cost  := nullif(v_row->>'cost', '')::numeric;
    if v_name = '' then raise exception 'Every product needs a name.'; end if;
    if v_price < 0 then raise exception 'The price of "%" can''t be below zero.', v_name; end if;
    if v_qty < 0 then raise exception 'The count for "%" can''t be below zero.', v_name; end if;
    if v_cost < 0 then raise exception 'The cost of "%" can''t be below zero.', v_name; end if;
    v_id := null;
    select id into v_id from public.products
     where lower(btrim(name)) = lower(v_name) and lower(btrim(kind)) = lower(v_kind) for update;
    if v_id is null then
      insert into public.products (name, kind, price, in_stock, cost) values (v_name, v_kind, coalesce(v_price, 0), coalesce(v_qty, 0), v_cost);
      n_new := n_new + 1;
    else
      update public.products
         set price = coalesce(v_price, price),
             cost = coalesce(v_cost, cost),
             in_stock = case when v_qty is null then in_stock when v_add then in_stock + v_qty else v_qty end
       where id = v_id;
      n_upd := n_upd + 1;
    end if;
  end loop;
  return jsonb_build_object('added', n_new, 'updated', n_upd);
end $$;
revoke all on function public.import_products(jsonb) from public, anon;
grant execute on function public.import_products(jsonb) to authenticated;

-- ---------------------------------------------------------------- totals, worked out live
drop view if exists public.sale_summary;
create view public.sale_summary with (security_invoker = true) as
select s.id, s.customer_id, c.name as customer_name, s.sold_on, s.due_on, s.note, s.sold_by, s.created_at,
       coalesce(i.total, 0) as total,
       coalesce(p.paid, 0) as paid,
       coalesce(i.total, 0) - coalesce(p.paid, 0) as owed,
       coalesce(i.items_text, '') as items_text,
       coalesce(i.item_count, 0) as item_count,
       p.last_paid_on
from public.sales s
join public.customers c on c.id = s.customer_id
left join lateral (
  select sum(round(qty * unit_price, 2)) as total, count(*) as item_count,
         string_agg(case when qty = 1 then name else name || ' x' || trim_scale(qty)::text end, ', ' order by position) as items_text
  from public.sale_items where sale_id = s.id) i on true
left join lateral (
  select sum(amount) as paid, max(paid_on) as last_paid_on from public.payments where sale_id = s.id) p on true;

drop view if exists public.customer_summary;
create view public.customer_summary with (security_invoker = true) as
select c.id, c.name, c.phone, c.notes, c.created_at,
       coalesce(t.sales_count, 0) as sales_count,
       coalesce(t.total, 0) as total,
       coalesce(t.paid, 0) as paid,
       coalesce(t.total, 0) - coalesce(t.paid, 0) as owed,
       t.last_sale
from public.customers c
left join lateral (
  select count(*) as sales_count, sum(it.total) as total, sum(pp.paid) as paid, max(s.sold_on) as last_sale
  from public.sales s
  left join lateral (select coalesce(sum(round(qty * unit_price, 2)), 0) as total from public.sale_items where sale_id = s.id) it on true
  left join lateral (select coalesce(sum(amount), 0) as paid from public.payments where sale_id = s.id) pp on true
  where s.customer_id = c.id) t on true;

drop view if exists public.product_summary;
create view public.product_summary with (security_invoker = true) as
select p.id, p.name, p.kind, p.price, p.in_stock, p.notes, p.created_at, p.updated_at,
       coalesce(s.sold, 0) as sold, p.cost
from public.products p
left join lateral (select sum(qty) as sold from public.sale_items where product_id = p.id) s on true;

-- every item sold, with its sale's date: what the Profits page adds up (cost_total is empty when the cost isn't known)
drop view if exists public.item_sales;
create view public.item_sales with (security_invoker = true) as
select i.id, i.sale_id, s.sold_on, s.sold_by, i.name, i.qty, i.unit_price, i.unit_cost, i.product_id,
       round(i.qty * i.unit_price, 2) as total,
       round(i.qty * i.unit_cost, 2) as cost_total
from public.sale_items i
join public.sales s on s.id = i.sale_id;

-- ---------------------------------------------------------------- row level security: members only
alter table public.members    enable row level security;
alter table public.customers  enable row level security;
alter table public.sales      enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments   enable row level security;
alter table public.products   enable row level security;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (public.is_member());
-- (members are added by you in the SQL editor, see 02_add_members.sql; the app can't add or remove people)

drop policy if exists customers_all on public.customers;
create policy customers_all on public.customers for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists sales_all on public.sales;
create policy sales_all on public.sales for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists sale_items_all on public.sale_items;
create policy sale_items_all on public.sale_items for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists payments_all on public.payments;
create policy payments_all on public.payments for all to authenticated using (public.is_member()) with check (public.is_member());
drop policy if exists products_all on public.products;
create policy products_all on public.products for all to authenticated using (public.is_member()) with check (public.is_member());

revoke all on public.members, public.customers, public.sales, public.sale_items, public.payments, public.products,
              public.sale_summary, public.customer_summary, public.product_summary, public.item_sales from anon;
grant select on public.members, public.sale_summary, public.customer_summary, public.product_summary, public.item_sales to authenticated;
grant select, insert, update, delete on public.customers, public.sales, public.sale_items, public.payments, public.products to authenticated;

select 'WOP TRACKER database installed (with Stock and Profits)' as result;

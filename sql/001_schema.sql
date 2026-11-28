-- KAYAN MIX tracker — schema v1
-- Sales, purchases, trade-ins (used purchase / exchange), maintenance, simple stock.
-- All writes go through SECURITY DEFINER functions; tables are read-only to clients under RLS.
-- Cost and profit live in owner-only tables.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── profiles & roles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  full_name text not null,
  role text not null default 'worker' check (role in ('owner','worker')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'owner', false)
$$;
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() is not null
$$;

-- ───────────────────────── settings
create table public.settings (
  id int primary key default 1 check (id = 1),
  shop_name text not null default 'كيان مكس للألعاب — KAYAN MIX',
  phone text, address text, vat_number text, receipt_note text,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1);

-- ───────────────────────── products & stock
create table public.products (
  id bigint generated always as identity primary key,
  name text not null,
  category text not null default 'أخرى',
  barcode text unique,
  condition text not null default 'new' check (condition in ('new','used')),
  price numeric(12,2) not null default 0 check (price >= 0),
  qty int not null default 0,
  min_qty int not null default 0 check (min_qty >= 0),
  serial_no text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index products_name_idx on public.products (lower(name));

create table public.product_costs (            -- owner-only
  product_id bigint primary key references public.products(id) on delete cascade,
  cost numeric(12,2) not null default 0 check (cost >= 0),
  updated_at timestamptz not null default now()
);

create table public.stock_moves (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products(id),
  qty_change int not null,
  reason text not null check (reason in ('opening','purchase','purchase_void','sale','sale_void',
                                          'tradein','tradein_void','repair_part','repair_part_return','adjust')),
  ref_type text, ref_id bigint, note text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index stock_moves_product_idx on public.stock_moves (product_id, created_at desc);

-- ───────────────────────── sales
create sequence public.sale_no_seq;
create table public.sales (
  id bigint generated always as identity primary key,
  no text unique not null default ('S-' || lpad(nextval('public.sale_no_seq')::text, 5, '0')),
  client_uid uuid unique,
  customer_name text, customer_phone text,
  subtotal numeric(12,2) not null, discount numeric(12,2) not null default 0, total numeric(12,2) not null,
  notes text,
  status text not null default 'done' check (status in ('done','void')),
  void_reason text, voided_at timestamptz, voided_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index sales_created_idx on public.sales (created_at desc);

create table public.sale_items (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales(id) on delete cascade,
  product_id bigint references public.products(id),
  name text not null, qty int not null check (qty > 0),
  price numeric(12,2) not null check (price >= 0),
  serial_no text,
  line_total numeric(12,2) not null
);
create index sale_items_sale_idx on public.sale_items (sale_id);

create table public.sale_item_costs (          -- owner-only
  sale_item_id bigint primary key references public.sale_items(id) on delete cascade,
  unit_cost numeric(12,2) not null default 0
);

-- ───────────────────────── trade-ins (used purchase / exchange)
create sequence public.tradein_no_seq;
create table public.tradeins (
  id bigint generated always as identity primary key,
  no text unique not null default ('T-' || lpad(nextval('public.tradein_no_seq')::text, 5, '0')),
  client_uid uuid unique,
  kind text not null check (kind in ('purchase','exchange')),
  seller_name text not null, seller_phone text, seller_id_no text,
  device text not null, category text, serial_no text,
  checklist jsonb not null default '{}'::jsonb,
  condition_notes text,
  photos text[] not null default '{}',
  value numeric(12,2) not null check (value >= 0),
  pay_method text check (pay_method in ('cash','transfer')),
  resale_price numeric(12,2),
  sale_id bigint references public.sales(id),
  product_id bigint references public.products(id),
  status text not null default 'done' check (status in ('done','void')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index tradeins_created_idx on public.tradeins (created_at desc);

create table public.sale_payments (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales(id) on delete cascade,
  method text not null check (method in ('cash','card','tabby','tamara','transfer','tradein')),
  amount numeric(12,2) not null check (amount > 0),
  tradein_id bigint references public.tradeins(id)
);
create index sale_payments_sale_idx on public.sale_payments (sale_id);

-- ───────────────────────── purchases
create sequence public.purchase_no_seq;
create table public.purchases (
  id bigint generated always as identity primary key,
  no text unique not null default ('P-' || lpad(nextval('public.purchase_no_seq')::text, 5, '0')),
  client_uid uuid unique,
  supplier text, invoice_ref text,
  items_total numeric(12,2) not null default 0,
  extra numeric(12,2) not null default 0 check (extra >= 0),
  total numeric(12,2) not null default 0,
  pay_method text not null default 'cash' check (pay_method in ('cash','card','transfer','credit')),
  notes text, photos text[] not null default '{}',
  status text not null default 'done' check (status in ('done','void')),
  void_reason text, voided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index purchases_created_idx on public.purchases (created_at desc);

create table public.purchase_items (
  id bigint generated always as identity primary key,
  purchase_id bigint not null references public.purchases(id) on delete cascade,
  product_id bigint not null references public.products(id),
  name text not null, qty int not null check (qty > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),   -- as invoiced
  landed_cost numeric(12,2) not null,                        -- incl. share of extra costs
  line_total numeric(12,2) not null
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);

-- ───────────────────────── maintenance
create sequence public.job_no_seq;
create table public.jobs (
  id bigint generated always as identity primary key,
  no text unique not null default ('M-' || lpad(nextval('public.job_no_seq')::text, 5, '0')),
  client_uid uuid unique,
  internal boolean not null default false,          -- refurbishing a used item from stock
  product_id bigint references public.products(id), -- the used item being refurbished
  customer_name text not null, customer_phone text,
  device text not null, serial_no text, problem text not null,
  accessories text, condition_notes text,
  photos text[] not null default '{}',
  job_type text not null default 'paid' check (job_type in ('paid','warranty','free')),
  status text not null default 'received' check (status in ('received','checking','waiting_approval',
           'waiting_parts','repairing','ready','delivered','unrepairable','cancelled')),
  estimate numeric(12,2),
  labor numeric(12,2) not null default 0 check (labor >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  expected_at date, delivered_at timestamptz,
  warranty_days int not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
create index jobs_status_idx on public.jobs (status, created_at desc);

create table public.job_parts (
  id bigint generated always as identity primary key,
  job_id bigint not null references public.jobs(id) on delete cascade,
  product_id bigint not null references public.products(id),
  name text not null, qty int not null check (qty > 0),
  price numeric(12,2) not null default 0 check (price >= 0),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index job_parts_job_idx on public.job_parts (job_id);

create table public.job_part_costs (           -- owner-only
  job_part_id bigint primary key references public.job_parts(id) on delete cascade,
  unit_cost numeric(12,2) not null default 0
);

create table public.job_payments (
  id bigint generated always as identity primary key,
  job_id bigint not null references public.jobs(id) on delete cascade,
  method text not null check (method in ('cash','card','tabby','tamara','transfer')),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index job_payments_job_idx on public.job_payments (job_id);

create table public.job_events (
  id bigint generated always as identity primary key,
  job_id bigint not null references public.jobs(id) on delete cascade,
  status text, note text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index job_events_job_idx on public.job_events (job_id, created_at);

-- ───────────────────────── views (RLS of the caller applies)
create view public.jobs_view with (security_invoker = true) as
select j.*,
  coalesce(p.parts_total, 0)::numeric(12,2) as parts_total,
  (case when j.job_type = 'paid' and not j.internal
        then j.labor + coalesce(p.parts_total, 0) - j.discount else 0 end)::numeric(12,2) as total,
  coalesce(pay.paid, 0)::numeric(12,2) as paid
from public.jobs j
left join (select job_id, sum(qty * price) as parts_total from public.job_parts group by job_id) p on p.job_id = j.id
left join (select job_id, sum(amount) as paid from public.job_payments group by job_id) pay on pay.job_id = j.id;

create view public.activity with (security_invoker = true) as
select 'sale'::text as kind, s.id, s.no, coalesce(s.customer_name, 'عميل') as title, s.total as amount,
       s.status, s.created_at, s.created_by from public.sales s
union all
select 'purchase', p.id, p.no, coalesce(p.supplier, 'مورد'), p.total, p.status, p.created_at, p.created_by
from public.purchases p
union all
select 'tradein', t.id, t.no, t.device, t.value, t.status, t.created_at, t.created_by from public.tradeins t
union all
select 'job', j.id, j.no, j.device || ' — ' || j.customer_name, null, j.status, j.created_at, j.created_by
from public.jobs j where not j.internal;

-- ───────────────────────── security: RLS, read-only tables
do $$
declare t text;
begin
  foreach t in array array['profiles','settings','products','product_costs','stock_moves','sales','sale_items',
    'sale_item_costs','sale_payments','tradeins','purchases','purchase_items','jobs','job_parts',
    'job_part_costs','job_payments','job_events']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if t in ('product_costs','sale_item_costs','job_part_costs') then
      execute format('create policy owner_read on public.%I for select to authenticated using (public.is_owner())', t);
    else
      execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
    end if;
  end loop;
end $$;
revoke all on public.jobs_view, public.activity from anon;
grant select on public.jobs_view, public.activity to authenticated;
revoke all on sequence public.sale_no_seq, public.tradein_no_seq, public.purchase_no_seq, public.job_no_seq from anon, authenticated;

-- KAYAN MIX tracker — expenses + net profit on the dashboard
create sequence public.expense_no_seq;
create table public.expenses (
  id bigint generated always as identity primary key,
  no text unique not null default ('E-' || lpad(nextval('public.expense_no_seq')::text, 5, '0')),
  client_uid uuid unique,
  category text not null,
  amount numeric(12,2) not null check (amount > 0),
  pay_method text not null default 'cash' check (pay_method in ('cash','card','transfer')),
  expense_date date not null default (now() at time zone 'Asia/Riyadh')::date,
  note text,
  photos text[] not null default '{}',
  status text not null default 'done' check (status in ('done','void')),
  void_reason text, voided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index expenses_date_idx on public.expenses (expense_date desc);
alter table public.expenses enable row level security;
revoke all on public.expenses from anon;
revoke insert, update, delete, truncate on public.expenses from authenticated;
grant select on public.expenses to authenticated;
create policy staff_read on public.expenses for select to authenticated using (public.is_staff());
revoke all on sequence public.expense_no_seq from anon, authenticated;

create or replace function public.create_expense(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_e public.expenses; v_pay text := coalesce(public._txt(p,'pay_method'), 'cash');
begin
  if p->>'client_uid' is not null then
    select * into v_e from public.expenses where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_e.id, 'no', v_e.no, 'duplicate', true); end if;
  end if;
  if public._txt(p,'category') is null then raise exception 'اختر نوع المصروف'; end if;
  if public._num(p,'amount') <= 0 then raise exception 'اكتب المبلغ'; end if;
  if v_pay not in ('cash','card','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;
  insert into public.expenses (client_uid, category, amount, pay_method, expense_date, note, photos, created_by)
  values (nullif(p->>'client_uid','')::uuid, public._txt(p,'category'), public._num(p,'amount'), v_pay,
          coalesce(nullif(p->>'expense_date','')::date, (now() at time zone 'Asia/Riyadh')::date), public._txt(p,'note'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p->'photos','[]'::jsonb))), '{}'), v_uid)
  returning * into v_e;
  return jsonb_build_object('id', v_e.id, 'no', v_e.no);
end $$;

create or replace function public.void_expense(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._need_owner();
  update public.expenses set status = 'void', void_reason = nullif(trim(p_reason),''), voided_at = now()
  where id = p_id and status = 'done';
  if not found then raise exception 'المصروف غير موجود أو ملغى'; end if;
end $$;

create or replace view public.activity with (security_invoker = true) as
select 'sale'::text as kind, s.id, s.no, coalesce(s.customer_name, 'عميل') as title, s.total as amount,
       s.status, s.created_at, s.created_by from public.sales s
union all
select 'purchase', p.id, p.no, coalesce(p.supplier, 'مورد'), p.total, p.status, p.created_at, p.created_by
from public.purchases p
union all
select 'tradein', t.id, t.no, t.device, t.value, t.status, t.created_at, t.created_by from public.tradeins t
union all
select 'job', j.id, j.no, j.device || ' — ' || j.customer_name, null, j.status, j.created_at, j.created_by
from public.jobs j where not j.internal
union all
select 'expense', e.id, e.no, e.category || coalesce(' — ' || e.note, ''), e.amount, e.status, e.created_at, e.created_by
from public.expenses e;
revoke all on public.activity from anon;
grant select on public.activity to authenticated;

create or replace function public.dashboard(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_owner boolean := public.is_owner(); r jsonb;
  d_from date := (p_from at time zone 'Asia/Riyadh')::date; d_to date := (p_to at time zone 'Asia/Riyadh')::date;
begin
  perform public._need_staff();
  with
  s as (select * from public.sales where status = 'done' and created_at >= p_from and created_at < p_to),
  si as (select i.*, c.unit_cost from public.sale_items i join s on s.id = i.sale_id
         left join public.sale_item_costs c on c.sale_item_id = i.id),
  sp as (select p.* from public.sale_payments p join s on s.id = p.sale_id),
  jd as (select * from public.jobs_view where not internal and status = 'delivered'
         and delivered_at >= p_from and delivered_at < p_to),
  jpc as (select jp.job_id, sum(jp.qty * coalesce(c.unit_cost,0)) as cost from public.job_parts jp
          left join public.job_part_costs c on c.job_part_id = jp.id group by jp.job_id),
  jp as (select * from public.job_payments where created_at >= p_from and created_at < p_to),
  pu as (select * from public.purchases where status = 'done' and created_at >= p_from and created_at < p_to),
  tr as (select * from public.tradeins where status = 'done' and created_at >= p_from and created_at < p_to),
  ex as (select * from public.expenses where status = 'done' and expense_date >= d_from and expense_date < d_to),
  pay as (select method, sum(amount) as amount from (select method, amount from sp union all select method, amount from jp) x group by method),
  sprofit as (select (select coalesce(sum(line_total - qty * coalesce(unit_cost,0)),0) from si)
                     - (select coalesce(sum(discount),0) from s) as v),
  jprofit as (select coalesce(sum(jd.total - coalesce(jpc.cost,0)),0) as v from jd left join jpc on jpc.job_id = jd.id)
  select jsonb_build_object(
    'owner', v_owner,
    'sales', jsonb_build_object(
        'count', (select count(*) from s),
        'total', (select coalesce(sum(total),0) from s),
        'discount', (select coalesce(sum(discount),0) from s),
        'profit', case when v_owner then (select v from sprofit) end),
    'payments', coalesce((select jsonb_object_agg(method, amount) from pay), '{}'::jsonb),
    'jobs', jsonb_build_object(
        'delivered', (select count(*) from jd),
        'revenue', (select coalesce(sum(total),0) from jd),
        'profit', case when v_owner then (select v from jprofit) end,
        'received', (select count(*) from public.jobs where not internal and created_at >= p_from and created_at < p_to),
        'open', (select coalesce(jsonb_object_agg(status, n),'{}'::jsonb) from
                  (select status, count(*) n from public.jobs where not internal
                   and status not in ('delivered','cancelled','unrepairable') group by status) o)),
    'purchases', jsonb_build_object('count', (select count(*) from pu), 'total', (select coalesce(sum(total),0) from pu),
                                    'credit', (select coalesce(sum(total),0) from pu where pay_method = 'credit')),
    'tradeins', jsonb_build_object('count', (select count(*) from tr),
                                   'value', (select coalesce(sum(value),0) from tr),
                                   'exchange', (select count(*) from tr where kind = 'exchange'),
                                   'purchase', (select count(*) from tr where kind = 'purchase'),
                                   'paid_out', (select coalesce(sum(value),0) from tr where kind = 'purchase')),
    'expenses', jsonb_build_object('count', (select count(*) from ex), 'total', (select coalesce(sum(amount),0) from ex),
        'by_category', coalesce((select jsonb_agg(x order by x.total desc) from
            (select category, sum(amount) as total from ex group by category) x), '[]'::jsonb)),
    'net_profit', case when v_owner then (select v from sprofit) + (select v from jprofit)
                                         - (select coalesce(sum(amount),0) from ex) end,
    'stock', jsonb_build_object(
        'items', (select count(*) from public.products where active and qty > 0),
        'used_items', (select count(*) from public.products where active and qty > 0 and condition = 'used'),
        'value_price', (select coalesce(sum(qty * price),0) from public.products where active and qty > 0),
        'value_cost', case when v_owner then (select coalesce(sum(p.qty * coalesce(c.cost,0)),0)
                       from public.products p left join public.product_costs c on c.product_id = p.id
                       where p.active and p.qty > 0) end,
        'low', coalesce((select jsonb_agg(x) from (select id, name, qty, min_qty from public.products
                 where active and (qty < 0 or (min_qty > 0 and qty <= min_qty)) order by qty - min_qty, name limit 12) x), '[]'::jsonb)),
    'top', coalesce((select jsonb_agg(x) from (select name, sum(qty) as qty, sum(line_total) as total from si
             group by name order by sum(qty) desc, sum(line_total) desc limit 6) x), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(x order by x.d) from (select (created_at at time zone 'Asia/Riyadh')::date as d,
             sum(total) as total, count(*) as n from s group by 1) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;

revoke all on function public.create_expense(jsonb), public.void_expense(bigint, text) from public, anon;
grant execute on function public.create_expense(jsonb), public.void_expense(bigint, text) to authenticated;
revoke all on function public.dashboard(timestamptz, timestamptz) from public, anon;
grant execute on function public.dashboard(timestamptz, timestamptz) to authenticated;

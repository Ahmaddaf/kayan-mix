-- KAYAN MIX tracker — expenses are an account of their own, taken off the month as a whole, never off the daily profit;
-- cancelled records disappear from every screen, list, report and export (rows stay in the tables, hidden from the app).

-- ───────── cancelled records are not readable by the app
create or replace function public._is_void(p_type text, p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_type
    when 'sale' then exists (select 1 from public.sales where id = p_id and status = 'void')
    when 'purchase' then exists (select 1 from public.purchases where id = p_id and status = 'void')
    when 'tradein' then exists (select 1 from public.tradeins where id = p_id and status = 'void')
    when 'product' then exists (select 1 from public.tradeins where product_id = p_id and status = 'void')
    else false end
$$;
revoke all on function public._is_void(text, bigint) from public, anon;
grant execute on function public._is_void(text, bigint) to authenticated;

alter policy staff_read on public.sales using (public.is_staff() and status <> 'void');
alter policy staff_read on public.purchases using (public.is_staff() and status <> 'void');
alter policy staff_read on public.tradeins using (public.is_staff() and status <> 'void');
alter policy staff_read on public.jobs using (public.is_staff() and status <> 'cancelled');
alter policy exp_read on public.expenses using (status <> 'void' and (public.is_owner() or (kind = 'daily' and public.is_staff())));
alter policy staff_read on public.stock_moves using (public.is_staff() and (ref_type is null or ref_type = 'product' or not public._is_void(ref_type, ref_id)));
-- a used scooter whose purchase was cancelled
alter policy staff_read on public.products using (public.is_staff() and (active or not public._is_void('product', id)));

-- ───────── profit per day, without expenses
drop function public._profit_days(date, date);
create function public._profit_days(p_from date, p_to date)
returns table (d date, sales_n bigint, sales numeric, cogs numeric, fees numeric, jobs_n bigint, labor numeric, profit numeric)
language sql stable security definer set search_path = public as $$
  with
  b as (select p_from::timestamp at time zone 'Asia/Riyadh' as f, p_to::timestamp at time zone 'Asia/Riyadh' as t),
  days as (select g::date as d from generate_series(p_from::timestamp,
             (least(p_to, (now() at time zone 'Asia/Riyadh')::date + 1) - 1)::timestamp, interval '1 day') g),
  s as (select s.id, s.total, (s.created_at at time zone 'Asia/Riyadh')::date as d from public.sales s, b
        where s.status = 'done' and s.created_at >= b.f and s.created_at < b.t),
  sa as (select s.d, count(*) as n, sum(s.total) as v from s group by s.d),
  sc as (select s.d, sum(i.qty * coalesce(c.unit_cost, 0)) as v from s join public.sale_items i on i.sale_id = s.id
         left join public.sale_item_costs c on c.sale_item_id = i.id group by s.d),
  sf as (select s.d, sum(p.fee) as v from s join public.sale_payments p on p.sale_id = s.id group by s.d),
  j as (select j.id, j.total, (j.delivered_at at time zone 'Asia/Riyadh')::date as d from public.jobs_view j, b
        where not j.internal and j.status = 'delivered' and j.delivered_at >= b.f and j.delivered_at < b.t),
  ja as (select j.d, count(*) as n, sum(j.total) as v from j group by j.d),
  jc as (select j.d, sum(jp.qty * coalesce(c.unit_cost, 0)) as v from j join public.job_parts jp on jp.job_id = j.id
         left join public.job_part_costs c on c.job_part_id = jp.id group by j.d),
  jf as (select (p.created_at at time zone 'Asia/Riyadh')::date as d, sum(p.fee) as v from public.job_payments p
         join public.jobs j on j.id = p.job_id and j.status <> 'cancelled', b
         where p.created_at >= b.f and p.created_at < b.t group by 1),
  r as (select days.d, coalesce(sa.n, 0) as sales_n, coalesce(sa.v, 0) as sales, coalesce(sc.v, 0) + coalesce(jc.v, 0) as cogs,
               coalesce(sf.v, 0) + coalesce(jf.v, 0) as fees, coalesce(ja.n, 0) as jobs_n, coalesce(ja.v, 0) as labor
        from days left join sa using (d) left join sc using (d) left join sf using (d) left join ja using (d)
        left join jc using (d) left join jf using (d))
  select r.d, r.sales_n, r.sales, r.cogs, r.fees, r.jobs_n, r.labor, r.sales + r.labor - r.cogs - r.fees from r
$$;

-- expenses by calendar month (daily ones belong to the month they were paid in), up to the current month
create or replace function public._month_expenses(p_from date, p_to date) returns table (month date, category text, amount numeric)
language sql stable security definer set search_path = public as $$
  select x.m, x.category, sum(x.amount) from (
    select date_trunc('month', case when e.kind = 'monthly' then e.month else e.expense_date end)::date as m, e.category, e.amount
    from public.expenses e where e.status = 'done') x
  where x.m >= date_trunc('month', p_from)::date and x.m < p_to and x.m <= (now() at time zone 'Asia/Riyadh')::date
  group by 1, 2 order by 1, 3 desc
$$;

create or replace function public.profit_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := (now() at time zone 'Asia/Riyadh')::date; f date := public._first_day(); r jsonb;
begin
  perform public._need_owner();
  select jsonb_build_object('first', f,
    'today', round(coalesce(sum(profit) filter (where d = t), 0), 2),
    'week', round(coalesce(sum(profit) filter (where d > t - 7), 0), 2),
    'month', round(coalesce(sum(profit) filter (where d >= date_trunc('month', t)::date), 0), 2),
    'quarter', round(coalesce(sum(profit) filter (where d >= date_trunc('quarter', t)::date), 0), 2),
    'all', round(coalesce(sum(profit), 0), 2),
    'month_expenses', (select round(coalesce(sum(amount), 0), 2) from public._month_expenses(date_trunc('month', t)::date, t + 1))) into r
  from public._profit_days(coalesce(f, t), t + 1);
  return r;
end $$;

create or replace function public.profit_report(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := (now() at time zone 'Asia/Riyadh')::date; v_first date := public._first_day();
  f date := coalesce(p_from, v_first, t); e date := coalesce(p_to, t + 1); r jsonb;
begin
  perform public._need_owner();
  with
  s as (select * from public.sales where status = 'done' and created_at >= f::timestamp at time zone 'Asia/Riyadh'
        and created_at < e::timestamp at time zone 'Asia/Riyadh'),
  sp as (select p.* from public.sale_payments p join s on s.id = p.sale_id),
  jp as (select p.* from public.job_payments p join public.jobs j on j.id = p.job_id and j.status <> 'cancelled'
         where p.created_at >= f::timestamp at time zone 'Asia/Riyadh' and p.created_at < e::timestamp at time zone 'Asia/Riyadh'),
  pay as (select method, sum(amount) as amount, sum(fee) as fee
          from (select method, amount, fee from sp union all select method, amount, fee from jp) x group by method),
  -- each sold line carries its share of the invoice discount and commission
  it as (select i.name, i.qty, i.line_total * k.k as net, i.line_total * k.k - i.qty * coalesce(c.unit_cost, 0) as profit
         from public.sale_items i join s on s.id = i.sale_id
         left join public.sale_item_costs c on c.sale_item_id = i.id
         cross join lateral (select case when s.subtotal > 0 then (s.total - coalesce((select sum(fee) from sp where sp.sale_id = s.id), 0)) / s.subtotal
                                         else 0 end as k) k)
  select jsonb_build_object('from', f, 'to', e, 'first', v_first,
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'sales_n', sales_n, 'sales', sales, 'cogs', cogs, 'fees', fees,
               'jobs_n', jobs_n, 'labor', labor, 'profit', profit) order by d) from public._profit_days(f, e)), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('month', month, 'category', category, 'amount', amount) order by month, amount desc)
               from public._month_expenses(f, e)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(pay order by amount desc) from pay), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(x) from (select name, sum(qty) as qty, round(sum(net), 2) as net, round(sum(profit), 2) as profit
              from it group by name order by sum(profit) desc, sum(net) desc limit 10) x), '[]'::jsonb)) into r;
  return r;
end $$;

-- dashboard: its profit figure no longer takes expenses off
do $$
declare def text := pg_get_functiondef('public.dashboard(timestamptz,timestamptz)'::regprocedure);
  a text := '- (select coalesce(sum(amount),0) from exa), 2) end';
begin
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then raise exception 'dashboard: net profit part not found'; end if;
  execute replace(def, a, ', 2) end');
end $$;

revoke all on function public._profit_days(date, date), public._month_expenses(date, date) from public, anon, authenticated;
revoke all on function public.profit_summary(), public.profit_report(date, date) from public, anon;
grant execute on function public.profit_summary(), public.profit_report(date, date) to authenticated;

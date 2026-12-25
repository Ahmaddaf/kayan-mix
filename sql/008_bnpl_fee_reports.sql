-- KAYAN MIX tracker — Tabby/Tamara commission (default 10%) and owner profit reports.
-- The commission is stored on each payment when it is made, so changing the rate later does not rewrite old sales.

alter table public.settings
  add column tabby_rate numeric(5,2) not null default 10 check (tabby_rate between 0 and 100),
  add column tamara_rate numeric(5,2) not null default 10 check (tamara_rate between 0 and 100);
alter table public.sale_payments add column fee numeric(12,2) not null default 0;
alter table public.job_payments add column fee numeric(12,2) not null default 0;

create or replace function public._set_fee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.fee := coalesce((select round(new.amount * case new.method when 'tabby' then tabby_rate when 'tamara' then tamara_rate else 0 end / 100, 2)
                       from public.settings where id = 1), 0);
  return new;
end $$;
create trigger sale_payments_fee before insert on public.sale_payments for each row execute function public._set_fee();
create trigger job_payments_fee before insert on public.job_payments for each row execute function public._set_fee();
update public.sale_payments set fee = round(amount * 0.10, 2) where method in ('tabby','tamara');
update public.job_payments set fee = round(amount * 0.10, 2) where method in ('tabby','tamara');

create or replace function public.save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._need_owner();
  if public._num(p,'tabby_rate') not between 0 and 100 or public._num(p,'tamara_rate') not between 0 and 100 then
    raise exception 'نسبة العمولة بين 0 و 100'; end if;
  update public.settings set shop_name = coalesce(public._txt(p,'shop_name'), shop_name), phone = public._txt(p,'phone'),
    address = public._txt(p,'address'), vat_number = public._txt(p,'vat_number'),
    receipt_note = public._txt(p,'receipt_note'),
    tabby_rate = case when p ? 'tabby_rate' then public._num(p,'tabby_rate') else tabby_rate end,
    tamara_rate = case when p ? 'tamara_rate' then public._num(p,'tamara_rate') else tamara_rate end,
    updated_at = now() where id = 1;
end $$;

-- one row per day (Riyadh time), today included, later days left out; p_to is not included
create or replace function public._profit_days(p_from date, p_to date)
returns table (d date, sales_n bigint, sales numeric, cogs numeric, fees numeric, jobs_n bigint, labor numeric, expenses numeric, profit numeric)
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
  ed as (select e.expense_date as d, sum(e.amount) as v from public.expenses e where e.status = 'done' and e.kind = 'daily' group by 1),
  em as (select e.month, sum(e.amount) / ((e.month + interval '1 month')::date - e.month) as v
         from public.expenses e where e.status = 'done' and e.kind = 'monthly' group by e.month),
  r as (select days.d, coalesce(sa.n, 0) as sales_n, coalesce(sa.v, 0) as sales, coalesce(sc.v, 0) + coalesce(jc.v, 0) as cogs,
               coalesce(sf.v, 0) + coalesce(jf.v, 0) as fees, coalesce(ja.n, 0) as jobs_n, coalesce(ja.v, 0) as labor,
               coalesce(ed.v, 0) + coalesce(em.v, 0) as expenses
        from days left join sa using (d) left join sc using (d) left join sf using (d) left join ja using (d)
        left join jc using (d) left join jf using (d) left join ed using (d)
        left join em on em.month = date_trunc('month', days.d)::date)
  select r.d, r.sales_n, r.sales, r.cogs, r.fees, r.jobs_n, r.labor, r.expenses, r.sales + r.labor - r.cogs - r.fees - r.expenses from r
$$;

-- first day with anything recorded
create or replace function public._first_day() returns date
language sql stable security definer set search_path = public as $$
  select least((select min(created_at at time zone 'Asia/Riyadh')::date from public.sales where status = 'done'),
               (select min(delivered_at at time zone 'Asia/Riyadh')::date from public.jobs where status = 'delivered' and not internal),
               (select min(expense_date) from public.expenses where status = 'done' and kind = 'daily'),
               (select min(month) from public.expenses where status = 'done' and kind = 'monthly'))
$$;

-- net profit cards on the home screen
create or replace function public.profit_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := (now() at time zone 'Asia/Riyadh')::date; f date := public._first_day(); r jsonb;
begin
  perform public._need_owner();
  select jsonb_build_object('first', f,
    'week', round(coalesce(sum(profit) filter (where d > t - 7), 0), 2),
    'month', round(coalesce(sum(profit) filter (where d >= date_trunc('month', t)::date), 0), 2),
    'quarter', round(coalesce(sum(profit) filter (where d >= date_trunc('quarter', t)::date), 0), 2),
    'all', round(coalesce(sum(profit), 0), 2)) into r
  from public._profit_days(coalesce(f, t), t + 1);
  return r;
end $$;

-- full report for a period; no dates = everything since the first day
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
               'jobs_n', jobs_n, 'labor', labor, 'expenses', round(expenses, 8), 'profit', round(profit, 8)) order by d)
               from public._profit_days(f, e)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(pay order by amount desc) from pay), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(x) from (select name, sum(qty) as qty, round(sum(net), 2) as net, round(sum(profit), 2) as profit
              from it group by name order by sum(profit) desc, sum(net) desc limit 10) x), '[]'::jsonb)) into r;
  return r;
end $$;

-- dashboard: profit after the commission, and the commission per method
do $$
declare def text := pg_get_functiondef('public.dashboard(timestamptz,timestamptz)'::regprocedure); x text[];
begin
  foreach x slice 1 in array array[
    ['- (select coalesce(sum(discount),0) from s) as v)', '- (select coalesce(sum(discount),0) from s) - (select coalesce(sum(fee),0) from sp) as v)'],
    ['jprofit as (select coalesce(sum(jd.total - coalesce(jpc.cost,0)),0) as v', 'jprofit as (select coalesce(sum(jd.total - coalesce(jpc.cost,0)),0) - (select coalesce(sum(fee),0) from jp) as v'],
    ['''jobs'', jsonb_build_object(', '''fees'', coalesce((select jsonb_object_agg(method, fee) from (select method, sum(fee) as fee from
        (select method, fee from sp union all select method, fee from jp) y group by method having sum(fee) > 0) z), ''{}''::jsonb),
    ''jobs'', jsonb_build_object(']]
  loop
    if (length(def) - length(replace(def, x[1], ''))) / length(x[1]) <> 1 then raise exception 'dashboard: part not found: %', x[1]; end if;
    def := replace(def, x[1], x[2]);
  end loop;
  execute def;
end $$;

revoke all on function public._set_fee(), public._profit_days(date, date), public._first_day() from public, anon, authenticated;
revoke all on function public.profit_summary(), public.profit_report(date, date), public.save_settings(jsonb) from public, anon;
grant execute on function public.profit_summary(), public.profit_report(date, date), public.save_settings(jsonb) to authenticated;

-- KAYAN MIX tracker — closing the day (تقفيل اليوم): everything that happened in one shop day, for the owner and the worker.
-- No cost and no profit in it, because the paper is printed in the shop. Of the expenses only the daily ones.
create or replace function public.day_sheet(p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := public._day_start(p_day); e timestamptz := public._day_start(p_day + 1);
begin
  perform public._need_staff();
  return (with
    s as (select x.* from public.sales x where x.status = 'done' and x.created_at >= f and x.created_at < e),
    sp as (select y.* from public.sale_payments y join s on s.id = y.sale_id),
    j as (select x.* from public.jobs_view x where x.status = 'delivered' and not x.internal and x.delivered_at >= f and x.delivered_at < e),
    jp as (select y.* from public.job_payments y join public.jobs x on x.id = y.job_id and x.status <> 'cancelled' where y.created_at >= f and y.created_at < e),
    c as (select y.*, x.no, x.customer_name from public.installment_payments y join public.sales x on x.id = y.sale_id and x.status = 'done'
          where y.status = 'done' and y.created_at >= f and y.created_at < e),
    x as (select * from public.expenses where status = 'done' and kind = 'daily' and expense_date = p_day),
    p as (select * from public.purchases where status = 'done' and created_at >= f and created_at < e),
    t as (select * from public.tradeins where status = 'done' and kind = 'purchase' and created_at >= f and created_at < e),
    m as (select method, sum(amount) as amount, sum(fee) as fee from (select method, amount, fee from sp union all select method, amount, fee from jp union all select method, amount, 0 from c) z group by method)
    select jsonb_build_object('day', p_day,
      'sales', coalesce((select jsonb_agg(jsonb_build_object('no', s.no, 'at', s.created_at, 'name', s.customer_name, 'job', s.job_id is not null, 'ret', s.return_reason, 'total', s.total,
          'pay', (select string_agg(y.method, '+' order by y.id) from sp y where y.sale_id = s.id),
          'debt', coalesce((select sum(y.amount) from sp y where y.sale_id = s.id and y.method = 'installment'), 0),
          'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'total', case when s.subtotal <> 0 then round(i.line_total * s.total / s.subtotal, 2) else 0 end) order by i.id)
                    from public.sale_items i where i.sale_id = s.id)) order by s.created_at, s.id) from s), '[]'::jsonb),
      'jobs', coalesce((select jsonb_agg(jsonb_build_object('no', j.no, 'at', j.delivered_at, 'device', j.device, 'problem', j.problem, 'labor', j.total,
          'pay', coalesce((select string_agg(distinct y.method, '+') from public.job_payments y where y.job_id = j.id),
                          (select string_agg(distinct y.method, '+') from public.sales o join public.sale_payments y on y.sale_id = o.id where o.job_id = j.id))) order by j.delivered_at) from j), '[]'::jsonb),
      'expenses', coalesce((select jsonb_agg(jsonb_build_object('no', x.no, 'category', x.category, 'note', x.note, 'amount', x.amount, 'pay', x.pay_method) order by x.id) from x), '[]'::jsonb),
      'collected', coalesce((select jsonb_agg(jsonb_build_object('no', c.no, 'name', c.customer_name, 'at', c.created_at, 'amount', c.amount, 'pay', c.method) order by c.id) from c), '[]'::jsonb),
      'purchases', coalesce((select jsonb_agg(z order by z->>'no') from (
          select jsonb_build_object('no', p.no, 'name', coalesce(p.supplier, 'مورد'), 'amount', p.total, 'pay', p.pay_method) as z from p
          union all select jsonb_build_object('no', t.no, 'name', 'مستعمل: ' || t.device, 'amount', t.value, 'pay', coalesce(t.pay_method, 'cash')) from t) q), '[]'::jsonb),
      'methods', coalesce((select jsonb_object_agg(m.method, jsonb_build_object('amount', m.amount, 'fee', m.fee)) from m), '{}'::jsonb),
      'sales_total', (select coalesce(sum(total), 0) from s), 'sales_n', (select count(*) from s where return_of is null), 'returned', (select coalesce(-sum(total), 0) from s where return_of is not null),
      'labor_total', (select coalesce(sum(total), 0) from j), 'expenses_total', (select coalesce(sum(amount), 0) from x),
      'cash', jsonb_build_object('in', coalesce((select amount from m where method = 'cash'), 0), 'expenses', (select coalesce(sum(amount), 0) from x where pay_method = 'cash'),
          'purchases', (select coalesce(sum(total), 0) from p where pay_method = 'cash') + (select coalesce(sum(value), 0) from t where coalesce(pay_method, 'cash') = 'cash'))));
end $$;
revoke all on function public.day_sheet(date) from public, anon;
grant execute on function public.day_sheet(date) to authenticated;

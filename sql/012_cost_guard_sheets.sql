-- KAYAN MIX tracker — nothing sells under cost (sale, exchange or repair part), and the data behind the A4 sheets.

-- ───────── cost guard
-- lines whose money would end under the item's cost. p has the shape of a sale: items [{product_id, price, qty}], discount, payments [{method, amount}].
-- The invoice discount and the Tabby/Tamara commission are shared over the lines by value. Items with no recorded cost are not checked.
create or replace function public._below_cost(p jsonb)
returns table (i int, product_id bigint, name text, cost numeric, price numeric, net numeric, why text)
language sql stable security definer set search_path = public as $$
  with
  it as (select (t.o - 1)::int as i, (t.v->>'product_id')::bigint as pid, public._num(t.v,'qty') as qty, public._num(t.v,'price') as price
         from jsonb_array_elements(case when jsonb_typeof(p->'items') = 'array' then p->'items' else '[]'::jsonb end) with ordinality t(v, o)),
  f as (select coalesce(sum(public._num(t.v,'amount') * case t.v->>'method' when 'tabby' then s.tabby_rate when 'tamara' then s.tamara_rate else 0 end / 100), 0) as fee
        from jsonb_array_elements(case when jsonb_typeof(p->'payments') = 'array' then p->'payments' else '[]'::jsonb end) t(v), public.settings s where s.id = 1),
  k as (select sub, case when sub > 0 then (sub - public._num(p,'discount')) / sub else 1 end as d,
               case when sub > 0 then (sub - public._num(p,'discount') - f.fee) / sub else 1 end as n
        from (select coalesce(sum(qty * price), 0) as sub from it) x, f)
  select it.i, pr.id, pr.name, round(c.cost, 2), it.price, round(it.price * k.n, 2),
         case when it.price < round(c.cost, 2) then 'price' when round(it.price * k.d, 2) < round(c.cost, 2) then 'discount' else 'fee' end
  from it join public.products pr on pr.id = it.pid join public.product_costs c on c.product_id = pr.id cross join k
  where c.cost > 0 and round(it.price * k.n, 2) < round(c.cost, 2)
  order by it.i
$$;

-- the owner sees the figures, the worker only that it is under cost
create or replace function public._below_cost_text(p_name text, p_why text, p_net numeric, p_cost numeric) returns text
language sql stable security definer set search_path = public as $$
  select case p_why when 'price' then 'سعر «' || p_name || '» أقل من سعر التكلفة'
                    when 'discount' then '«' || p_name || '» بعد الخصم أقل من سعر التكلفة'
                    else '«' || p_name || '» بعد عمولة تابي/تمارا أقل من سعر التكلفة' end
         || case when public.is_owner() then ' (' || case when p_why = 'price' then '' else 'الصافي ' || trim_scale(p_net) || '، ' end
                                              || 'التكلفة ' || trim_scale(p_cost) || ')' else '' end
$$;

create or replace function public._guard_cost(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  select * into r from public._below_cost(p) limit 1;
  if found then raise exception '%. لا يمكن إتمام العملية', public._below_cost_text(r.name, r.why, r.net, r.cost); end if;
end $$;

-- live check while the invoice is being written
create or replace function public.cost_check(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._need_staff();
  return coalesce((select jsonb_agg(jsonb_build_object('i', i, 'why', why, 'msg', public._below_cost_text(name, why, net, cost)) order by i)
                   from public._below_cost(p)), '[]'::jsonb);
end $$;

do $$
declare def text; a text;
begin
  def := pg_get_functiondef('public.create_sale(jsonb)'::regprocedure); a := '  v_total := v_subtotal - v_discount;';
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then raise exception 'create_sale: total line not found'; end if;
  execute replace(def, a, a || E'\n  perform public._guard_cost(p);');
  def := pg_get_functiondef('public.create_repair(jsonb)'::regprocedure); a := '  insert into public.jobs (client_uid, device, problem, labor,';
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then raise exception 'create_repair: insert line not found'; end if;
  execute replace(def, a, E'  perform public._guard_cost(jsonb_build_object(''items'', v_parts,\n    ''payments'', jsonb_build_array(jsonb_build_object(''method'', v_method, ''amount'', v_total - v_manual))));\n\n' || a);
end $$;

-- ───────── sales sheet: every sold line and every repair of a period (dates are shop days, p_to not included)
create or replace function public.sales_sheet(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := public._day_start(p_from); e timestamptz := public._day_start(p_to);
begin
  perform public._need_owner();
  return (with
    s as (select s.*, coalesce((select sum(x.fee) from public.sale_payments x where x.sale_id = s.id), 0) as fee,
                 (select string_agg(x.method, '+' order by x.id) from public.sale_payments x where x.sale_id = s.id) as pay
          from public.sales s where s.status = 'done' and s.created_at >= f and s.created_at < e),
    j as (select * from public.jobs where status = 'delivered' and not internal and delivered_at >= f and delivered_at < e)
    select jsonb_build_object(
      'lines', coalesce((select jsonb_agg(jsonb_build_object('at', s.created_at, 'day', public._day(s.created_at), 'sale', s.id, 'no', s.no, 'job', s.job_id,
          'pid', i.product_id, 'name', i.name, 'cat', coalesce(p.category, 'قطع بدون مخزون'), 'qty', i.qty, 'price', i.price,
          'total', case when s.subtotal > 0 then i.line_total * s.total / s.subtotal else 0 end,
          'fee', case when s.subtotal > 0 then i.line_total * s.fee / s.subtotal else 0 end,
          'cost', i.qty * coalesce(c.unit_cost, 0), 'pay', s.pay) order by s.created_at, i.id)
        from s join public.sale_items i on i.sale_id = s.id left join public.products p on p.id = i.product_id
        left join public.sale_item_costs c on c.sale_item_id = i.id), '[]'::jsonb),
      'jobs', coalesce((select jsonb_agg(jsonb_build_object('at', j.delivered_at, 'day', public._day(j.delivered_at), 'id', j.id, 'no', j.no, 'device', j.device, 'problem', j.problem,
          'labor', v.total, 'fee', coalesce((select sum(x.fee) from public.job_payments x where x.job_id = j.id), 0),
          'parts', coalesce((select sum(x.total) from public.sales x where x.job_id = j.id and x.status = 'done'), 0),
          'pay', coalesce((select string_agg(distinct x.method, '+') from public.job_payments x where x.job_id = j.id),
                          (select string_agg(distinct y.method, '+') from public.sales x join public.sale_payments y on y.sale_id = x.id where x.job_id = j.id))) order by j.delivered_at)
        from j join public.jobs_view v on v.id = j.id), '[]'::jsonb)));
end $$;

-- ───────── stock sheet: opening stock, everything that moved, closing stock
--   first = stock before the period, plus the opening count of items added during it     inn = purchases and used scooters taken in
--   sold = sales · repair = parts used in repairs · adj = manual corrections             last = stock at the end of the period
create or replace function public.stock_sheet(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f timestamptz := public._day_start(p_from); e timestamptz := public._day_start(p_to);
begin
  perform public._need_owner();
  return coalesce((with
    m as (select m.product_id, m.qty_change as q, m.reason, m.created_at >= f as inside, s.job_id is not null as rep
          from public.stock_moves m left join public.sales s on m.ref_type = 'sale' and s.id = m.ref_id
          where m.created_at < e and (m.ref_type is null or m.ref_type = 'product' or not public._is_void(m.ref_type, m.ref_id))),
    a as (select product_id,
            coalesce(sum(q) filter (where not inside or reason = 'opening'), 0) as first,
            coalesce(sum(q) filter (where inside and reason in ('purchase','purchase_void','tradein','tradein_void')), 0) as inn,
            coalesce(-sum(q) filter (where inside and reason in ('sale','sale_void') and not rep), 0) as sold,
            coalesce(-sum(q) filter (where inside and (reason in ('repair_part','repair_part_return') or (reason in ('sale','sale_void') and rep))), 0) as repair,
            coalesce(sum(q) filter (where inside and reason = 'adjust'), 0) as adj,
            sum(q) as last, bool_or(inside) as moved
          from m group by product_id),
    w as (select i.product_id, sum(case when s.subtotal > 0 then i.line_total * s.total / s.subtotal else 0 end) as sales,
                 sum(case when s.subtotal > 0 then i.line_total * (s.total - coalesce((select sum(x.fee) from public.sale_payments x where x.sale_id = s.id), 0)) / s.subtotal else 0 end
                     - i.qty * coalesce(c.unit_cost, 0)) as profit
          from public.sale_items i join public.sales s on s.id = i.sale_id left join public.sale_item_costs c on c.sale_item_id = i.id
          where s.status = 'done' and s.created_at >= f and s.created_at < e and i.product_id is not null group by 1)
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'cat', p.category, 'used', p.condition = 'used',
        'first', coalesce(a.first, 0), 'inn', coalesce(a.inn, 0), 'sold', coalesce(a.sold, 0), 'repair', coalesce(a.repair, 0), 'adj', coalesce(a.adj, 0),
        'last', coalesce(a.last, 0), 'cost', coalesce(c.cost, 0), 'price', p.price, 'sales', coalesce(w.sales, 0), 'profit', coalesce(w.profit, 0)) order by p.category, p.name)
    from public.products p left join a on a.product_id = p.id left join w on w.product_id = p.id left join public.product_costs c on c.product_id = p.id
    where p.created_at < e and (p.active or coalesce(a.last, 0) <> 0 or a.moved) and not (not p.active and public._is_void('product', p.id))), '[]'::jsonb);
end $$;

revoke all on function public._below_cost(jsonb), public._below_cost_text(text, text, numeric, numeric), public._guard_cost(jsonb) from public, anon, authenticated;
revoke all on function public.cost_check(jsonb), public.sales_sheet(date, date), public.stock_sheet(date, date) from public, anon;
grant execute on function public.cost_check(jsonb), public.sales_sheet(date, date), public.stock_sheet(date, date) to authenticated;

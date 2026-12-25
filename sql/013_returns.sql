-- KAYAN MIX tracker — returns on earlier invoices, by the owner only, with a reason.
-- A return is a row in sales with its own number (R-00001) and negative amounts, dated the day the money goes back.
-- So every total, profit and report comes out net by itself, and the days before the return keep their numbers.
--   return_of      the invoice it came from (sales) / the line it came from (sale_items)
--   restocked      false = damaged goods: the pieces stay out of stock and their cost stays a loss
--   paid back      'same' = as the customer paid (Tabby/Tamara commission comes back with it), or cash / card / transfer

create sequence if not exists public.return_no_seq;
revoke all on sequence public.return_no_seq from anon, authenticated;

alter table public.sales add column return_of bigint references public.sales(id), add column return_reason text, add column restocked boolean;
alter table public.sale_items add column return_of bigint references public.sale_items(id);
create index sales_return_of_idx on public.sales (return_of) where return_of is not null;
create index sale_items_return_of_idx on public.sale_items (return_of) where return_of is not null;
alter table public.sales add constraint sales_return_check check (return_of is null or (return_reason is not null and restocked is not null and total <= 0));
alter table public.sale_items drop constraint sale_items_qty_check, add constraint sale_items_qty_check check (case when return_of is null then qty > 0 else qty < 0 end);
alter table public.sale_payments drop constraint sale_payments_amount_check, add constraint sale_payments_amount_check check (amount <> 0);
alter table public.stock_moves drop constraint stock_moves_reason_check, add constraint stock_moves_reason_check check (reason in
  ('opening','purchase','purchase_void','sale','sale_void','sale_return','tradein','tradein_void','tradein_return','repair_part','repair_part_return','adjust'));

-- the commission given back is worked out by create_return from the commission that was really taken
create or replace function public._set_fee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.amount < 0 then new.fee := coalesce(new.fee, 0); return new; end if;
  new.fee := coalesce((select round(new.amount * case new.method when 'tabby' then tabby_rate when 'tamara' then tamara_rate else 0 end / 100, 2)
                       from public.settings where id = 1), 0);
  return new;
end $$;

create or replace function public.create_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._need_owner();
  v_sale public.sales; v_ret public.sales; r record; v_si bigint;
  v_reason text := public._txt(p,'reason'); v_method text := coalesce(p->>'method','same'); v_restock boolean := (p->>'restock')::boolean;
  v_gross numeric := 0; v_max numeric; v_amount numeric; v_left numeric; v_full boolean; v_share numeric; v_part numeric; v_last bigint;
  v_rows jsonb;
begin
  if nullif(p->>'client_uid','') is not null then
    select * into v_ret from public.sales where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_ret.id, 'no', v_ret.no, 'duplicate', true); end if;
  end if;
  select * into v_sale from public.sales where id = (p->>'sale_id')::bigint for update;
  if not found or v_sale.status <> 'done' then raise exception 'الفاتورة غير موجودة'; end if;
  if v_sale.return_of is not null then raise exception 'هذه فاتورة استرجاع'; end if;
  if v_reason is null then raise exception 'اكتب سبب الاسترجاع'; end if;
  if v_restock is null then raise exception 'حدد حالة البضاعة: سليمة أو تالفة'; end if;
  if v_method not in ('same','cash','card','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;

  -- each returned line with what is still left of it on the invoice
  select jsonb_agg(jsonb_build_object('id', w.id, 'back', w.qty, 'price', i.price, 'remain',
           i.qty + coalesce((select sum(x.qty) from public.sale_items x join public.sales s on s.id = x.sale_id and s.status = 'done' where x.return_of = i.id), 0)))
    into v_rows
  from (select (t.v->>'id')::bigint as id, sum(public._num(t.v,'qty'))::int as qty
        from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) t(v) group by 1 having sum(public._num(t.v,'qty')) <> 0) w
  left join public.sale_items i on i.id = w.id and i.sale_id = v_sale.id;
  if v_rows is null then raise exception 'حدد الصنف الراجع'; end if;
  if exists (select 1 from jsonb_to_recordset(v_rows) t(back int, remain int) where remain is null or back < 0 or back > remain) then
    raise exception 'الكمية أكبر من الباقي في الفاتورة'; end if;
  select sum(back * price), sum(back) = (select sum(qty) from public.sale_items where sale_id = v_sale.id) into v_gross, v_full
  from jsonb_to_recordset(v_rows) t(back int, price numeric);

  v_left := v_sale.total + coalesce((select sum(total) from public.sales where return_of = v_sale.id and status = 'done'), 0);
  v_max := least(case when v_sale.subtotal > 0 then round(v_gross * v_sale.total / v_sale.subtotal, 2) else 0 end, v_left);
  v_amount := round(case when nullif(p->>'amount','') is null then v_max else public._num(p,'amount') end, 2);
  if v_amount > v_max then raise exception 'المبلغ أكبر من قيمة الأصناف الراجعة (%)', v_max; end if;
  if v_amount < 0 or (v_amount = 0 and v_max > 0) then raise exception 'اكتب المبلغ الراجع للعميل'; end if;

  insert into public.sales (no, client_uid, customer_name, customer_phone, subtotal, discount, total, created_by, return_of, return_reason, restocked)
  values ('R-' || lpad(nextval('public.return_no_seq')::text, 5, '0'), nullif(p->>'client_uid','')::uuid, v_sale.customer_name, v_sale.customer_phone,
          -v_gross, v_amount - v_gross, -v_amount, v_uid, v_sale.id, v_reason, v_restock)
  returning * into v_ret;

  for r in select i.*, t.back, coalesce(c.unit_cost, 0) as unit_cost from jsonb_to_recordset(v_rows) t(id bigint, back int) join public.sale_items i on i.id = t.id
           left join public.sale_item_costs c on c.sale_item_id = i.id order by i.id loop
    insert into public.sale_items (sale_id, product_id, name, qty, price, serial_no, line_total, return_of)
    values (v_ret.id, r.product_id, r.name, -r.back, r.price, r.serial_no, -r.back * r.price, r.id) returning id into v_si;
    insert into public.sale_item_costs (sale_item_id, unit_cost) values (v_si, case when v_restock then r.unit_cost else 0 end);
    if v_restock and r.product_id is not null then
      perform public._move(r.product_id, r.back, 'sale_return', 'sale', v_ret.id, v_reason);
      update public.products set active = true where id = r.product_id and not active;
    end if;
  end loop;

  if v_amount > 0 and v_method <> 'same' then
    insert into public.sale_payments (sale_id, method, amount) values (v_ret.id, v_method, -v_amount);
  elsif v_amount > 0 then
    v_part := v_amount; select max(id) into v_last from public.sale_payments where sale_id = v_sale.id;
    for r in select y.*, t.product_id as old_id, t.value as old_value, pr.qty as old_qty, coalesce(c.cost, 0) as old_cost
             from public.sale_payments y left join public.tradeins t on t.id = y.tradein_id
             left join public.products pr on pr.id = t.product_id left join public.product_costs c on c.product_id = t.product_id
             where y.sale_id = v_sale.id order by y.id loop
      if r.method = 'tradein' then      -- the customer's old scooter goes back to him instead of its value
        if not v_full or v_amount <> v_sale.total then raise exception 'إرجاع الاسكوتر القديم يكون مع إرجاع الفاتورة كاملة'; end if;
        if coalesce(r.old_qty, 0) < 1 or r.old_cost <> r.old_value then raise exception 'الاسكوتر القديم انباع أو اتصرف عليه، رجّع المبلغ كاش أو تحويل'; end if;
        perform public._move(r.old_id, -1, 'tradein_return', 'sale', v_ret.id, v_reason);
      end if;
      v_share := case when r.id = v_last then v_part else round(v_amount * r.amount / v_sale.total, 2) end;
      v_part := v_part - v_share;
      if v_share > 0 then
        insert into public.sale_payments (sale_id, method, amount, fee, tradein_id) values (v_ret.id, r.method, -v_share, -round(r.fee * v_share / r.amount, 2), r.tradein_id);
      end if;
    end loop;
  end if;
  return jsonb_build_object('id', v_ret.id, 'no', v_ret.no, 'total', v_amount);
end $$;
revoke all on function public.create_return(jsonb) from public, anon;
grant execute on function public.create_return(jsonb) to authenticated;

-- deleting an invoice deletes its returns with it; deleting a return puts everything back as it was
create or replace function public.void_sale(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_sale public.sales; r record;
begin
  perform public._need_owner();
  select * into v_sale from public.sales where id = p_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if v_sale.status = 'void' then raise exception 'الفاتورة ملغاة مسبقاً'; end if;
  for r in select id from public.sales where return_of = p_id and status = 'done' loop perform public.void_sale(r.id, p_reason); end loop;
  update public.sales set status = 'void', void_reason = nullif(trim(p_reason),''), voided_at = now(), voided_by = auth.uid()
  where id = p_id;
  if v_sale.return_of is null or v_sale.restocked then
    for r in select product_id, qty from public.sale_items where sale_id = p_id and product_id is not null loop
      perform public._move(r.product_id, r.qty, 'sale_void', 'sale', p_id);
    end loop;
  end if;
  if v_sale.return_of is not null then
    for r in select t.product_id from public.sale_payments y join public.tradeins t on t.id = y.tradein_id where y.sale_id = p_id loop
      perform public._move(r.product_id, 1, 'sale_void', 'sale', p_id);
    end loop;
  end if;
  for r in select id, product_id from public.tradeins where sale_id = p_id and status = 'done' loop
    update public.tradeins set status = 'void' where id = r.id;
    perform public._move(r.product_id, -1, 'tradein_void', 'tradein', r.id);
    update public.products set active = false where id = r.product_id;
  end loop;
end $$;

-- the log: a return is its own kind, and an invoice shows that something came back from it
create or replace view public.activity with (security_invoker = true) as
  select case when s.return_of is null then 'sale' else 'return' end as kind, s.id, s.no,
         case when s.return_of is not null then s.return_reason || ' — من ' || coalesce(o.no, '')
              else case when s.job_id is not null then 'قطع صيانة — ' || coalesce(sj.device, '') else coalesce(s.customer_name, 'عميل') end
                   || case when exists (select 1 from public.sales x where x.return_of = s.id and x.status = 'done') then ' (فيها استرجاع)' else '' end end as title,
         s.total as amount, s.status, s.created_at, s.created_by
  from public.sales s left join public.jobs sj on sj.id = s.job_id left join public.sales o on o.id = s.return_of
  union all select 'purchase', p.id, p.no, coalesce(p.supplier, 'مورد'), p.total, p.status, p.created_at, p.created_by from public.purchases p
  union all select 'tradein', t.id, t.no, t.device, t.value, t.status, t.created_at, t.created_by from public.tradeins t
  union all select 'job', j.id, j.no, j.device || ' — ' || j.problem, j.labor::numeric, j.status, j.created_at, j.created_by from public.jobs j where not j.internal
  union all select 'expense', e.id, e.no, e.category || coalesce(' — ' || e.note, ''), e.amount, e.status, e.created_at, e.created_by from public.expenses e;
revoke all on public.activity from anon;
grant select on public.activity to authenticated;

-- profit by day: sales are net of returns; returns has what went back, sales_n counts invoices only
drop function public._profit_days(date, date);
create function public._profit_days(p_from date, p_to date)
returns table (d date, sales_n bigint, sales numeric, cogs numeric, fees numeric, jobs_n bigint, labor numeric, profit numeric, returns numeric)
language sql stable security definer set search_path = public as $$
  with
  b as (select public._day_start(p_from) as f, public._day_start(p_to) as t),
  days as (select g::date as d from generate_series(p_from::timestamp,
             (least(p_to, public._day(now()) + 1) - 1)::timestamp, interval '1 day') g),
  s as (select s.id, s.total, s.return_of is not null as ret, public._day(s.created_at) as d from public.sales s, b
        where s.status = 'done' and s.created_at >= b.f and s.created_at < b.t),
  sa as (select s.d, count(*) filter (where not s.ret) as n, sum(s.total) as v, -sum(s.total) filter (where s.ret) as ret from s group by s.d),
  sc as (select s.d, sum(i.qty * coalesce(c.unit_cost, 0)) as v from s join public.sale_items i on i.sale_id = s.id
         left join public.sale_item_costs c on c.sale_item_id = i.id group by s.d),
  sf as (select s.d, sum(p.fee) as v from s join public.sale_payments p on p.sale_id = s.id group by s.d),
  j as (select j.id, j.total, public._day(j.delivered_at) as d from public.jobs_view j, b
        where not j.internal and j.status = 'delivered' and j.delivered_at >= b.f and j.delivered_at < b.t),
  ja as (select j.d, count(*) as n, sum(j.total) as v from j group by j.d),
  jc as (select j.d, sum(jp.qty * coalesce(c.unit_cost, 0)) as v from j join public.job_parts jp on jp.job_id = j.id
         left join public.job_part_costs c on c.job_part_id = jp.id group by j.d),
  jf as (select public._day(p.created_at) as d, sum(p.fee) as v from public.job_payments p
         join public.jobs j on j.id = p.job_id and j.status <> 'cancelled', b
         where p.created_at >= b.f and p.created_at < b.t group by 1),
  r as (select days.d, coalesce(sa.n, 0) as sales_n, coalesce(sa.v, 0) as sales, coalesce(sc.v, 0) + coalesce(jc.v, 0) as cogs,
               coalesce(sf.v, 0) + coalesce(jf.v, 0) as fees, coalesce(ja.n, 0) as jobs_n, coalesce(ja.v, 0) as labor, coalesce(sa.ret, 0) as returns
        from days left join sa using (d) left join sc using (d) left join sf using (d) left join ja using (d)
        left join jc using (d) left join jf using (d))
  select r.d, r.sales_n, r.sales, r.cogs, r.fees, r.jobs_n, r.labor, r.sales + r.labor - r.cogs - r.fees, r.returns from r
$$;
revoke all on function public._profit_days(date, date) from public, anon, authenticated;

-- the other reports: the same small changes in the functions as they stand; every one must be found
do $$
declare e text[]; def text; new text;
begin
  foreach e slice 1 in array array[
    ['dashboard(timestamptz,timestamptz)', $a$'count', (select count(*) from s),$a$, $a$'count', (select count(*) from s where return_of is null),
        'returns', (select coalesce(-sum(total),0) from s where return_of is not null),$a$],
    ['dashboard(timestamptz,timestamptz)', 'having sum(fee) > 0', 'having sum(fee) <> 0'],
    ['dashboard(timestamptz,timestamptz)', 'group by name order by sum(qty) desc', 'group by name having sum(qty) > 0 order by sum(qty) desc'],
    ['dashboard(timestamptz,timestamptz)', 'count(*) as n from s group by 1', 'count(*) filter (where return_of is null) as n from s group by 1'],
    ['profit_report(date,date)', 's.subtotal > 0', 's.subtotal <> 0'],
    ['profit_report(date,date)', $a$'labor', labor, 'profit', profit)$a$, $a$'labor', labor, 'profit', profit, 'returns', returns)$a$],
    ['profit_report(date,date)', 'group by name order by sum(profit) desc', 'group by name having sum(qty) > 0 order by sum(profit) desc'],
    ['_item_report(date,date)', 's.subtotal > 0', 's.subtotal <> 0'],
    -- "last sale" is the last one that was not brought back whole
    ['_item_report(date,date)', 'where i.product_id is not null group by 1),
  w as', 'where i.product_id is not null and i.qty + coalesce((select sum(x.qty) from public.sale_items x join s on s.id = x.sale_id where x.return_of = i.id), 0) > 0 group by 1),
  w as'],
    ['_item_report(date,date)', 'where p.sold > 0 or p.stock > 0', 'where p.sold <> 0 or p.stock > 0'],
    ['_item_report(date,date)', 'when y.sold = 0 then', 'when y.sold <= 0 then'],
    ['sales_sheet(date,date)', 's.subtotal > 0', 's.subtotal <> 0'],
    ['sales_sheet(date,date)', $a$as pay
          from public.sales s where$a$, $a$as pay,
                 coalesce(s.job_id, (select o.job_id from public.sales o where o.id = s.return_of)) as rep
          from public.sales s where$a$],
    ['sales_sheet(date,date)', $a$'job', s.job_id,$a$, $a$'job', s.rep, 'ret', s.return_reason,$a$],
    ['stock_sheet(date,date)', 's.subtotal > 0', 's.subtotal <> 0'],
    ['stock_sheet(date,date)', 's.job_id is not null as rep', 'coalesce(s.job_id, (select o.job_id from public.sales o where o.id = s.return_of)) is not null as rep'],
    ['stock_sheet(date,date)', $a$'tradein','tradein_void')$a$, $a$'tradein','tradein_void','tradein_return')$a$],
    ['stock_sheet(date,date)', $a$reason in ('sale','sale_void')$a$, $a$reason in ('sale','sale_void','sale_return')$a$]]
  loop
    def := pg_get_functiondef(('public.' || e[1])::regprocedure); new := replace(def, e[2], e[3]);
    if new = def then raise exception 'returns: "%" not found in %', e[2], e[1]; end if;
    execute new;
  end loop;
end $$;

-- KAYAN MIX tracker — one-step repair: scooter, fault, parts, labour.
-- Parts are booked as a normal sale (S-…) linked to the repair; the repair itself (M-…) carries the labour only.

alter table public.sales add column job_id bigint references public.jobs(id);
create unique index sales_job_idx on public.sales (job_id) where job_id is not null;
alter table public.jobs alter column customer_name drop not null;

create or replace function public.create_repair(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._need_staff();
  v_j public.jobs; v_sale public.sales; v_item jsonb;
  v_parts jsonb := case when jsonb_typeof(p->'parts') = 'array' then p->'parts' else '[]'::jsonb end;
  v_labor numeric := round(public._num(p,'labor'), 2);
  v_manual numeric := round(public._num(p,'parts_price'), 2);   -- parts typed as a price only, not in stock
  v_method text := coalesce(public._txt(p,'method'), 'cash');
  v_total numeric := v_manual; v_pid bigint; v_name text; v_qty int; v_price numeric; v_si bigint;
begin
  if p->>'client_uid' is not null then
    select * into v_j from public.jobs where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_j.id, 'no', v_j.no, 'duplicate', true); end if;
  end if;
  if public._txt(p,'device') is null then raise exception 'نوع الاسكوتر مطلوب'; end if;
  if public._txt(p,'problem') is null then raise exception 'اكتب العطل'; end if;
  if v_labor < 0 then raise exception 'المصنعية غير صحيحة'; end if;
  if v_manual < 0 then raise exception 'سعر القطع غير صحيح'; end if;
  if v_method not in ('cash','card','tabby','tamara','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;
  for v_item in select * from jsonb_array_elements(v_parts) loop
    v_qty := public._num(v_item,'qty')::int; v_price := round(public._num(v_item,'price', -1), 2);
    if v_qty <= 0 then raise exception 'كمية غير صحيحة'; end if;
    if v_price < 0 then raise exception 'سعر غير صحيح'; end if;
    v_total := v_total + v_qty * v_price;
  end loop;

  insert into public.jobs (client_uid, device, problem, labor, job_type, status, delivered_at, created_by)
  values (nullif(p->>'client_uid','')::uuid, public._txt(p,'device'), public._txt(p,'problem'), v_labor,
          'paid', 'delivered', now(), v_uid)
  returning * into v_j;
  insert into public.job_events (job_id, status, created_by) values (v_j.id, 'delivered', v_uid);
  if v_labor > 0 then
    insert into public.job_payments (job_id, method, amount, created_by) values (v_j.id, v_method, v_labor, v_uid);
  end if;

  if v_manual > 0 or jsonb_array_length(v_parts) > 0 then
    insert into public.sales (job_id, subtotal, discount, total, notes, created_by)
    values (v_j.id, v_total, 0, v_total, v_j.device || ' — ' || v_j.problem, v_uid)
    returning * into v_sale;
    for v_item in select * from jsonb_array_elements(v_parts) loop
      v_pid := (v_item->>'product_id')::bigint;
      select name into v_name from public.products where id = v_pid for update;
      if not found then raise exception 'القطعة غير موجودة في المخزون'; end if;
      v_qty := public._num(v_item,'qty')::int; v_price := round(public._num(v_item,'price'), 2);
      insert into public.sale_items (sale_id, product_id, name, qty, price, line_total)
      values (v_sale.id, v_pid, v_name, v_qty, v_price, v_qty * v_price) returning id into v_si;
      insert into public.sale_item_costs (sale_item_id, unit_cost) values (v_si, public._cost_of(v_pid));
      perform public._move(v_pid, -v_qty, 'sale', 'sale', v_sale.id);
    end loop;
    if v_manual > 0 then
      insert into public.sale_items (sale_id, name, qty, price, line_total)
      values (v_sale.id, 'قطع غيار صيانة', 1, v_manual, v_manual) returning id into v_si;
      insert into public.sale_item_costs (sale_item_id, unit_cost) values (v_si, 0);
    end if;
    if v_total > 0 then
      insert into public.sale_payments (sale_id, method, amount) values (v_sale.id, v_method, v_total);
    end if;
  end if;
  return jsonb_build_object('id', v_j.id, 'no', v_j.no, 'sale_no', v_sale.no, 'total', v_labor + v_total);
end $$;

-- cancels the repair, its labour and the linked parts sale (stock goes back)
create or replace function public.void_repair(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_owner(); v_j public.jobs; v_sid bigint;
begin
  select * into v_j from public.jobs where id = p_id and not internal for update;
  if not found then raise exception 'أمر الصيانة غير موجود'; end if;
  if v_j.status = 'cancelled' then raise exception 'الصيانة ملغاة مسبقاً'; end if;
  update public.jobs set status = 'cancelled', delivered_at = null, updated_at = now() where id = p_id;
  insert into public.job_events (job_id, status, note, created_by)
  values (p_id, 'cancelled', nullif(trim(p_reason), ''), v_uid);
  select id into v_sid from public.sales where job_id = p_id and status = 'done';
  if v_sid is not null then perform public.void_sale(v_sid, p_reason); end if;
end $$;

create or replace view public.activity with (security_invoker = true) as
select 'sale'::text as kind, s.id, s.no,
       case when s.job_id is not null then 'قطع صيانة — ' || coalesce(sj.device, '') else coalesce(s.customer_name, 'عميل') end as title,
       s.total as amount, s.status, s.created_at, s.created_by
from public.sales s left join public.jobs sj on sj.id = s.job_id
union all
select 'purchase', p.id, p.no, coalesce(p.supplier, 'مورد'), p.total, p.status, p.created_at, p.created_by
from public.purchases p
union all
select 'tradein', t.id, t.no, t.device, t.value, t.status, t.created_at, t.created_by from public.tradeins t
union all
select 'job', j.id, j.no, j.device || ' — ' || j.problem, j.labor::numeric, j.status, j.created_at, j.created_by
from public.jobs j where not j.internal
union all
select 'expense', e.id, e.no, e.category || coalesce(' — ' || e.note, ''), e.amount, e.status, e.created_at, e.created_by
from public.expenses e;
revoke all on public.activity from anon;
grant select on public.activity to authenticated;

-- dashboard: payments of cancelled repairs no longer count
do $$
declare def text := pg_get_functiondef('public.dashboard(timestamptz,timestamptz)'::regprocedure);
  a text := 'jp as (select * from public.job_payments where created_at >= p_from and created_at < p_to)';
begin
  if position(a in def) = 0 then raise exception 'dashboard: job payments part not found'; end if;
  execute replace(def, a, 'jp as (select p.* from public.job_payments p join public.jobs j on j.id = p.job_id and j.status <> ''cancelled''
         where p.created_at >= p_from and p.created_at < p_to)');
end $$;

revoke all on function public.create_repair(jsonb), public.void_repair(bigint, text) from public, anon;
grant execute on function public.create_repair(jsonb), public.void_repair(bigint, text) to authenticated;

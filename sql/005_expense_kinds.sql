-- KAYAN MIX tracker — daily vs monthly expenses, fixed monthly templates, prorated net profit
alter table public.expenses add column kind text not null default 'daily' check (kind in ('daily','monthly'));
alter table public.expenses add column month date;
alter table public.expenses add column template_id bigint;

create table public.expense_templates (
  id bigint generated always as identity primary key,
  name text not null,
  category text not null,
  amount numeric(12,2) not null default 0 check (amount >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.expenses add constraint expenses_template_fk foreign key (template_id) references public.expense_templates(id);
create unique index expenses_template_month_uq on public.expenses (template_id, month) where status = 'done' and template_id is not null;

alter table public.expense_templates enable row level security;
revoke all on public.expense_templates from anon;
revoke insert, update, delete, truncate on public.expense_templates from authenticated;
grant select on public.expense_templates to authenticated;
create policy owner_read on public.expense_templates for select to authenticated using (public.is_owner());

-- workers see daily expenses only (monthly ones include salaries and rent)
drop policy staff_read on public.expenses;
create policy exp_read on public.expenses for select to authenticated
  using (public.is_owner() or (kind = 'daily' and public.is_staff()));

create or replace function public.create_expense(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_e public.expenses; v_pay text := coalesce(public._txt(p,'pay_method'), 'cash');
  v_kind text := coalesce(public._txt(p,'kind'), 'daily'); v_date date; v_month date; v_tpl bigint := nullif(p->>'template_id','')::bigint;
begin
  if p->>'client_uid' is not null then
    select * into v_e from public.expenses where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_e.id, 'no', v_e.no, 'duplicate', true); end if;
  end if;
  if v_kind not in ('daily','monthly') then raise exception 'نوع غير معروف'; end if;
  if v_kind = 'monthly' then perform public._need_owner(); end if;
  if public._txt(p,'category') is null then raise exception 'اختر نوع المصروف'; end if;
  if public._num(p,'amount') <= 0 then raise exception 'اكتب المبلغ'; end if;
  if v_pay not in ('cash','card','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;
  v_date := coalesce(nullif(p->>'expense_date','')::date, (now() at time zone 'Asia/Riyadh')::date);
  if v_kind = 'monthly' then
    v_month := date_trunc('month', coalesce(nullif(p->>'month','')::date, v_date))::date;
  end if;
  insert into public.expenses (client_uid, kind, month, template_id, category, amount, pay_method, expense_date, note, photos, created_by)
  values (nullif(p->>'client_uid','')::uuid, v_kind, v_month, case when v_kind = 'monthly' then v_tpl end,
          public._txt(p,'category'), public._num(p,'amount'), v_pay, v_date, public._txt(p,'note'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p->'photos','[]'::jsonb))), '{}'), v_uid)
  returning * into v_e;
  return jsonb_build_object('id', v_e.id, 'no', v_e.no);
exception when unique_violation then
  raise exception 'هذا المصروف الشهري مسجل لهذا الشهر';
end $$;

create or replace function public.save_expense_template(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p->>'id','')::bigint;
begin
  perform public._need_owner();
  if v_id is null then
    if public._txt(p,'name') is null or public._txt(p,'category') is null then raise exception 'اكتب الاسم والنوع'; end if;
    insert into public.expense_templates (name, category, amount) values (public._txt(p,'name'), public._txt(p,'category'), public._num(p,'amount'))
    returning id into v_id;
  else
    update public.expense_templates set name = coalesce(public._txt(p,'name'), name), category = coalesce(public._txt(p,'category'), category),
      amount = public._num(p,'amount', amount), active = coalesce((p->>'active')::boolean, active) where id = v_id;
    if not found then raise exception 'غير موجود'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.dashboard(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_owner boolean := public.is_owner(); r jsonb;
  d_from date := (p_from at time zone 'Asia/Riyadh')::date; d_to date := (p_to at time zone 'Asia/Riyadh')::date;
  cur_month date := date_trunc('month', (now() at time zone 'Asia/Riyadh'))::date;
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
  exd as (select category, amount from public.expenses where status = 'done' and kind = 'daily'
          and expense_date >= d_from and expense_date < d_to),
  -- monthly expenses spread over the days of their month; the period takes its share
  exm as (select category, amount * greatest(0, least(d_to, (month + interval '1 month')::date) - greatest(d_from, month))::numeric
                 / ((month + interval '1 month')::date - month) as amount
          from public.expenses where status = 'done' and kind = 'monthly'
          and month < d_to and (month + interval '1 month')::date > d_from),
  exa as (select category, amount from exd union all select category, amount from exm where v_owner),
  pay as (select method, sum(amount) as amount from (select method, amount from sp union all select method, amount from jp) x group by method),
  sprofit as (select (select coalesce(sum(line_total - qty * coalesce(unit_cost,0)),0) from si)
                     - (select coalesce(sum(discount),0) from s) as v),
  jprofit as (select coalesce(sum(jd.total - coalesce(jpc.cost,0)),0) as v from jd left join jpc on jpc.job_id = jd.id),
  pend as (select t.* from public.expense_templates t where t.active and not exists
             (select 1 from public.expenses e where e.template_id = t.id and e.month = cur_month and e.status = 'done'))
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
    'expenses', jsonb_build_object(
        'daily', (select round(coalesce(sum(amount),0), 2) from exd),
        'monthly', case when v_owner then (select round(coalesce(sum(amount),0), 2) from exm) end,
        'total', (select round(coalesce(sum(amount),0), 2) from exa),
        'by_category', coalesce((select jsonb_agg(x order by x.total desc) from
            (select category, round(sum(amount), 2) as total from exa group by category) x), '[]'::jsonb),
        'pending_count', case when v_owner then (select count(*) from pend) end,
        'pending_total', case when v_owner then (select coalesce(sum(amount),0) from pend) end),
    'net_profit', case when v_owner then round((select v from sprofit) + (select v from jprofit)
                                         - (select coalesce(sum(amount),0) from exa), 2) end,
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

revoke all on function public.save_expense_template(jsonb) from public, anon;
grant execute on function public.save_expense_template(jsonb) to authenticated;
revoke all on function public.create_expense(jsonb) from public, anon;
grant execute on function public.create_expense(jsonb) to authenticated;
revoke all on function public.dashboard(timestamptz, timestamptz) from public, anon;
grant execute on function public.dashboard(timestamptz, timestamptz) to authenticated;

-- KAYAN MIX tracker — sales on installments for people the shop knows.
-- The sale is an ordinary invoice: it counts, with its profit, on the day it is made. What is not paid then is a
-- sale_payments row with method 'installment', and its dates are in installments. Money collected later is in
-- installment_payments: it is never a second sale. Payments settle the oldest date first, so part payments and early
-- payments need nothing special. A return takes from what is still owed first (the last dates go first).

create table public.installments (
  id bigint generated always as identity primary key,
  sale_id bigint not null references public.sales(id),
  due_date date not null,
  amount numeric(12,2) not null check (amount > 0)
);
create index installments_sale_idx on public.installments (sale_id);
create table public.installment_payments (
  id bigint generated always as identity primary key,
  client_uid uuid unique,
  sale_id bigint not null references public.sales(id),
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash','card','transfer')),
  status text not null default 'done' check (status in ('done','void')),
  created_at timestamptz not null default now(),
  created_by uuid
);
create index installment_payments_sale_idx on public.installment_payments (sale_id);
create index installment_payments_day_idx on public.installment_payments (created_at) where status = 'done';
alter table public.installments enable row level security;
alter table public.installment_payments enable row level security;
revoke all on public.installments, public.installment_payments from anon, authenticated;
grant select on public.installments, public.installment_payments to authenticated;
create policy staff_read on public.installments for select using (public.is_staff() and not public._is_void('sale', sale_id));
create policy staff_read on public.installment_payments for select using (public.is_staff() and status <> 'void' and not public._is_void('sale', sale_id));

alter table public.sale_payments drop constraint sale_payments_method_check, add constraint sale_payments_method_check
  check (method in ('cash','card','tabby','tamara','transfer','tradein','installment'));

-- every date of a plan with what is paid and what is left of it
create or replace function public._installment_lines(p_sale bigint default null)
returns table (id bigint, sale_id bigint, due_date date, amount numeric, paid numeric, remain numeric)
language sql stable security definer set search_path = public as $$
  with
  f as (select s.id as sale_id,
          (select coalesce(sum(y.amount), 0) from public.sale_payments y join public.sales x on x.id = y.sale_id
           where y.method = 'installment' and x.status = 'done' and (x.id = s.id or x.return_of = s.id)) as debt,
          (select coalesce(sum(y.amount), 0) from public.installment_payments y where y.sale_id = s.id and y.status = 'done') as paid
        from public.sales s where s.status = 'done' and (p_sale is null or s.id = p_sale) and exists (select 1 from public.installments i where i.sale_id = s.id)),
  l as (select i.id, i.sale_id, i.due_date, i.amount, sum(i.amount) over (partition by i.sale_id order by i.due_date, i.id) - i.amount as before
        from public.installments i),
  e as (select l.id, l.sale_id, l.due_date, l.before, f.paid, greatest(least(l.amount, f.debt - l.before), 0) as due from l join f on f.sale_id = l.sale_id)
  select e.id, e.sale_id, e.due_date, e.due, greatest(least(e.due, e.paid - e.before), 0), e.due - greatest(least(e.due, e.paid - e.before), 0)
  from e where e.due > 0 order by e.sale_id, e.due_date, e.id
$$;

create or replace function public._check_installments(p jsonb) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_debt numeric; v_sum numeric; v_n int; v_bad boolean; v_app boolean;
begin
  select coalesce(sum(public._num(t.v,'amount')) filter (where t.v->>'method' = 'installment'), 0), coalesce(bool_or(t.v->>'method' in ('tabby','tamara') and public._num(t.v,'amount') > 0), false)
    into v_debt, v_app from jsonb_array_elements(case when jsonb_typeof(p->'payments') = 'array' then p->'payments' else '[]'::jsonb end) t(v);
  select count(*), coalesce(sum(public._num(t.v,'amount')), 0), coalesce(bool_or(public._num(t.v,'amount') <= 0 or public._txt(t.v,'due') is null or (t.v->>'due')::date < public._day(now())), false)
    into v_n, v_sum, v_bad from jsonb_array_elements(case when jsonb_typeof(p->'installments') = 'array' then p->'installments' else '[]'::jsonb end) t(v);
  if v_n = 0 and v_debt = 0 then return; end if;
  if public._txt(p,'customer_name') is null then raise exception 'اكتب اسم العميل لبيع الأقساط'; end if;
  if v_app then raise exception 'الأقساط لا تُجمع مع تابي أو تمارا'; end if;
  if v_n = 0 or v_debt <= 0 or v_n > 60 then raise exception 'راجع عدد الأقساط'; end if;
  if v_bad then raise exception 'راجع مواعيد الأقساط ومبالغها'; end if;
  if v_sum <> v_debt then raise exception 'مجموع الأقساط (%) لا يساوي الباقي (%)', v_sum, v_debt; end if;
end $$;

create or replace function public.pay_installment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_sale public.sales; v_id bigint; v_left numeric; v_amount numeric := round(public._num(p,'amount'), 2); v_method text := coalesce(p->>'method','cash');
begin
  if nullif(p->>'client_uid','') is not null then
    select id into v_id from public.installment_payments where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_id, 'duplicate', true); end if;
  end if;
  select * into v_sale from public.sales where id = (p->>'sale_id')::bigint for update;
  if not found or v_sale.status <> 'done' then raise exception 'الفاتورة غير موجودة'; end if;
  if v_method not in ('cash','card','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;
  select coalesce(sum(remain), 0) into v_left from public._installment_lines(v_sale.id);
  if v_left <= 0 then raise exception 'لا يوجد باقي على هذه الفاتورة'; end if;
  if v_amount <= 0 then raise exception 'اكتب مبلغ القسط'; end if;
  if v_amount > v_left then raise exception 'المبلغ أكبر من الباقي (%)', v_left; end if;
  insert into public.installment_payments (client_uid, sale_id, amount, method, created_by)
  values (nullif(p->>'client_uid','')::uuid, v_sale.id, v_amount, v_method, v_uid) returning id into v_id;
  return jsonb_build_object('id', v_id, 'remain', v_left - v_amount);
end $$;

create or replace function public.void_installment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v public.installment_payments;
begin
  perform public._need_owner();
  select * into v from public.installment_payments where id = p_id and status = 'done' for update;
  if not found then raise exception 'الدفعة غير موجودة'; end if;
  if exists (select 1 from public.sales where return_of = v.sale_id and status = 'done') then raise exception 'على الفاتورة استرجاع. احذف الاسترجاع أولاً'; end if;
  update public.installment_payments set status = 'void' where id = p_id;
end $$;

create or replace function public.move_installment(p_id bigint, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  perform public._need_owner();
  select i.sale_id, i.paid, i.remain into x from public._installment_lines((select sale_id from public.installments where id = p_id)) i where i.id = p_id;
  if x.sale_id is null or x.remain <= 0 then raise exception 'القسط مدفوع أو غير موجود'; end if;
  perform 1 from public.sales where id = x.sale_id for update;
  if p_date is null or p_date < public._day(now()) then raise exception 'اختر يوماً من اليوم فما بعده'; end if;
  if p_date < (select max(i.due_date) from public._installment_lines(x.sale_id) i where i.remain = 0) then raise exception 'اختر موعداً بعد آخر قسط مدفوع'; end if;
  if x.paid > 0 then            -- the part already paid stays on its own date, only the rest moves
    insert into public.installments (sale_id, due_date, amount) select sale_id, p_date, amount - x.paid from public.installments where id = p_id;
    update public.installments set amount = x.paid where id = p_id;
  else
    update public.installments set due_date = p_date where id = p_id;
  end if;
end $$;

-- what is due today or late: the alert of both the owner and the worker
create or replace function public.installments_due() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._need_staff();
  return coalesce((select jsonb_agg(x order by x.due, x.sale) from (
    select i.sale_id as sale, s.no, s.customer_name as name, sum(i.remain) as amount, min(i.due_date) as due, public._day(now()) - min(i.due_date) as late
    from public._installment_lines() i join public.sales s on s.id = i.sale_id
    where i.remain > 0 and i.due_date <= public._day(now()) group by i.sale_id, s.no, s.customer_name) x), '[]'::jsonb);
end $$;

create or replace function public.installments_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._need_staff();
  return coalesce((select jsonb_agg(x order by x.due nulls last, x.sale desc) from (
    select i.sale_id as sale, s.no, s.customer_name as name, s.customer_phone as phone, s.created_at as at, sum(i.amount) as debt, sum(i.paid) as paid, sum(i.remain) as remain,
      count(*) as n, count(*) filter (where i.remain > 0) as n_left, min(i.due_date) filter (where i.remain > 0) as due,
      (array_agg(i.remain order by i.due_date, i.id) filter (where i.remain > 0))[1] as next_amount,
      coalesce(sum(i.remain) filter (where i.due_date <= public._day(now())), 0) as due_now
    from public._installment_lines() i join public.sales s on s.id = i.sale_id group by s.id, i.sale_id) x), '[]'::jsonb);
end $$;

create or replace function public.installment_plan(p_sale bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._need_staff();
  return (select jsonb_build_object('sale', s.id, 'no', s.no, 'name', s.customer_name, 'phone', s.customer_phone, 'at', s.created_at, 'total', s.total, 'today', public._day(now()),
      'first', coalesce((select sum(y.amount) from public.sale_payments y where y.sale_id = s.id and y.method <> 'installment'), 0),
      'returned', coalesce((select -sum(y.amount) from public.sale_payments y join public.sales x on x.id = y.sale_id where x.return_of = s.id and x.status = 'done' and y.method = 'installment'), 0),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'due', i.due_date, 'amount', i.amount, 'paid', i.paid, 'remain', i.remain) order by i.due_date, i.id) from public._installment_lines(s.id) i), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'at', y.created_at, 'amount', y.amount, 'method', y.method, 'by', y.created_by) order by y.created_at, y.id)
                            from public.installment_payments y where y.sale_id = s.id and y.status = 'done'), '[]'::jsonb))
    from public.sales s where s.id = p_sale and s.status = 'done' and exists (select 1 from public.installments i where i.sale_id = s.id));
end $$;

revoke all on function public._installment_lines(bigint), public._check_installments(jsonb) from public, anon, authenticated;
revoke all on function public.pay_installment(jsonb), public.void_installment(bigint), public.move_installment(bigint, date), public.installments_due(), public.installments_list(), public.installment_plan(bigint) from public, anon;
grant execute on function public.pay_installment(jsonb), public.void_installment(bigint), public.move_installment(bigint, date), public.installments_due(), public.installments_list(), public.installment_plan(bigint) to authenticated;

-- the log also shows every installment that was paid (its id opens the plan of the invoice)
do $$
begin
  execute 'create or replace view public.activity with (security_invoker = true) as ' || rtrim(pg_get_viewdef('public.activity'::regclass), '; ' || chr(10)) ||
    ' union all select ''installment'', y.sale_id, s.no, ''قسط من '' || coalesce(s.customer_name, ''عميل''), y.amount, y.status, y.created_at, y.created_by
      from public.installment_payments y join public.sales s on s.id = y.sale_id';
end $$;
revoke all on public.activity from anon;
grant select on public.activity to authenticated;

-- the sale, the return and the two reports learn about installments; every change must be found
do $$
declare e text[]; def text; new text;
begin
  foreach e slice 1 in array array[
    ['create_sale(jsonb)', 'perform public._guard_cost(p);', 'perform public._guard_cost(p);
  perform public._check_installments(p);'],
    ['create_sale(jsonb)', $a$('cash','card','tabby','tamara','transfer')$a$, $a$('cash','card','tabby','tamara','transfer','installment')$a$],
    ['create_sale(jsonb)', $a$  return jsonb_build_object('id', v_sale.id, 'no', v_sale.no, 'total', v_total);$a$, $a$  insert into public.installments (sale_id, due_date, amount)
  select v_sale.id, (t.v->>'due')::date, public._num(t.v,'amount') from jsonb_array_elements(case when jsonb_typeof(p->'installments') = 'array' then p->'installments' else '[]'::jsonb end) t(v);
  return jsonb_build_object('id', v_sale.id, 'no', v_sale.no, 'total', v_total);$a$],
    ['create_return(jsonb)', $a$  if v_amount > 0 and v_method <> 'same' then$a$, $a$  if v_amount > 0 and exists (select 1 from public.installments where sale_id = v_sale.id) then
    -- sold on installments: what the customer still owes goes down first, and only the rest is paid back to him
    select least(v_amount, coalesce(sum(remain), 0)) into v_share from public._installment_lines(v_sale.id);
    if v_share > 0 then insert into public.sale_payments (sale_id, method, amount) values (v_ret.id, 'installment', -v_share); end if;
    if v_amount > v_share then insert into public.sale_payments (sale_id, method, amount) values (v_ret.id, case when v_method = 'same' then 'cash' else v_method end, v_share - v_amount); end if;
  elsif v_amount > 0 and v_method <> 'same' then$a$],
    ['dashboard(timestamptz,timestamptz)', $a$    'fees', coalesce($a$, $a$    'collected', coalesce((select jsonb_object_agg(method, amount) from (select y.method, sum(y.amount) as amount from public.installment_payments y
        join public.sales x on x.id = y.sale_id and x.status = 'done' where y.status = 'done' and y.created_at >= p_from and y.created_at < p_to group by y.method) z), '{}'::jsonb),
    'fees', coalesce($a$],
    ['profit_report(date,date)', $a$    'payments', coalesce($a$, $a$    'collected', coalesce((select jsonb_object_agg(method, amount) from (select y.method, sum(y.amount) as amount from public.installment_payments y
        join public.sales x on x.id = y.sale_id and x.status = 'done' where y.status = 'done' and y.created_at >= public._day_start(f) and y.created_at < public._day_start(e) group by y.method) z), '{}'::jsonb),
    'payments', coalesce($a$]]
  loop
    def := pg_get_functiondef(('public.' || e[1])::regprocedure); new := replace(def, e[2], e[3]);
    if new = def then raise exception 'installments: "%" not found in %', e[2], e[1]; end if;
    execute new;
  end loop;
end $$;

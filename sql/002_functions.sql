-- KAYAN MIX tracker — write functions v1
-- Every function checks the caller's role; amounts are validated server-side.

create or replace function public._need_staff() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'غير مصرح — سجّل الدخول من جديد' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create or replace function public._need_owner() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'هذه العملية لصاحب المحل فقط' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create or replace function public._num(v jsonb, k text, d numeric default 0) returns numeric
language sql immutable as $$
  select coalesce(nullif(trim(v->>k), '')::numeric, d)
$$;

create or replace function public._txt(v jsonb, k text) returns text
language sql immutable as $$
  select nullif(trim(v->>k), '')
$$;

-- move stock and log it
create or replace function public._move(p_product bigint, p_change int, p_reason text,
  p_ref_type text, p_ref_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.products set qty = qty + p_change where id = p_product;
  if not found then raise exception 'منتج غير موجود (%)', p_product; end if;
  insert into public.stock_moves (product_id, qty_change, reason, ref_type, ref_id, note, created_by)
  values (p_product, p_change, p_reason, p_ref_type, p_ref_id, p_note, auth.uid());
end $$;

create or replace function public._cost_of(p_product bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select cost from public.product_costs where product_id = p_product), 0)
$$;

-- ───────────────────────── products
create or replace function public.save_product(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._need_staff();
  v_id bigint := nullif(p->>'id', '')::bigint;
  v_owner boolean := public.is_owner();
  v_qty int := public._num(p, 'qty', 0)::int;
begin
  if public._txt(p, 'name') is null then raise exception 'اسم المنتج مطلوب'; end if;
  if v_id is null then
    insert into public.products (name, category, barcode, condition, price, min_qty, serial_no, notes, created_by)
    values (public._txt(p,'name'), coalesce(public._txt(p,'category'), 'أخرى'), public._txt(p,'barcode'),
            coalesce(public._txt(p,'condition'), 'new'), public._num(p,'price'), public._num(p,'min_qty')::int,
            public._txt(p,'serial_no'), public._txt(p,'notes'), v_uid)
    returning id into v_id;
    insert into public.product_costs (product_id, cost)
    values (v_id, case when v_owner or p ? 'cost' then public._num(p,'cost') else 0 end);
    if v_qty <> 0 then
      perform public._move(v_id, v_qty, 'opening', 'product', v_id, 'رصيد افتتاحي');
    end if;
  else
    update public.products set
      name = public._txt(p,'name'),
      category = coalesce(public._txt(p,'category'), category),
      barcode = public._txt(p,'barcode'),
      price = public._num(p,'price', price),
      min_qty = public._num(p,'min_qty', min_qty)::int,
      serial_no = public._txt(p,'serial_no'),
      notes = public._txt(p,'notes'),
      active = coalesce((p->>'active')::boolean, active)
    where id = v_id;
    if not found then raise exception 'منتج غير موجود'; end if;
    if v_owner and p ? 'cost' then
      insert into public.product_costs (product_id, cost, updated_at) values (v_id, public._num(p,'cost'), now())
      on conflict (product_id) do update set cost = excluded.cost, updated_at = now();
    end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'الباركود مستخدم لمنتج آخر';
end $$;

create or replace function public.adjust_stock(p_product bigint, p_new_qty int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_old int;
begin
  perform public._need_owner();
  select qty into v_old from public.products where id = p_product for update;
  if not found then raise exception 'منتج غير موجود'; end if;
  if p_new_qty <> v_old then
    perform public._move(p_product, p_new_qty - v_old, 'adjust', 'product', p_product, coalesce(nullif(trim(p_note),''), 'تسوية جرد'));
  end if;
end $$;

-- ───────────────────────── trade-in core (internal)
create or replace function public._make_tradein(t jsonb, p_kind text, p_sale bigint, p_pay text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_pid bigint; v_tid bigint; v_value numeric := public._num(t,'value');
begin
  if public._txt(t,'device') is null then raise exception 'اكتب نوع الاسكوتر المستعمل'; end if;
  if public._txt(t,'seller_name') is null then raise exception 'اسم البائع مطلوب'; end if;
  if v_value < 0 then raise exception 'قيمة الاسكوتر المستعمل غير صحيحة'; end if;
  insert into public.products (name, category, condition, price, qty, serial_no, notes, created_by)
  values (public._txt(t,'device') || ' (مستعمل)', coalesce(public._txt(t,'category'), 'مستعمل'), 'used',
          public._num(t,'resale_price'), 0, public._txt(t,'serial_no'), public._txt(t,'condition_notes'), auth.uid())
  returning id into v_pid;
  insert into public.product_costs (product_id, cost) values (v_pid, v_value);
  insert into public.tradeins (client_uid, kind, seller_name, seller_phone, seller_id_no, device, category, serial_no,
                               checklist, condition_notes, photos, value, pay_method, resale_price, sale_id, product_id, created_by)
  values (case when p_kind = 'purchase' then nullif(t->>'client_uid','')::uuid end, p_kind,
          public._txt(t,'seller_name'), public._txt(t,'seller_phone'), public._txt(t,'seller_id_no'),
          public._txt(t,'device'), public._txt(t,'category'), public._txt(t,'serial_no'),
          coalesce(t->'checklist', '{}'::jsonb), public._txt(t,'condition_notes'),
          coalesce(array(select jsonb_array_elements_text(coalesce(t->'photos','[]'::jsonb))), '{}'),
          v_value, p_pay, nullif(public._num(t,'resale_price'), 0), p_sale, v_pid, auth.uid())
  returning id into v_tid;
  perform public._move(v_pid, 1, 'tradein', 'tradein', v_tid, null);
  return v_tid;
end $$;

-- standalone used purchase
create or replace function public.create_tradein(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_t public.tradeins; v_id bigint; v_pay text := coalesce(public._txt(p,'pay_method'), 'cash');
begin
  perform public._need_staff();
  if p->>'client_uid' is not null then
    select * into v_t from public.tradeins where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_t.id, 'no', v_t.no, 'duplicate', true); end if;
  end if;
  if v_pay not in ('cash','transfer') then raise exception 'طريقة الدفع للبائع: نقد أو تحويل'; end if;
  v_id := public._make_tradein(p, 'purchase', null, v_pay);
  select * into v_t from public.tradeins where id = v_id;
  return jsonb_build_object('id', v_t.id, 'no', v_t.no, 'product_id', v_t.product_id);
end $$;

-- ───────────────────────── sales
create or replace function public.create_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._need_staff();
  v_sale public.sales;
  v_item jsonb; v_pay jsonb;
  v_subtotal numeric := 0; v_discount numeric := public._num(p,'discount');
  v_total numeric; v_paid numeric := 0;
  v_pid bigint; v_name text; v_qty int; v_price numeric; v_si bigint;
  v_tr jsonb := p->'tradein'; v_tid bigint; v_tval numeric;
begin
  if p->>'client_uid' is not null then
    select * into v_sale from public.sales where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_sale.id, 'no', v_sale.no, 'duplicate', true); end if;
  end if;
  if jsonb_array_length(coalesce(p->'items','[]'::jsonb)) = 0 then raise exception 'السلة فارغة'; end if;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := public._num(v_item,'qty')::int; v_price := public._num(v_item,'price', -1);
    if v_qty <= 0 then raise exception 'كمية غير صحيحة'; end if;
    if v_price < 0 then raise exception 'سعر غير صحيح'; end if;
    v_subtotal := v_subtotal + v_qty * v_price;
  end loop;
  if v_discount < 0 or v_discount > v_subtotal then raise exception 'الخصم أكبر من قيمة الفاتورة'; end if;
  v_total := v_subtotal - v_discount;

  insert into public.sales (client_uid, customer_name, customer_phone, subtotal, discount, total, notes, created_by)
  values (nullif(p->>'client_uid','')::uuid, public._txt(p,'customer_name'), public._txt(p,'customer_phone'),
          v_subtotal, v_discount, v_total, public._txt(p,'notes'), v_uid)
  returning * into v_sale;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_pid := (v_item->>'product_id')::bigint;
    select name into v_name from public.products where id = v_pid for update;
    if not found then raise exception 'منتج غير موجود في السلة'; end if;
    v_qty := public._num(v_item,'qty')::int; v_price := public._num(v_item,'price');
    insert into public.sale_items (sale_id, product_id, name, qty, price, serial_no, line_total)
    values (v_sale.id, v_pid, v_name, v_qty, v_price, public._txt(v_item,'serial_no'), v_qty * v_price)
    returning id into v_si;
    insert into public.sale_item_costs (sale_item_id, unit_cost) values (v_si, public._cost_of(v_pid));
    perform public._move(v_pid, -v_qty, 'sale', 'sale', v_sale.id);
  end loop;

  if v_tr is not null and jsonb_typeof(v_tr) = 'object' then
    v_tval := public._num(v_tr,'value');
    if v_tval <= 0 then raise exception 'اكتب قيمة الاسكوتر المستعمل'; end if;
    if v_tval > v_total then raise exception 'قيمة الاستبدال أكبر من الفاتورة — سجّلها كشراء مستعمل'; end if;
    if public._txt(v_tr,'seller_name') is null then
      v_tr := v_tr || jsonb_build_object('seller_name', coalesce(v_sale.customer_name, 'عميل'),
                                         'seller_phone', v_sale.customer_phone);
    end if;
    v_tid := public._make_tradein(v_tr, 'exchange', v_sale.id, null);
    insert into public.sale_payments (sale_id, method, amount, tradein_id) values (v_sale.id, 'tradein', v_tval, v_tid);
    v_paid := v_tval;
  end if;

  for v_pay in select * from jsonb_array_elements(coalesce(p->'payments','[]'::jsonb)) loop
    if public._num(v_pay,'amount') > 0 then
      if coalesce(v_pay->>'method','') not in ('cash','card','tabby','tamara','transfer') then
        raise exception 'طريقة دفع غير معروفة'; end if;
      insert into public.sale_payments (sale_id, method, amount) values (v_sale.id, v_pay->>'method', public._num(v_pay,'amount'));
      v_paid := v_paid + public._num(v_pay,'amount');
    end if;
  end loop;
  if abs(v_paid - v_total) > 0.009 then
    raise exception 'المدفوع (%) لا يساوي الإجمالي (%)', v_paid, v_total;
  end if;
  return jsonb_build_object('id', v_sale.id, 'no', v_sale.no, 'total', v_total);
end $$;

create or replace function public.void_sale(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_sale public.sales; r record;
begin
  perform public._need_owner();
  select * into v_sale from public.sales where id = p_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if v_sale.status = 'void' then raise exception 'الفاتورة ملغاة مسبقاً'; end if;
  update public.sales set status = 'void', void_reason = nullif(trim(p_reason),''), voided_at = now(), voided_by = auth.uid()
  where id = p_id;
  for r in select product_id, qty from public.sale_items where sale_id = p_id and product_id is not null loop
    perform public._move(r.product_id, r.qty, 'sale_void', 'sale', p_id);
  end loop;
  for r in select id, product_id from public.tradeins where sale_id = p_id and status = 'done' loop
    update public.tradeins set status = 'void' where id = r.id;
    perform public._move(r.product_id, -1, 'tradein_void', 'tradein', r.id);
    update public.products set active = false where id = r.product_id;
  end loop;
end $$;

create or replace function public.void_tradein(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_t public.tradeins;
begin
  perform public._need_owner();
  select * into v_t from public.tradeins where id = p_id for update;
  if not found then raise exception 'العملية غير موجودة'; end if;
  if v_t.status = 'void' then raise exception 'ملغاة مسبقاً'; end if;
  if v_t.kind = 'exchange' then raise exception 'هذا استبدال مرتبط بفاتورة — ألغِ الفاتورة نفسها'; end if;
  update public.tradeins set status = 'void' where id = p_id;
  perform public._move(v_t.product_id, -1, 'tradein_void', 'tradein', p_id, p_reason);
  update public.products set active = false where id = v_t.product_id;
end $$;

-- ───────────────────────── purchases
create or replace function public.create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._need_staff();
  v_pur public.purchases; v_item jsonb; v_np jsonb;
  v_items_total numeric := 0; v_extra numeric := public._num(p,'extra');
  v_pid bigint; v_qty int; v_cost numeric; v_landed numeric; v_old_q int; v_old_c numeric; v_new_c numeric;
  v_pay text := coalesce(public._txt(p,'pay_method'), 'cash');
begin
  if p->>'client_uid' is not null then
    select * into v_pur from public.purchases where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_pur.id, 'no', v_pur.no, 'duplicate', true); end if;
  end if;
  if jsonb_array_length(coalesce(p->'items','[]'::jsonb)) = 0 then raise exception 'أضف منتجاً واحداً على الأقل'; end if;
  if v_extra < 0 then raise exception 'المصاريف الإضافية غير صحيحة'; end if;
  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := public._num(v_item,'qty')::int; v_cost := public._num(v_item,'unit_cost', -1);
    if v_qty <= 0 then raise exception 'كمية غير صحيحة'; end if;
    if v_cost < 0 then raise exception 'سعر شراء غير صحيح'; end if;
    v_items_total := v_items_total + v_qty * v_cost;
  end loop;

  insert into public.purchases (client_uid, supplier, invoice_ref, items_total, extra, total, pay_method, notes, photos, created_by)
  values (nullif(p->>'client_uid','')::uuid, public._txt(p,'supplier'), public._txt(p,'invoice_ref'), v_items_total, v_extra,
          v_items_total + v_extra, v_pay, public._txt(p,'notes'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p->'photos','[]'::jsonb))), '{}'), v_uid)
  returning * into v_pur;

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_qty := public._num(v_item,'qty')::int; v_cost := public._num(v_item,'unit_cost');
    v_pid := nullif(v_item->>'product_id','')::bigint;
    if v_pid is null then
      v_np := coalesce(v_item->'new_product', '{}'::jsonb);
      if public._txt(v_np,'name') is null then raise exception 'اسم المنتج الجديد مطلوب'; end if;
      insert into public.products (name, category, barcode, price, min_qty, created_by)
      values (public._txt(v_np,'name'), coalesce(public._txt(v_np,'category'),'أخرى'), public._txt(v_np,'barcode'),
              public._num(v_np,'price'), public._num(v_np,'min_qty')::int, v_uid)
      returning id into v_pid;
      insert into public.product_costs (product_id, cost) values (v_pid, 0);
    end if;
    v_landed := case when v_items_total > 0 then round(v_cost * (1 + v_extra / v_items_total), 2) else v_cost end;
    select qty into v_old_q from public.products where id = v_pid for update;
    if not found then raise exception 'منتج غير موجود'; end if;
    v_old_q := greatest(v_old_q, 0);
    v_old_c := public._cost_of(v_pid);
    v_new_c := round((v_old_q * v_old_c + v_qty * v_landed) / (v_old_q + v_qty), 2);
    insert into public.product_costs (product_id, cost, updated_at) values (v_pid, v_new_c, now())
    on conflict (product_id) do update set cost = excluded.cost, updated_at = now();
    if public._num(v_item,'sale_price') > 0 then
      update public.products set price = public._num(v_item,'sale_price') where id = v_pid;
    end if;
    insert into public.purchase_items (purchase_id, product_id, name, qty, unit_cost, landed_cost, line_total)
    select v_pur.id, v_pid, name, v_qty, v_cost, v_landed, v_qty * v_cost from public.products where id = v_pid;
    perform public._move(v_pid, v_qty, 'purchase', 'purchase', v_pur.id);
  end loop;
  return jsonb_build_object('id', v_pur.id, 'no', v_pur.no, 'total', v_pur.total);
exception when unique_violation then
  raise exception 'باركود المنتج الجديد مستخدم لمنتج آخر';
end $$;

create or replace function public.void_purchase(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.purchases; r record;
begin
  perform public._need_owner();
  select * into v_p from public.purchases where id = p_id for update;
  if not found then raise exception 'الفاتورة غير موجودة'; end if;
  if v_p.status = 'void' then raise exception 'ملغاة مسبقاً'; end if;
  update public.purchases set status = 'void', void_reason = nullif(trim(p_reason),''), voided_at = now() where id = p_id;
  for r in select product_id, qty from public.purchase_items where purchase_id = p_id loop
    perform public._move(r.product_id, -r.qty, 'purchase_void', 'purchase', p_id);
  end loop;
end $$;

-- ───────────────────────── maintenance
create or replace function public.create_job(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_j public.jobs; v_internal boolean := coalesce((p->>'internal')::boolean, false);
begin
  if p->>'client_uid' is not null then
    select * into v_j from public.jobs where client_uid = (p->>'client_uid')::uuid;
    if found then return jsonb_build_object('id', v_j.id, 'no', v_j.no, 'duplicate', true); end if;
  end if;
  if not v_internal and public._txt(p,'customer_name') is null then raise exception 'اسم العميل مطلوب'; end if;
  if public._txt(p,'device') is null then raise exception 'نوع الاسكوتر مطلوب'; end if;
  if public._txt(p,'problem') is null then raise exception 'وصف العطل مطلوب'; end if;
  insert into public.jobs (client_uid, internal, product_id, customer_name, customer_phone, device, serial_no, problem,
                           accessories, condition_notes, photos, job_type, estimate, expected_at, warranty_days, notes, created_by)
  values (nullif(p->>'client_uid','')::uuid, v_internal, nullif(p->>'product_id','')::bigint,
          coalesce(public._txt(p,'customer_name'), 'تجديد داخلي'), public._txt(p,'customer_phone'),
          public._txt(p,'device'), public._txt(p,'serial_no'), public._txt(p,'problem'),
          public._txt(p,'accessories'), public._txt(p,'condition_notes'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p->'photos','[]'::jsonb))), '{}'),
          case when v_internal then 'free' else coalesce(public._txt(p,'job_type'),'paid') end,
          nullif(public._num(p,'estimate'),0), nullif(p->>'expected_at','')::date,
          public._num(p,'warranty_days')::int, public._txt(p,'notes'), v_uid)
  returning * into v_j;
  insert into public.job_events (job_id, status, note, created_by) values (v_j.id, 'received', null, v_uid);
  return jsonb_build_object('id', v_j.id, 'no', v_j.no);
end $$;

create or replace function public.update_job(p_id bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_j public.jobs; v_status text := public._txt(p,'status');
begin
  select * into v_j from public.jobs where id = p_id for update;
  if not found then raise exception 'أمر الصيانة غير موجود'; end if;
  if v_j.status in ('delivered','cancelled') and v_status is distinct from v_j.status and not public.is_owner() then
    raise exception 'الأمر مغلق — إعادة فتحه لصاحب المحل فقط';
  end if;
  update public.jobs set
    status = coalesce(v_status, status),
    labor = case when p ? 'labor' then public._num(p,'labor') else labor end,
    discount = case when p ? 'discount' then public._num(p,'discount') else discount end,
    estimate = case when p ? 'estimate' then nullif(public._num(p,'estimate'),0) else estimate end,
    expected_at = case when p ? 'expected_at' then nullif(p->>'expected_at','')::date else expected_at end,
    job_type = case when p ? 'job_type' and not internal then p->>'job_type' else job_type end,
    warranty_days = case when p ? 'warranty_days' then public._num(p,'warranty_days')::int else warranty_days end,
    notes = case when p ? 'notes' then public._txt(p,'notes') else notes end,
    delivered_at = case when v_status = 'delivered' and v_j.status <> 'delivered' then now()
                        when v_status is not null and v_status <> 'delivered' then null else delivered_at end,
    updated_at = now()
  where id = p_id;
  if (v_status is not null and v_status <> v_j.status) or public._txt(p,'event_note') is not null then
    insert into public.job_events (job_id, status, note, created_by)
    values (p_id, case when v_status <> v_j.status then v_status end, public._txt(p,'event_note'), v_uid);
  end if;
end $$;

create or replace function public.add_job_part(p_job bigint, p_product bigint, p_qty int, p_price numeric) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff(); v_j public.jobs; v_name text; v_cost numeric; v_id bigint;
begin
  select * into v_j from public.jobs where id = p_job for update;
  if not found then raise exception 'أمر الصيانة غير موجود'; end if;
  if v_j.status in ('delivered','cancelled') then raise exception 'الأمر مغلق'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'كمية غير صحيحة'; end if;
  select name into v_name from public.products where id = p_product for update;
  if not found then raise exception 'القطعة غير موجودة'; end if;
  v_cost := public._cost_of(p_product);
  insert into public.job_parts (job_id, product_id, name, qty, price, created_by)
  values (p_job, p_product, v_name, p_qty,
          case when v_j.internal or v_j.job_type <> 'paid' then 0 else greatest(coalesce(p_price,0),0) end, v_uid)
  returning id into v_id;
  insert into public.job_part_costs (job_part_id, unit_cost) values (v_id, v_cost);
  perform public._move(p_product, -p_qty, 'repair_part', 'job', p_job);
  if v_j.internal and v_j.product_id is not null then        -- refurbishment adds to the used item's cost
    insert into public.product_costs (product_id, cost) values (v_j.product_id, v_cost * p_qty)
    on conflict (product_id) do update set cost = public.product_costs.cost + v_cost * p_qty, updated_at = now();
  end if;
  return v_id;
end $$;

create or replace function public.remove_job_part(p_part bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.job_parts; v_j public.jobs; v_cost numeric;
begin
  perform public._need_staff();
  select * into v_p from public.job_parts where id = p_part;
  if not found then raise exception 'القطعة غير موجودة'; end if;
  select * into v_j from public.jobs where id = v_p.job_id for update;
  if v_j.status in ('delivered','cancelled') then raise exception 'الأمر مغلق'; end if;
  select unit_cost into v_cost from public.job_part_costs where job_part_id = p_part;
  if v_j.internal and v_j.product_id is not null then
    update public.product_costs set cost = greatest(cost - coalesce(v_cost,0) * v_p.qty, 0), updated_at = now()
    where product_id = v_j.product_id;
  end if;
  delete from public.job_parts where id = p_part;
  perform public._move(v_p.product_id, v_p.qty, 'repair_part_return', 'job', v_p.job_id);
end $$;

create or replace function public.add_job_payment(p_job bigint, p_method text, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._need_staff();
begin
  if p_method not in ('cash','card','tabby','tamara','transfer') then raise exception 'طريقة دفع غير معروفة'; end if;
  if coalesce(p_amount,0) <= 0 then raise exception 'المبلغ غير صحيح'; end if;
  if not exists (select 1 from public.jobs where id = p_job and not internal) then raise exception 'أمر الصيانة غير موجود'; end if;
  insert into public.job_payments (job_id, method, amount, created_by) values (p_job, p_method, p_amount, v_uid);
end $$;

-- ───────────────────────── settings & users
create or replace function public.save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._need_owner();
  update public.settings set shop_name = coalesce(public._txt(p,'shop_name'), shop_name), phone = public._txt(p,'phone'),
    address = public._txt(p,'address'), vat_number = public._txt(p,'vat_number'),
    receipt_note = public._txt(p,'receipt_note'), updated_at = now() where id = 1;
end $$;

create or replace function public._create_user(p_username text, p_password text, p_full_name text, p_role text) returns uuid
language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_id uuid := gen_random_uuid(); v_user text := lower(trim(p_username)); v_email text;
begin
  if v_user !~ '^[a-z0-9_.]{3,20}$' then raise exception 'اسم الدخول: 3 إلى 20 حرفاً إنجليزياً أو أرقاماً'; end if;
  if length(coalesce(p_password,'')) < 6 then raise exception 'كلمة المرور 6 خانات على الأقل'; end if;
  if p_role not in ('owner','worker') then raise exception 'صلاحية غير معروفة'; end if;
  if exists (select 1 from public.profiles where username = v_user) then raise exception 'اسم الدخول مستخدم'; end if;
  v_email := v_user || '@kayanmix.app';
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('full_name', p_full_name), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  insert into public.profiles (id, username, full_name, role) values (v_id, v_user, trim(p_full_name), p_role);
  return v_id;
end $$;

create or replace function public.create_staff(p_username text, p_password text, p_full_name text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform public._need_owner();
  return public._create_user(p_username, p_password, p_full_name, p_role);
end $$;

create or replace function public.set_staff(p_id uuid, p_active boolean, p_password text default null) returns void
language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  perform public._need_owner();
  if p_id = auth.uid() and not p_active then raise exception 'لا يمكنك إيقاف حسابك'; end if;
  update public.profiles set active = p_active where id = p_id;
  if nullif(p_password,'') is not null then
    if length(p_password) < 6 then raise exception 'كلمة المرور 6 خانات على الأقل'; end if;
    update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_id;
  end if;
end $$;

-- ───────────────────────── dashboard
create or replace function public.dashboard(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_owner boolean := public.is_owner(); r jsonb;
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
  pay as (select method, sum(amount) as amount from (select method, amount from sp union all select method, amount from jp) x group by method)
  select jsonb_build_object(
    'owner', v_owner,
    'sales', jsonb_build_object(
        'count', (select count(*) from s),
        'total', (select coalesce(sum(total),0) from s),
        'discount', (select coalesce(sum(discount),0) from s),
        'profit', case when v_owner then (select coalesce(sum(line_total - qty * coalesce(unit_cost,0)),0) from si)
                                        - (select coalesce(sum(discount),0) from s) end),
    'payments', coalesce((select jsonb_object_agg(method, amount) from pay), '{}'::jsonb),
    'jobs', jsonb_build_object(
        'delivered', (select count(*) from jd),
        'revenue', (select coalesce(sum(total),0) from jd),
        'profit', case when v_owner then (select coalesce(sum(jd.total - coalesce(jpc.cost,0)),0) from jd left join jpc on jpc.job_id = jd.id) end,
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

-- ───────────────────────── grants
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname in ('my_role','is_owner','is_staff','save_product','adjust_stock','create_tradein','create_sale',
                     'void_sale','void_tradein','create_purchase','void_purchase','create_job','update_job',
                     'add_job_part','remove_job_part','add_job_payment','save_settings','create_staff','set_staff','dashboard') then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
  end loop;
end $$;

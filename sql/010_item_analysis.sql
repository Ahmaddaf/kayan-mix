-- KAYAN MIX tracker — item analysis (what sells, what sits) and the monthly written report shown beside it.

create table public.ai_reports (
  id bigint generated always as identity primary key,
  month date not null unique check (extract(day from month) = 1),
  title text not null, headline text not null, body text not null,
  created_at timestamptz not null default now()
);
alter table public.ai_reports enable row level security;
revoke all on public.ai_reports from anon;
revoke insert, update, delete, truncate on public.ai_reports from authenticated;
grant select on public.ai_reports to authenticated;
create policy owner_read on public.ai_reports for select to authenticated using (public.is_owner());

-- one row per item for a period (p_to not included, later days left out). Stock is the stock at the end of the period.
--   days  = days the item was in the system during the period     idle = days since its last sale (or since it was added)
--   cover = days the stock lasts at this pace                    need = pieces to order to cover 45 days
--   state: out (sold, none left) · hot (3+ a month, stock under 60 days) · ok (stock under 120 days) · slow (sells, too much stock)
--          dead (60+ days without a sale) · idle (30+ days) · early (under 14 days of data, or no sale yet and under 30 days)
create or replace function public._item_report(p_from date, p_to date)
returns table (id bigint, name text, category text, used boolean, price numeric, cost numeric, stock bigint, stock_value numeric,
               sold bigint, net numeric, profit numeric, last_sale date, days int, idle int, cover int, need int, state text)
language sql stable security definer set search_path = public as $$
  with
  b as (select p_from as f, least(p_to, (now() at time zone 'Asia/Riyadh')::date + 1) as e),
  s as (select s.id, (s.created_at at time zone 'Asia/Riyadh')::date as d,
               case when s.subtotal > 0 then (s.total - coalesce((select sum(x.fee) from public.sale_payments x where x.sale_id = s.id), 0)) / s.subtotal else 0 end as k
        from public.sales s, b where s.status = 'done' and s.created_at < b.e::timestamp at time zone 'Asia/Riyadh'),
  ls as (select i.product_id, max(s.d) as d from public.sale_items i join s on s.id = i.sale_id where i.product_id is not null group by 1),
  w as (select i.product_id, sum(i.qty) as sold, sum(i.line_total * s.k) as net, sum(i.line_total * s.k - i.qty * coalesce(c.unit_cost, 0)) as profit
        from public.sale_items i join s on s.id = i.sale_id left join public.sale_item_costs c on c.sale_item_id = i.id, b
        where i.product_id is not null and s.d >= b.f group by 1),
  mv as (select m.product_id, sum(m.qty_change) as q from public.stock_moves m, b
         where m.created_at >= b.e::timestamp at time zone 'Asia/Riyadh' group by 1),
  p as (select p.id, p.name, p.category, p.condition = 'used' as used, p.price, coalesce(c.cost, 0) as cost, p.qty - coalesce(mv.q, 0) as stock,
               (p.created_at at time zone 'Asia/Riyadh')::date as born, coalesce(w.sold, 0) as sold, coalesce(w.net, 0) as net,
               coalesce(w.profit, 0) as profit, ls.d as last_sale, b.f, b.e
        from public.products p cross join b left join public.product_costs c on c.product_id = p.id
        left join mv on mv.product_id = p.id left join w on w.product_id = p.id left join ls on ls.product_id = p.id
        where p.active and p.created_at < b.e::timestamp at time zone 'Asia/Riyadh'),
  x as (select p.*, greatest(p.e - greatest(p.f, least(p.born, coalesce(p.last_sale, p.born))), 1) as days,
               greatest(p.e - 1 - coalesce(p.last_sale, p.born), 0) as idle
        from p where p.sold > 0 or p.stock > 0),
  y as (select x.*, case when x.sold > 0 and x.stock > 0 then ceil(x.stock * x.days::numeric / x.sold)::int end as cover from x)
  select y.id, y.name, y.category, y.used, y.price, y.cost, y.stock, greatest(y.stock, 0) * y.cost, y.sold, round(y.net, 2), round(y.profit, 2),
         y.last_sale, y.days, y.idle, y.cover,
         case when y.sold > 0 and not y.used and y.days >= 14 then greatest(ceil(y.sold * 45.0 / y.days) - y.stock, 0)::int else 0 end,
         case when y.sold > 0 and y.stock <= 0 then case when y.used then 'ok' else 'out' end
              when y.sold = 0 then case when y.idle >= 60 then 'dead' when y.idle >= 30 then 'idle' else 'early' end
              when y.days < 14 then 'early'
              when y.sold * 30.0 / y.days >= 3 and y.cover <= 60 then 'hot'
              when y.cover <= 120 then 'ok' else 'slow' end
  from y
$$;

-- the page: no month = the last 30 days with the newest written report
create or replace function public.item_report(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := (now() at time zone 'Asia/Riyadh')::date; m date := date_trunc('month', p_month)::date; f date; e date;
begin
  perform public._need_owner();
  f := coalesce(m, t - 29); e := coalesce((m + interval '1 month')::date, t + 1);
  return jsonb_build_object('from', f, 'to', least(e, t + 1),
    'first', (select min(created_at at time zone 'Asia/Riyadh')::date from public.sales where status = 'done'),
    'items', coalesce((select jsonb_agg(to_jsonb(r)) from public._item_report(f, e) r), '[]'::jsonb),
    'ai', (select to_jsonb(a) from public.ai_reports a where m is null or a.month = m order by a.month desc limit 1));
end $$;

revoke all on function public._item_report(date, date) from public, anon, authenticated;
revoke all on function public.item_report(date) from public, anon;
grant execute on function public.item_report(date) to authenticated;

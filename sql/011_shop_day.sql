-- KAYAN MIX tracker — the shop's day. It opens at 9 in the morning and closes at 2 at night, so the date changes at
-- 5 in the morning (Riyadh), while the shop is shut: whatever is sold after midnight belongs to the day before.
-- js/core.js has the same hour (K.DAY_HOUR); change both together.

create or replace function public._day(t timestamptz) returns date
language sql immutable set search_path = '' as $$ select ((t at time zone 'Asia/Riyadh') - interval '5 hours')::date $$;
create or replace function public._day_start(d date) returns timestamptz
language sql immutable set search_path = '' as $$ select (d::timestamp + interval '5 hours') at time zone 'Asia/Riyadh' $$;
revoke all on function public._day(timestamptz), public._day_start(date) from public, anon, authenticated;

alter table public.expenses alter column expense_date set default public._day(now());

-- every function that worked out a date from the clock now uses the two above
do $$
declare f text; def text; tz text := ' at time zone ''Asia/Riyadh''';
begin
  foreach f in array array['create_expense(jsonb)', 'dashboard(timestamptz,timestamptz)', '_first_day()', '_month_expenses(date,date)',
    '_profit_days(date,date)', 'profit_summary()', 'profit_report(date,date)', '_item_report(date,date)', 'item_report(date)']
  loop
    def := pg_get_functiondef(('public.' || f)::regprocedure);
    def := regexp_replace(def, 'min\((\w+)' || tz || '\)::date', 'public._day(min(\1))', 'g');
    def := regexp_replace(def, '\((now\(\)|[\w.]+)' || tz || '\)::date', 'public._day(\1)', 'g');
    def := regexp_replace(def, '\(now\(\)' || tz || '\)', 'public._day(now())', 'g');
    def := regexp_replace(def, '([\w.]+)::timestamp' || tz, 'public._day_start(\1)', 'g');
    if def like '%Asia/Riyadh%' or def not like '%public.\_day%' then raise exception 'shop day: % not fully converted', f; end if;
    execute def;
  end loop;
end $$;

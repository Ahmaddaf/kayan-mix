-- KAYAN MIX tracker — say "scooter" instead of "device" in error messages
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('_make_tradein','create_sale','create_job') loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, 'الجهاز المستعمل', 'الاسكوتر المستعمل');
    def := replace(def, 'نوع الجهاز مطلوب', 'نوع الاسكوتر مطلوب');
    execute def;
  end loop;
end $$;

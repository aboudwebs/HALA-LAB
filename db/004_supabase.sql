-- يُطبّق أخيراً. Supabase يعرض مخطط public عبر Data API، فنغلقه؛ الخادم يتصل بمالك الجداول.
do $$ declare t text; x text; begin
 for t in select tablename from pg_tables where schemaname='public' loop execute format('alter table public.%I enable row level security',t); end loop;
 alter view public.balances set (security_invoker=true);
 revoke execute on all functions in schema public from public;
 foreach x in array array['anon','authenticated'] loop
  if exists(select 1 from pg_roles where rolname=x) then
   execute format('revoke all on all tables in schema public from %I',x);
   execute format('revoke all on all sequences in schema public from %I',x);
   execute format('revoke all on all functions in schema public from %I',x);
   execute format('alter default privileges in schema public revoke all on tables from %I',x);
   execute format('alter default privileges in schema public revoke all on functions from %I',x);
  end if;
 end loop; end $$;
alter default privileges revoke execute on functions from public;

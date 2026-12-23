-- يُطبّق بعد 004. لا يمس الجداول المالية ولا دوالها.
alter table customer_sessions add column expires_at timestamptz not null default now()+interval '365 days';
update customer_sessions set expires_at=created_at+interval '365 days';
create or replace function use_recovery(p_hash text,p_session text,p_next text) returns int language plpgsql as $$ declare c int; begin
 update recovery_tokens t set used_at=now() from customers u where t.token_hash=p_hash and t.used_at is null and t.expires_at>now()
  and u.id=t.customer_id and u.is_active returning t.customer_id into c;
 insert into recovery_log(customer_id,event) values(c,case when c is null then 'rejected' else 'used' end);
 if c is null then return null; end if;
 delete from customer_sessions where customer_id=c;
 insert into customer_sessions(token_hash,customer_id) values(p_session,c);
 perform issue_recovery(c,p_next,null);
 return c; end $$;
-- إعادة طلب التسجيل لا تمنح جلسة بعد 10 دقائق أو بعد أي استعادة
create or replace function register_customer(p_token text,p_key text,p_name text,p_member text,p_qr text) returns int language plpgsql as $$
declare b int; c int; begin
 select t.branch_id into b from registration_tokens t join branches br on br.id=t.branch_id where t.token_hash=p_token and t.is_active and br.is_active;
 if not found then raise exception 'bad_registration_token'; end if;
 insert into customers(name,member_no,qr_token,registration_key,branch_id) values(btrim(p_name),p_member,p_qr,p_key,b)
  on conflict(registration_key) do nothing returning id into c;
 if c is null then select id into c from customers u where u.registration_key=p_key and u.name=btrim(p_name) and u.is_active
  and u.created_at>now()-interval '10 minutes' and not exists(select 1 from recovery_log l where l.customer_id=u.id and l.event='used'); end if;
 if c is null then raise exception 'already_registered'; end if;
 return c; end $$;

-- يُطبّق بعد 005: فهارس فقط، وترتيب أقفال الاستعادة
create index on invoices(customer_id);
create index on invoices(branch_id);
create index on invoices(created_at);
create index on cashback_ledger(customer_id);
create index on customers(branch_id);
create index on recovery_tokens(customer_id);
create index on customer_sessions(customer_id);
create index on sessions(staff_id);
-- قفل العميل أولاً كما تفعل issue_recovery، لمنع التعارض المتبادل
create or replace function use_recovery(p_hash text,p_session text,p_next text) returns int language plpgsql as $$ declare c int; begin
 perform 1 from customers u join recovery_tokens t on t.customer_id=u.id where t.token_hash=p_hash for update of u;
 update recovery_tokens t set used_at=now() from customers u where t.token_hash=p_hash and t.used_at is null and t.expires_at>now()
  and u.id=t.customer_id and u.is_active returning t.customer_id into c;
 insert into recovery_log(customer_id,event) values(c,case when c is null then 'rejected' else 'used' end);
 if c is null then return null; end if;
 delete from customer_sessions where customer_id=c;
 insert into customer_sessions(token_hash,customer_id) values(p_session,c);
 perform issue_recovery(c,p_next,null);
 return c; end $$;

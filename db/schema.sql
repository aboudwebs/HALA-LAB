-- المبالغ بالقروش (bigint) والنسبة بنقاط الأساس (500 = 5%)
create table branches(id serial primary key, name text not null unique, is_active boolean not null default true);
create table staff(id serial primary key, username text not null unique, password_hash text not null,
 role text not null check(role in('admin','cashier')), branch_id int references branches,
 is_active boolean not null default true, check(role='admin' or branch_id is not null));
create table customers(id serial primary key, name text not null check(length(btrim(name)) between 2 and 100),
 member_no text not null unique, qr_token text not null unique, registration_key text unique,
 branch_id int not null references branches, is_active boolean not null default true, created_at timestamptz not null default now());
create table recovery_tokens(token_hash text primary key, customer_id int not null references customers,
 expires_at timestamptz not null, used_at timestamptz);
create table cashback_rates(id serial primary key, rate_bps int not null check(rate_bps between 0 and 10000),
 set_by int references staff, created_at timestamptz not null default now());
insert into cashback_rates(rate_bps) values(500);
create table invoices(id serial primary key, idempotency_key text not null unique,
 customer_id int not null references customers, branch_id int not null references branches, staff_id int not null references staff,
 gross bigint not null check(gross between 1 and 100000000000), discount bigint not null check(discount between 0 and gross),
 paid bigint not null check(paid>0 and paid<=gross-discount), rate_bps int not null, cashback bigint not null,
 method text not null, status text not null check(status in('paid','review','cancelled','refunded')),
 created_at timestamptz not null default now(), check(cashback=paid*rate_bps/10000));
create table cashback_ledger(id serial primary key, customer_id int not null references customers,
 invoice_id int not null references invoices, kind text not null check(kind in('earn','reversal')),
 amount bigint not null, staff_id int not null references staff, created_at timestamptz not null default now(),
 unique(invoice_id,kind));
create table audit_log(id serial primary key, staff_id int not null references staff, action text not null,
 details jsonb not null, created_at timestamptz not null default now());
create view balances as select customer_id, sum(amount)::bigint balance from cashback_ledger group by customer_id;

create function guard() returns trigger language plpgsql as $$ begin
 if tg_table_name='invoices' and tg_op='UPDATE' then
  if to_jsonb(new)-'status'=to_jsonb(old)-'status' and old.status='paid' and new.status in('cancelled','refunded') then return new; end if;
 end if;
 raise exception 'immutable_record'; end $$;
create trigger g1 before update or delete on invoices for each row execute function guard();
create trigger g2 before update or delete on cashback_ledger for each row execute function guard();
create trigger g3 before update or delete on audit_log for each row execute function guard();
create trigger g4 before update or delete on cashback_rates for each row execute function guard();

create function require_staff(p int, p_admin boolean) returns staff language plpgsql as $$ declare s staff; begin
 select * into s from staff where id=p and is_active;
 if not found or (p_admin and s.role<>'admin') then raise exception 'forbidden'; end if;
 return s; end $$;

create function record_invoice(p_key text,p_customer int,p_branch int,p_staff int,p_gross bigint,p_discount bigint,p_paid bigint,p_method text)
returns int language plpgsql as $$ declare s staff; r int; v invoices; begin
 s := require_staff(p_staff,false);
 if s.role='cashier' and s.branch_id<>p_branch then raise exception 'forbidden'; end if;
 perform 1 from branches where id=p_branch and is_active; if not found then raise exception 'inactive_branch'; end if;
 perform 1 from customers where id=p_customer and is_active; if not found then raise exception 'inactive_customer'; end if;
 select rate_bps into r from cashback_rates order by id desc limit 1;
 insert into invoices(idempotency_key,customer_id,branch_id,staff_id,gross,discount,paid,rate_bps,cashback,method,status)
 values(p_key,p_customer,p_branch,p_staff,p_gross,p_discount,p_paid,r,p_paid*r/10000,p_method,'paid')
 on conflict(idempotency_key) do nothing returning * into v;
 if not found then
  select * into v from invoices where idempotency_key=p_key;
  if (v.customer_id,v.branch_id,v.staff_id,v.gross,v.discount,v.paid,v.method) is distinct from
     (p_customer,p_branch,p_staff,p_gross,p_discount,p_paid,p_method) then raise exception 'idempotency_mismatch'; end if;
  return v.id;
 end if;
 insert into cashback_ledger(customer_id,invoice_id,kind,amount,staff_id) values(p_customer,v.id,'earn',v.cashback,p_staff);
 insert into audit_log(staff_id,action,details) values(p_staff,'invoice_paid',jsonb_build_object('invoice',v.id));
 return v.id; end $$;

create function reverse_invoice(p_invoice int,p_staff int,p_status text,p_reason text) returns void language plpgsql as $$
declare v invoices; begin
 perform require_staff(p_staff,true);
 if length(btrim(coalesce(p_reason,'')))<3 then raise exception 'reason_required'; end if;
 update invoices set status=p_status where id=p_invoice and status='paid' returning * into v;
 if not found then raise exception 'not_reversible'; end if;
 insert into cashback_ledger(customer_id,invoice_id,kind,amount,staff_id) values(v.customer_id,v.id,'reversal',-v.cashback,p_staff);
 insert into audit_log(staff_id,action,details) values(p_staff,p_status,jsonb_build_object('invoice',v.id,'reason',p_reason)); end $$;

create function set_rate(p_staff int,p_bps int) returns void language plpgsql as $$ begin
 perform require_staff(p_staff,true);
 insert into cashback_rates(rate_bps,set_by) values(p_bps,p_staff);
 insert into audit_log(staff_id,action,details) values(p_staff,'rate_changed',jsonb_build_object('bps',p_bps)); end $$;
create table sessions(token_hash text primary key, staff_id int not null references staff, expires_at timestamptz not null);
create table registration_tokens(token_hash text primary key, branch_id int not null references branches, is_active boolean not null default true);
create table customer_sessions(token_hash text primary key, customer_id int not null references customers, created_at timestamptz not null default now());
create function register_customer(p_token text,p_key text,p_name text,p_member text,p_qr text) returns int language plpgsql as $$
declare b int; c int; begin
 select t.branch_id into b from registration_tokens t join branches br on br.id=t.branch_id where t.token_hash=p_token and t.is_active and br.is_active;
 if not found then raise exception 'bad_registration_token'; end if;
 insert into customers(name,member_no,qr_token,registration_key,branch_id) values(btrim(p_name),p_member,p_qr,p_key,b)
  on conflict(registration_key) do nothing returning id into c;
 if c is null then select id into c from customers where registration_key=p_key and name=btrim(p_name) and is_active; end if;
 if c is null then raise exception 'bad_name'; end if;
 return c; end $$;
create table recovery_log(id serial primary key, customer_id int references customers, staff_id int references staff, event text not null, created_at timestamptz not null default now());
create function issue_recovery(p_customer int,p_hash text,p_staff int) returns void language plpgsql as $$ begin
 if p_staff is not null then perform require_staff(p_staff,true); end if;
 perform 1 from customers where id=p_customer and is_active for update; if not found then raise exception 'inactive_customer'; end if;
 update recovery_tokens set used_at=now() where customer_id=p_customer and used_at is null;
 insert into recovery_tokens(token_hash,customer_id,expires_at) values(p_hash,p_customer,now()+interval '1 year');
 insert into recovery_log(customer_id,staff_id,event) values(p_customer,p_staff,'issued'); end $$;
create function use_recovery(p_hash text,p_session text,p_next text) returns int language plpgsql as $$ declare c int; begin
 update recovery_tokens t set used_at=now() from customers u where t.token_hash=p_hash and t.used_at is null and t.expires_at>now()
  and u.id=t.customer_id and u.is_active returning t.customer_id into c;
 insert into recovery_log(customer_id,event) values(c,case when c is null then 'rejected' else 'used' end);
 if c is null then return null; end if;
 insert into customer_sessions(token_hash,customer_id) values(p_session,c);
 perform issue_recovery(c,p_next,null);
 return c; end $$;
alter table customers add column phone text check(phone ~ '^[0-9]{8,15}$');

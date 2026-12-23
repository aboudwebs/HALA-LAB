-- إضافات فقط: دوال جديدة دون تعديل أي جدول أو قاعدة قائمة
create function set_staff_active(p_admin int,p_id int,p_active boolean) returns void language plpgsql as $$ begin
 lock table staff in share row exclusive mode;
 perform require_staff(p_admin,true);
 if p_admin=p_id then raise exception 'self_change'; end if;
 update staff set is_active=p_active where id=p_id; if not found then raise exception 'not_found'; end if;
 delete from sessions where staff_id=p_id;
 insert into audit_log(staff_id,action,details) values(p_admin,'staff_active',jsonb_build_object('staff',p_id,'active',p_active)); end $$;
create function save_branch(p_admin int,p_id int,p_name text,p_active boolean) returns int language plpgsql as $$ declare n int; begin
 perform require_staff(p_admin,true);
 if p_id is null then insert into branches(name,is_active) values(p_name,p_active) returning id into n;
 else update branches set name=p_name,is_active=p_active where id=p_id returning id into n; end if;
 if n is null then raise exception 'not_found'; end if;
 insert into audit_log(staff_id,action,details) values(p_admin,'branch_saved',jsonb_build_object('branch',n,'name',p_name,'active',p_active));
 return n; end $$;
create function rotate_registration(p_admin int,p_branch int,p_hash text) returns void language plpgsql as $$ begin
 perform require_staff(p_admin,true);
 perform 1 from branches where id=p_branch and is_active for update; if not found then raise exception 'inactive_branch'; end if;
 update registration_tokens set is_active=false where branch_id=p_branch;
 insert into registration_tokens(token_hash,branch_id) values(p_hash,p_branch);
 insert into audit_log(staff_id,action,details) values(p_admin,'registration_rotated',jsonb_build_object('branch',p_branch)); end $$;

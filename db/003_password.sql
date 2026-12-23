create function set_staff_password(p_admin int,p_id int,p_hash text) returns void language plpgsql as $$ begin
 perform require_staff(p_admin,true);
 update staff set password_hash=p_hash where id=p_id; if not found then raise exception 'not_found'; end if;
 delete from sessions where staff_id=p_id;
 insert into audit_log(staff_id,action,details) values(p_admin,'staff_password_reset',jsonb_build_object('staff',p_id)); end $$;

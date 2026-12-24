// تزامن وصلاحيات على PostgreSQL محلي فارغ فقط
import assert from 'node:assert/strict';import fs from 'node:fs';import pg from 'pg';
const url=process.env.TEST_PG_URL;if(!url)throw new Error('set TEST_PG_URL');
const u=new URL(url);assert.ok(['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname.endsWith('_test')&&!u.search,'local *_test database only');
const db=new pg.Pool({connectionString:url,max:25}),q=async s=>(await db.query(s)).rows;
assert.equal((await q("select count(*)::int n from pg_tables where schemaname='public'"))[0].n,0,'database must be empty');
for(const r of ['anon','authenticated'])await q(`do $$ begin create role ${r}; exception when duplicate_object then null; end $$`);
for(const k of ['tables','functions','sequences'])await q(`alter default privileges in schema public grant all on ${k} to anon,authenticated`);
for(const f of ['schema','002_admin','003_password','004_supabase','005_security','006_hardening'])await q(fs.readFileSync(`db/${f}.sql`,'utf8'));
const here="relnamespace='public'::regnamespace";
assert.deepEqual(await q(`select relname from pg_class where relkind='r' and ${here} and not relrowsecurity`),[]);
for(const r of ['anon','authenticated']){
 assert.deepEqual(await q(`select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege('${r}',oid,'execute')`),[]);
 assert.deepEqual(await q(`select relname from pg_class where relkind in('r','v') and ${here} and has_table_privilege('${r}',oid,'select,insert,update,delete')`),[]);
 assert.deepEqual(await q(`select relname from pg_class where case when relkind='S' and ${here} then has_sequence_privilege('${r}',oid,'usage,select,update') else false end`),[])}
console.log('PG privileges ok');
await q("insert into branches(name) values('b'); insert into staff(username,password_hash,role) values('a1','x','admin'),('a2','x','admin'); insert into customers(name,member_no,qr_token,branch_id) values('عميل','HL-1','t',1)");
const many=async(n,f)=>(await Promise.allSettled(Array.from({length:n},(_,i)=>q(f(i))))).filter(x=>x.status==='fulfilled').map(x=>x.value);
const pay=k=>`select record_invoice('${k}',1,1,1,100000,10000,90000,'cash') id`, bal=async()=>Number((await q('select balance from balances'))[0].balance);
const same=await many(20,()=>pay('same-key'));assert.equal(same.length,20);assert.equal(new Set(same.map(r=>r[0].id)).size,1);
assert.equal((await many(20,i=>pay('k'+i))).length,20);assert.equal(await bal(),21*4500);
assert.equal((await many(10,()=>"select reverse_invoice(1,1,'refunded','سبب')")).length,1);assert.equal(await bal(),20*4500);
await q("select issue_recovery(1,'tok',null)");
assert.equal((await many(8,i=>`select use_recovery('tok','s${i}','n${i}') id`)).filter(r=>r[0].id).length,1);
await many(2,i=>`select set_staff_active(${i+1},${2-i},false)`);
assert.equal((await q("select count(*)::int n from staff where is_active"))[0].n,1);
console.log('PG concurrency ok');
// المدير يصدر رابطاً أثناء استخدام العميل للرابط السابق
await q("select issue_recovery(1,'dl',null)");
const b=await db.connect();await b.query('begin');await b.query('select 1 from customers where id=1 for update');
const a=q("select use_recovery('dl','s-dl','n-dl') id").then(r=>r[0].id,e=>e.code);
await new Promise(r=>setTimeout(r,500));
const mine=await b.query("select issue_recovery(1,'dl2',null)").then(()=>'ok',e=>e.code);await b.query(mine==='ok'?'commit':'rollback');b.release();
const theirs=await a;await db.end();
assert.deepEqual([mine,theirs],['ok',null],'lock order: '+[mine,theirs]);console.log('PG PASS');

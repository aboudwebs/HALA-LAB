import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
process.env.DEV_PASSWORD='test-only-pass';process.env.TRUSTED_PROXY_HOPS='1';
const {openDb,app}=await import('./server.mjs');const {customerApp,sha}=await import('./customer.mjs');
const {dbConfig,proxyHops}=await import('./config.mjs');const {limiter,clientIp}=await import('./limit.mjs');
// إعدادات SSL والإقلاع فقط: لا يوجد هنا اتصال فعلي بأي خادم PostgreSQL
const P={NODE_ENV:'production',DATABASE_URL:'postgres://u@db.example.com/x'};
assert.deepEqual(dbConfig(P).ssl,{rejectUnauthorized:true});
assert.match(dbConfig({...P,DATABASE_CA:'-----BEGIN CERTIFICATE-----\\nA'}).ssl.ca,/-\nA$/);
for(const x of ['?sslmode=disable','?sslmode=no-verify','?sslmode=require','?ssl=0','?host=other'])assert.throws(()=>dbConfig({...P,DATABASE_URL:P.DATABASE_URL+x}),x);
for(const x of [{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{DATABASE_CA:'junk'},{DATABASE_URL:''}])assert.throws(()=>dbConfig({...P,...x}));
assert.equal(dbConfig({DATABASE_URL:'postgres://u@localhost/x'}).ssl,undefined);assert.ok(dbConfig({DATABASE_URL:P.DATABASE_URL}).ssl);
assert.ok(dbConfig({RENDER:'true',DATABASE_URL:'postgres://u@localhost/x'}).ssl);assert.equal(dbConfig({}),null);
assert.throws(()=>proxyHops({NODE_ENV:'production'}));
for(const env of [{},{DATABASE_URL:P.DATABASE_URL+'?sslmode=disable'}]){
 const r=spawnSync('node',['server.mjs'],{env:{PATH:process.env.PATH,NODE_ENV:'production',...env},timeout:10000});assert.equal(r.status,1)}
// تنظيف الذاكرة وعنوان العميل
let t=0;const l=limiter(()=>t);l.hit('a',10);l.hit('b',10);t=70000;l.hit('c',10);assert.equal(l.size(),1);
const rq=x=>({headers:{'x-forwarded-for':x},socket:{remoteAddress:'10.0.0.1'}});
assert.equal(clientIp(rq('1.1.1.1'),0),'10.0.0.1');assert.equal(clientIp(rq('6.6.6.6, 2.2.2.2'),1),'2.2.2.2');
assert.equal(clientIp(rq('2001:db8:1:2::9'),1),clientIp(rq('2001:db8:1:2:ffff::1'),1));
// سلاسل الوسطاء والترويسات المزورة
const real='81.2.3.4, 172.71.0.9, 10.1.2.3';
for(const forged of ['','192.0.2.44, ','192.0.2.44, 198.51.100.7, 203.0.113.1, ','junk, , '])assert.equal(clientIp(rq(forged+real),3),'81.2.3.4',forged);
for(const short of [undefined,'','192.0.2.44, 10.1.2.3','evil, 172.71.0.9, 10.1.2.3'])assert.equal(clientIp(rq(short),3),'10.0.0.1');
assert.equal(clientIp(rq(real),1),'10.1.2.3');assert.equal(clientIp(rq(real),2),'172.71.0.9');
assert.equal(proxyHops({RENDER:'true',TRUSTED_PROXY_HOPS:'3'}),3);
for(const v of [undefined,'0','1','2','4'])assert.throws(()=>proxyHops({RENDER:'true',TRUSTED_PROXY_HOPS:v}),String(v));
const db=await openDb(),s=app(db).listen(0),c=customerApp(db).listen(0);
const call=async(srv,path,body,headers={})=>{const r=await fetch(`http://localhost:${srv.address().port}${path}`,{method:body?'POST':'GET',headers:{'content-type':'application/json',...headers},body:body&&JSON.stringify(body)});return{status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0],data:await r.json()}};
const login=(ip,password='test-only-pass',username='admin')=>call(s,'/api/login',{username,password},{'x-forwarded-for':ip});
// تحديد المحاولات
for(let i=0;i<5;i++)assert.equal((await login('9.9.9.9','x')).status,401);
assert.equal((await login('9.9.9.9')).status,429);assert.equal((await login('8.8.8.8')).status,200);
for(let i=0;i<25;i++)await login(`7.7.${i}.1`,'x');
assert.equal((await login('7.7.0.1','x')).status,429);const admin=(await login('8.8.4.4')).cookie;assert.ok(admin);
// نجاح الدخول يمسح عداد الحساب كله، فيعود الحد المعتاد لكل عنوان
assert.equal((await login('7.7.1.1','x')).status,401);
for(let i=0;i<20;i++)await login('5.5.5.5','x','u'+i);assert.equal((await login('5.5.5.5','x','more')).status,429);
// الجلسات والاستعادة
await db.query('insert into registration_tokens(token_hash,branch_id) values($1,1)',[sha('tk')]);
const join=()=>call(c,'/api/join',{token:'tk',key:'k'.repeat(20),name:'عميل جديد'});
const card=async cookie=>(await call(c,'/api/card',null,{cookie})).status;
const old=await join();assert.equal(await card(old.cookie),200);
const fresh=await call(c,'/api/recover',{token:old.data.recovery});
assert.equal(await card(old.cookie),401);assert.equal(await card(fresh.cookie),200);
assert.equal((await call(c,'/api/recover',{token:old.data.recovery})).status,403);
assert.equal((await join()).data.error,'already_registered');
await db.query("update customer_sessions set expires_at=now()-interval '1 second'");assert.equal(await card(fresh.cookie),401);
// الصلاحيات والفروع
const A=(p,body)=>call(s,'/api/admin/'+p,body,{cookie:admin});
const cashier=(await login('4.4.4.4','test-only-pass','cashier')).cookie;
for(const p of ['customers','invoices','report','ip','customer?id=1'])assert.equal((await call(s,'/api/admin/'+p,null,{cookie:cashier})).status,403,p);
assert.equal((await call(s,'/api/recovery',{customerId:1},{cookie:cashier})).status,403);
await A('branches',{name:'معطل',active:false});
for(const branchId of [2,99])assert.equal((await A('staff',{username:'new'+branchId,password:'long-enough-pass',role:'cashier',branchId})).data.error,'inactive_branch');
assert.equal((await A('staff',{username:'good',password:'long-enough-pass',role:'cashier',branchId:1})).status,200);
// Pagination والحدود
for(let i=0;i<60;i++)await db.query("select record_invoice($1,1,1,1,100000,0,100000,'cash')",['bulk-invoice-key-'+i]);
await db.query("insert into customers(name,member_no,qr_token,branch_id) select 'ع'||g,'HL-T'||g,'qr'||g,1 from generate_series(1,30) g");
const one=(await A('invoices')).data;assert.deepEqual([one.rows.length,one.total,one.pages],[25,60,3]);
assert.equal((await A('invoices?page=3')).data.rows.length,10);assert.equal((await A('invoices?all=1')).data.rows.length,60);
const two=(await A('customers?page=2')).data;assert.deepEqual([two.rows.length,two.total],[7,32]);
const d=(await A('customer?id=1')).data;assert.deepEqual([d.invoices.length,d.ledger.length,d.invoiceCount,Number(d.balance)],[50,50,60,300000]);
// فترة أحدث الفواتير
await db.query("insert into invoices(idempotency_key,customer_id,branch_id,staff_id,gross,discount,paid,rate_bps,cashback,method,status,created_at) values('old-invoice-key-000',1,1,1,100,0,100,500,5,'cash','paid','2000-01-01')");
assert.ok((await A('report?from=2020-01-01')).data.recent.every(i=>i.date>='2020-01-01'));
assert.deepEqual((await A('report?to=2000-12-31')).data.recent.map(i=>i.date),['2000-01-01']);
assert.equal((await A('report?branch=2')).data.recent.length,0);
process.env.TRUSTED_PROXY_HOPS='3';const s3=app(db).listen(0);
const via=(fake,visitor,password='x')=>call(s3,'/api/login',{username:'admin',password},{'x-forwarded-for':`198.51.100.${fake}, ${visitor}, 172.71.0.9, 10.1.2.3`});
for(let i=0;i<5;i++)assert.equal((await via(i,'81.2.3.4')).status,401);
assert.equal((await via(99,'81.2.3.4')).status,429);assert.equal((await via(99,'81.2.3.5')).status,401);
const a3=(await via(1,'81.2.3.6','test-only-pass')).cookie;
assert.equal((await call(s3,'/api/admin/ip',null,{cookie:a3,'x-forwarded-for':'192.0.2.44, 81.2.3.6, 172.71.0.9, 10.1.2.3'})).data.ip,'81.2.3.6');
s3.close();s.close();c.close();console.log('SECURITY PASS');

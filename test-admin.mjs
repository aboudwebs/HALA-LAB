import assert from 'node:assert/strict';
process.env.DEV_PASSWORD='test-only-pass';
const {openDb,app}=await import('./server.mjs');const {customerApp}=await import('./customer.mjs');
const db=await openDb(),s=app(db).listen(0),c=customerApp(db).listen(0);
const call=async(path,cookie='',body,srv=s)=>{const r=await fetch(`http://localhost:${srv.address().port}${path}`,{method:body?'POST':'GET',headers:{'content-type':'application/json',cookie},body:body&&JSON.stringify(body)});return{status:r.status,cookie:r.headers.get('set-cookie')?.split(';')[0],data:await r.json()}};
const login=(username,password='test-only-pass')=>call('/api/login','',{username,password});
const admin=(await login('admin')).cookie,cashier=(await login('cashier')).cookie;
const A=(p,body)=>call('/api/admin/'+p,admin,body);
for(const [p,body] of [['staff'],['staff',{}],['staff-active',{}],['branches'],['branches',{}],['branch-link',{}],['customers'],['customer?id=1'],['invoices'],['invoice?id=1'],['reverse',{}],['rate'],['rate',{}],['report'],['staff-password',{}]]){
 assert.equal((await call('/api/admin/'+p,'',body)).status,401,p);assert.equal((await call('/api/admin/'+p,cashier,body)).status,403,p)}
// الفروع ورمز التسجيل
assert.equal((await A('branches',{name:'فرع ثان'})).status,200);
const t1=(await A('branch-link',{id:2})).data.link.split('t=')[1],t2=(await A('branch-link',{id:2})).data.link.split('t=')[1];
const join=token=>call('/api/join','',{token,key:'k'.repeat(20),name:'عميل جديد'},c);
assert.equal((await join(t1)).status,403);assert.equal((await join(t2)).status,200);
// الحسابات
const nu={username:'k2',password:'long-enough-pass',role:'cashier',branchId:2};
assert.equal((await A('staff',nu)).status,400);nu.username='kash2';
assert.equal((await A('staff',nu)).status,200);assert.equal((await A('staff',nu)).status,409);
const k=(await login('kash2',nu.password)).cookie,id=(await A('staff')).data.at(-1).id;
await A('staff-active',{id,active:false});assert.equal((await call('/api/me',k)).status,401);assert.equal((await login('kash2',nu.password)).status,401);
await A('staff-active',{id,active:true});assert.equal((await login('kash2',nu.password)).status,200);
assert.equal((await A('staff-active',{id:1,active:false})).data.error,'self_change');
// الفواتير والنسبة
const pay=key=>call('/api/invoices',cashier,{key:key.repeat(20),customerId:1,branchId:1,gross:'1000',discount:'100',paid:''});
await pay('a');assert.equal((await A('rate',{percent:'101'})).status,400);assert.equal((await A('rate',{percent:'10'})).status,200);
assert.equal((await pay('b')).data.cashback,9000);
assert.equal((await A('reverse',{id:1,status:'refunded',reason:''})).data.error,'reason_required');
assert.equal((await A('reverse',{id:1,status:'refunded',reason:'طلب العميل'})).status,200);
assert.equal((await A('reverse',{id:1,status:'cancelled',reason:'مكرر'})).data.error,'not_reversible');
const list=(await A('invoices')).data;assert.equal(list.stats.total,2);assert.equal(list.stats.paid,1);assert.equal(Number(list.stats.amount),90000);
assert.equal((await A('invoices?status=refunded&branch=1')).data.rows.length,1);assert.equal((await A('invoices?to=2000-01-01')).data.rows.length,0);
assert.equal((await A('invoice?id=1')).data.status,'refunded');
const cu=(await A('customers?status=1&branch=1')).data.rows[0];assert.equal(Number(cu.balance),9000);assert.equal(cu.invoices,2);
const d=(await A('customer?id=1')).data;assert.equal(d.ledger.length,3);assert.ok(!('phone' in d)&&!('qr_token' in d));
const rep=(await A('report')).data;assert.equal(rep.totals.invoices,1);assert.equal(Number(rep.totals.paid),90000);assert.equal(Number(rep.totals.cashback),9000);assert.equal(Number(rep.balance),9000);
const old=(await login('kash2',nu.password)).cookie;assert.equal((await A('staff-password',{id,password:'another-long-pass'})).status,200);
assert.equal((await call('/api/me',old)).status,401);assert.equal((await login('kash2',nu.password)).status,401);assert.equal((await login('kash2','another-long-pass')).status,200);
await A('branches',{id:1,name:'اسم معدل',active:false});assert.equal((await pay('z')).data.error,'inactive_branch');assert.equal((await A('branches')).data[0].name,'اسم معدل');
s.close();c.close();console.log('ADMIN PASS');

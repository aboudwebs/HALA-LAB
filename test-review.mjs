import assert from 'node:assert/strict';
process.env.DEV_PASSWORD='test-only-pass';
const {openDb,app}=await import('./server.mjs');const {customerApp}=await import('./customer.mjs');
const db=await openDb(),s=app(db).listen(0),c=customerApp(db).listen(0);
const raw=(srv,path,{body,headers={}}={})=>fetch(`http://localhost:${srv.address().port}${path}`,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...headers},body});
const st=async(...a)=>(await raw(...a)).status, get=async(p,headers)=>(await raw(s,p,{headers})).json();
const login=async u=>({cookie:(await raw(s,'/api/login',{body:JSON.stringify({username:u,password:'test-only-pass'})})).headers.get('set-cookie').split(';')[0]});
const admin=await login('admin'),cashier=await login('cashier');
for(const [p,body] of [['/api/me'],['/api/customers?q=xx'],['/api/admin/audit'],['/api/invoices','{}'],['/api/recovery','{}'],['/api/logout','{}']])assert.equal(await st(s,p,{body}),401,p);
assert.equal(await st(s,'/api/admin/audit',{headers:cashier}),403);
for(const [srv,p] of [[s,'/api/login'],[c,'/api/join']]){
 for(const body of ['{bad','null','5'])assert.equal(await st(srv,p,{body}),400,p+body);
 assert.equal(await st(srv,p,{body:'{}',headers:{origin:'null'}}),403);
 assert.equal(await st(srv,p,{body:'{}',headers:{'content-type':'text/plain'}}),403)}
for(const p of ['invoices?from=abc','invoices?branch=abc','invoice?id=abc','customer?id=abc','report?to=abc'])assert.equal(await st(s,'/api/admin/'+p,{headers:admin}),400,p);
let n=0;const pay=x=>st(s,'/api/invoices',{headers:cashier,body:JSON.stringify({key:'review-key-number-'+n++,customerId:1,branchId:1,gross:'100',...x})});
for(const x of [{customerId:'abc'},{customerId:999},{discount:'200'},{paid:'0'},{paid:'101'},{gross:'-5'},{gross:'1e3'}])assert.equal(await pay(x),400,JSON.stringify(x));
assert.equal(await pay({}),200);
assert.match((await get('/api/admin/customer?id=1',admin)).joined,/^\d{4}-\d\d-\d\d$/);
assert.ok((await get('/api/admin/audit',admin)).rows.some(r=>r.action==='invoice_paid'));
assert.equal(await st(s,'/jsqr.js'),200);
s.close();c.close();console.log('REVIEW PASS');

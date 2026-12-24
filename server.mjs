import {phone} from './phone.mjs';
import {syncLoyaltyObject} from './wallet.mjs';
import QRCode from 'qrcode';
import {admin} from './admin.mjs';
import {isProd,dbConfig,proxyHops} from './config.mjs';
import {limiter,clientIp} from './limit.mjs';
import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto'; import {fileURLToPath} from 'node:url';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const sha=t=>crypto.createHash('sha256').update(t).digest('hex');
export const hash=(pw,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(pw,salt,32).toString('hex');
const verify=(pw,stored)=>{const a=Buffer.from(hash(pw,stored.split(':')[0])),b=Buffer.from(stored);return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const dummy=hash('dummy'), prod=isProd(process.env);
export const piasters=s=>{const m=/^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(s).trim());if(!m)throw new Error('bad_amount');return Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'))};
export async function openDb(){
 const cfg=dbConfig(process.env);
 if(cfg){const {default:pg}=await import('pg');const pool=new pg.Pool(cfg);pool.on('error',e=>console.error('db pool:',e.message));await pool.query('select 1');return pool}
 const {PGlite}=await import('@electric-sql/pglite');const db=new PGlite();for(const n of ['schema','002_admin','003_password','004_supabase','005_security','006_hardening'])await db.exec(read('./db/'+n+'.sql'));
 const pw=process.env.DEV_PASSWORD;
 if(pw){await db.query("insert into branches(name) values('فرع تجريبي')");
  await db.query("insert into staff(username,password_hash,role,branch_id) values('admin',$1,'admin',null),('cashier',$1,'cashier',1)",[hash(pw)]);
  await db.query("insert into customers(name,member_no,qr_token,branch_id) values('عميل تجريبي','HL-000001','demo-qr',1)")}
 return db}
export function app(db){
 const lim=limiter(), hops=proxyHops(process.env), one=async(s,p)=>(await db.query(s,p)).rows[0];
 return http.createServer(async(req,res)=>{
  const send=(code,body,extra={},type='application/json')=>{res.writeHead(code,{'content-type':type+'; charset=utf-8','x-robots-tag':'noindex, nofollow','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",...(prod&&{'strict-transport-security':'max-age=31536000'}),...extra});res.end(type==='application/json'?JSON.stringify(body):body)};
  const fail=(code,error)=>send(code,{error});
  try{
   const url=new URL(req.url,'http://x'), path=url.pathname;
   if(req.method==='GET'){
    if(path==='/')return send(200,read('./public/index.html'),{},'text/html');
    if(path==='/admin')return send(200,read('./public/admin.html'),{},'text/html');
    if(path==='/admin.js')return send(200,read('./public/admin.js'),{},'text/javascript');
    if(path==='/jsqr.js')return send(200,read('./node_modules/jsqr/dist/jsQR.js'),{},'text/javascript');
    if(path==='/app.js')return send(200,read('./public/app.js'),{},'text/javascript');
    if(path==='/robots.txt')return send(200,'User-agent: *\nDisallow: /\n',{},'text/plain');
   }
   let body={};
   if(req.method==='POST'){
    const o=req.headers.origin;
    if(req.headers['content-type']!=='application/json'||(o&&(!URL.canParse(o)||new URL(o).host!==req.headers.host)))return fail(403,'forbidden');
    const parts=[];let size=0;for await(const c of req){size+=c.length;if(size>10000)return fail(413,'too_large');parts.push(c)}
    body=null;try{body=JSON.parse(Buffer.concat(parts).toString())}catch{}
    if(!body||typeof body!=='object')return fail(400,'bad_input');
   }
   const post=p=>req.method==='POST'&&path===p;
   if(post('/api/login')){
    const u=String(body.username??'').slice(0,64),ip=clientIp(req,hops),W=9e5,ki='ip:'+ip,ka='acct:'+u,kp='pair:'+ip+'|'+u;
    // تحت هجوم على الحساب: محاولة واحدة لكل عنوان، دون قفل الحساب على الجميع
    if(lim.hit(ki,W)>20||lim.hit(kp,W)>(lim.peek(ka)>=20?1:5))return fail(429,'too_many');
    lim.hit(ka,W);
    const s=await one('select id,password_hash from staff where username=$1 and is_active',[u]);
    if(!verify(String(body.password??''),s?.password_hash??dummy)||!s)return fail(401,'bad_login');
    lim.clear(kp);lim.clear(ka);lim.undo(ki);const t=crypto.randomBytes(32).toString('base64url');
    await db.query("insert into sessions values($1,$2,now()+interval '8 hours')",[sha(t),s.id]);
    return send(200,{},{'set-cookie':`s=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${prod?'; Secure':''}`});
   }
   const t=/(?:^|; )s=([\w-]+)/.exec(req.headers.cookie??'')?.[1];
   const me=t&&await one('select s.id,s.role,s.branch_id,s.username from sessions x join staff s on s.id=x.staff_id where x.token_hash=$1 and x.expires_at>now() and s.is_active',[sha(t)]);
   if(!me)return fail(401,'unauthenticated');
   if(path.startsWith('/api/admin/')){if(me.role!=='admin')return fail(403,'forbidden');return await admin({db,me,path,url,body,post:req.method==='POST',send,fail,hash,piasters,ip:clientIp(req,hops),xff:String(req.headers['x-forwarded-for']??'')})}
   if(post('/api/logout')){await db.query('delete from sessions where token_hash=$1',[sha(t)]);return send(200,{})}
   if(path==='/api/me'){const {rows}=await db.query('select id,name from branches where is_active and ($1::int is null or id=$1) order by id',[me.role==='admin'?null:me.branch_id]);return send(200,{username:me.username,role:me.role,branches:rows})}
   if(path==='/api/customers'){
    const q=(url.searchParams.get('q')??'').trim();if(q.length<2)return send(200,[]);
    const {rows}=await db.query('select c.id,c.name,c.member_no,coalesce(b.balance,0) balance from customers c left join balances b on b.customer_id=c.id where c.is_active and (c.member_no=$1 or c.qr_token=$1 or position($1 in c.name)>0) order by c.id limit 10',[q]);
    return send(200,rows.map(r=>({...r,balance:Number(r.balance)})))}
   if(post('/api/recovery')){
    if(me.role!=='admin')return fail(403,'forbidden');
    const base=process.env.CUSTOMER_URL||(!prod&&'http://localhost:3001');
    if(!base)throw new Error('CUSTOMER_URL required');
    const given=phone(body.phone),c=await one('select phone from customers where id=$1 and is_active',[body.customerId]);
    if(!c)return fail(400,'inactive_customer');
    if(!c.phone&&body.inPerson!==true)return fail(400,'no_phone');
    if(c.phone&&c.phone!==given){await db.query("insert into recovery_log(customer_id,staff_id,event) values($1,$2,'phone_mismatch')",[body.customerId,me.id]);return fail(400,'phone_mismatch')}
    const r=crypto.randomBytes(24).toString('base64url');
    await db.query('select issue_recovery($1,$2,$3)',[body.customerId,sha(r),me.id]);
    const link=base+'/recover#'+r;
    if(c.phone)return send(200,{link,phone:c.phone});
    await db.query("insert into recovery_log(customer_id,staff_id,event) values($1,$2,'verified_in_person')",[body.customerId,me.id]);
    return send(200,{link,qr:await QRCode.toDataURL(link,{margin:2,width:320})})}
   if(post('/api/invoices')){
    const gross=piasters(body.gross),discount=piasters(body.discount||'0'),paid=body.paid?piasters(body.paid):gross-discount;
    if(String(body.key??'').length<16)return fail(400,'bad_request');
    const {id}=await one('select record_invoice($1,$2,$3,$4,$5,$6,$7,$8) id',[body.key,body.customerId,body.branchId,me.id,gross,discount,paid,'cash']);
    const v=await one('select i.cashback,b.balance from invoices i join balances b on b.customer_id=i.customer_id where i.id=$1',[id]);
    await syncLoyaltyObject(db,body.customerId);
    return send(200,{id,cashback:Number(v.cashback),balance:Number(v.balance)})}
   fail(404,'not_found');
  }catch(e){
   const m=e.message;
   if(m==='forbidden')return fail(403,m);
   if(m==='idempotency_mismatch')return fail(409,m);
   if(['bad_input','self_change','not_found','not_reversible','reason_required','bad_amount','bad_phone','inactive_branch','inactive_customer'].includes(m))return fail(400,m);
   if(/duplicate key/.test(m))return fail(409,'duplicate');
   if(/check constraint/.test(m))return fail(400,'invalid_amounts');
   if(/^(22|23503)/.test(e.code??''))return fail(400,'bad_input');
   console.error(m);fail(500,'server_error')}
 })}
if(process.argv[1]===fileURLToPath(import.meta.url))app(await openDb()).listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));

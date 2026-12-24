import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto'; import {fileURLToPath} from 'node:url';
import {phone} from './phone.mjs';
import {createSaveUrl,walletReady} from './wallet.mjs';
import {isProd,proxyHops} from './config.mjs';
import {limiter,clientIp} from './limit.mjs';
import QRCode from 'qrcode'; import {openDb} from './server.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
export const sha=t=>crypto.createHash('sha256').update(t).digest('hex');
const cookie=s=>`c=${s}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${isProd(process.env)?'; Secure':''}`;
const rand=()=>crypto.randomBytes(24).toString('base64url'), prod=isProd(process.env);
export function customerApp(db){
 const lim=limiter(), hops=proxyHops(process.env), one=async(s,p)=>(await db.query(s,p)).rows[0];
 const over=(k,max)=>lim.hit(k,6e5)>max;
 return http.createServer(async(req,res)=>{
  const send=(code,body,extra={},type='application/json')=>{res.writeHead(code,{'content-type':type+'; charset=utf-8','x-robots-tag':'noindex, nofollow','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; img-src data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",...(prod&&{'strict-transport-security':'max-age=31536000'}),...extra});res.end(type==='application/json'?JSON.stringify(body):body)};
  const fail=(code,error)=>send(code,{error});
  try{
   const path=new URL(req.url,'http://x').pathname;
   if(req.method==='GET'){
    if(['/','/join','/card','/recover'].includes(path))return send(200,read('./public/customer.html'),{},'text/html');
    if(path==='/customer.js')return send(200,read('./public/customer.js'),{},'text/javascript');
    if(path==='/wallet/logo.jpg')return send(200,fs.readFileSync(new URL('./public/wallet-logo.jpg',import.meta.url)),{'cache-control':'public, max-age=86400'},'image/jpeg');
    if(path==='/robots.txt')return send(200,'User-agent: *\nDisallow: /\n',{},'text/plain');
   }
   if(req.method==='POST'&&(path==='/api/join'||path==='/api/recover')){
    const o=req.headers.origin;
    if(req.headers['content-type']!=='application/json'||(o&&(!URL.canParse(o)||new URL(o).host!==req.headers.host)))return fail(403,'forbidden');
    const parts=[];let size=0;for await(const c of req){size+=c.length;if(size>2000)return fail(413,'too_large');parts.push(c)}
    let b=null;try{b=JSON.parse(Buffer.concat(parts).toString())}catch{}
    if(!b||typeof b!=='object')return fail(400,'bad_input');
    const name=String(b.name??'').trim(), token=sha(String(b.token??''));
    const ip=clientIp(req,hops);
    if(over('ip:'+ip,10)||over('t:'+token,100))return fail(429,'too_many');
    if(path==='/api/recover'){
     const s=rand(),r=rand(),{id}=await one('select use_recovery($1,$2,$3) id',[token,sha(s),sha(r)]);
     if(!id)return fail(403,'bad_recovery');
     return send(200,{recovery:r},{'set-cookie':cookie(s)});
    }
    if(name.length<2||name.length>100||typeof b.key!=='string'||b.key.length<16)return fail(400,'bad_name');
    const mobile=phone(b.phone);
    let id;
    for(let i=0;!id;i++){
     try{({id}=await one('select register_customer($1,$2,$3,$4,$5) id',[token,sha(b.key),name,'HL-'+String(crypto.randomInt(1e6)).padStart(6,'0'),rand()]))}
     catch(e){if(i>4||!/member_no/.test(e.message))throw e}
    }
    if(mobile)await db.query('update customers set phone=$1 where id=$2 and phone is null',[mobile,id]);
    const s=rand();await db.query('insert into customer_sessions(token_hash,customer_id) values($1,$2)',[sha(s),id]);
    const r=rand();await db.query('select issue_recovery($1,$2,null)',[id,sha(r)]);
    return send(200,{recovery:r},{'set-cookie':cookie(s)});
   }
   if(req.method==='GET'&&path==='/api/wallet/status')return send(200,{enabled:walletReady()});
   if(req.method==='GET'&&path==='/api/wallet/google'){
    if(!walletReady())return fail(503,'wallet_not_configured');
    const s=/(?:^|; )c=([\\w-]+)/.exec(req.headers.cookie??'')?.[1];
    const c=s&&await one('select c.id,c.name,c.member_no,c.qr_token from customer_sessions x join customers c on c.id=x.customer_id where x.token_hash=$1 and x.expires_at>now() and c.is_active',[sha(s)]);
    if(!c)return fail(401,'no_card');
    const {balance}=await one('select coalesce(sum(amount),0) balance from cashback_ledger where customer_id=$1',[c.id]);
    return send(200,{url:await createSaveUrl(c,balance)});
   }
   if(req.method==='GET'&&path==='/api/card'){
    const s=/(?:^|; )c=([\w-]+)/.exec(req.headers.cookie??'')?.[1];
    const c=s&&await one('select c.id,c.name,c.member_no,c.qr_token from customer_sessions x join customers c on c.id=x.customer_id where x.token_hash=$1 and x.expires_at>now() and c.is_active',[sha(s)]);
    if(!c)return fail(401,'no_card');
    const {balance}=await one('select coalesce(sum(amount),0) balance from cashback_ledger where customer_id=$1',[c.id]);
    const {rows}=await db.query('select kind,amount,created_at from cashback_ledger where customer_id=$1 order by id desc limit 20',[c.id]);
    return send(200,{name:c.name,memberNo:c.member_no,balance:Number(balance),qr:await QRCode.toDataURL(c.qr_token,{margin:2,width:320}),history:rows.map(r=>({kind:r.kind,amount:Number(r.amount),at:r.created_at}))});
   }
   fail(404,'not_found');
  }catch(e){
   if(e.message==='already_registered')return fail(409,e.message);
   if(e.message==='bad_registration_token')return fail(403,e.message);
   if(['bad_name','bad_phone'].includes(e.message))return fail(400,e.message);
   console.error(e.message);fail(500,'server_error')}
 })}
if(process.argv[1]===fileURLToPath(import.meta.url))customerApp(await openDb()).listen(process.env.PORT||3001);

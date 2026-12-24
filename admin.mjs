import crypto from 'node:crypto'; import QRCode from 'qrcode';
import {isProd} from './config.mjs';
import {syncLoyaltyObject} from './wallet.mjs';
const bad=()=>{throw new Error('bad_input')};
const NO="'INV-'||extract(year from i.created_at)::int||'-'||lpad(i.id::text,greatest(4,length(i.id::text)),'0') no";
const DAY="(i.created_at at time zone 'Africa/Cairo')::date";
const INV=`select i.id,${NO},c.name customer,c.member_no,b.name branch,s.username staff,i.gross,i.discount,i.paid,i.rate_bps,i.cashback,i.status,${DAY}::text date
 from invoices i join customers c on c.id=i.customer_id join branches b on b.id=i.branch_id join staff s on s.id=i.staff_id`;
export async function admin({db,me,path,url,body,post,send,fail,hash,piasters,ip,xff}){
 const page=Math.min(1e6,Math.max(1,parseInt(url.searchParams.get('page'))||1)),meta=n=>({page,total:n,pages:Math.max(1,Math.ceil(n/25))});
 const all=async(s,p)=>(await db.query(s,p)).rows, q=k=>url.searchParams.get(k)||null, done=(v={})=>send(200,v);
 switch((post?'POST ':'GET ')+path.slice('/api/admin/'.length)){
 case 'GET ip':return done({ip,forwardedFor:xff});
 case 'GET audit':{const src=`(select created_at,staff_id,action,details from audit_log union all select created_at,staff_id,'recovery_'||event,jsonb_build_object('customer',customer_id) from recovery_log) a`;
  const [{n}]=await all('select count(*)::int n from '+src);
  return done({...meta(n),rows:await all(`select a.created_at as happened,s.username,a.action,a.details from ${src} left join staff s on s.id=a.staff_id order by a.created_at desc limit 25 offset ${(page-1)*25}`)})}
 case 'GET staff':return done(await all('select s.id,s.username,s.role,s.is_active,b.name branch from staff s left join branches b on b.id=s.branch_id order by s.id'));
 case 'POST staff':{const u=String(body.username??'').trim(),pw=String(body.password??''),cashier=body.role==='cashier';
  if(!/^[\w.-]{3,40}$/.test(u)||pw.length<10||!['admin','cashier'].includes(body.role)||(cashier&&!(Number(body.branchId)>0&&Number.isInteger(Number(body.branchId)))))bad();
  const made=await all(`with n as (insert into staff(username,password_hash,role,branch_id) select $1::text,$2::text,$3::text,$4::int
    where $4::int is null or exists(select 1 from branches where id=$4::int and is_active) returning id)
   insert into audit_log(staff_id,action,details) select $5::int,'staff_created',jsonb_build_object('staff',id) from n returning id`,[u,hash(pw),body.role,cashier?Number(body.branchId):null,me.id]);
  if(!made.length)throw new Error('inactive_branch');
  return done()}
 case 'POST staff-active':await db.query('select set_staff_active($1,$2,$3)',[me.id,body.id,body.active===true]);return done();
 case 'GET branches':return done(await all('select id,name,is_active from branches order by id'));
 case 'POST branches':{const name=String(body.name??'').trim();if(name.length<2||name.length>80)bad();
  await db.query('select save_branch($1,$2,$3,$4)',[me.id,body.id??null,name,body.active!==false]);return done()}
 case 'POST branch-link':{const base=process.env.CUSTOMER_URL||(!isProd(process.env)&&'http://localhost:3001');if(!base)throw new Error('CUSTOMER_URL required');
  const t=crypto.randomBytes(24).toString('base64url');
  await db.query('select rotate_registration($1,$2,$3)',[me.id,body.id,crypto.createHash('sha256').update(t).digest('hex')]);
  const link=base+'/join?t='+t;return done({link,qr:await QRCode.toDataURL(link,{margin:2,width:320})})}
 case 'GET customers':{const st=q('status');
  const p=[q('q'),q('branch'),st===null?null:st==='1'];
  const [{n}]=await all(`select count(*)::int n from customers c where ($1::text is null or position($1 in c.name)>0 or c.member_no=$1) and ($2::int is null or c.branch_id=$2) and ($3::boolean is null or c.is_active=$3)`,p);
  const rows=await all(`select c.id,c.name,c.member_no,c.is_active,b.name branch,(c.created_at at time zone 'Africa/Cairo')::date::text joined,
   coalesce((select sum(amount) from cashback_ledger l where l.customer_id=c.id),0) balance,(select count(*)::int from invoices i where i.customer_id=c.id) invoices
   from customers c join branches b on b.id=c.branch_id
   where ($1::text is null or position($1 in c.name)>0 or c.member_no=$1) and ($2::int is null or c.branch_id=$2) and ($3::boolean is null or c.is_active=$3)
   order by c.id desc limit 25 offset ${(page-1)*25}`,p);
  const [stats]=await all(`select count(*)::int total,count(*) filter(where is_active)::int active,count(*) filter(where created_at>now()-interval '30 days')::int fresh,
   (select coalesce(sum(amount),0) from cashback_ledger) balances from customers`);
  return done({rows,stats,...meta(n)})}
 case 'GET customer':{const id=q('id');
  const [c]=await all(`select c.name,c.member_no,c.qr_token,c.is_active,b.name branch,(c.created_at at time zone 'Africa/Cairo')::date::text joined from customers c join branches b on b.id=c.branch_id where c.id=$1`,[id]);
  if(!c)return fail(404,'not_found');const {qr_token,...info}=c;
  return done({...info,qr:await QRCode.toDataURL(qr_token,{margin:2,width:320}),invoices:await all(INV+' where i.customer_id=$1 order by i.id desc limit 50',[id]),
   ...(await all('select coalesce(sum(amount),0) balance,(select count(*)::int from invoices where customer_id=$1) "invoiceCount" from cashback_ledger where customer_id=$1',[id]))[0],
   ledger:await all('select kind,amount,invoice_id,created_at::date::text date from cashback_ledger where customer_id=$1 order by id desc limit 50',[id])})}
 case 'GET invoices':{const p=[q('q'),q('status'),q('branch'),q('from'),q('to')];
  const w=` where ($1::text is null or position($1 in c.name)>0 or c.member_no=$1 or i.id::text=$1) and ($2::text is null or i.status=$2)
   and ($3::int is null or i.branch_id=$3) and ($4::date is null or ${DAY}>=$4) and ($5::date is null or ${DAY}<=$5)`;
  const [stats]=await all(`select count(*)::int total,count(*) filter(where i.status='paid')::int paid,count(*) filter(where i.status='review')::int review,
   coalesce(sum(i.paid) filter(where i.status='paid'),0) amount from invoices i join customers c on c.id=i.customer_id`+w,p);
  const every=Boolean(q('all'));
  return done({stats,...meta(stats.total),truncated:every&&stats.total>10000,rows:await all(INV+w+' order by i.id desc limit '+(every?10000:25)+' offset '+(every?0:(page-1)*25),p)})}
 case 'GET invoice':{const [i]=await all(INV+' where i.id=$1',[q('id')]);return i?done(i):fail(404,'not_found')}
 case 'POST reverse':if(!['cancelled','refunded'].includes(body.status))bad();
  await db.query('select reverse_invoice($1,$2,$3,$4)',[body.id,me.id,body.status,body.reason??'']);
  const row=await all('select customer_id from invoices where id=$1',[body.id]);if(row[0])await syncLoyaltyObject(db,row[0].customer_id);return done();
 case 'GET rate':return done(await all("select r.rate_bps,s.username,r.created_at::date::text date from cashback_rates r left join staff s on s.id=r.set_by order by r.id desc limit 50"));
 case 'POST rate':{const bps=piasters(body.percent);if(bps>10000)bad();await db.query('select set_rate($1,$2)',[me.id,bps]);return done()}
 case 'POST staff-password':{const pw=String(body.password??'');if(pw.length<10)bad();await db.query('select set_staff_password($1,$2,$3)',[me.id,body.id,hash(pw)]);return done()}
 case 'GET report':{const p=[q('from'),q('to'),q('branch')];
  const range=c=>`($1::date is null or (${c} at time zone 'Africa/Cairo')::date>=$1) and ($2::date is null or (${c} at time zone 'Africa/Cairo')::date<=$2)`;
  const on=`i.status='paid' and ${range('i.created_at')} and ($3::int is null or i.branch_id=$3)`,sums='count(i.id)::int invoices,coalesce(sum(i.paid),0) paid,coalesce(sum(i.cashback),0) cashback';
  const [totals]=await all(`select ${sums} from invoices i where ${on}`,p);
  const [customers]=await all(`select count(*)::int total,count(*) filter(where ${range('c.created_at')})::int fresh from customers c where ($3::int is null or c.branch_id=$3)`,p);
  const [{balance}]=await all('select coalesce(sum(l.amount),0) balance from cashback_ledger l join customers c on c.id=l.customer_id where ($1::int is null or c.branch_id=$1)',[p[2]]);
  return done({totals,customers,balance,
   branches:await all(`select b.name,${sums} from branches b left join invoices i on i.branch_id=b.id and ${on} where ($3::int is null or b.id=$3) group by b.id order by b.id`,p),
   staff:await all(`select s.username name,${sums} from invoices i join staff s on s.id=i.staff_id where ${on} group by s.id order by s.id`,p),
   recent:await all(INV+` where ${range('i.created_at')} and ($3::int is null or i.branch_id=$3) order by i.id desc limit 5`,p)})}
 default:return fail(404,'not_found')}}

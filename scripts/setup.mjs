// تهيئة الإنتاج: أول مدير، وفرع، ورابط التسجيل الخاص به
import crypto from 'node:crypto'; import {fileURLToPath} from 'node:url'; import {openDb,hash} from '../server.mjs';
export async function setup(db,{branch,user,password,customerUrl}){
 if(!branch||!user||!(password?.length>=10)||!customerUrl)throw new Error('usage: ADMIN_USER, ADMIN_PASSWORD (10+), CUSTOMER_URL, node scripts/setup.mjs "branch name"');
 const prior=await db.query('select role from staff where username=$1',[user]);
 if(prior.rows.length){
  if(prior.rows[0].role!=='admin')throw new Error('username_exists_not_admin');
  return null;
 }
 const t=crypto.randomBytes(24).toString('base64url');
 await db.query(`with b as (insert into branches(name) values($1) returning id),
  a as (insert into staff(username,password_hash,role) values($2,$3,'admin'))
  insert into registration_tokens(token_hash,branch_id) select $4,id from b`,[branch,user,hash(password),crypto.createHash('sha256').update(t).digest('hex')]);
 return customerUrl+'/join?t='+t}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const e=process.env;if(!e.DATABASE_URL)throw new Error('DATABASE_URL required');
 const db=await openDb();const link=await setup(db,{branch:process.argv[2],user:e.ADMIN_USER,password:e.ADMIN_PASSWORD,customerUrl:e.CUSTOMER_URL});
 console.log(link??'HALA_LAB_ALREADY_INITIALIZED');await db.end()}

import crypto from 'node:crypto';

const issuer=()=>String(process.env.GOOGLE_WALLET_ISSUER_ID||'').trim();
const account=()=>{try{return JSON.parse(process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_JSON||'')}catch{return null}};
const base=()=>String(process.env.CUSTOMER_PUBLIC_URL||'').replace(/\/+$/,'');
export const walletReady=()=>Boolean(issuer()&&base()&&account()?.client_email&&account()?.private_key);
const b64=v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url');
function sign(claims,key){
 const head=b64({alg:'RS256',typ:'JWT'}),body=b64(claims),input=head+'.'+body;
 return input+'.'+crypto.sign('RSA-SHA256',Buffer.from(input),key).toString('base64url');
}
const ids=id=>({classId:issuer()+'.hala_lab_loyalty',objectId:issuer()+'.customer_'+id});
const amount=n=>(Number(n||0)/100).toFixed(2)+' ج.م';
function classData(){
 return {id:issuer()+'.hala_lab_loyalty',issuerName:'معامل هلا',programName:'معامل هلا',reviewStatus:'UNDER_REVIEW',programLogo:{sourceUri:{uri:base()+'/wallet/logo.jpg'},contentDescription:{defaultValue:{language:'ar',value:'شعار معامل هلا'}}},hexBackgroundColor:'#1B2456'};
}
function objectData(c,balance){
 const {classId,objectId}=ids(c.id);
 return {id:objectId,classId,state:'ACTIVE',accountId:c.member_no,accountName:c.name,barcode:{type:'QR_CODE',value:c.qr_token,alternateText:c.member_no},loyaltyPoints:{label:'كاش باك',balance:{string:amount(balance)}}};
}
export async function createSaveUrl(c,balance){
 if(!walletReady())throw new Error('wallet_not_configured');
 const a=account(),now=Math.floor(Date.now()/1000),d=objectData(c,balance);
 const tokenAccess=await accessToken();
 const check=await fetch('https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/'+encodeURIComponent(d.id),{headers:{authorization:'Bearer '+tokenAccess}});
 const payload=check.ok?{loyaltyObjects:[{id:d.id,classId:d.classId}]}:{loyaltyClasses:[classData()],loyaltyObjects:[d]};
 const claims={iss:a.client_email,aud:'google',typ:'savetowallet',iat:now,origins:[new URL(base()).host],payload};
 const token=sign(claims,a.private_key.replace(/\\n/g,'\n'));
 return 'https://pay.google.com/gp/v/save/'+token;
}
async function accessToken(){
 const a=account(),now=Math.floor(Date.now()/1000);
 const assertion=sign({iss:a.client_email,scope:'https://www.googleapis.com/auth/wallet_object.issuer',aud:a.token_uri||'https://oauth2.googleapis.com/token',iat:now,exp:now+3600},a.private_key.replace(/\\n/g,'\n'));
 const r=await fetch(a.token_uri||'https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
 const j=await r.json();if(!r.ok||!j.access_token)throw new Error('wallet_auth_failed');return j.access_token;
}
export async function syncLoyaltyObject(db,customerId){
 if(!walletReady())return false;
 try{
  const {rows}=await db.query('select c.id,c.name,c.member_no,c.qr_token,coalesce(sum(l.amount),0)::bigint balance from customers c left join cashback_ledger l on l.customer_id=c.id where c.id=$1 and c.is_active group by c.id',[customerId]);
  if(!rows[0])return false;
  const c=rows[0],{objectId}=ids(c.id),token=await accessToken();
  const r=await fetch('https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/'+encodeURIComponent(objectId),{method:'PATCH',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({loyaltyPoints:{label:'كاش باك',balance:{string:amount(c.balance)}},notifyPreference:'NOTIFY'})});
  if(!r.ok&&r.status!==404){const e=await r.text();console.error('Google Wallet update failed:',r.status,e.slice(0,400));return false}
  return r.ok;
 }catch(e){console.error('Google Wallet sync failed:',e.message);return false}
}

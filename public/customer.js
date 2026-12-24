const $=id=>document.getElementById(id);
const fmt=p=>(p/100).toLocaleString('en-US',{maximumFractionDigits:2})+' ج.م';
const errors={already_registered:'أُنشئت هذه البطاقة من قبل. استخدم رابط الاستعادة أو راجع الإدارة.',bad_phone:'رقم الموبايل غير صحيح. صححه أو اتركه فارغاً.',bad_recovery:'الرابط غير صالح أو استُخدم من قبل. اطلب رابطاً جديداً من الإدارة.',bad_registration_token:'رابط التسجيل غير صالح. امسح رمز التسجيل لدى الاستقبال.',too_many:'محاولات كثيرة. حاول بعد قليل.',bad_name:'اكتب اسمك (حرفان على الأقل).'};
const token=new URLSearchParams(location.search).get('t');
async function load(){
 const r=await fetch('/api/card');$('join').hidden=$('card').hidden=true;
 if(r.status===401){if(token)$('join').hidden=false;else $('msg').textContent='لا توجد بطاقة على هذا الجهاز. امسح رمز التسجيل لدى الاستقبال.';return}
 if(!r.ok)throw new Error();
 const c=await r.json();$('card').hidden=false;
 const ws=await fetch('/api/wallet/status').then(x=>x.json()).catch(()=>({enabled:false}));$('wallet').hidden=!ws.enabled;$('qr').src=c.qr;$('n').textContent=c.name;$('m').textContent=c.memberNo;$('bal').textContent=fmt(c.balance);
 $('hist').replaceChildren(...(c.history.length?c.history:[null]).map(h=>{const li=document.createElement('li');li.textContent=h?`${h.kind==='earn'?'كاش باك مكتسب':'إلغاء كاش باك'} · ${new Date(h.at).toLocaleDateString('en-GB')} · ${fmt(h.amount)}`:'لا توجد حركات بعد.';return li}))}
const saved=r=>{$('link').value=location.origin+'/recover#'+r;$('save').hidden=false};
$('wallet').onclick=async()=>{const b=$('wallet');b.disabled=true;try{const r=await fetch('/api/wallet/google');const j=await r.json();if(!r.ok)throw new Error(j.error||'wallet_error');location.href=j.url}catch{$('msg').textContent='تعذر تجهيز بطاقة Google Wallet. حاول لاحقاً.'}finally{b.disabled=false}};
$('copy').onclick=()=>navigator.clipboard.writeText($('link').value).then(()=>$('msg').textContent='نُسخ الرابط.');
const down=()=>$('msg').textContent='تعذر الاتصال. أعد المحاولة.';
$('join').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;$('msg').textContent='';
 try{const key=sessionStorage.k||=crypto.randomUUID();
  const r=await fetch('/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token,key,name:$('name').value,phone:$('phone').value})});
  if(!r.ok){$('msg').textContent=errors[(await r.json()).error]??'تعذر إنشاء البطاقة.';return}
  saved((await r.json()).recovery);history.replaceState(null,'','/card');await load()}catch{down()}finally{btn.disabled=false}});
$('recover').addEventListener('submit',async e=>{e.preventDefault();const btn=e.target.querySelector('button');btn.disabled=true;$('msg').textContent='';
 try{const r=await fetch('/api/recover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:location.hash.slice(1)})});
  const j=await r.json();if(!r.ok){$('msg').textContent=errors[j.error]??'تعذرت الاستعادة.';return}
  $('recover').hidden=true;history.replaceState(null,'','/card');saved(j.recovery);await load()}catch{down()}finally{btn.disabled=false}});
if(location.pathname==='/recover'&&location.hash)$('recover').hidden=false;else load().catch(down);

const $=id=>document.getElementById(id);
const fmt=p=>(p/100).toLocaleString('en-US',{maximumFractionDigits:2})+' ج.م';
const errors={bad_phone:'رقم الموبايل غير صحيح.',phone_mismatch:'الرقم لا يطابق المسجل.',no_phone:'هذا العميل لم يضف رقماً، تحقق منه حضورياً ثم فعّل خيار التحقق الحضوري.',bad_login:'اسم المستخدم أو كلمة المرور غير صحيحة.',too_many:'محاولات كثيرة. انتظر 15 دقيقة.',bad_amount:'اكتب المبالغ بالأرقام الإنجليزية.',invalid_amounts:'راجع المبالغ: المدفوع لا يتجاوز الإجمالي بعد الخصم.',forbidden:'هذه العملية غير مسموحة لحسابك.',idempotency_mismatch:'سُجلت هذه العملية ببيانات مختلفة. أبلغ المدير قبل إعادة التسجيل.'};
let customer=null,key=crypto.randomUUID(),busy=false,isAdmin=false,stream=null;
function stop(){stream?.getTracks().forEach(t=>t.stop());stream=null;$('cam').hidden=true}
const say=t=>$('msg').textContent=t;
const show=on=>{$('work').hidden=!on;$('login').hidden=on;if(!on)stop()};
async function api(path,body){
 const r=await fetch(path,body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const j=await r.json();
 if(!r.ok){if(r.status===401&&path!=='/api/login')show(false);throw new Error(errors[j.error]??'تعذر إتمام العملية.')}
 return j}
const on=(id,ev,fn)=>$(id).addEventListener(ev,async e=>{e.preventDefault();say('');try{await fn()}catch(x){say(x instanceof TypeError?'تعذر الاتصال. أعد المحاولة.':x.message)}});
async function start(){const me=await api('/api/me');isAdmin=me.role==='admin';$('adm').hidden=!isAdmin;$('who').textContent='الموظف: '+me.username;$('branch').replaceChildren(...me.branches.map(b=>new Option(b.name,b.id)));show(true)}
function summary(){const n=id=>Math.round((Number($(id).value)||0)*100),g=n('gross'),d=n('discount'),net=g-d,p=$('paid').value?n('paid'):net;
 $('vg').textContent=fmt(g);$('vd').textContent=fmt(d);$('vn').textContent=fmt(net);$('vp').textContent=fmt(p);
 $('ok').disabled=busy||!customer||!(p>0&&p<=net)}
function choose(c){customer=c;$('rec').hidden=!(isAdmin&&c);$('recbox').hidden=true;$('recphone').value='';$('inperson').checked=false;$('recqr').removeAttribute('src');$('chosen').textContent=c?`${c.name} · ${c.member_no} · رصيد الكاش باك ${fmt(c.balance)}`:'';$('results').replaceChildren();summary()}
on('login','submit',async()=>{await api('/api/login',{username:$('u').value,password:$('pw').value});$('pw').value='';await start()});
on('out','click',async()=>{await api('/api/logout',{});location.reload()});
on('find','submit',async()=>{choose(null);const list=await api('/api/customers?q='+encodeURIComponent($('q').value));
 if(!list.length)return say('لا يوجد عميل مطابق.');
 $('results').replaceChildren(...list.map(c=>{const b=document.createElement('button');b.type='button';b.textContent=c.name+' · '+c.member_no;b.onclick=()=>choose(c);return b}))});
$('inv').addEventListener('input',summary);
on('inv','submit',async()=>{if(busy||!customer)return;busy=true;summary();
 try{const r=await api('/api/invoices',{key,customerId:customer.id,branchId:Number($('branch').value),gross:$('gross').value,discount:$('discount').value,paid:$('paid').value});
  say(`تم تسجيل الفاتورة. الكاش باك ${fmt(r.cashback)}، والرصيد ${fmt(r.balance)}.`);
  key=crypto.randomUUID();$('inv').reset();choose(null)}
 finally{busy=false;summary()}});
let wa='';
on('recgo','click',async()=>{$('recbox').hidden=true;const r=await api('/api/recovery',{customerId:customer.id,phone:$('recphone').value,inPerson:$('inperson').checked});
 $('share').hidden=!r.phone;$('recqr').hidden=!r.qr;if(r.qr)$('recqr').src=r.qr;
 wa='https://wa.me/'+r.phone+'?text='+encodeURIComponent('رابط استعادة بطاقة معامل هلا: '+r.link);$('recbox').hidden=false});
on('share','click',async()=>{window.open(wa,'_blank','noopener')});
$('recphone').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('recgo').click()}});
on('scan','click',async()=>{if(stream)return stop();
 const none='تعذر فتح الكاميرا. اسمح بالوصول، أو استخدم البحث أو قارئ الباركود.';
 $('scan').disabled=true;try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}})}catch{return say(none)}finally{$('scan').disabled=false}
 const v=$('cam'),c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});v.srcObject=stream;v.hidden=false;await v.play();
 const tick=()=>{if(!stream)return;if(v.videoWidth){c.width=v.videoWidth;c.height=v.videoHeight;x.drawImage(v,0,0);const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);if(r?.data){stop();$('q').value=r.data;$('find').requestSubmit();return}}requestAnimationFrame(tick)};tick()});
summary();start().catch(()=>show(false));

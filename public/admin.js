const $=id=>document.getElementById(id);
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids.filter(k=>k!=null));return e};
const money=v=>(Number(v)/100).toLocaleString('en-US',{maximumFractionDigits:2})+' ج.م';
const STATUS={paid:'مدفوعة',review:'قيد المراجعة',cancelled:'ملغاة',refunded:'مستردة'};
const errors={bad_input:'راجع البيانات المدخلة.',bad_amount:'اكتب النسبة بالأرقام الإنجليزية.',duplicate:'الاسم مستخدم من قبل.',self_change:'لا يمكنك تعطيل حسابك.',reason_required:'اكتب سبباً من 3 أحرف على الأقل.',not_reversible:'لا يمكن عكس هذه الفاتورة.',inactive_branch:'الفرع غير موجود أو معطل.',forbidden:'غير مسموح.'};
const say=t=>$('msg').textContent=t, show=(...n)=>$('view').replaceChildren(...n.filter(Boolean));
async function api(p,body){const r=await fetch('/api/admin/'+p,body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 if(r.status===401||r.status===403){location='/';}const j=await r.json();if(!r.ok)throw new Error(errors[j.error]??'تعذر إتمام العملية.');return j}
const run=fn=>async e=>{e?.preventDefault();say('');try{await fn()}catch(x){say(x.message)}};
const btn=(t,fn)=>el('button',{type:'button',textContent:t,onclick:run(fn)});
const input=(name,placeholder,type='text',value='')=>{const i=el('input',{name,placeholder,type,value,ariaLabel:placeholder});return type==='date'?el('label',{},placeholder+' ',i):i};
const select=(name,o)=>el('select',{name},...o.map(([v,t])=>new Option(t,v)));
const form=(label,fn,...f)=>{const x=el('form',{className:'filters'},...f,el('button',{textContent:label}));x.onsubmit=run(()=>fn(Object.fromEntries(new FormData(x)),x));return x};
const table=(h,rows)=>rows.length?el('div',{className:'scroll'},el('table',{},el('tr',{},...h.map(t=>el('th',{textContent:t}))),...rows.map(r=>el('tr',{},...r.map(c=>el('td',{},c)))))):el('p',{textContent:'لا توجد بيانات.'});
const cards=l=>el('div',{className:'cards'},...l.map(([t,v])=>el('section',{},t,el('b',{textContent:v}))));
const branchList=async first=>[['',first],...(await api('branches')).map(b=>[b.id,b.name])];
const invTable=rows=>table(['رقم الفاتورة','العميل','رقم العضوية','التاريخ','المدفوع','الفرع','الموظف','الحالة'],rows.map(i=>[btn(i.no,()=>invoice(i.id)),i.customer,i.member_no,i.date,money(i.paid),i.branch,i.staff,STATUS[i.status]]));
async function invoice(id){const i=await api('invoice?id='+id),reason=input('reason','سبب الإلغاء أو الاسترداد');
 const rev=(status,t)=>btn(t,async()=>{if(!confirm(t+'؟ لا يمكن التراجع.'))return;await api('reverse',{id,status,reason:reason.value});await invoice(id)});
 show(el('h1',{textContent:i.no+' · '+STATUS[i.status]}),cards([['العميل',i.customer],['قيمة الفاتورة',money(i.gross)],['الخصم',money(i.discount)],['المدفوع',money(i.paid)],['النسبة',i.rate_bps/100+'%'],['الكاش باك',money(i.cashback)],['الفرع',i.branch],['الموظف',i.staff],['التاريخ',i.date]]),
  i.status==='paid'?el('div',{className:'filters'},reason,rev('cancelled','إلغاء الفاتورة'),rev('refunded','استرداد الفاتورة')):null)}
async function customer(id){const c=await api('customer?id='+id);
 show(el('h1',{textContent:c.name}),cards([['رقم العضوية',c.member_no],['رصيد الكاش باك',money(c.balance)],['عدد الفواتير',c.invoiceCount],['الفرع',c.branch],['تاريخ التسجيل',c.joined],['الحالة',c.is_active?'نشط':'غير نشط']]),
  el('img',{src:c.qr,alt:'QR العضوية'}),el('h2',{textContent:'آخر 50 فاتورة'}),invTable(c.invoices),el('h2',{textContent:'آخر 50 حركة كاش باك'}),
  table(['التاريخ','الحركة','المبلغ'],c.ledger.map(l=>[l.date,l.kind==='earn'?'مكتسب':'عكسية',money(l.amount)])))}
const pager=(d,go)=>el('div',{className:'filters'},d.page>1?btn('السابق',()=>go(d.page-1)):null,el('span',{textContent:`صفحة ${d.page} من ${d.pages} (${d.total})`}),d.page<d.pages?btn('التالي',()=>go(d.page+1)):null);
async function report(home){const out=el('div');
 const load=async f=>{const d=await api('report?'+new URLSearchParams(f));const rows=l=>table(['الاسم','الفواتير','المبالغ المدفوعة','الكاش باك'],l.map(r=>[r.name,r.invoices,money(r.paid),money(r.cashback)]));
  out.replaceChildren(cards([['إجمالي العملاء',d.customers.total],['عملاء جدد',d.customers.fresh],['الفواتير المدفوعة',d.totals.invoices],['المبالغ المدفوعة',money(d.totals.paid)],['الكاش باك المكتسب',money(d.totals.cashback)],['أرصدة الكاش باك',money(d.balance)]]),
   el('h2',{textContent:'أداء الفروع'}),rows(d.branches),el('h2',{textContent:home?'أحدث العمليات':'أداء الموظفين'}),home?invTable(d.recent):rows(d.staff))};
 if(home){show(el('h1',{textContent:'نظرة عامة — آخر 30 يوم'}),out);await load({from:new Date(Date.now()-30*864e5).toISOString().slice(0,10)})}
 else{show(el('h1',{textContent:'التقارير'}),form('عرض',load,input('from','من','date'),input('to','إلى','date'),select('branch',await branchList('كل الفروع'))),out);await load({})}}
function csv(rows){const cell=v=>'"'+String(v).replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
 const lines=[['رقم الفاتورة','العميل','رقم العضوية','التاريخ','المدفوع','الكاش باك','الفرع','الموظف','الحالة'],...rows.map(i=>[i.no,i.customer,i.member_no,i.date,i.paid/100,i.cashback/100,i.branch,i.staff,STATUS[i.status]])];
 el('a',{href:URL.createObjectURL(new Blob(['\ufeff'+lines.map(l=>l.map(cell).join(',')).join('\n')],{type:'text/csv'})),download:'invoices.csv'}).click()}
const views={
 'العملاء':async()=>{const out=el('div');const load=async(f,page)=>{const d=await api('customers?'+new URLSearchParams({...f,page:Number(page)||1}));out.replaceChildren(cards([['إجمالي العملاء',d.stats.total],['النشطون',d.stats.active],['جدد (30 يوم)',d.stats.fresh],['أرصدة الكاش باك',money(d.stats.balances)]]),
   table(['العميل','رقم العضوية','الرصيد','الفواتير','الفرع','تاريخ التسجيل','الحالة'],d.rows.map(c=>[btn(c.name,()=>customer(c.id)),c.member_no,money(c.balance),c.invoices,c.branch,c.joined,c.is_active?'نشط':'غير نشط'])),pager(d,n=>load(f,n)))};
  show(el('h1',{textContent:'إدارة العملاء'}),form('بحث',load,input('q','الاسم أو رقم العضوية'),select('branch',await branchList('كل الفروع')),select('status',[['','كل الحالات'],['1','نشط'],['0','غير نشط']])),out);await load({})},
 'الفواتير':async()=>{const out=el('div');let last={};const load=async(f,page)=>{last=f;const d=await api('invoices?'+new URLSearchParams({...f,page:Number(page)||1}));out.replaceChildren(cards([['إجمالي الفواتير',d.stats.total],['المدفوعة',d.stats.paid],['قيد المراجعة',d.stats.review],['المبالغ المدفوعة',money(d.stats.amount)]]),invTable(d.rows),pager(d,n=>load(f,n)))};
  show(el('h1',{textContent:'إدارة الفواتير'}),form('بحث',load,input('q','عميل أو رقم عضوية'),select('status',[['','كل الحالات'],...Object.entries(STATUS)]),select('branch',await branchList('كل الفروع')),input('from','من','date'),input('to','إلى','date')),btn('تصدير البيانات',async()=>{const d=await api('invoices?'+new URLSearchParams({...last,all:1}));csv(d.rows);if(d.truncated)say('صُدّرت أحدث 10000 فاتورة فقط. ضيّق الفترة.')}),out);await load({})},
 'نسبة الكاش باك':async()=>{const h=await api('rate'),now=h[0].rate_bps/100,preview=el('p'),p=input('percent','النسبة %','text',String(now));
  const calc=()=>preview.textContent='على 1,000 ج.م مدفوعة: '+money(Math.floor(100000*Math.round(Number(p.value)*100)/10000));p.oninput=calc;calc();
  show(el('h1',{textContent:'النسبة الحالية: '+now+'%'}),el('p',{textContent:'التغيير يؤثر على الفواتير الجديدة فقط.'}),form('حفظ',async f=>{await api('rate',f);await views['نسبة الكاش باك']();say('تم الحفظ.')},p,btn('إلغاء',()=>views['نسبة الكاش باك']())),preview,
   table(['النسبة','الموظف','التاريخ'],h.map(r=>[r.rate_bps/100+'%',r.username??'—',r.date])))},
 'الفروع':async()=>{const list=await api('branches'),qr=el('div');const save=async b=>{await api('branches',b);await views['الفروع']()};
  show(el('h1',{textContent:'إدارة الفروع'}),form('إضافة فرع',save,input('name','اسم الفرع')),table(['الفرع','الحالة','',''],list.map(b=>{const n=input('name','اسم الفرع','text',b.name);return[el('span',{},n,btn('حفظ',()=>save({id:b.id,name:n.value,active:b.is_active}))),
   btn(b.is_active?'تعطيل':'تفعيل',()=>save({id:b.id,name:b.name,active:!b.is_active})),b.is_active?'نشط':'معطل',btn('رمز تسجيل جديد',async()=>{if(!confirm('سيتوقف الرمز السابق لهذا الفرع. متابعة؟'))return;const r=await api('branch-link',{id:b.id});qr.replaceChildren(el('p',{textContent:b.name+' — احفظ الرمز الآن: '+r.link}),el('img',{src:r.qr,alt:'رمز التسجيل'}))})]})),qr)},
 'الموظفون':async()=>{const list=await api('staff'),again=()=>views['الموظفون']();
  show(el('h1',{textContent:'الموظفون والصلاحيات'}),form('إنشاء حساب',async f=>{await api('staff',f);await again()},input('username','اسم المستخدم (إنجليزي)'),input('password','كلمة المرور (10+)','password'),select('role',[['cashier','كاشير'],['admin','مدير']]),select('branchId',await branchList('اختر الفرع'))),
   table(['المستخدم','الدور','الفرع','الحالة','','كلمة المرور'],list.map(s=>[s.username,s.role==='admin'?'مدير':'كاشير',s.branch??'—',s.is_active?'نشط':'معطل',btn(s.is_active?'تعطيل':'إعادة تفعيل',async()=>{await api('staff-active',{id:s.id,active:!s.is_active});await again()}),(()=>{const p=input('password','كلمة مرور جديدة','password');return el('span',{},p,btn('تغيير',async()=>{await api('staff-password',{id:s.id,password:p.value});p.value='';say('تم تغيير كلمة المرور.')}))})()])))}};
views['سجل التدقيق']=async()=>{const out=el('div');const load=async p=>{const d=await api('audit?page='+p);out.replaceChildren(table(['الوقت','الموظف','العملية','التفاصيل'],d.rows.map(r=>[new Date(r.happened).toLocaleString('en-GB'),r.username??'العميل',r.action,JSON.stringify(r.details)])),pager(d,load))};show(el('h1',{textContent:'سجل التدقيق'}),out);await load(1)};
const menu={'الرئيسية':()=>report(true),...views,'التقارير':()=>report(false)};
$('nav').append(...Object.entries(menu).map(([t,fn])=>btn(t,fn)));run(menu['الرئيسية'])();

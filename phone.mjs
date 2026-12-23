// يقبل الموبايل المصري (01…) أو رقماً دولياً يبدأ بـ + أو 00، ويعيده أرقاماً فقط
export const phone=s=>{let d=String(s??'').replace(/[٠-٩]/g,c=>c.charCodeAt(0)-1632).replace(/[\s()-]/g,'');
 if(!d)return null;
 if(/^01[0125]\d{8}$/.test(d))d='+2'+d;
 d=d.replace(/^00/,'+');
 if(!/^\+[1-9]\d{7,14}$/.test(d))throw new Error('bad_phone');
 return d.slice(1)};

import {isIP} from 'node:net';
export function limiter(now=Date.now){
 const m=new Map();let next=0;
 const sweep=()=>{const t=now();if(t<next)return;next=t+60000;for(const [k,e] of m)if(e.until<=t)m.delete(k)};
 const live=k=>{const e=m.get(k);return e&&e.until>now()?e:null};
 return{
  hit(k,ms){sweep();let e=live(k);if(!e){m.set(k,e={n:0,until:now()+ms});if(m.size>100000)m.delete(m.keys().next().value)}return ++e.n},
  peek:k=>live(k)?.n??0, undo(k){const e=live(k);if(e&&e.n)e.n--}, clear:k=>m.delete(k), size:()=>m.size}}
// IPv6 يُحسب على مستوى /64
const net=ip=>{if(ip.startsWith('::ffff:'))return ip.slice(7);if(!ip.includes(':'))return ip;
 const [h,t]=ip.split('::'),a=h?h.split(':'):[],b=t?t.split(':'):[];return [...a,...Array(Math.max(0,8-a.length-b.length)).fill('0'),...b].slice(0,4).join(':')};
// لا يُقرأ X-Forwarded-For إلا بعدد الوسطاء الموثوقين، ومن اليمين
export function clientIp(req,hops){
 const chain=String(req.headers['x-forwarded-for']??'').split(',').map(s=>s.trim()).filter(Boolean);
 const picked=hops>0&&chain.length>=hops?chain[chain.length-hops]:'';
 return net(isIP(picked)?picked:String(req.socket.remoteAddress))}

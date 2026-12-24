export const isProd=env=>env.NODE_ENV==='production'||env.RENDER==='true';
// TLS مع التحقق من الشهادة إلزامي في الإنتاج ولأي خادم غير محلي
export function dbConfig(env){
 const url=env.DATABASE_URL,prod=isProd(env);
 if(!url){if(prod)throw new Error('DATABASE_URL required');return null}
 const u=new URL(url),secure=prod||!['localhost','127.0.0.1','[::1]'].includes(u.hostname);
 const unsafe=[...u.searchParams.keys()].filter(k=>/^(ssl|uselibpqcompat|host$)/i.test(k));
 if(prod&&env.NODE_TLS_REJECT_UNAUTHORIZED==='0')throw new Error('insecure TLS: unset NODE_TLS_REJECT_UNAUTHORIZED');
 if(unsafe.length)throw new Error('remove '+unsafe.join()+' from DATABASE_URL; the app configures TLS');
 const ca=env.DATABASE_CA?.replace(/\\n/g,'\n');
 if(ca&&!ca.includes('BEGIN CERTIFICATE'))throw new Error('DATABASE_CA is not a PEM certificate');
 return {connectionString:url,ssl:secure||ca?{rejectUnauthorized:true,...(ca&&{ca})}:undefined}}
export function proxyHops(env){
 const v=env.TRUSTED_PROXY_HOPS;
 if(!v){if(isProd(env))throw new Error('TRUSTED_PROXY_HOPS required in production');return 0}
 if(!/^[0-5]$/.test(v))throw new Error('TRUSTED_PROXY_HOPS must be 0-5');
 // Render: X-Forwarded-For = [ما أرسله العميل], العميل, حافة Cloudflare, وسيط Render
 if(env.RENDER==='true'&&v!=='3')throw new Error('on Render TRUSTED_PROXY_HOPS must be 3 (see README)');
 return Number(v)}

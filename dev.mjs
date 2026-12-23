// تجربة محلية فقط: قاعدة مؤقتة مشتركة بين الخدمتين
import {app,openDb} from './server.mjs'; import {customerApp,sha} from './customer.mjs';
if(process.env.DATABASE_URL||process.env.NODE_ENV==='production'||!process.env.DEV_PASSWORD)throw new Error('dev only: set DEV_PASSWORD');
const db=await openDb();await db.query('insert into registration_tokens(token_hash,branch_id) values($1,1)',[sha('dev-join')]);
app(db).listen(3000);customerApp(db).listen(3001);
console.log('staff: http://localhost:3000\njoin:  http://localhost:3001/join?t=dev-join');

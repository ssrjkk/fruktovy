import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createYooKassaTest } from './yookassa.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const list = html.split('const PRODUCTS = [')[1]?.split('\n      ];')[0] ?? '';
const catalogue = new Map([...list.matchAll(/\{ id: '([a-z]+)', name: '([^']+)'[^\n]*?unit: '([^']+)', weightKg: [\d.]+, price: (\d+),/g)]
  .map(([, id, name, unit, price]) => [id, { id, name, unit, price: Number(price) * 100 }]));
if (catalogue.size !== 25) throw new Error('The preview requires all 25 storefront products.');
const deliveryFee = 25000, freeFrom = 250000;
const promos = new Map([['РЫНОК10', x => Math.round(x / 1000) * 100], ['ПРИВЕТ', x => Math.min(20000, x)]]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const secure = { 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };

export function quote(body) {
  if (!body || typeof body !== 'object' || Object.keys(body).some(k => !['items','delivery','promo'].includes(k))) throw new Error('Некорректная заявка.');
  const { items, delivery, promo = '' } = body;
  if (!items || Array.isArray(items) || typeof items !== 'object' ||
      !['pickup','courier'].includes(delivery) || typeof promo !== 'string' || !['', ...promos.keys()].includes(promo)) {
    throw new Error('Проверьте товары, способ получения и промокод.');
  }
  const pairs = Object.entries(items).sort(([a],[b])=>a.localeCompare(b));
  if (!pairs.length || pairs.length > catalogue.size) throw new Error('Добавьте товары в корзину.');
  const lines = pairs.map(([id, qty])=>{
    const product = catalogue.get(id);
    if (!product || !Number.isSafeInteger(qty) || qty < 1 || qty > 30) throw new Error('Проверьте количество товара.');
    return { ...product, qty, total: product.price * qty };
  });
  const subtotal = lines.reduce((total,line)=>total + line.total,0);
  const discount = promos.has(promo) ? promos.get(promo)(subtotal) : 0;
  const fee = delivery === 'courier' && subtotal - discount < freeFrom ? deliveryFee : 0;
  return { lines, delivery, promo, subtotal, discount, fee, total: subtotal - discount + fee, currency:'RUB' };
}

export function createPreview(dbFile = ':memory:', provider = null) {
 const db = new DatabaseSync(dbFile);
 db.exec("CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, fingerprint TEXT NOT NULL, quote TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('awaiting_demo','demo_paid','demo_cancelled')))");
 db.exec("CREATE TABLE IF NOT EXISTS provider_payments (order_id TEXT PRIMARY KEY, first_attempt_ms INTEGER, payment_id TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'yoo_test_ready', confirmation_url TEXT)");
 const lookupPayment=(id)=>db.prepare('SELECT * FROM provider_payments WHERE order_id = ?').get(id);
 const lockStart=db.prepare('UPDATE provider_payments SET first_attempt_ms = COALESCE(first_attempt_ms, ?) WHERE order_id = ?');
 const savePayment=db.prepare("UPDATE provider_payments SET payment_id = ?, status = ?, confirmation_url = CASE WHEN ? = 'yoo_test_pending' THEN COALESCE(?, confirmation_url) ELSE NULL END WHERE order_id = ? AND (payment_id IS NULL OR payment_id = ?) AND status NOT IN ('yoo_test_paid','yoo_test_cancelled')");
 const lookup=(id)=>db.prepare('SELECT id,quote,status FROM orders WHERE id = ?').get(id);
 const order=(row)=>{
  const payment=lookupPayment(row.id);
  return {id:row.id,status:payment?.status??row.status,quote:JSON.parse(row.quote),sandbox:true,
    mode:payment?'yookassa-test':'simulation',paymentLink:payment?.confirmation_url??null};
 };
 const pending=new Map();
 async function checkPayment(row, start) {
  const id=row.id, current=pending.get(id);
  if(current) return current;
  const op=(async()=>{
   const payment=lookupPayment(id);
   if(!provider || !payment || ['yoo_test_paid','yoo_test_cancelled'].includes(payment.status)) return order(row);
   if(!payment.payment_id && !start)return order(row);
   if(!payment.payment_id && payment.first_attempt_ms && Date.now()-payment.first_attempt_ms>=23*3600000) {
    throw new Error('Истекло время безопасного повтора. Проверьте этот заказ в тестовом кабинете ЮKassa.');
   }
   if(!payment.payment_id)lockStart.run(Date.now(),id);
   const verified=payment.payment_id
    ?await provider.status(order(row),payment.payment_id)
    :await provider.start(order(row));
   savePayment.run(verified.id,verified.status,verified.status,verified.url,id,verified.id);
   return order(row);
  })();
  pending.set(id,op);
  try{return await op;}finally{pending.delete(id);}
 }

 const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...secure});res.end(JSON.stringify(data));};
 const text=(res,status,content,type='text/html; charset=utf-8',headers=secure)=>{res.writeHead(status,{'Content-Type':type,...headers});res.end(content);};
 async function body(req) {
   if (req.headers['content-type'] !== 'application/json') throw new Error('Ожидается JSON.');
   const chunks=[]; let size=0;
   for await (const c of req) {size+=c.length;if(size>4096) throw new Error('Слишком много данных.');chunks.push(c)}
   return JSON.parse(Buffer.concat(chunks).toString());
 }
 const server=createServer(async(req,res)=>{
  const host=req.headers.host;
  if(!/^127\.0\.0\.1:\d+$/.test(host??'')) return json(res,403,{error:'Local preview only.'});
  let path;
  try {path=new URL(req.url,'http://127.0.0.1').pathname;}
  catch {return json(res,400,{error:'Некорректный путь.'});}
  const method=req.method;
  if(method==='POST' && req.headers.origin!=='http://'+host) return json(res,403,{error:'Разрешён только локальный предпросмотр.'});
  try{
   if(path==='/api/quote' && method==='POST') return json(res,200,quote(await body(req)));
   if(path==='/api/orders' && method==='POST'){
    const requestId=req.headers['idempotency-key'];
    if(!uuid.test(requestId??'')) return json(res,400,{error:'Нет ключа повторного запроса.'});
    const value=quote(await body(req));
    const serialized=JSON.stringify(value);
    const fingerprint=createHash('sha256').update(serialized).digest('hex');
    db.prepare("INSERT INTO orders VALUES (?, ?, ?, ?, 'awaiting_demo') ON CONFLICT(request_id) DO NOTHING").run(randomUUID(),requestId,fingerprint,serialized);
    const row=db.prepare('SELECT id, quote, status, fingerprint FROM orders WHERE request_id = ?').get(requestId);
    if (row.fingerprint!==fingerprint) return json(res,409,{error:'Корзина изменилась. Обновите расчёт перед повтором.'});
    if(provider && !lookupPayment(row.id) && row.status==='awaiting_demo')
      db.prepare('INSERT INTO provider_payments(order_id) VALUES (?) ON CONFLICT(order_id) DO NOTHING').run(row.id);
    return json(res,200,order(row));
   }
   const match=path.match(/^\/api\/orders\/([^/]+)(\/(?:simulate|payment))?$/);
   if(match && uuid.test(match[1])){
    const [ ,id, action ]=match;
    const existing=lookup(id);
    if(!existing)return json(res,404,{error:'Заказ не найден.'});
    if(action==='/payment' && method==='POST'){
     if(!provider || !lookupPayment(id))return json(res,409,{error:'Тестовая ЮKassa не подключена для этого заказа.'});
     try{return json(res,200,await checkPayment(existing,true));}
     catch(err){return json(res,502,{error:err.message});}
    }
    if(action==='/simulate' && method==='POST'){
     if(lookupPayment(id))return json(res,409,{error:'Статус этого заказа подтверждает только тестовая ЮKassa.'});
     const payload=await body(req);
     if (!['demo_paid','demo_cancelled'].includes(payload?.status)) return json(res,400,{error:'Недопустимый тестовый результат.'});
     db.prepare("UPDATE orders SET status = ? WHERE id = ? AND status = 'awaiting_demo'").run(payload.status,id);
    } else if(action || method!=='GET') return json(res,405,{error:'Метод не поддерживается.'});
    const row=lookup(id);
    try{return json(res,200,await checkPayment(row,false));}
    catch(err){return json(res,502,{error:err.message,order:order(row)});}
   }
   if(method!=='GET') return json(res,405,{error:'Метод не поддерживается.'});
   if(path==='/') {
    const preview=html.replace('<h3 id="cartOrderReviewTitle" class="cart-order-title">Проверьте заявку</h3>',
     '<h3 id="cartOrderReviewTitle" class="cart-order-title">Проверьте заявку</h3><a class="btn btn-brand" href="/checkout">Оформить тестовый интернет-заказ</a>');
    return text(res,200,preview,undefined,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   }
   const previewFiles=new Map([['/checkout','checkout.html'],['/checkout.js','checkout.js'],['/checkout.css','checkout.css']]);
   if(previewFiles.has(path)){
    const filename=previewFiles.get(path);
    const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
    return text(res,200,await readFile(new URL(filename,import.meta.url)),types[extname(filename)]);
   }
   if(/^\/assets\/[a-z0-9/_\-.]+$/i.test(path)){
    const file=resolve(project,'.'+path);
    if(file.startsWith(resolve(project,'assets')+sep)){
     const types={'.css':'text/css; charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
     if(types[extname(file)]) try{return text(res,200,await readFile(file),types[extname(file)]);}catch(e){if(e.code!=='ENOENT')throw e;}
    }
   }
   return json(res,404,{error:'Страница не найдена.'});
  } catch(err){
   if (err instanceof SyntaxError || [ '/api/quote','/api/orders' ].includes(path) && !(err.code?.startsWith('ERR_SQLITE'))) {
    return json(res,400,{error:err instanceof SyntaxError?'Некорректный JSON.':err.message});
   }
   return json(res,500,{error:'Внутренняя ошибка предпросмотра.'});
  }
 });
 server.on('close',()=>db.close());
 return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const port = Number(process.env.PORT || 8789);
 const shopId=process.env.YOOKASSA_TEST_SHOP_ID;
 const secret=process.env.YOOKASSA_TEST_SECRET;
 const proofPaymentId=process.env.YOOKASSA_TEST_PROOF_ID;
 const provider=shopId||secret||proofPaymentId?createYooKassaTest({shopId,secret,proofPaymentId,port}):null;
 const defaultDb=provider?'/tmp/fruktovy-yookassa-test.sqlite':'/tmp/fruktovy-preview.sqlite';
 createPreview(process.env.PREVIEW_DB || defaultDb,provider).listen(port,'127.0.0.1',()=>{
  console.log('Локальный предпросмотр оплаты без списаний: http://127.0.0.1:'+port);
 });
}

'use strict';
const get=id=>document.getElementById(id);
const feedback=get('feedback'), review=get('review'), result=get('result'), confirm=get('confirm');
const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const fmt=n=>money.format(n/100);
const flow={ key:null, keyPayload:null, draft:null, busy:false, revision:0 };
let items;
try { items=JSON.parse(localStorage.getItem('fd.cart.v12') || '{}'); } catch { items={}; }
async function request(route,{verb='GET',value,key}={}){
 const options={method:verb};
 if(verb==='POST'){
  options.headers={'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})};
  options.body=JSON.stringify(value);
 }
 const res=await fetch(route,options);
 const data=await res.json();
 if(!res.ok) throw new Error(data.error || 'Не удалось выполнить запрос.');
 return data;
}
function showRows(q){
 const li=q.lines.map(line=>{
  const el=document.createElement('li');
  el.textContent=line.name+' · '+(line.unit==='100 г'?line.qty*100+' г':line.qty+' '+line.unit)+' · '+fmt(line.total);
  return el;
 });
 get('lines').replaceChildren(...li);
 const parts=[['Товары',q.subtotal],['Скидка',-q.discount],['Получение',q.fee],['Предварительный итог',q.total]];
 get('cost').replaceChildren(...parts.flatMap(([name,amount])=>{
  const title=document.createElement('dt'), value=document.createElement('dd');
  title.textContent=name;value.textContent=fmt(amount);return [title,value];
 }));
}
function renderOrder(order){
 review.hidden=true;result.hidden=false;
 get('number').textContent='Тестовый заказ № '+order.id;
 get('status').textContent={'awaiting_demo':'Ожидает тестового результата.',demo_paid:'Тестовая оплата подтверждена. Денег не списывали.',demo_cancelled:'Тестовая оплата отменена.'}[order.status];
 get('simulate').hidden=order.status!=='awaiting_demo';
}
function onFail(err){feedback.textContent=err.message || 'Не удалось продолжить.';}
async function recalc(){
 const call=++flow.revision;
 const payload={items,delivery:get('delivery').value,promo:get('promo').value.trim().toUpperCase()};
 confirm.disabled=true;flow.draft=null;
 get('lines').replaceChildren();get('cost').replaceChildren();
 feedback.textContent='';
 try{
  const q=await request('/api/quote',{verb:'POST',value:payload});
  if(call!==flow.revision)return;
  showRows(q);flow.draft=payload;
  const normalized=JSON.stringify(payload);
  if(normalized!==flow.keyPayload){flow.keyPayload=normalized;flow.key=crypto.randomUUID();}
  confirm.disabled=false;
 }catch(err){if(call===flow.revision)onFail(err);}
}
for(const id of ['delivery','promo']) get(id).addEventListener('input',()=>{
 ++flow.revision;flow.draft=null;confirm.disabled=true;
 feedback.textContent='Параметры изменились. Пересчитайте сумму.';
});
get('refresh').addEventListener('click',recalc);
confirm.addEventListener('click',async()=>{
 if(!flow.draft || flow.busy) return;
 flow.busy=true;confirm.disabled=true;
 ['refresh','delivery','promo'].forEach(id=>{get(id).disabled=true;});
 try{
  const order=await request('/api/orders',{verb:'POST',value:flow.draft,key:flow.key});
  history.replaceState(null,'','/checkout?order='+encodeURIComponent(order.id));
  renderOrder(order);feedback.textContent='';
 }catch(err){onFail(err);}
 finally{flow.busy=false;confirm.disabled=!flow.draft;['refresh','delivery','promo'].forEach(id=>{get(id).disabled=false;});}
});
for(const [id,outcome] of [['paid','demo_paid'],['cancel','demo_cancelled']]){
 get(id).addEventListener('click',async()=>{
  if(flow.busy)return;
  flow.busy=true;
  const orderId=new URLSearchParams(location.search).get('order');
  try {renderOrder(await request('/api/orders/'+encodeURIComponent(orderId)+'/simulate',{verb:'POST',value:{status:outcome}}));feedback.textContent='';}
  catch(err){onFail(err);}
  finally{flow.busy=false;}
 });
}
const orderId=new URLSearchParams(location.search).get('order');
if(orderId)request('/api/orders/'+encodeURIComponent(orderId)).then(renderOrder).catch(onFail);
else recalc();

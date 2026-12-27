export const ORDER_TRANSITIONS={
 'Adresse à confirmer':['Nouvelle','Validée','Rejetée','Annulée'],
 'Nouvelle':['Validée','Rejetée','Annulée'],
 'Validée':['Préparation','Rejetée','Annulée'],
 'Préparation':['En acheminement','Expédiée','Rejetée','Annulée'],
 'Expédiée':['En acheminement','En livraison','Livrée'],
 'En acheminement':['En livraison','Livrée'],
 'En livraison':['Livrée'],
 'Livrée':[], 'Rejetée':[], 'Annulée':[]
};
export const cancelledOrder=o=>['Annulée','Rejetée'].includes(o.status);
export function refundedOrder(o){
 const details=parseCosts(o?.details),request=details.returnRequest||o?.returnPolicy?.request;
 return o?.returnStatus==='Remboursé'||request?.status==='Remboursé';
}
export function testOrder(o){return !!o?.demo||String(o?.customer||'').trim().toLocaleLowerCase('fr')==='test'||o?.details?.paymentTest===true}
export function cancellationWindow(o,now=Date.now()){
 const deadline=Date.parse(o.created)+86400000;
 const eligible=Number.isFinite(deadline)&&now<deadline&&paymentSummary(o).received===0&&['Nouvelle','Adresse à confirmer','Validée','Préparation'].includes(o.status);
 const reason=cancelledOrder(o)?'Cette commande est déjà clôturée.':paymentSummary(o).received>0?'Commande payée : contactez le gérant pour une demande d’annulation.':!['Nouvelle','Adresse à confirmer','Validée','Préparation'].includes(o.status)?'L’expédition a commencé : contactez le gérant.':now>=deadline?'Le délai d’annulation de 24 heures est écoulé.':'';
 return {eligible,deadline:Number.isFinite(deadline)?new Date(deadline).toISOString():null,reason};
}
function addWorkingDays(date,count){
 const value=new Date(date);let added=0;
 while(added<count){value.setUTCDate(value.getUTCDate()+1);const day=value.getUTCDay();if(day!==0&&day!==6)added++}
 return value;
}
export function returnWindow(o,now=Date.now()){
 const request=o.details?.returnRequest||null,deliveredEvent=[...(o.events||[])].reverse().find(e=>e.status==='Livrée');
 const deliveredAt=o.details?.deliveredAt||deliveredEvent?.created||null;
 const base=deliveredAt&&new Date(deliveredAt),deadline=base&&!Number.isNaN(base.valueOf())?(o.country==='CI'?addWorkingDays(base,10):new Date(base.valueOf()+14*86400000)):null;
 const supported=['FR','CI'].includes(o.country),eligible=o.status==='Livrée'&&supported&&!request&&deadline&&now<=deadline.valueOf();
 const reason=request?'Une demande de retour est déjà enregistrée.':o.status!=='Livrée'?'Le retour devient disponible après confirmation de la livraison.':!supported?'Contactez MacouraShop pour connaître les conditions applicables à votre destination.':!deadline?'La date de livraison doit être confirmée.':now>deadline.valueOf()?'Le délai de retour est écoulé.':'';
 return {eligible,deadline:deadline?.toISOString()||null,days:o.country==='CI'?'10 jours ouvrables':'14 jours calendaires',request,reason};
}
export function managementRisks(orders,products=[],now=Date.now()){
 const real=orders.filter(o=>!testOrder(o)),active=o=>!['Livrée','Annulée','Rejetée'].includes(o.status);
 const days=o=>Math.max(0,Math.floor((now-Date.parse(o.statusChangedAt||o.details?.statusChangedAt||o.created))/86400000));
 const stalled=real.filter(o=>active(o)&&days(o)>=3).map(o=>({...o,stalledDays:days(o)}));
 const awaiting=real.filter(o=>['Nouvelle','Adresse à confirmer'].includes(o.status));
 const payment=real.filter(o=>o.status==='Livrée'&&!o.paid&&!refundedOrder(o)),deliveryCost=real.filter(o=>o.status==='Livrée'&&o.delivery_cost==null&&!refundedOrder(o));
 const published=products.filter(p=>p.active&&!p.demo),stock=p=>p.variants.reduce((n,v)=>n+v.stock,0);
 const outOfStock=published.filter(p=>stock(p)===0),lowStock=published.filter(p=>stock(p)>0&&stock(p)<=3);
 return {awaiting,stalled,payment,deliveryCost,outOfStock,lowStock,total:awaiting.length+stalled.filter(o=>!awaiting.some(a=>a.id===o.id)).length+payment.length};
}
export function normalizePhone(value){return String(value||'').replace(/\D/g,'').replace(/^00/,'')}
export function parseCosts(value){if(typeof value==='string'){try{return JSON.parse(value)}catch{return {}}}return value||{}}
// Monetary history is append-only; legacy settled orders remain readable without inventing a date.
export function paymentEntries(o){
 const d=parseCosts(o?.details);
 if(Array.isArray(d.paymentLedger))return d.paymentLedger;
 if(!o?.paid)return [];
 const entries=[{id:'legacy',type:'receipt',amount:o.total,date:d.paidOn||null,method:o.payment||'manual',legacy:true}];
 if(refundedOrder(o))entries.push({id:'legacy-refund',type:'refund',amount:o.total,date:null,method:'manual',legacy:true});
 return entries;
}
export function paymentSummary(o){
 if(o?.paymentSummary)return o.paymentSummary;
 const entries=paymentEntries(o),gross=entries.filter(e=>e.type==='receipt').reduce((n,e)=>n+e.amount,0),refunded=entries.filter(e=>e.type==='refund').reduce((n,e)=>n+e.amount,0),received=gross-refunded;
 const details=parseCosts(o?.details),provisional=!!(o?.shippingPending||details.shippingPending||details.commercialAgreementRequired&&!details.commercialAgreement);
 const outstanding=cancelledOrder(o)||refundedOrder(o)||provisional?0:Math.max(0,o.total-gross);
 return {gross,refunded,received,outstanding,provisional};
}
export const finalCommercialOrder=o=>!paymentSummary(o).provisional;
export function salesEvolution(orders,lines,from,to,weekly=false){
 const day=86400000,start=Date.parse(from),end=Date.parse(to),span=(end-start)/day+1;
 const iso=n=>new Date(n).toISOString().slice(0,10);
 const key=n=>weekly?iso(start+Math.floor((n-start)/(7*day))*7*day):iso(n).slice(0,7);
 const result={from,to,previousFrom:iso(start-span*day),previousTo:iso(start-day),weekly,currencies:{}};
 for(const currency of ['EUR','XOF']){
  const empty=()=>({delivered:0,received:0,count:0,margin:0,incomplete:0});
  const current=empty(),previous=empty(),buckets=new Map(),missing={delivery:0,payment:0};
  for(let n=start;n<=end;n+=day)if(!buckets.has(key(n)))buckets.set(key(n),empty());
  const add=(date,fn)=>{const n=Date.parse(date);if(n>=start&&n<=end){fn(current);fn(buckets.get(key(n)))}else if(n>=start-span*day&&n<start)fn(previous)};
  for(const o of orders){
   const details=parseCosts(o.details);
   if(o.currency!==currency||testOrder({...o,details}))continue;
   for(const entry of paymentEntries({...o,details})){if(!entry.date){missing.payment++;continue}add(entry.date,b=>b.received+=entry.type==='refund'?-entry.amount:entry.amount);}
   if(cancelledOrder(o)||refundedOrder({...o,details})||!finalCommercialOrder(o))continue;
   if(o.status==='Livrée'){
    if(!o.delivered_on){missing.delivery++;continue}
    const margin=orderFigures(o,lines.filter(l=>l.order_id===o.id)).margin;
    add(o.delivered_on,b=>{b.delivered+=o.total-paymentSummary(o).refunded;b.count++;if(margin==null)b.incomplete++;else b.margin+=margin});
   }
  }
  const finalize=b=>({...b,margin:b.incomplete?null:b.margin});
  result.currencies[currency]={current:finalize(current),previous:finalize(previous),missing,series:[...buckets].map(([period,b])=>({period,...finalize(b)}))};
 }
 return result;
}
export function orderFigures(order,lines){
 const total=key=>lines.length&&lines.every(l=>parseCosts(l.costs)[key]!=null)?lines.reduce((sum,l)=>sum+parseCosts(l.costs)[key]*l.quantity,0):null;
 const purchase=total('purchase'),transport=total('transport'),delivery=order.delivery_cost??null;
 const merchandiseMargin=purchase==null||transport==null?null:order.subtotal-purchase-transport;
 return {purchase,transport,delivery,merchandiseMargin,margin:cancelledOrder(order)||refundedOrder(order)||!finalCommercialOrder(order)||merchandiseMargin==null||delivery==null?null:merchandiseMargin+order.shipping-delivery-paymentSummary(order).refunded};
}
export function activityReport(orders,filters={},generatedAt=new Date().toISOString()){
 const rows=orders.filter(o=>!testOrder(o)),currencies=filters.currency?[filters.currency]:['EUR','XOF'];
 const summaries=Object.fromEntries(currencies.map(currency=>{
  const selected=rows.filter(o=>o.currency===currency),active=selected.filter(o=>!cancelledOrder(o)&&!refundedOrder(o)&&finalCommercialOrder(o));
  const sum=list=>list.reduce((s,o)=>s+o.total,0);
  return [currency,{count:selected.length,total:sum(selected),activeCount:active.length,activeTotal:active.reduce((n,o)=>n+o.total-paymentSummary(o).refunded,0),received:active.reduce((n,o)=>n+paymentSummary(o).received,0),outstanding:active.reduce((n,o)=>n+paymentSummary(o).outstanding,0),statuses:Object.keys(ORDER_TRANSITIONS).map(status=>{const list=selected.filter(o=>o.status===status);return {status,count:list.length,total:sum(list)}})}];
 }));
 const breakdowns=Object.fromEntries(currencies.map(currency=>{
  const active=rows.filter(o=>o.currency===currency&&!cancelledOrder(o)&&!refundedOrder(o)&&finalCommercialOrder(o));
  const group=key=>{const m=new Map();for(const o of active){const name=key(o),v=m.get(name)||{name,orders:0,total:0,received:0,outstanding:0};v.orders++;v.total+=o.total-paymentSummary(o).refunded;v.received+=paymentSummary(o).received;v.outstanding+=paymentSummary(o).outstanding;m.set(name,v)}return [...m.values()].sort((a,b)=>b.total-a.total)};
  const products=new Map();for(const o of active)for(const l of o.lines||[]){const name=l.name||'Article sans nom',v=products.get(name)||{name,quantity:0,gross:0};v.quantity+=l.quantity;v.gross+=l.price*l.quantity;products.set(name,v)}
  return [currency,{countries:group(o=>o.country||'Non renseigné'),channels:group(o=>o.source||'site'),products:[...products.values()].sort((a,b)=>b.gross-a.gross)}];
 }));
 return {generatedAt,filters,orders:rows,summaries,breakdowns};
}
export function financeSummary(orders,lines,expenses,currency,{testOnly=false}={}){
 const relevant=orders.filter(o=>o.currency===currency&&(testOnly?testOrder(o):!testOrder(o))),active=relevant.filter(o=>!cancelledOrder(o)&&!refundedOrder(o)&&finalCommercialOrder(o)),delivered=active.filter(o=>o.status==='Livrée');
 let knownMargin=0,incomplete=0;
 for(const o of delivered){const items=lines.filter(l=>l.order_id===o.id);let costs=0,missing=o.delivery_cost===null||o.delivery_cost===undefined||!items.length;
 for(const l of items){const c=parseCosts(l.costs);if(c.purchase==null||c.transport==null)missing=true;else costs+=(c.purchase+c.transport)*l.quantity}
 if(missing)incomplete++;else knownMargin+=o.total-paymentSummary(o).refunded-costs-o.delivery_cost;
 }
 const overhead=testOnly?0:expenses.filter(e=>e.currency===currency&&!e.voided).reduce((s,e)=>s+e.amount,0);
 const figures=delivered.map(o=>orderFigures(o,lines.filter(l=>l.order_id===o.id)));
 const purchase=figures.some(f=>f.purchase==null)?null:figures.reduce((n,f)=>n+f.purchase,0);
 const transport=figures.some(f=>f.transport==null||f.delivery==null)?null:figures.reduce((n,f)=>n+f.transport+f.delivery,0);
 return {purchase,transport,orders:active.length,provisional:relevant.filter(o=>!cancelledOrder(o)&&!finalCommercialOrder(o)).length,ordered:active.reduce((s,o)=>s+o.total-paymentSummary(o).refunded,0),received:active.reduce((s,o)=>s+paymentSummary(o).received,0),outstanding:active.reduce((s,o)=>s+paymentSummary(o).outstanding,0),refunded:relevant.reduce((s,o)=>s+paymentSummary(o).refunded,0),deliveredSales:delivered.reduce((s,o)=>s+o.total-paymentSummary(o).refunded,0),knownMargin,incomplete,overhead,estimatedResult:incomplete?null:knownMargin-overhead};
}

// Isolated integration test; no external service, credentials or production mutations.
// Install optional packages in a temporary directory, then set RECETTE_DEPS.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {strict as assert} from 'node:assert';
import {pathToFileURL} from 'node:url';
import {handleApi} from '../worker.mjs';
import {databaseFromClient} from '../vercel/supabase-postgres.mjs';
const require=createRequire(import.meta.url),deps=process.env.RECETTE_DEPS||'/tmp/mac-recette-deps';
const {PGlite}=await import(pathToFileURL(require.resolve('@electric-sql/pglite',{paths:[deps]})).href);
const chromiumModule=await import(pathToFileURL(require.resolve('@sparticuz/chromium',{paths:[deps]})).href);
const chromiumBinary=chromiumModule.default;
const {chromium}=require(require.resolve('playwright',{paths:[deps,process.cwd()]}));
const ORIGIN='https://macourashop.faroucks.chatgpt.site';
const pg=new PGlite();
const wrap=engine=>({unsafe:async(sql,params)=>{const result=await engine.query(sql,params);return Object.assign(result.rows,{count:result.affectedRows??result.rows.length})},begin:fn=>engine.transaction(tx=>fn(wrap(tx)))});
let browser;
try {
 await pg.exec(`create role anon;create role authenticated;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])`);
 // Exercise the incremental migration against an old schema, not only a fresh installation.
 const schema=await readFile('supabase/schema.sql','utf8'),migration=await readFile('supabase/stock-multipays.sql','utf8');
 const oldSchema=schema.replace(/-- Stock allocation:[\s\S]*?(?=revoke all on all tables)/,'');
 await pg.exec(oldSchema);
 await pg.exec(`insert into products(id,name,category,description,eur,xof,image,created) values('history-product','Ancien produit','Robes','',1000,5000,'','2026-01-01');insert into variants(id,product_id,size,color,stock) values('history-variant','history-product','M','Noir',4)`);
 await pg.exec(migration);await pg.exec(migration);
 assert.equal((await pg.query("select stock from variants where id='history-variant'")).rows[0].stock,4);
 assert.equal((await pg.query('select count(*)::integer as n from stock_locations')).rows[0].n,0);
 assert.equal((await pg.query("select relrowsecurity from pg_class where relname='stock_locations'")).rows[0].relrowsecurity,true);
 console.log('PASS PostgreSQL migration idempotente, stock historique conservé, RLS');
 const DB=databaseFromClient(wrap(pg)),env={DB,ADMIN_EMAIL:'owner@example.test'};
 const identity=async req=>{const who=req.headers.get('x-test-user');return who?{id:'customer:'+who,email:who==='owner'?'owner@example.test':'client@example.test'}:null};
 async function call(path,method='GET',body,who='owner'){
  const req=new Request(ORIGIN+path,{method,headers:{origin:ORIGIN,'content-type':'application/json','x-test-user':who,'x-vercel-forwarded-for':'203.0.113.10'},body:body===undefined?undefined:JSON.stringify(body)});
  try{const r=await handleApi(req,env,identity);return {status:r.status,data:await r.json()}}catch(e){return {status:e.status||500,data:{error:e.message}}}
 }
 const ok=async(...args)=>{const r=await call(...args);assert.ok(r.status<300,JSON.stringify({path:args[0],status:r.status,data:r.data}));return r.data};
 let cfg=(await ok('/api/bootstrap')).settings;
 await ok('/api/admin/settings','PUT',{...cfg,zones:[{id:'ci',name:'Abidjan',city:'Abidjan',country:'CI',fee:2500,delay:'2 jours',enabled:true,confirmed:true},{id:'fr',name:'Paris',city:'Paris',country:'FR',fee:500,delay:'2 jours',enabled:true,confirmed:true}],stockByCountry:true,stockRoutes:{BF:'CI',SN:'FR'},payments:{agreement:true,cod:false}});
 await ok('/api/admin/product','POST',{name:'Robe recette',category:'Robes',description:'Recette fictive',eur:6500,xof:42500,image:'',active:true,variants:[{size:'M',color:'Prune',stock:8}]});
 const product=(await ok('/api/bootstrap')).products.find(p=>p.name==='Robe recette'),id=product.variants[0].id;
 const transfer=async(from,to,quantity)=>ok('/api/admin/stock/transfer','POST',{key:crypto.randomUUID(),variantId:id,from,to,quantity,note:'Affectation fictive'});
 await transfer('UNASSIGNED','FR',3);await transfer('UNASSIGNED','CI',3);
 assert.equal((await ok('/api/admin/stock')).rows.find(v=>v.variant_id===id).available,8);
 console.log('PASS Adaptateur PostgreSQL : transfert, stock par pays, configuration');
 const launch=()=>chromiumBinary.executablePath().then(executablePath=>chromium.launch({executablePath,headless:true,args:[...chromiumBinary.args,'--no-sandbox']}));
 const MIME={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',png:'image/png',webp:'image/webp',ttf:'font/ttf',webmanifest:'application/manifest+json'};
 const errors=[];
 async function pageFor(who,width,height,cart=false){
  if(browser)await browser.close();browser=await launch();
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('http://localhost:8080/**',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(p.startsWith('/api/')){
    const r=await call(p+u.search,route.request().method(),route.request().postDataJSON()??undefined,who);
    return route.fulfill({status:r.status,json:r.data});
   }
   const file=p==='/'||p==='/admin'?'index.html':p.slice(1);
   try{await route.fulfill({status:200,body:await readFile('dist/'+file),contentType:MIME[file.split('.').pop()]||'application/octet-stream'})}catch{await route.fulfill({status:404,body:''})}
  });
  if(cart)await context.addInitScript(({id})=>{if(!localStorage.getItem('recette-seeded')){localStorage.setItem('macoura-cart-v2',JSON.stringify([{id,qty:1}]));localStorage.setItem('recette-seeded','1')}},{id});
  return {context,page};
 }
 const orderIds=[];
 for(const [width,height,country,city,mode] of [[390,844,'BF','Ville fictive','address'],[1280,900,'SN','Thiès','whatsapp'],[768,1024,'FR','Lyon','address']]){
  const {context,page}=await pageFor('client',width,height,true);
  await page.goto('http://localhost:8080/#sac');await page.locator('#startCheckout').click({timeout:10000});
  await page.locator('#deliveryCountry').selectOption(country);await page.locator('#deliveryCity').fill(city);await page.locator('#neighborhood').fill('Quartier fictif');
  await page.locator('[name=deliveryMode][value='+mode+']').check();
  await page.locator('[name=customer]').fill('Cliente fictive');await page.locator('[name=phone]').fill('+221000000000');
  if(mode==='address'){await page.locator('[name=address]').fill('Adresse fictive de recette');if(country==='FR')await page.locator('#postalCode').fill('69001');}
  else await page.locator('[name=whatsappContact]').fill('+221000000000');
  assert.match(await page.locator('#checkoutTotals').innerText(),/À convenir/);assert.equal(await page.locator('#deliveryZone').inputValue(),'quote:'+country);
  assert.equal(await page.locator('#reviewOrder').isEnabled(),true);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow');
  await page.locator('#reviewOrder').click();if(await page.locator('#bagError').count())assert.equal(await page.locator('#bagError').innerText(),'');await page.locator('#reviewConfirmed').check({timeout:8000});
  const response=page.waitForResponse(r=>r.url().endsWith('/api/orders')&&r.request().method()==='POST');
  await page.locator('#confirmOrder').click();const created=await (await response).json();assert.ok(created.id,JSON.stringify(created));orderIds.push(created.id);
  await page.getByText('COMMANDE ENREGISTRÉE',{exact:false}).first().waitFor({timeout:10000});
  const line=(await pg.query('select stock_location from order_lines where order_id=$1',[created.id])).rows[0];assert.equal(line.stock_location,country==='BF'?'CI':'FR');assert.equal(created.paid,0);assert.equal(created.shipping,0);
  console.log('PASS Chromium',width,country,mode,'commande réservée en',line.stock_location);
 }
 // Manager view: transfer the remaining unassigned units, validate then record advance.
 const {context,page}=await pageFor('owner',1280,900);
 await page.goto('http://localhost:8080/admin#stock');
 await page.locator('[data-stock-tab=locations]').click({timeout:10000});
 await page.locator('#stockTransfer').click();await page.locator('#stockTransferForm [name=variantId]').selectOption(id);
 await page.locator('#stockTransferForm [name=to]').selectOption('CI');
 await page.locator('#stockTransferForm [name=quantity]').fill('1');await page.locator('#stockTransferForm [name=note]').fill('Réception physique fictive');
 const tr=page.waitForResponse(r=>r.url().endsWith('/api/admin/stock/transfer')&&r.request().method()==='POST');await page.locator('#stockTransferForm button.primary').click();assert.equal((await tr).status(),201);
 await page.goto('http://localhost:8080/admin#commande/'+encodeURIComponent(orderIds[0]));
 await page.locator('#commercialTermsForm [name=shipping]').fill('1500',{timeout:10000});await page.locator('#commercialTermsForm [name=terms]').fill('Avance de 10000 puis solde convenu');await page.locator('#commercialTermsForm [name=customerAgreed]').check();
 const agreement=page.waitForResponse(r=>r.url().endsWith('/api/admin/order/commercial'));await page.locator('#commercialTermsForm button').click();assert.equal((await agreement).status(),200);
 await page.locator('#paymentLedgerForm [name=amount]').fill('10000',{timeout:10000});
 const pay=page.waitForResponse(r=>r.url().endsWith('/api/admin/order/payment'));await page.locator('#paymentLedgerForm button.primary').click();assert.equal((await pay).status(),201);
 await page.locator('[data-next-status=Validée]').waitFor({timeout:10000});
 const validate=page.waitForResponse(r=>r.url().endsWith('/api/admin/order')&&r.request().method()==='PATCH');await page.locator('[data-next-status=Validée]').click();assert.equal((await validate).status(),200);
 const detail=await ok('/api/order/'+orderIds[0]);assert.equal(detail.status,'Validée');assert.equal(detail.paymentSummary.received,10000);assert.equal(detail.paymentSummary.outstanding,34000);
 const report=await ok('/api/admin/report');assert.equal(report.breakdowns.XOF.countries.find(v=>v.name==='BF').received,10000);
 console.log('PASS Chromium gérant : transfert, accord, avance, validation et rapport PostgreSQL');
 assert.deepEqual(errors,[]);
 await context.close();
}finally{await browser?.close();await pg.close()}

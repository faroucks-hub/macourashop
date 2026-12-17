import {jsPDF} from 'jspdf';
import qrcode from 'qrcode-generator';

export function drawDocumentLogo(doc,logo,x,y,maxWidth=42,maxHeight=16){
 const {width,height}=doc.getImageProperties(logo);
 const scale=Math.min(maxWidth/width,maxHeight/height);
 doc.addImage(logo,'PNG',x,y+(maxHeight-height*scale)/2,width*scale,height*scale,'brand','FAST');
}
export function receiptPDF(order,fonts){
 if(order.document_type==='final'&&(order.status!=='Livrée'||!order.paid))throw new Error('Reçu final indisponible avant livraison et paiement.');
 if(!order.tracking_code)throw new Error('Code de suivi absent.');
 if(!fonts)throw new Error('Polices du reçu indisponibles.');
 const doc=new jsPDF({unit:'mm',format:'a4'});
 doc.addFileToVFS('Receipt.ttf',fonts.regular);doc.addFont('Receipt.ttf','Receipt','normal');
 doc.addFileToVFS('ReceiptBold.ttf',fonts.bold);doc.addFont('ReceiptBold.ttf','Receipt','bold');
 const customerDocument=order.document_audience==='customer';
 doc.setProperties({title:'MacouraShop - '+order.id,author:'MacouraShop',subject:customerDocument?'Confirmation de commande':'Fiche de commande'});
 const clean=value=>String(value??'').replace(/[\u2010-\u2015]/g,'-').replace(/[\u202f\u00a0]/g,' ').replace(/[\u2018\u2019]/g,"'");
 const money=n=>clean(new Intl.NumberFormat('fr-FR',{minimumFractionDigits:order.currency==='EUR'?2:0,maximumFractionDigits:order.currency==='EUR'?2:0}).format(order.currency==='EUR'?n/100:n)+' '+(order.currency==='XOF'?'FCFA':order.currency));
 const date=v=>new Date(v).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).replace(':',' h ')+' UTC';
 const code=clean(order.tracking_code),link='https://macourashop.vercel.app/#suivi?code='+encodeURIComponent(code);
 const shortRef=clean(order.id).split('-').slice(0,2).join('-');
 const final=order.document_type==='final';
 const confirmed=!['Nouvelle','Adresse à confirmer'].includes(order.status);
 if(customerDocument&&!confirmed&&!final)throw new Error('Bon de commande indisponible avant validation.');
 const title=customerDocument?(final?'REÇU DE PAIEMENT':'BON DE COMMANDE'):(final?'REÇU FINAL':'FICHE DE COMMANDE');
 let y,pageNumber=0;
 const style=(size=10,bold=false,color=[35,30,32])=>{doc.setFont('Receipt',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(...color)};
 const header=()=>{
  if(pageNumber)doc.addPage();pageNumber++;
  if(fonts.logo){
   drawDocumentLogo(doc,fonts.logo,18,10);
  }else{style(16,true);doc.text('MACOURASHOP',18,23)}
  style(8,true,[104,31,61]);doc.text(customerDocument?'VOTRE COMMANDE':(final?'PAIEMENT CONFIRMÉ':'GESTION DE COMMANDE'),192,17,{align:'right'});
  style(8,false,[100,92,95]);doc.text(customerDocument?'MacouraShop - France & Afrique':'Document opérationnel',192,23,{align:'right'});
  doc.setDrawColor(184,138,82);doc.setLineWidth(.45);doc.line(18,34,192,34);y=44;
 };
 const footer=()=>{
  for(let i=1;i<=doc.getNumberOfPages();i++){
   doc.setPage(i);doc.setDrawColor(225,219,215);doc.line(18,282,192,282);style(7,false,[110,102,105]);
   doc.text(shortRef,18,288);doc.text(i+' / '+doc.getNumberOfPages(),192,288,{align:'right'});
  }
 };
 const ensure=h=>{if(y+h>276){header();style(8,true,[104,31,61]);doc.text('SUITE DE LA COMMANDE '+shortRef,18,y);y+=10}};
 const lines=(text,width,size=8)=>{style(size);return doc.splitTextToSize(clean(text||'-'),width)};
 const card=(x,w,heading,rows)=>{
  const prepared=rows.filter(Boolean).flatMap(row=>lines(row,w-10,8));
  const h=Math.max(32,14+prepared.length*4.4);
  doc.setFillColor(249,247,244);doc.setDrawColor(224,216,210);doc.roundedRect(x,y,w,h,2,2,'FD');
  style(8,true,[104,31,61]);doc.text(heading,x+5,y+7);
  let cy=y+14;for(const row of prepared){style(8);doc.text(row,x+5,cy);cy+=4.4}
  return h;
 };
 const sectionTitle=text=>{style(8,true,[104,31,61]);doc.text(text,18,y);doc.setDrawColor(224,216,210);doc.line(18,y+3,192,y+3);y+=10};
 const tableHeader=()=>{
  doc.setFillColor(73,35,52);doc.rect(18,y,174,10,'F');style(8,true,[255,255,255]);
  doc.text('ARTICLE / VARIANTE',22,y+6.5);doc.text('QTÉ',118,y+6.5,{align:'right'});doc.text('PRIX UNIT.',154,y+6.5,{align:'right'});doc.text('TOTAL',188,y+6.5,{align:'right'});y+=14;
 };
 header();
 style(20,true);doc.text(title,18,y);style(8,true,[104,31,61]);doc.text(clean(order.status||'Nouvelle').toUpperCase(),192,y-1,{align:'right'});y+=8;
 if(customerDocument){style(8,false,[100,92,95]);doc.text(final?'Merci pour votre confiance. Votre paiement est confirmé.':'Votre commande est validée. Conservez ce document pour votre suivi.',18,y);y+=6}
 style(9,true);doc.text('Référence '+shortRef,18,y);style(8,false,[100,92,95]);doc.text('Créée le '+date(order.created),192,y,{align:'right'});y+=9;
 const location=[...new Set([order.details?.neighborhood,order.details?.city,order.zone,order.country==='CI'?"Côte d'Ivoire":order.country==='FR'?'France':order.country].filter(Boolean))].join(' - ');
 const clientRows=[clean(order.customer),order.phone?'Téléphone : '+clean(order.phone):'',!customerDocument&&order.details?.whatsappContact?'WhatsApp : '+clean(order.details.whatsappContact):''];
 const deliveryRows=[location,order.address?'Adresse : '+clean(order.address):'Adresse : à confirmer',order.details?.postalCode?'Code postal : '+clean(order.details.postalCode):'',order.details?.note?'Note : '+clean(order.details.note):''];
 const top=y,h1=card(18,84,customerDocument?'VOS INFORMATIONS':'CLIENTE',clientRows);y=top;const h2=card(108,84,customerDocument?'VOTRE LIVRAISON':'LIVRAISON',deliveryRows);y=top+Math.max(h1,h2)+9;
 sectionTitle(customerDocument?'VOTRE SÉLECTION':'ARTICLES COMMANDÉS');tableHeader();
 for(const item of order.lines){
  const itemLines=[...lines(item.name,82,9),...lines([item.size,item.color].filter(Boolean).join(' / '),82,8)];
  const rowHeight=Math.max(13,itemLines.length*4.7+4);ensure(rowHeight+14);if(y===54)tableHeader();
  const topRow=y;let ty=y+1;for(let i=0;i<itemLines.length;i++){style(i?8:9,i===0);doc.text(itemLines[i],22,ty);ty+=4.7}
  style(9);doc.text(String(item.quantity),118,topRow+1,{align:'right'});doc.text(money(item.price),154,topRow+1,{align:'right'});style(9,true);doc.text(money(item.price*item.quantity),188,topRow+1,{align:'right'});
  y+=rowHeight;doc.setDrawColor(230,225,221);doc.line(18,y,192,y);y+=4;
 }
 const pricing=order.details?.pricing||{};
 const totals=[];
 if(pricing.productDiscount){totals.push(['Articles avant offres',pricing.regularSubtotal]);totals.push(['Réductions',-pricing.productDiscount])}
 totals.push(['Sous-total articles',order.subtotal]);
 if(pricing.shippingDiscount){totals.push(['Livraison avant offre',pricing.shippingBase]);totals.push(['Offre livraison',-pricing.shippingDiscount])}
 totals.push(['Livraison',order.shipping]);totals.push([customerDocument?(final?'MONTANT PAYÉ':'TOTAL DE LA COMMANDE'):(final?'Montant encaissé':'TOTAL À ENCAISSER'),order.total,true]);
 ensure(totals.length*6+11);y+=2;const boxY=y-2,boxH=totals.length*6+5;doc.setFillColor(249,247,244);doc.roundedRect(104,boxY,88,boxH,2,2,'F');
 for(const [label,value,bold=false] of totals){style(bold?10:8,bold);doc.text(label,109,y+4);doc.text(money(value),187,y+4,{align:'right'});y+=6}y=Math.max(y,boxY+boxH)+9;
 ensure(61);sectionTitle(customerDocument?'SUIVRE VOTRE COMMANDE':'SUIVI ET TRAITEMENT');
 const followY=y;doc.setFillColor(249,247,244);doc.setDrawColor(224,216,210);doc.roundedRect(18,followY,174,43,2,2,'FD');
 style(8,true,[104,31,61]);doc.text(customerDocument?'STATUT DE VOTRE COMMANDE':'ÉTAT ACTUEL',24,followY+8);style(10,true);doc.text(clean(order.status||'Nouvelle'),24,followY+15);
 const nextMessage={'Adresse à confirmer':'Nous vous contacterons pour confirmer votre adresse.','Nouvelle':'Votre commande est en cours de vérification.','Validée':'Votre commande a été confirmée.','Préparation':'Votre colis est en préparation.','Expédiée':'Votre colis a été pris en charge.','En acheminement':'Votre colis est en chemin.','En livraison':'Votre colis est en cours de livraison.','Livrée':'Votre commande a été livrée.'};
 const paymentStatus=order.paid?'Paiement intégral confirmé':order.details?.paymentPrerequisiteVerified?'Paiement préalable vérifié - solde selon les instructions de MacouraShop':'Paiement préalable requis avant mise en livraison';
 style(8);doc.text(customerDocument?clean(paymentStatus):(order.paid?'Paiement encaissé':paymentStatus),24,followY+22);
 style(7,false,[100,92,95]);doc.text(customerDocument?'Votre code de suivi':'Code confidentiel',24,followY+30);style(8,true);doc.text(code,24,followY+36);
 const qr=qrcode(0,'M');qr.addData(link);qr.make();const count=qr.getModuleCount(),qrSize=31,cell=qrSize/(count+8),qx=156,qy=followY+6;
 doc.setFillColor(255,255,255);doc.rect(qx,qy,qrSize,qrSize,'F');doc.setFillColor(0,0,0);
 for(let row=0;row<count;row++)for(let col=0;col<count;col++)if(qr.isDark(row,col))doc.rect(qx+(col+4)*cell,qy+(row+4)*cell,cell,cell,'F');
 doc.link(qx,qy,qrSize,qrSize,{url:link});style(7,true,[104,31,61]);doc.text('SCANNER POUR SUIVRE',qx+qrSize/2,followY+40,{align:'center'});
 y=followY+49;ensure(28);doc.setFillColor(255,250,241);doc.setDrawColor(201,169,110);doc.roundedRect(18,y,174,22,2,2,'FD');
 style(8,true,[104,31,61]);doc.text(customerDocument?'À RETENIR':'SÉCURITÉ',23,y+7);style(7);const warning=order.paid?'Paiement déclaré reçu. Ne partagez jamais votre code de suivi ou un code de vérification.':order.details?.paymentPrerequisiteVerified?'Le paiement préalable a été vérifié. Consultez votre suivi pour connaître le solde et les prochaines étapes.':customerDocument?'Un paiement préalable est requis avant la mise en livraison. Utilisez uniquement les instructions officielles affichées dans votre suivi MacouraShop.':'Paiement préalable non vérifié. Ne pas mettre la commande en livraison.';
 doc.text(doc.splitTextToSize(clean(warning),160),23,y+13);y+=26;
 style(7,false,[100,92,95]);doc.text(customerDocument?(final?'Reçu de paiement - à conserver avec votre référence de commande.':'Bon de commande validé - ce document n’est pas une facture fiscale.'):'Document interne de gestion - distinct d’une facture fiscale.',18,y);
 if(order.demo){y+=6;style(9,true,[165,40,55]);doc.text('DÉMONSTRATION - AUCUNE VENTE RÉELLE',18,y)}
 footer();return doc;
}

let fontsPromise;
export async function receiptFonts(){fontsPromise||=Promise.all(['/assets/receipt-sans.ttf','/assets/receipt-sans-bold.ttf','/assets/macourashop-logo.png'].map(async url=>{const r=await fetch(url);if(!r.ok)throw new Error('Éléments du reçu indisponibles. Réessayez.');const data=new Uint8Array(await r.arrayBuffer());let raw='';for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.subarray(i,i+8192));return btoa(raw)})).then(([regular,bold,logo])=>({regular,bold,logo:'data:image/png;base64,'+logo})).catch(e=>{fontsPromise=null;throw e});return fontsPromise}
export async function downloadReceipt(order){receiptPDF(order,await receiptFonts()).save('Macourashop-'+order.id+'.pdf')}

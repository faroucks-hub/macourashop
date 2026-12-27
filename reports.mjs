import {jsPDF} from 'jspdf';
import ExcelJS from 'exceljs';
import {paymentSummary,refundedOrder} from './operations.mjs';
import {drawDocumentLogo,receiptFonts} from './receipt.mjs';

const clean=value=>String(value??'').replace(/[\u2010-\u2015]/g,'-').replace(/[\u202f\u00a0]/g,' ').replace(/[\u2018\u2019]/g,"'");
const amount=(n,c)=>n==null?'À renseigner':new Intl.NumberFormat('fr-FR',{minimumFractionDigits:c==='EUR'?2:0,maximumFractionDigits:c==='EUR'?2:0}).format(n/(c==='EUR'?100:1))+' '+c;
export function filterDescription(f){
 return 'Création : '+(f.from||'début')+' au '+(f.to||'présent')+' | Statut : '+(f.status||'tous')+' | Paiement : '+(f.paid==='paid'?'encaissé':f.paid==='unpaid'?'non encaissé':'tous')+(f.search?' | Recherche : '+f.search:'');
}
export function activityPDF(report,fonts){
 const doc=new jsPDF({unit:'mm',format:'a4'});
 doc.addFileToVFS('Report.ttf',fonts.regular);doc.addFont('Report.ttf','Report','normal');doc.addFileToVFS('ReportBold.ttf',fonts.bold);doc.addFont('ReportBold.ttf','Report','bold');
 let page=0;
 for(const [currency,s] of Object.entries(report.summaries)){
  if(page++)doc.addPage();let y=24;
  const text=(value,size=10,bold=false)=>{doc.setFont('Report',bold?'bold':'normal');doc.setFontSize(size);const lines=doc.splitTextToSize(clean(value),170);doc.text(lines,20,y);y+=lines.length*size*.45+4};
  if(fonts.logo){drawDocumentLogo(doc,fonts.logo,20,10);y=34}
  else{doc.setTextColor(104,31,61);text('MACOURASHOP',21,true)}
  doc.setTextColor(35,30,32);text('Rapport des commandes - '+currency,15,true);
  text('Édité le '+new Date(report.generatedAt).toLocaleString('fr-FR',{timeZone:'UTC'})+' UTC',9);
  text(filterDescription(report.filters),9);
  text('Commandes de test exclues. Les montants provisoires ne sont pas des ventes confirmées.',9);
  text(s.count+' commande(s) sélectionnée(s)',12,true);
  for(const [label,value] of [['Ventes actives (hors annulations / rejets)',s.activeTotal],['Encaissé sur ces commandes',s.received],['Reste à encaisser',s.outstanding]])text(label+' : '+amount(value,currency),10);
  y+=3;doc.setFillColor(104,31,61);doc.rect(20,y-5,170,10,'F');doc.setTextColor(255);doc.setFont('Report','bold');doc.setFontSize(10);doc.text('Statut',24,y+1);doc.text('Nombre',125,y+1,{align:'right'});doc.text('Montant',186,y+1,{align:'right'});y+=12;doc.setTextColor(35,30,32);doc.setFont('Report','normal');
  s.statuses.forEach((row,i)=>{if(i%2===0){doc.setFillColor(246,243,239);doc.rect(20,y-5,170,10,'F')}doc.text(clean(row.status),24,y+1);doc.text(String(row.count),125,y+1,{align:'right'});doc.text(clean(amount(row.total,currency)),186,y+1,{align:'right'});y+=10});
  y+=9;text('Une commande livrée n’est pas nécessairement payée. Les encaissements incluent les acomptes, nets des remboursements. Les montants provisoires et annulés sont exclus des ventes actives.',9);
  text('Synthèse de gestion, pas une facture ni un bilan comptable. Le détail chiffré des commandes est disponible dans l’export Excel.',9);
 }
 for(let i=1;i<=doc.getNumberOfPages();i++){doc.setPage(i);doc.setFont('Report','normal');doc.setFontSize(8);doc.setTextColor(110);doc.text('CONFIDENTIEL - GÉRANT | Macourashop | '+i+' / '+doc.getNumberOfPages(),20,288)}
 return doc;
}
export function activityWorkbook(report){
 const book=new ExcelJS.Workbook();book.creator='Macourashop';book.created=new Date(report.generatedAt);book.calcProperties.fullCalcOnLoad=true;
 const style=sheet=>{sheet.pageSetup={orientation:'landscape',paperSize:sheet.name.startsWith('Commandes')?8:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:1',margins:{left:0.25,right:0.25,top:0.4,bottom:0.4,header:0.2,footer:0.2}};sheet.views=[{state:'frozen',ySplit:1}];sheet.getRow(1).height=32;sheet.getRow(1).eachCell(cell=>{cell.font={bold:true,color:{argb:'FFFFFFFF'},size:11};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF681F3D'}};cell.alignment={vertical:'middle',wrapText:true}});sheet.eachRow((row,n)=>{if(n===1)return;row.height=Math.min(180,Math.max(32,...row.values.filter(v=>typeof v==='string').map(v=>Math.ceil(v.length/45)*14)));row.eachCell(cell=>{cell.font={name:'Calibri',size:11};cell.alignment={vertical:'middle',wrapText:true};if(n%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF6F3EF'}}})})};
 const readme=book.addWorksheet('Lecture');readme.columns=[{width:28},{width:110}];readme.addRows([['MACOURASHOP','Rapport des commandes - confidentiel gérant'],['Édité le (UTC)',report.generatedAt],['Filtres',filterDescription(report.filters)],['Devise',report.filters.currency||'EUR et XOF, sans conversion ni addition'],['Périmètre','Commandes créées sur la période, selon leur statut au moment de l’export. Tests exclus.'],['Montants','EUR en euros et centimes ; XOF en francs CFA entiers. Annulations et rejets exclus des ventes actives.'],['Coûts','Achat et approvisionnement : coûts par produit figés lors de la commande, multipliés par les quantités. Livraison réelle : coût pour toute la commande.'],['Marge','Vente totale - achat - approvisionnement - livraison réelle, avant frais généraux et taxes. Inconnu reste vide / À renseigner. Annulé ou rejeté : Sans objet.'],['Encaissements','État déclaré par le gérant, pas un relevé bancaire. Une commande livrée peut rester non encaissée.'],['Limite','Rapport de gestion, pas une facture ni une comptabilité complète. Modifier ce fichier ne modifie pas le site.']]);style(readme);readme.getRow(7).height=48;readme.getRow(8).height=48;
 for(const [currency,summary] of Object.entries(report.summaries)){
  const sheet=book.addWorksheet('Commandes '+currency),factor=currency==='EUR'?100:1,fmt=currency==='EUR'?'#,##0.00':'#,##0';
  const headers=['Référence','Créée le (UTC)','Cliente','Pays','Zone','Statut','Paiement','Vente articles','Livraison facturée','Vente totale','Achat','Transport appro.','Livraison réelle','Marge estimée','Encaissé actif','Reste à encaisser actif','Versements bruts','Remboursements','Total provisoire'];
  sheet.columns=headers.map((header,i)=>({header,width:[44,23,26,10,24,22,21,19,20,19,18,20,20,22,21,24,21,21,21][i]}));
  const rows=report.orders.filter(o=>o.currency===currency);
  rows.forEach((o,i)=>{const r=i+2,f=o.figures||{},p=paymentSummary(o),active=!['Annulée','Rejetée'].includes(o.status)&&!refundedOrder(o)&&!p.provisional,num=n=>n==null?null:n/factor;
   sheet.addRow([o.id,new Date(o.created),o.customer,o.country,o.zone,o.status,p.provisional?'À convenir':refundedOrder(o)?'Remboursé':o.paid?'Encaissé':p.received>0?'Acompte':active?'À encaisser':'Sans encaissement',num(o.subtotal),o.shippingPending?null:num(o.shipping),{formula:'H'+r+'+I'+r,result:num(o.total)},num(f.purchase),num(f.transport),num(f.delivery),{formula:'IF(OR(F'+r+'="Annulée",F'+r+'="Rejetée",G'+r+'="Remboursé",S'+r+'="Oui"),"Sans objet",IF(COUNT(K'+r+':M'+r+')<3,"À renseigner",J'+r+'-SUM(K'+r+':M'+r+')-R'+r+'))',result:!active?'Sans objet':f.margin==null?'À renseigner':num(f.margin)},active?num(p.received):0,active?num(p.outstanding):0,num(p.gross),num(p.refunded),p.provisional?'Oui':'Non']);

  });
  sheet.getColumn(2).numFmt='yyyy-mm-dd hh:mm';for(let c=8;c<=18;c++)sheet.getColumn(c).numFmt=fmt;sheet.autoFilter={from:'A1',to:'S'+Math.max(1,sheet.rowCount)};style(sheet);
  const synth=book.addWorksheet('Synthèse '+currency);synth.columns=[{width:48},{width:18},{width:25}];synth.addRow(['Statut / indicateur','Nombre','Montant '+currency]);
  const end=Math.max(2,sheet.rowCount),ref="'Commandes "+currency+"'!",range=col=>ref+col+'2:'+col+end;
  summary.statuses.forEach((s,i)=>{const r=i+2;synth.addRow([s.status,{formula:'COUNTIF('+range('F')+',A'+r+')',result:s.count},{formula:'SUMIF('+range('F')+',A'+r+','+range('J')+')',result:s.total/factor}])});
  synth.addRow(['Ventes actives (hors annulations / rejets)',summary.activeCount,{formula:'SUM('+range('O')+')+SUM('+range('P')+')',result:summary.activeTotal/factor}]);
  synth.addRow(['Encaissé sur ces commandes',null,{formula:'SUM('+range('O')+')',result:summary.received/factor}]);
  synth.addRow(['Reste à encaisser',null,{formula:'SUM('+range('P')+')',result:summary.outstanding/factor}]);
  synth.getColumn(3).numFmt=fmt;style(synth);synth.getRow(11).height=42;
  const b=report.breakdowns?.[currency];if(b){
   for(const [name,group] of [['Pays',b.countries],['Canaux',b.channels]]){const sh=book.addWorksheet(name+' '+currency);sh.columns=['Groupe','Commandes','Montant net','Encaissé net','Solde'].map(header=>({header,width:25}));sh.addRows(group.map(v=>[v.name,v.orders,v.total/factor,v.received/factor,v.outstanding/factor]));for(let i=3;i<=5;i++)sh.getColumn(i).numFmt=fmt;style(sh)}
   const sh=book.addWorksheet('Articles '+currency);sh.columns=[{header:'Nom historique de l’article',width:40},{header:'Quantité commandée',width:25},{header:'Montant brut des lignes (hors frais, remises globales et remboursements)',width:65}];sh.addRows(b.products.map(v=>[v.name,v.quantity,v.gross/factor]));sh.getColumn(3).numFmt=fmt;style(sh);
  }
 }
 return book;
}
export async function downloadEvolution(data,type){
 const filename='Macourashop-evolution-'+data.from+'-'+data.to;
 const headings=['Période','Ventes livrées','Encaissements','Commandes livrées','Marge estimée'];
 const rowsFor=(v,c)=>[...v.series,{period:'Total sélection',...v.current},{period:'Période précédente',...v.previous}].map(b=>[b.period,b.delivered/(c==='EUR'?100:1),b.received/(c==='EUR'?100:1),b.count,b.margin==null?'À compléter':b.margin/(c==='EUR'?100:1)]);
 if(type==='pdf'){
  const fonts=await receiptFonts(),doc=new jsPDF();
  doc.addFileToVFS('Evolution.ttf',fonts.regular);doc.addFont('Evolution.ttf','Evolution','normal');doc.setFont('Evolution');
  for(const [i,[c,v]] of Object.entries(data.currencies).entries()){
   if(i)doc.addPage();let y=20;const header=()=>{doc.setFontSize(14);doc.text('Évolution des ventes - '+c,15,y);y+=8;doc.setFontSize(9);doc.text(data.from+' au '+data.to+' | comparaison : '+data.previousFrom+' au '+data.previousTo,15,y);y+=7;doc.text('Sans date : '+v.missing.delivery+' livraison(s), '+v.missing.payment+' paiement(s)',15,y);y+=9;headings.forEach((h,j)=>doc.text(h,15+j*37,y));y+=7};
   header();for(const row of rowsFor(v,c)){if(y>275){doc.addPage();y=20;header()}row.forEach((item,j)=>doc.text(String(item),15+j*37,y));y+=6}
  }
  doc.save(filename+'.pdf');return;
 }
 const book=new ExcelJS.Workbook();
 for(const [c,v] of Object.entries(data.currencies)){const sheet=book.addWorksheet(c);sheet.columns=headings.map(header=>({header,width:25}));sheet.addRows(rowsFor(v,c));sheet.addRows([[],['Sélection',data.from,data.to],['Comparaison',data.previousFrom,data.previousTo],['Livraisons sans date',v.missing.delivery],['Paiements sans date',v.missing.payment]]);sheet.views=[{state:'frozen',ySplit:1}]}
 const buffer=await book.xlsx.writeBuffer(),url=URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=document.createElement('a');a.href=url;a.download=filename+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function downloadActivity(report,type){
 const filename='Macourashop-rapport-'+report.generatedAt.slice(0,10);
 if(type==='pdf'){activityPDF(report,await receiptFonts()).save(filename+'.pdf');return}
 const buffer=await activityWorkbook(report).xlsx.writeBuffer(),blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}

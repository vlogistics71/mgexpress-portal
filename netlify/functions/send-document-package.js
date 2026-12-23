const { documentRecipients } = require("./_document-recipients");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const fs = require("fs");
const { createHash } = require("node:crypto");
const path = require("path");
const { loadQuoteById, requireDispatchAccess, sendResendEmail, supabaseRequest, toJsonResponse } = require("./_shared");
const { appendEvidencePages, listEvidence, loadEvidence, makeStorageFetch, makeStorageList } = require("./_bol-evidence");
const { isProductionRequest } = require("./_payment-environment");

const GREEN = rgb(0.02, 0.20, 0.16);
const RED = rgb(0.72, 0.04, 0.08);
const GRAY = rgb(0.36, 0.39, 0.38);
const LIGHT = rgb(0.95, 0.94, 0.89);

function clean(value, fallback = "-") {
  const text = String(value ?? "").trim().replace(/[\u2010-\u2015]/g, "-").replace(/\u2192/g, "to");
  return text || fallback;
}

function money(value) {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount.toLocaleString("en-US", { style: "currency", currency: "USD" }) : "$0.00";
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? clean(value) : date.toLocaleString("en-US", { timeZone: "America/Denver", dateStyle: "medium", timeStyle: "short" });
}

function wrap(text, font, size, width) {
  const words = clean(text).split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach(word => {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) line = next;
    else {
      if (line) lines.push(line);
      line = word;
    }
  });
  if (line) lines.push(line);
  return lines;
}

async function createDocument(title, subtitle, sections, options = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage(options.landscape ? [792, 612] : [612, 792]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const margin = 34;
  const contentWidth = width - margin * 2;

  // Match the dispatch portal print documents: white header, real logo, black rules.
  page.drawRectangle({ x: margin, y: height - 126, width: contentWidth, height: 96, borderColor: rgb(0.12,0.12,0.12), borderWidth: 1 });
  try {
    const logoResponse = await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg");
    if (!logoResponse.ok) throw new Error("Logo fetch failed: " + logoResponse.status);
    const svg = await logoResponse.text();
    const match = svg.match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);
    if (!match || !match[1]) throw new Error("Embedded JPEG not found in logo SVG");
    const logo = await pdf.embedJpg(Buffer.from(match[1].replace(/\\s+/g, ""), "base64"));
    const scaled = logo.scaleToFit(82, 64);
    page.drawImage(logo, { x: margin + 10, y: height - 110, width: scaled.width, height: scaled.height });
  } catch (error) { console.warn("PDF logo unavailable", error.message); }

  page.drawText(title, { x: margin + 112, y: height - 88, size: 21, font: bold, color: rgb(0.05,0.05,0.05) });
  if (subtitle) page.drawText(clean(subtitle), { x: width - margin - 12 - regular.widthOfTextAtSize(clean(subtitle), 9), y: height - 55, size: 9, font: regular, color: rgb(0.15,0.15,0.15) });

  let y = height - 146;
  for (const section of sections) {
    const estimated = 30 + section.rows.reduce((sum,row)=>sum + Math.max(21, wrap(row[1],regular,9,width-220).length*12),0);
    if (y - estimated < 35) break;
    page.drawRectangle({ x: margin, y: y - 20, width: contentWidth, height: 20, borderColor: rgb(0.18,0.18,0.18), borderWidth: 0.8 });
    page.drawText(clean(section.title).toUpperCase(), { x: margin + 8, y: y - 14, size: 10, font: bold, color: rgb(0.05,0.05,0.05) });
    y -= 29;
    for (const [label,value] of section.rows) {
      const lines = wrap(value,regular,9,width-220);
      page.drawText(clean(label).toUpperCase(), { x: margin + 8, y, size: 8, font: bold, color: rgb(0.15,0.15,0.15) });
      (lines.length?lines:["-"]).forEach((line,i)=>page.drawText(line,{x:margin+150,y:y-i*11,size:9,font:regular,color:rgb(0.08,0.08,0.08)}));
      const rowHeight=Math.max(20,(lines.length||1)*11+5);
      page.drawLine({start:{x:margin+6,y:y-rowHeight+7},end:{x:width-margin-6,y:y-rowHeight+7},thickness:0.35,color:rgb(0.72,0.72,0.72)});
      y-=rowHeight;
    }
    y-=8;
  }
  page.drawText("MG Express | portal.migenteexpress.com", { x: margin, y: 22, size: 7, font: regular, color: rgb(0.35,0.35,0.35) });
  page.drawText(options.extraPages ? "Page 1 (continued)" : "Page 1 of 1", { x: width-margin-(options.extraPages ? 70 : 45), y: 22, size: 7, font: regular, color: rgb(0.35,0.35,0.35) });
  return Buffer.from(await pdf.save());
}

function jobNumber(q) { return clean(q.job_number || q.id, "MG-DELIVERY"); }
function customerAmount(q) { return q.customer_charge ?? q.approved_price ?? q.price ?? 0; }

// Single-delivery invoice. The separate biweekly statement workflow is unchanged.
async function buildInvoice(q, invoice=null) {
  const pdf=await PDFDocument.create();
  const recordedAt=new Date(invoice?.created_at||q.created_at||"2000-01-01T00:00:00Z");
  const metadataDate=Number.isNaN(recordedAt.getTime())?new Date("2000-01-01T00:00:00Z"):recordedAt;
  pdf.setCreationDate(metadataDate);pdf.setModificationDate(metadataDate);
  const regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const W=612,H=792,M=34,CW=W-2*M,ink=rgb(.06,.10,.14),gray=rgb(.30,.36,.42),rule=rgb(.76,.80,.83),pale=rgb(.93,.95,.96),white=rgb(1,1,1);
  const val=v=>clean(v,"").replace(/\s+/g," ").trim();
  const safe=(v,font=regular)=>Array.from(val(v)).map(c=>{try{font.encodeText(c);return c;}catch(_){return "?";}}).join("");
  function lines(v,font,size,width){
    const result=[];let current="";
    for(const word of safe(v,font).split(/\s+/).filter(Boolean)){
      const next=current?current+" "+word:word;
      if(font.widthOfTextAtSize(next,size)<=width){current=next;continue;}
      if(current){result.push(current);current="";}
      for(const c of word){if(current&&font.widthOfTextAtSize(current+c,size)>width){result.push(current);current="";}current+=c;}
    }
    if(current)result.push(current);return result;
  }
  const invoiceNo=val(invoice?.invoice_number)||"INV-"+jobNumber(q);
  const amountRaw=invoice?.amount??q.customer_charge??q.approved_price??q.price;
  const total=amountRaw!==null&&amountRaw!==undefined&&val(amountRaw)!==""&&Number.isFinite(Number(amountRaw))&&Number(amountRaw)>=0?Math.round(Number(amountRaw)*100)/100:null;
  const raw=val(q.payment_status||invoice?.payment_status).toLowerCase();
  const cancelled=["cancelled","canceled"].includes(val(q.status).toLowerCase());
  const paid=raw==="paid", refunded=["refunded","partially_refunded"].includes(raw);
  const open=["unpaid","waiting_payment","pending","payment_sent","sent","invoiced","open","overdue"].includes(raw);
  const account=["biweekly","account","biweekly_account"].includes(raw)||Boolean(q.customer_account_id&&raw==="account_billing");
  const status=cancelled?"CANCELLED":refunded?(raw==="refunded"?"REFUNDED":"PARTIAL REFUND"):paid?"PAID":account?"ACCOUNT BILLING":open?"UNPAID":"REVIEW REQUIRED";
  // A marked-paid job is not proof of a specific bank/Stripe receipt.
  // Refunds/cancellations never imply that the original charge is due again.
  const due=total===null||cancelled||refunded||account||(!paid&&!open)?null:paid?0:total;
  const amountText=v=>v===null?"Not recorded":money(v);
  let page=pdf.addPage([W,H]),y=H-M;
  const txt=(t,x,b,size=12,font=regular,color=ink)=>page.drawText(safe(t,font),{x,y:b,size,font,color});
  const hr=(at,x=M,right=W-M)=>page.drawLine({start:{x,y:at},end:{x:right,y:at},color:rule,thickness:.7});
  const rect=(x,b,w,h,fill)=>page.drawRectangle({x,y:b,width:w,height:h,borderColor:rule,borderWidth:.7,...(fill?{color:fill}:{})});
  function footer(){hr(50);txt("Thank you for choosing MG Express.",M,33,11,bold);const t="migenteexpress.com";txt(t,W-M-regular.widthOfTextAtSize(t,10),33,10,regular,gray);}
  function next(){footer();page=pdf.addPage([W,H]);y=H-M;txt("INVOICE - CONTINUED",M,y-20,20,bold);y-=29;for(const l of lines(invoiceNo,bold,12,CW)){txt(l,M,y-12,12,bold);y-=18;}hr(y);y-=12;}
  function ensure(h){if(y-h<65)next();}
  function right(t,x,b,width,size=12,font=bold,color=ink){const text=safe(t,font);while(size>9&&font.widthOfTextAtSize(text,size)>width)size--;const ls=lines(text,font,size,width);ls.forEach((l,i)=>txt(l,x+width-font.widthOfTextAtSize(l,size),b-i*(size+4),size,font,color));return ls.length*(size+4);}
  function section(title){ensure(43);txt(title,M,y-15,13,bold);y-=24;hr(y);y-=10;}
  function paragraph(t,size=11,font=regular,color=ink){for(const l of lines(t,font,size,CW)){ensure(size+6);txt(l,M,y-size,size,font,color);y-=size+6;}}
  // Flexible, measured side-by-side blocks. Very long data falls back to
  // full-width wrapped continuation rows instead of being clipped.
  function cards(cols,{border=true,minHeight=0,padding=10}={}){
    const width=CW/cols.length;
    const measured=cols.map(c=>c.flatMap(p=>lines(p.t,p.font||regular,p.size||12,width-padding*2).map(t=>({...p,t}))));
    const h=Math.max(minHeight,...measured.map(a=>padding*2+a.reduce((n,p)=>n+(p.size||12)+6,0)));
    if(h>620){for(const c of cols){for(const p of c)paragraph(p.t,p.size,p.font,p.color);y-=8;}return;}
    ensure(h);
    if(border)rect(M,y-h,CW,h);
    measured.forEach((col,k)=>{const x=M+k*width;if(k&&border)page.drawLine({start:{x,y},end:{x,y:y-h},color:rule,thickness:.7});let b=y-padding;for(const p of col){const z=p.size||12;b-=z;txt(p.t,x+padding,b,z,p.font||regular,p.color||ink);b-=6;}});
    y-=h;
  }
  const small=t=>({t,size:9,font:bold,color:gray}),body=t=>({t,size:11,font:regular}),strong=(t,size=15)=>({t,size,font:bold});
  let logoOffset=0;
  try{const response=await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg");if(!response.ok)throw Error("Logo unavailable");const match=(await response.text()).match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);if(!match)throw Error("Logo unavailable");const logo=await pdf.embedJpg(Buffer.from(match[1].replace(/\s+/g,""),"base64"));const scaled=logo.scaleToFit(52,42);page.drawImage(logo,{x:M,y:y-42,width:scaled.width,height:scaled.height});logoOffset=scaled.width+8;}catch(e){console.warn("Invoice logo unavailable",e.message);}
  txt("MG EXPRESS",M+logoOffset,y-20,20,bold);txt("LOCAL COURIER & DELIVERY",M+logoOffset,y-36,8,bold,gray);
  right("INVOICE",W-M-220,y-21,220,26);
  const headerLines=lines(invoiceNo,bold,11,220);
  headerLines.forEach((l,k)=>right(l,W-M-220,y-38-k*15,220,11,bold,gray));
  y-=Math.max(52,43+headerLines.length*15);hr(y);y-=12;
  const name=val(invoice?.customer_name||q.customer_name||q.company_name)||"Not recorded";
  const email=val(invoice?.customer_email||q.customer_email),phone=val(q.customer_phone);
  const customer=[small("BILL TO"),strong(name,16),...(q.company_name&&val(q.company_name)!==name?[body(q.company_name)]:[]),...(email?[body(email)]:[]),...(phone?[body(phone)]:[])];
  cards([customer,[small("PAYMENT STATUS"),strong(status,15)]],{border:false,padding:0,minHeight:54});
  y-=8;
  const dateRaw=first(invoice?.created_at,q.created_at);
  let date="Not recorded";if(dateRaw){const d=new Date(dateRaw);date=Number.isNaN(d.getTime())?val(dateRaw):new Intl.DateTimeFormat("en-US",{timeZone:/^\d{4}-\d{2}-\d{2}$/.test(String(dateRaw))?"UTC":"America/Denver",month:"short",day:"numeric",year:"numeric"}).format(d);}
  cards([[small("JOB NUMBER"),strong(jobNumber(q),12)],[small("INVOICE DATE"),strong(date,12)]],{border:false,padding:0});
  y-=12;section("Delivery details");
  const address=p=>[small(p==="pickup"?"FROM / PICKUP":"TO / DELIVERY"),strong(val(q[p+"_address"])||"Address not recorded",15),...(val(q[p+"_suite_floor"])?[body("Suite / Floor: "+val(q[p+"_suite_floor"]))]:[]),body([val(q[p+"_city"]),[val(q[p+"_state"]),val(q[p+"_zip"])].filter(Boolean).join(" ")].filter(Boolean).join(", ")||"")].filter(p=>val(p.t));
  cards([address("pickup"),address("delivery")],{minHeight:75});y-=13;
  section("Charges");
  const description=q.return_required===true||["true","1","yes"].includes(val(q.return_required).toLowerCase())?"Courier delivery + return service":"Courier / delivery service";
  const details="Job "+jobNumber(q)+(val(q.job_category)?"  |  "+val(q.job_category).replace(/_/g," "):"");
  const dl=lines(description,bold,13,CW-160),sl=lines(details,regular,10,CW-160);
  const chargeHeight=16+dl.length*19+sl.length*16;
  if(chargeHeight>600){paragraph(description,13,bold);paragraph(details,10,regular,gray);paragraph("Charge: "+amountText(total),12,bold);}
  else{
    ensure(25+chargeHeight);rect(M,y-24,CW,24,ink);txt("DESCRIPTION",M+12,y-16,10,bold,white);right("AMOUNT",W-M-120,y-16,108,10,bold,white);y-=24;
    rect(M,y-chargeHeight,CW,chargeHeight);
    let b=y-18;for(const l of dl){txt(l,M+12,b,13,bold);b-=19;}for(const l of sl){txt(l,M+12,b,10,regular,gray);b-=16;}
    right(amountText(total),W-M-140,y-18,128,13);y-=chargeHeight;
  }
  y-=12;
  const sx=M+CW*.53,sw=W-M-sx;
  function summary(label,value){ensure(28);txt(label,sx,y-15,10,bold,gray);right(value,sx+sw*.50,y-15,sw*.50,12);y-=25;hr(y,sx,W-M);}
  ensure(105);
  summary("INVOICE TOTAL",amountText(total));
  summary("PAYMENT RECORD",paid?"Marked paid":refunded?"Refund recorded":open?"Not marked paid":"Review required");
  y-=10;
  rect(sx-8,y-44,sw+8,44,pale);
  txt(due===null?"BALANCE":"AMOUNT DUE",sx+3,y-25,12,bold);
  right(due===null?"Review":money(due),sx+sw*.43,y-27,sw*.57-10,22);y-=58;
  section("Payment information");
  if(cancelled||refunded)paragraph("This document records the original service charge. Contact MG Express to confirm any remaining balance; do not pay from this document.",11);
  else if(paid)paragraph("This job is marked paid. Thank you for your payment.",11);
  else if(due===null)paragraph("Contact MG Express to confirm billing or payment status.",11);
  else paragraph("Secure payment link is provided in your MG Express payment email.",11);
  paragraph("Transportation service only. MG Express did not sell the transported goods.",10,regular,gray);
  footer();return Buffer.from(await pdf.save());
}

// Use a recorded single-job invoice when one exists, but never attach an
// account-wide biweekly invoice to an individual customer's delivery package.
async function loadSingleInvoice(q){
  const rows=await supabaseRequest("invoices?select=*&job_id=eq."+encodeURIComponent(q.id)+"&order=created_at.desc&limit=1");
  const invoice=Array.isArray(rows)?rows[0]:null;
  return invoice&&String(invoice.job_id)===String(q.id)&&valInvoiceType(invoice)!=="biweekly"?invoice:null;
}
function valInvoiceType(invoice){return String(invoice?.invoice_type||"").trim().toLowerCase();}

function packedValue(q, labels) {
  const source = String(q.special_instructions || "").replace(/\[MULTI-STOP ROUTE\][\s\S]*?(?:\[\/MULTI-STOP ROUTE\]|$)/gi,"");
  const knownLabels = ["Delivery instructions","Pickup instructions","Pickup contact","Delivery contact","Pickup contact phone","Delivery contact phone","Estimated total weight","Pieces / boxes","Pieces","Preferred pickup time","Deliver by time","Preferred delivery time","Delivery time","Pickup time","Requested pickup date","Preferred date","Company","Pickup company","Delivery company","Pickup business","Delivery business","Estimated miles","Calculated route miles","Reference number","Website delivery type"];
  for (const label of labels) {
    const marker = label + ":";
    const at = source.toLowerCase().indexOf(marker.toLowerCase());
    if (at < 0) continue;
    const valueStart = at + marker.length;
    const newline = /time$/i.test(label) ? source.indexOf("\n", valueStart) : -1;
    let valueEnd = newline >= 0 ? newline : source.length;
    for (const nextLabel of knownLabels) {
      const pos = source.toLowerCase().indexOf((nextLabel + ":").toLowerCase(), valueStart);
      if (pos >= 0 && pos < valueEnd) valueEnd = pos;
    }
    const value = source.slice(valueStart, valueEnd).trim();
    if (value) return value;
  }
  return "";
}
function first(...values) { return values.find(v => v !== null && v !== undefined && String(v).trim()) || ""; }
function contactLine(q, p) { const n=first(q[p+"_contact_name"],packedValue(q,[p==="pickup"?"Pickup contact":"Delivery contact"])); const ph=first(q[p+"_contact_phone"],packedValue(q,[p==="pickup"?"Pickup contact phone":"Delivery contact phone"])); return [n,ph].filter(Boolean).join(" - "); }
function businessName(q,p) { return first(q[p+"_business_name"],q[p+"_company_name"],p==="pickup"?q.company_name:"",packedValue(q,[p==="pickup"?"Pickup company":"Delivery company",p==="pickup"?"Pickup business":"Delivery business"])); }
function pieces(q) { return first(q.piece_count,q.package_quantity,q.quantity,packedValue(q,["Pieces / boxes","Pieces","Package count"])); }
function weight(q) { return first(q.package_weight,q.estimated_weight,q.total_weight,packedValue(q,["Estimated total weight","Approx. weight","Weight"])); }
function pickupTime(q) { return first(q.requested_pickup_time,q.preferred_pickup_time,q.pickup_time,q.pickup_scheduled_at,q.pickup_at,packedValue(q,["Preferred pickup time","Pickup time"])); }
function deliveryTime(q) { return first(q.estimated_delivery_time,q.preferred_delivery_time,q.delivery_time,q.delivery_scheduled_at,q.deliver_by,q.delivery_at,packedValue(q,["Deliver by time","Preferred delivery time","Delivery time"])); }

async function buildBol(q, extras = {}) {
  const stops = Array.isArray(extras.stops) ? extras.stops : [];
  const evidence = Array.isArray(extras.evidence) ? extras.evidence : [];
  const firstPage = await buildBolFirstPage(q, {stops, evidence});
  // Ordered drops appear in the primary document, never in a duplicate appendix.
  return evidence.length ? appendEvidencePages(firstPage, { quote: q, stops: [], evidence }) : firstPage;
}

// Portrait shipping record, matched to the approved BOL design. The invoice,
// label, evidence selection and attachment workflow keep their existing builders.
async function buildBolFirstPage(q, {stops=[], evidence=[]}={}) {
  const pdf=await PDFDocument.create();
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const W=612,H=792,M=30,CW=W-2*M,BOTTOM=40;
  const ink=rgb(.06,.09,.12),gray=rgb(.28,.33,.37),pale=rgb(.94,.95,.95),rule=rgb(.66,.70,.73),white=rgb(1,1,1);
  const val=v=>clean(v,"").replace(/\s+/g," ").trim();
  // Standard PDF fonts cannot encode every Unicode character. Keep supported
  // characters, transliterate accents when possible, mark unsupported glyphs.
  function safe(v,font=regular){
    return Array.from(val(v)).map(ch=>{
      try{font.encodeText(ch);return ch;}catch(_){
        const simple=ch.normalize("NFKD").replace(/[\u0300-\u036f]/g,"");
        try{font.encodeText(simple);return simple;}catch(_){return "?";}
      }
    }).join("");
  }
  function lines(v,font,size,width){
    const out=[];let row="";
    for(const word of safe(v,font).split(/\s+/).filter(Boolean)){
      const next=row?row+" "+word:word;
      if(font.widthOfTextAtSize(next,size)<=width){row=next;continue;}
      if(row){out.push(row);row="";}
      for(const ch of word){
        if(row&&font.widthOfTextAtSize(row+ch,size)>width){out.push(row);row="";}
        row+=ch;
      }
    }
    if(row)out.push(row);
    return out;
  }
  let page=pdf.addPage([W,H]),y=H-M;
  const txt=(t,x,baseline,size=12,font=regular,color=ink)=>page.drawText(safe(t,font),{x,y:baseline,size,font,color});
  const rect=(x,b,w,h,fill)=>page.drawRectangle({x,y:b,width:w,height:h,borderColor:rule,borderWidth:.7,...(fill?{color:fill}:{})});
  const hr=(x,right,at)=>page.drawLine({start:{x,y:at},end:{x:right,y:at},thickness:.7,color:rule});
  function right(t,x,baseline,width,size,font=bold,color=ink){
    const str=safe(t,font);while(size>9&&font.widthOfTextAtSize(str,size)>width)size--;
    const ls=lines(str,font,size,width);ls.forEach((l,i)=>txt(l,x+width-font.widthOfTextAtSize(l,size),baseline-i*(size+2),size,font,color));
    return ls.length*(size+2);
  }
  function footer(){txt("MG Express  |  migenteexpress.com",M,24,9,regular,gray);right("SHIPMENT RECORD",W-M-190,24,190,9,bold,gray);}
  function nextPage(){
    footer();page=pdf.addPage([W,H]);y=H-M;
    txt("BILL OF LADING - CONTINUED",M,y-19,18,bold);
    y-=30;
    for(const l of lines(jobNumber(q),bold,12,CW)){txt(l,M,y-12,12,bold);y-=15;}
    y-=8;hr(M,W-M,y);y-=10;
  }
  function ensure(h){if(y-h<BOTTOM)nextPage();}
  function dateLabel(v){
    const raw=val(v);if(!raw)return "Not recorded";
    const date=/^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+"T12:00:00Z"):new Date(raw);
    return Number.isNaN(date.getTime())?raw:new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",month:"short",day:"numeric",year:"numeric"}).format(date).toUpperCase();
  }
  function timeLabel(v){
    const raw=val(v);if(!raw)return "Not recorded";
    const clock=raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)\b/i);
    if(clock&&Number(clock[1])>=1&&Number(clock[1])<=12&&Number(clock[2])<60)return Number(clock[1])+":"+clock[2]+" "+clock[3].toUpperCase();
    const m=raw.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:$|\s)/);
    if(m&&Number(m[1])<24&&Number(m[2])<60){const h=Number(m[1]);return (h%12||12)+":"+m[2]+(h<12?" AM":" PM");}
    if(/^\d{4}-\d{2}-\d{2}T/.test(raw)){const d=new Date(raw);if(!Number.isNaN(d.getTime()))return new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",hour:"numeric",minute:"2-digit"}).format(d);}
    return "Not recorded";
  }
  function weightLabel(v){return val(v).replace(/^(\d+)_to_(\d+)_lbs$/i,"$1-$2 lbs").replace(/^under_(\d+)_lbs$/i,"Under $1 lbs").replace(/^over_(\d+)_lbs$/i,"Over $1 lbs")||"Not recorded";}
  // A row's measured height drives both its border and page break. Long fields
  // are wrapped, never silently truncated; huge fields continue on another page.
  function measureCell(c){
    const size=c.size||12,font=c.font||regular,width=c.width-20;
    const labels=c.label?lines(c.label,bold,9,width):[];
    const values=lines(c.value,font,size,width);
    const labelHeight=labels.length?labels.length*12+5:0;
    return {size,font,labels,values,labelHeight,height:8+labelHeight+values.length*(size+6)+4};
  }
  const rowHeight=cells=>Math.max(33,...cells.map(c=>measureCell(c).height));
  function heading(title,dark=false){
    ensure(48);
    rect(M,y-26,CW,26,dark?ink:pale);
    txt(title,M+12,y-17,12,bold,dark?white:ink);y-=26;
  }
  function row(cells){
    const h=rowHeight(cells);
    if(h>H-M-BOTTOM-75){
      // Very long fields are split into normal-sized rows, including all text.
      for(const c of cells){
        const ls=lines(c.value,c.font||regular,c.size||12,CW-18);
        const max=Math.max(1,Math.floor((H-M-BOTTOM-115)/((c.size||12)+6)));
        for(let at=0;at<ls.length;at+=max)row([{...c,width:CW,label:c.label+(at?" (continued)":""),value:ls.slice(at,at+max).join(" ")}]);
      }
      return;
    }
    ensure(h);
    rect(M,y-h,CW,h);
    let x=M;
    for(const c of cells){
      if(x>M)page.drawLine({start:{x,y},end:{x,y:y-h},thickness:.5,color:rule});
      const {size,font,labels,values,labelHeight}=measureCell(c);
      // Each value starts BELOW the label's entire line box, regardless of size.
      labels.forEach((l,i)=>txt(l,x+10,y-8-9-i*12,9,bold,gray));
      const baseline=y-8-labelHeight-size;
      values.forEach((l,i)=>txt(l,x+10,baseline-i*(size+6),size,font));
      x+=c.width;
    }
    y-=h;
  }
  const cell=(label,value,width=CW,size=12,font=regular)=>({label,value:val(value)||"Not recorded",width,size,font});
  // Brand header with the official logo, matching the current label artwork.
  let logoOffset=0;
  try{
    const response=await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg");
    if(!response.ok)throw Error("Logo unavailable");
    const svg=await response.text(),match=svg.match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);
    if(!match)throw Error("Logo image unavailable");
    const logo=await pdf.embedJpg(Buffer.from(match[1].replace(/\s+/g,""),"base64"));
    const scaled=logo.scaleToFit(52,42);page.drawImage(logo,{x:M,y:y-43,width:scaled.width,height:scaled.height});logoOffset=scaled.width+8;
  }catch(e){console.warn("BOL logo unavailable",e.message);}
  txt("MG EXPRESS",M+logoOffset,y-20,19,bold);
  txt("LOCAL COURIER & DELIVERY",M+logoOffset,y-36,8,bold,gray);
  right("BILL OF LADING",W-M-250,y-20,250,22);
  right("SHIPMENT RECORD",W-M-220,y-36,220,9,bold,gray);
  y-=48;hr(M,W-M,y);y-=8;
  // Legacy dispatch records store package details in either labeled notes field.
  function recordedNote(labels){
    const wanted=new Set(labels.map(x=>x.toLowerCase()));
    for(const source of [q.special_instructions,q.billing_notes]){
      for(const line of String(source||"").split(/\r?\n/)){
        const colon=line.indexOf(":");
        if(colon<0)continue;
        if(wanted.has(line.slice(0,colon).trim().toLowerCase())){
          const value=line.slice(colon+1).trim();
          if(value)return value;
        }
      }
    }
    return "";
  }
  const recordedPieces=first(q.piece_count,q.package_quantity,q.quantity,q.item_quantity,recordedNote(["Pieces / boxes","Pieces/boxes","Pieces"]));
  const recordedWeight=first(q.package_weight,q.estimated_weight,q.total_weight,q.weight,recordedNote(["Estimated total weight","Estimated weight","Weight"]));
  const scheduled=first(q.scheduled_date,q.service_date,q.pickup_scheduled_at);
  const drops=stops.filter(s=>s.stop_type==="drop").sort((a,b)=>Number(a.sequence)-Number(b.sequence));
  const multi=drops.length>1;
  row([cell("JOB NUMBER",jobNumber(q),CW*.62,23,bold),cell(scheduled?"SERVICE DATE":"JOB DATE",dateLabel(first(scheduled,q.created_at)),CW*.38,15,bold)]);
  y-=8;
  row([cell("READY AT",timeLabel(pickupTime(q)),CW/4,multi?12:16,bold),cell("DELIVER BY",multi?"See stops":timeLabel(deliveryTime(q)),CW/4,multi?12:16,bold),cell("PIECES",recordedPieces,CW/4,multi?12:16,bold),cell("EST. WEIGHT",weightLabel(recordedWeight),CW/4,multi?12:16,bold)]);
  y-=12;
  function address(p,title,dark){
    const name=val(businessName(q,p));
    const suite=val(q[p+"_suite_floor"]);
    const locality=[val(q[p+"_city"]),[val(q[p+"_state"]),val(q[p+"_zip"])].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const street=val(q[p+"_address"])||"Address not recorded";
    const contact=val(contactLine(q,p));
    const instructions=val(first(q[p+"_instructions"],packedValue(q,[p==="pickup"?"Pickup instructions":"Delivery instructions"])));
    const parts=[...(name?[{t:name,size:12,font:bold}]:[]),{t:street,size:20,font:bold},...(suite?[{t:"Suite / Floor: "+suite,size:12,font:regular}]:[]),...(locality?[{t:locality,size:16,font:bold}]:[])];
    const detail=[cell("CONTACT",contact||"Not recorded",CW*.41,11),cell("INSTRUCTIONS",instructions||"None",CW*.59,11)];
    const addrHeight=parts.reduce((sum,p)=>sum+lines(p.t,p.font,p.size,CW-24).length*(p.size+6),14);
    if(addrHeight+26+rowHeight(detail)<=H-M-BOTTOM-65)ensure(addrHeight+26+rowHeight(detail));
    heading(title,dark);
    if(addrHeight<=H-M-BOTTOM-65){
      ensure(addrHeight);rect(M,y-addrHeight,CW,addrHeight);
      let baseline=y-9;
      for(const p of parts){for(const l of lines(p.t,p.font,p.size,CW-24)){baseline-=p.size;txt(l,M+12,baseline,p.size,p.font);baseline-=6;}}
      y-=addrHeight;
    }else{
      for(const p of parts)row([cell("",p.t,CW,p.size,p.font)]);
    }
    row(detail);y-=12;
  }
  if(!multi){
    address("pickup","01  PICKUP / SHIPPER",false);
    address("delivery","02  DELIVERY / CONSIGNEE",true);
  }else{
    const pickup=stops.find(s=>s.stop_type==="pickup")||{};
    const pickupLine=[first(pickup.business_name,businessName(q,"pickup")),first(pickup.address,q.pickup_address),first(pickup.suite_floor,q.pickup_suite_floor),first(pickup.city,q.pickup_city),[first(pickup.state,q.pickup_state),first(pickup.zip,q.pickup_zip)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    heading("01  PICKUP / SHIPPER");
    row([cell("",pickupLine,CW,12,bold)]);
    const pickupNotes=[first(pickup.contact_name,q.pickup_contact_name),first(pickup.contact_phone,q.pickup_contact_phone),first(pickup.instructions,q.pickup_instructions,packedValue(q,["Pickup instructions"]))].filter(Boolean).join(" | ");
    if(pickupNotes)row([cell("PICKUP CONTACT / INSTRUCTIONS",pickupNotes,CW,10)]);
    y-=8;
    const total=drops.every(d=>d.leg_miles!=null&&Number.isFinite(Number(d.leg_miles)))?drops.reduce((sum,d)=>sum+Number(d.leg_miles),0):null;
    heading("02  DELIVERY STOPS  |  "+drops.length+" DROPS"+(total!==null?"  |  "+total.toFixed(1)+" MI":""),true);
    const labels={pending:"Pending",en_route:"En route",arrived:"Arrived",completed:"Delivered",failed:"Failed",skipped:"Skipped"};
    for(const [index,stop] of drops.entries()){
      const addr=[stop.business_name,stop.address,stop.suite_floor,stop.city,[stop.state,stop.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      const recipient=[stop.contact_name,stop.contact_phone].filter(Boolean).join(" / ");
      const deadline=timeLabel(first(stop.deliver_by,index===0?deliveryTime(q):""));
      const status=labels[stop.status]||val(stop.status)||"Pending";
      const meta=[status,recipient?"Contact: "+recipient:"",deadline!=="Not recorded"?"By "+deadline:"",stop.leg_miles!=null?Number(stop.leg_miles).toFixed(1)+" mi":"",stop.recipient_name?"Received by: "+stop.recipient_name:"",stop.completed_at?"Completed: "+formatDate(stop.completed_at):"",stop.failed_at?"Failed: "+formatDate(stop.failed_at):"",stop.dispatch_resolved_at?"Resolved by dispatch":"",stop.instructions?"Instructions: "+stop.instructions:""].filter(Boolean).join(" | ");
      const cells=[cell("",(index+1)+". "+addr,CW*.58,11,bold),cell("",meta,CW*.42,10)];
      if(y-rowHeight(cells)<BOTTOM){nextPage();heading("02  DELIVERY STOPS (CONTINUED)",true);}
      row(cells);
    }
    y-=8;
  }
  heading("03  SHIPMENT & SERVICE INFORMATION");
  row([cell("SERVICE / CATEGORY",first(q.job_category,"Local delivery"),CW/4,12,bold),cell("VEHICLE",q.vehicle_type,CW/4,12,bold),cell("DESCRIPTION",first(q.package_description,q.package_type),CW/4,12,bold),cell("REFERENCE",first(q.reference_number,q.po_number),CW/4,12,bold)]);
  const miles=first(q.quoted_route_miles,q.estimated_miles,q.miles);
  if(!multi&&miles!=="")row([cell("ESTIMATED MILES",miles,CW,11)]);
  y-=12;
  heading("04  DELIVERY CONFIRMATION");
  const status=val(q.status).toLowerCase(),workflow=val(q.driver_workflow_status).toLowerCase();
  const delivered=["completed","delivered","closed"].includes(status)||workflow==="delivered";
  const cancelled=["cancelled","canceled"].includes(status);
  const state=cancelled?"Cancelled":delivered?"Delivered":status?status.replace(/_/g," ").replace(/^./,c=>c.toUpperCase()):"Awaiting delivery";
  const photoCount=evidence.filter(e=>e.bytes).length;
  const photoLabel=photoCount?photoCount+" selected - see proof pages":evidence.length?"Unavailable - see proof pages":"None attached";
  if(multi){
    const deliveredCount=drops.filter(d=>d.status==="completed").length;
    row([cell("STATUS",state+" | "+deliveredCount+"/"+drops.length+" delivered",CW*.28,11,bold),cell("COMPLETED AT",q.completed_at?formatDate(q.completed_at):"Not recorded",CW*.27,10),cell("RECEIVED BY",q.pod_recipient_name||"See stops",CW*.22,10),cell("PROOF PHOTOS",photoLabel,CW*.23,10)]);
  }else{
    row([cell("STATUS",state,CW/2,13,bold),cell("COMPLETED AT",q.completed_at?formatDate(q.completed_at):"Not recorded",CW/2,12)]);
    row([cell("RECEIVED BY",q.pod_recipient_name||"Not recorded",CW/2,12),cell("PROOF PHOTOS",photoLabel,CW/2,12)]);
  }
  const driver=first(q.assigned_driver_name,q.driver_name);
  if(driver)row([cell("DRIVER",driver,CW,11)]);
  footer();
  return Buffer.from(await pdf.save());
}

async function loadBolExtras(q, photoIds) {
  const extras = { stops: [], evidence: [] };
  try {
    const rows = await supabaseRequest(`delivery_stops?select=*&quote_id=eq.${encodeURIComponent(q.id)}&order=sequence.asc`);
    extras.stops = Array.isArray(rows) ? rows.filter(row => String(row.quote_id) === String(q.id)) : [];
  } catch (_error) {
    // Legacy single-stop records can still be printed without the route table.
  }
  if (/\[MULTI-STOP ROUTE\]/i.test(String(q.special_instructions || "")) && extras.stops.filter(stop => stop.stop_type === "drop").length < 2) {
    throw new Error("Delivery stops could not be loaded. Reopen the BOL before printing or sending; the multi-stop shipment record would be incomplete.");
  }
  try {
    const url = String(process.env.SUPABASE_URL || "").trim();
    const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    if (url && key) extras.evidence = await loadEvidence(q, { supabaseRequest, storageFetch: makeStorageFetch(url, key), storageList:makeStorageList(url,key), photoIds });
  } catch (error) {
    if (photoIds !== undefined) throw error;
    console.warn("BOL evidence skipped", error.message);
  }
  return extras;
}
// Standalone delivery confirmation: never includes pricing, invoices, or the shipping label.
function canIssuePod(q) {
  const status=String(q.status||"").toLowerCase().trim(), workflow=String(q.driver_workflow_status||"").toLowerCase().trim();
  return !["cancelled","canceled"].includes(status) && (["completed","delivered","closed"].includes(status)||workflow==="delivered");
}
function podEvidenceOnly(rows) { return rows.filter(e=>["delivery_photo","delivery_signature"].includes(e.type)); }
async function loadPodExtras(q,photoIds) {
  const stops=await supabaseRequest("delivery_stops?select=*&quote_id=eq."+encodeURIComponent(q.id)+"&order=sequence.asc");
  if(!Array.isArray(stops))throw Error("Unable to load delivery stops.");
  const route=stops.filter(row=>String(row.quote_id)===String(q.id));
  if(/\[MULTI-STOP ROUTE\]/i.test(String(q.special_instructions||""))&&route.filter(s=>s.stop_type==="drop").length<2)throw Error("Delivery stops are unavailable. POD cannot be generated.");
  const url=String(process.env.SUPABASE_URL||"").trim(),key=String(process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(!url||!key)throw Error("Proof storage unavailable.");
  const evidence=podEvidenceOnly(await loadEvidence(q,{supabaseRequest,storageFetch:makeStorageFetch(url,key),storageList:makeStorageList(url,key),photoIds}));
  return {stops:route,evidence};
}
async function buildPod(q,{stops=[],evidence=[]}={}) {
  if(!canIssuePod(q))throw Object.assign(Error("Proof of Delivery is available only for completed deliveries."),{statusCode:409});
  const pdf=await PDFDocument.create(), regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const W=612,H=792,M=38,CW=W-2*M, ink=rgb(.07,.12,.16),muted=rgb(.28,.35,.4),line=rgb(.78,.83,.86),pale=rgb(.93,.96,.97);
  let page,y,logo;
  const safe=v=>String(v??"").replace(/[\u2010-\u2015]/g,"-").replace(/[^\x20-\x7e]/g," ").replace(/\s+/g," ").trim();
  try {
    const response=await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg");
    if(response.ok){const match=(await response.text()).match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);if(match)logo=await pdf.embedJpg(Buffer.from(match[1].replace(/\s+/g,""),"base64"));}
  }catch(_){/* text brand remains visible */}
  const text=(v,x,baseline,size=11,font=regular,color=ink)=>page.drawText(safe(v),{x,y:baseline,size,font,color});
  function wrapText(v,font,size,width){
    const out=[];let current="";
    for(const word of (safe(v)||"Not recorded").split(" ")){
      const next=current?current+" "+word:word;
      if(font.widthOfTextAtSize(next,size)<=width){current=next;continue;}
      if(current){out.push(current);current="";}
      for(const ch of word){if(current&&font.widthOfTextAtSize(current+ch,size)>width){out.push(current);current="";}current+=ch;}
    }
    if(current)out.push(current);return out;
  }
  function newPage(){
    page=pdf.addPage([W,H]);
    if(logo){const dim=logo.scaleToFit(68,48);page.drawImage(logo,{x:M,y:H-82,width:dim.width,height:dim.height});}
    text("MG EXPRESS",M+(logo?80:0),H-48,18,bold);
    text("LOCAL COURIER & DELIVERY",M+(logo?80:0),H-65,9,regular,muted);
    text("PROOF OF DELIVERY",M,H-113,25,bold);
    page.drawLine({start:{x:M,y:H-126},end:{x:W-M,y:H-126},color:ink,thickness:1.5});
    y=H-148;
    text("MG Express | migenteexpress.com",M,24,9,regular,muted);
    text("Page "+pdf.getPageCount(),W-M-45,24,9,regular,muted);
  }
  function ensure(h){if(y-h<54)newPage();}
  function section(label){ensure(44);page.drawRectangle({x:M,y:y-22,width:CW,height:22,color:pale});text(label,M+9,y-15,10,bold);y-=32;}
  function field(label,value){
    const ls=wrapText(value,regular,11,CW-18);ensure(38);
    text(label,M+8,y,9,bold,muted);y-=16;
    for(const ln of ls){if(y<66){newPage();text(label+" (continued)",M+8,y,9,bold,muted);y-=16;}text(ln,M+8,y,11);y-=15;}
    y-=8;
  }
  function address(p){return [businessName(q,p),q[p+"_address"],q[p+"_suite_floor"],q[p+"_city"],[q[p+"_state"],q[p+"_zip"]].filter(Boolean).join(" ")].filter(Boolean).join(", ");}
  const drops=stops.filter(s=>s.stop_type==="drop"),multi=drops.length>1;
  newPage();
  section("DELIVERY CONFIRMATION");
  field("JOB NUMBER",jobNumber(q));
  field("CUSTOMER",q.customer_name);
  field("STATUS",multi?drops.filter(s=>s.status==="completed").length+" of "+drops.length+" stops delivered; route closed":"Delivered");
  field("COMPLETED AT (MOUNTAIN TIME)",q.completed_at?formatDate(q.completed_at):"Not recorded");
  if(!multi)field("RECEIVED BY",first(q.pod_recipient_name,q.delivery_recipient_name,"Not recorded"));
  section("SHIPMENT");
  field("PICKUP ADDRESS",address("pickup"));
  if(!multi)field("DELIVERY ADDRESS",address("delivery"));
  field("PACKAGE / PIECES", [first(q.package_description,q.package_type),pieces(q)?pieces(q)+" piece(s)":""].filter(Boolean).join(" | ")||"Not recorded");
  if(multi){
    section("DELIVERY STOPS");
    for(const [i,s] of drops.entries()){
      const status=String(s.status||"unknown"),addr=[s.business_name,s.address,s.suite_floor,s.city,[s.state,s.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      field("STOP "+(i+1)+" | "+(status==="completed"?"Delivered":status.replace(/_/g," ")),addr);
      field("RECIPIENT / TIME",[s.recipient_name||"Not recorded",s.completed_at?formatDate(s.completed_at)+" MT":s.failed_at?"Failed "+formatDate(s.failed_at)+" MT":"No completion time",s.dispatch_resolved_at?"Resolved by dispatch":""].filter(Boolean).join(" | "));
    }
  }
  section("DELIVERY EVIDENCE");
  const proof=podEvidenceOnly(evidence);
  const signature=proof.find(e=>e.type==="delivery_signature");
  field("CUSTOMER SIGNATURE",signature?(signature.bytes?"Included on evidence page":"On file; image unavailable"):(q.delivery_signature_url?"On file; not included":"Not collected"));
  const photos=proof.filter(e=>e.type==="delivery_photo");
  field("DELIVERY PHOTOS",photos.length?photos.filter(e=>e.bytes).length+" included; "+photos.filter(e=>!e.bytes).length+" unavailable":"None included");
  const base=Buffer.from(await pdf.save());
  return proof.length?appendEvidencePages(base,{quote:q,stops:[],evidence:proof}):base;
}

// Standalone landscape shipping label; invoice and BOL use their existing generator.
async function buildLabel(q) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.06,.09,.12), gray = rgb(.28,.33,.37), pale = rgb(.94,.95,.95), white = rgb(1,1,1);
  const W=792,H=612,M=26,CW=W-2*M,GAP=15,COL=(CW-GAP)/2;
  const page=pdf.addPage([W,H]);
  const overflow=[];
  const val=v=>clean(v,"").replace(/\s+/g," ").trim();
  const line=(p,x1,y,x2,color=ink,thickness=1)=>p.drawLine({start:{x:x1,y},end:{x:x2,y},color,thickness});
  function text(p,t,x,y,size,font=regular,color=ink) {
    if(t) p.drawText(t,{x,y,size,font,color});
  }
  // Also break long unspaced strings: no text may run outside the printable box.
  function split(t,font,size,width){
    const lines=[];let current="";
    for(const word of val(t).split(/\s+/).filter(Boolean)){
      const next=current?current+" "+word:word;
      if(font.widthOfTextAtSize(next,size)<=width){current=next;continue;}
      if(current){lines.push(current);current="";}
      for(const ch of word){
        if(current&&font.widthOfTextAtSize(current+ch,size)>width){lines.push(current);current="";}
        current+=ch;
      }
    }
    if(current)lines.push(current);
    return lines;
  }
  function fit(t,font,width,maxLines,preferred,min){
    for(let size=preferred;size>=min;size--){
      const lines=split(t,font,size,width);
      if(lines.length<=maxLines)return {size,lines};
    }
    return {size:min,lines:split(t,font,min,width),tooLong:true};
  }
  // For unusually long fields, preserve the full value on a clearly marked
  // continuation page rather than silently dropping text or shrinking it to 8pt.
  function block(t,x,y,width,maxLines,preferred,min,font=regular,color=ink,field="Details",right=false){
    const value=val(t);if(!value)return y;
    let f=fit(value,font,width,maxLines,preferred,min);
    if(f.tooLong){
      overflow.push([field,value]);
      f.lines=f.lines.slice(0,Math.max(0,maxLines-1)).concat("See continuation page");
    }
    const leading=f.size*1.18;
    f.lines.forEach((ln,i)=>text(page,ln,right?x+width-font.widthOfTextAtSize(ln,f.size):x,y-i*leading,f.size,font,color));
    return y-f.lines.length*leading;
  }
  function dateLabel(v){
    const raw=val(v);if(!raw)return "Not provided";
    const date=/^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+"T12:00:00Z"):new Date(raw);
    if(Number.isNaN(date.getTime()))return raw;
    return new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",month:"short",day:"numeric",year:"numeric"}).format(date).toUpperCase();
  }
  function timeLabel(v){
    const raw=val(v);if(!raw)return "Not provided";
    const time=raw.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
    if(time&&Number(time[1])<24&&Number(time[2])<60){
      const h=Number(time[1]);return (h%12||12)+":"+time[2]+(h<12?" AM":" PM");
    }
    if(/^\d{4}-\d{2}-\d{2}T/.test(raw)){
      const d=new Date(raw);if(!Number.isNaN(d.getTime()))return new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",hour:"numeric",minute:"2-digit"}).format(d);
    }
    return raw;
  }
  function weightLabel(v){
    const w=val(v);return w.replace(/^(\d+)_to_(\d+)_lbs$/i,"$1-$2 lbs").replace(/^under_(\d+)_lbs$/i,"Under $1 lbs").replace(/^over_(\d+)_lbs$/i,"Over $1 lbs")||"Not provided";
  }
  // Retain the actual company artwork used by the other dispatch documents.
  let logoWidth=0;
  try{
    const response=await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg");
    if(!response.ok)throw Error("Logo unavailable");
    const svg=await response.text();
    const match=svg.match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);
    if(!match)throw Error("Logo image unavailable");
    const logo=await pdf.embedJpg(Buffer.from(match[1].replace(/\s+/g,""),"base64"));
    const scaled=logo.scaleToFit(75,48);
    page.drawImage(logo,{x:M,y:552,width:scaled.width,height:scaled.height});
    logoWidth=scaled.width+10;
  }catch(e){console.warn("Delivery label logo unavailable",e.message);}
  text(page,"MG EXPRESS",M+logoWidth,568,24,bold);
  text(page,"LOCAL COURIER & DELIVERY",M+logoWidth,550,10,bold,gray);
  block("DELIVERY LABEL",W-M-300,566,300,1,26,22,bold,ink,"Title",true);
  line(page,M,531,W-M,ink,2);
  text(page,"JOB NUMBER",M,507,10,bold,gray);
  block(jobNumber(q),M,480,440,1,27,16,bold,ink,"Job number");
  const scheduled=first(q.scheduled_date,q.service_date,q.pickup_scheduled_at);
  block(scheduled?"SERVICE DATE":"JOB DATE",W-M-220,507,220,1,10,10,bold,gray,"Date label",true);
  block(dateLabel(first(scheduled,q.created_at)),W-M-220,483,220,1,20,12,bold,ink,"Service date",true);
  const values=[["READY AT",timeLabel(pickupTime(q))],["DELIVER BY",timeLabel(deliveryTime(q))],["PIECES / BOXES",val(pieces(q))||"Not provided"],["EST. WEIGHT",weightLabel(weight(q))]];
  page.drawRectangle({x:M,y:400,width:CW,height:57,borderColor:ink,borderWidth:1,color:pale});
  values.forEach(([label,value],i)=>{
    const x=M+i*CW/4;
    if(i)page.drawLine({start:{x,y:400},end:{x,y:457},color:gray,thickness:.5});
    text(page,label,x+12,438,10,bold,gray);
    block(value,x+12,413,CW/4-24,1,19,12,bold,ink,label);
  });
  function addressCard(p,x){
    const pickup=p==="pickup";
    const title=pickup?"FROM / PICKUP":"TO / DELIVERY";
    const bottom=138,top=383,inside=x+14,width=COL-28;
    page.drawRectangle({x,y:bottom,width:COL,height:top-bottom,borderColor:ink,borderWidth:1});
    page.drawRectangle({x,y:top-40,width:COL,height:40,color:pickup?pale:ink});
    text(page,title,inside,top-28,20,bold,pickup?ink:white);
    let y=315;
    const name=val(businessName(q,p));
    if(name)y=block(name,inside,y,width,1,16,11,bold,ink,title+" company")-9;
    const street=val(q[p+"_address"])||"Address not provided";
    const city=val(q[p+"_city"]),state=val(q[p+"_state"]),zip=val(q[p+"_zip"]);
    const locality=[city,[state,zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    // Keep the street and locality prominent; show only saved address fields.
    y=block(street,inside,y,width,2,22,15,bold,ink,title+" street")-3;
    if(locality)y=block(locality,inside,y,width,2,20,14,bold,ink,title+" city/state/ZIP")-3;
    const suite=val(q[p+"_suite_floor"]);
    if(suite)y=block("Suite / Floor: "+suite,inside,y,width,1,14,11,regular,ink,title+" suite")-4;
    // Adapt the remaining secondary details to the space left; full overflow is retained.
    if(y>bottom+14){line(page,inside,y+2,x+COL-14,gray,.5);y-=13;}
    const contact=val(contactLine(q,p));
    const instructions=val(first(q[p+"_instructions"],packedValue(q,[pickup?"Pickup instructions":"Delivery instructions"])));
    const secondary=[[pickup?"Pickup contact":"Recipient",contact],["Instructions",instructions]].filter(row=>row[1]);
    for(const [label,value] of secondary){
      const available=Math.floor((y-bottom-10)/14);
      const field=title+" "+label;
      if(available<1){overflow.push([field,value]);continue;}
      const maxLines=Math.min(2,available);
      y=block(label+": "+value,inside,y,width,maxLines,12,11,regular,ink,field)-6;
    }
  }
  addressCard("pickup",M);
  addressCard("delivery",M+COL+GAP);
  page.drawRectangle({x:M,y:57,width:CW,height:64,borderColor:ink,borderWidth:1});
  text(page,"PACKAGE / DESCRIPTION",M+12,102,10,bold,gray);
  block(first(q.package_description,q.package_type,"Not provided"),M+12,77,CW*.64-24,1,17,12,bold,ink,"Package description");
  block("REFERENCE",M+CW*.65,102,CW*.35-12,1,10,10,bold,gray,"Reference label",true);
  block(first(q.reference_number,q.po_number,"-"),M+CW*.65,77,CW*.35-12,1,16,11,bold,ink,"Reference",true);
  text(page,"MG Express  |  migenteexpress.com",M,29,10,regular,gray);
  if(overflow.length)block("Additional details on continuation page",W-M-310,29,310,1,10,10,bold,gray,"Footer",true);
  else block("DELIVERY LABEL",W-M-220,29,220,1,10,10,bold,gray,"Footer",true);
  if(overflow.length){
    let extra=pdf.addPage([W,H]),y=H-38;
    function header(){text(extra,"DELIVERY LABEL - CONTINUATION",M,y,20,bold);y-=25;const ls=split(jobNumber(q),bold,12,CW);for(const l of ls){text(extra,l,M,y,12,bold);y-=16;}line(extra,M,y,W-M);y-=22;}
    header();
    for(const [label,value] of overflow){
      if(y<75){extra=pdf.addPage([W,H]);y=H-38;header();}
      text(extra,label,M,y,13,bold);y-=18;
      for(const l of split(value,regular,13,CW)){
        if(y<35){extra=pdf.addPage([W,H]);y=H-38;header();text(extra,label+" (continued)",M,y,13,bold);y-=18;}
        text(extra,l,M,y,13);y-=16;
      }
      y-=12;
    }
  }
  return Buffer.from(await pdf.save());
}

const CUSTOMER_EMAIL_ITEMS = ["invoice","pod","bol","review"];
const CUSTOMER_EMAIL_LABELS = {invoice:"Invoice PDF",pod:"Proof of Delivery PDF",bol:"Bill of Lading PDF",review:"Google review link"};
const CUSTOMER_REVIEW_URL = "https://g.page/r/CQkt0J2Z5Q1-ECE/review";
function customerEmailItems(value) {
  if(!Array.isArray(value)||!value.length||value.length>4||value.some(v=>!CUSTOMER_EMAIL_ITEMS.includes(v))||new Set(value).size!==value.length)
    throw Object.assign(Error("Select at least one valid customer email item."),{statusCode:400});
  return CUSTOMER_EMAIL_ITEMS.filter(v=>value.includes(v));
}
function customerEmailContent(q,items) {
  const docs=items.filter(v=>v!=="review");
  const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const name=String(q.customer_name||"Customer").trim()||"Customer";
  const job=jobNumber(q);
  const subject="MG Express — Delivery completed — "+job;
  const intro="Your MG Express delivery is complete. Thank you for choosing us!";
  const feedback="If you have a moment, we would appreciate an honest Google review of your experience.";
  const text=["Hello "+name+",","",intro,"Job: "+job,...(docs.length?["","Attached for your records:",...docs.map(v=>"- "+CUSTOMER_EMAIL_LABELS[v])]:[]),...(items.includes("review")?["",feedback,CUSTOMER_REVIEW_URL]:[]),"","Thank you for supporting MG Express. Reply to this email if you have any questions."].join("\n");
  const html='<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#17221e;max-width:600px;padding:12px"><p style="font-weight:bold">MG EXPRESS</p><h2 style="color:#0e4032">Delivery completed</h2><p>Hello '+escape(name)+',</p><p>'+intro+'</p><p><strong>Job:</strong> '+escape(job)+'</p>'+(docs.length?'<p>Attached for your records:</p><ul>'+docs.map(v=>'<li>'+CUSTOMER_EMAIL_LABELS[v]+'</li>').join("")+'</ul>':"")+(items.includes("review")?'<p>'+feedback+'</p><p><a href="'+CUSTOMER_REVIEW_URL+'" style="display:inline-block;background:#0e4032;color:#fff;padding:12px 18px;border-radius:7px;text-decoration:none;font-weight:bold">Leave a Google Review</a></p>':"")+'<p>Thank you for supporting MG Express. Reply to this email if you have any questions.</p></div>';
  return {subject,text,html};
}
async function handleCustomerEmail(event,body,quote,user) {
  if(!canIssuePod(quote))return toJsonResponse(409,{error:"Customer completion emails are only available after successful delivery."});
  const items=customerEmailItems(body.customer_items);
  const {to,cc}=documentRecipients(body,quote.customer_email,user);
  const email=customerEmailContent(quote,items);
  if(body.preview_email===true)return toJsonResponse(200,{ok:true,preview:true,to,cc,subject:email.subject,text:email.text,html:email.html,items});
  if(!isProductionRequest(event))return toJsonResponse(409,{error:"Preview deploy: customer emails are disabled."});
  const requestId=body.send_request_id;
  if(typeof requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))return toJsonResponse(400,{error:"Invalid customer email send request ID."});
  if((items.includes("pod")||items.includes("bol"))&&!Array.isArray(body.photo_ids))return toJsonResponse(400,{error:"Review the proof photo selection before sending."});
  const job=jobNumber(quote).replace(/[^a-zA-Z0-9_-]/g,"-");
  const attachments=[];
  for(const item of items){
    let bytes;
    if(item==="invoice")bytes=await buildInvoice(quote,await loadSingleInvoice(quote));
    else if(item==="pod")bytes=await buildPod(quote,await loadPodExtras(quote,body.photo_ids));
    else if(item==="bol")bytes=await buildBol(quote,await loadBolExtras(quote,body.photo_ids));
    else continue;
    const label={invoice:"Invoice",pod:"POD",bol:"BOL"}[item];
    attachments.push({filename:"MG-Express-"+label+"-"+job+".pdf",content:bytes.toString("base64"),content_type:"application/pdf"});
  }
  if(attachments.reduce((n,a)=>n+a.content.length,0)>30*1024*1024)return toJsonResponse(413,{error:"The combined attachments are too large. Select fewer proof photos or documents. No email was sent."});
  const idempotencyKey="customer-"+createHash("sha256").update(JSON.stringify([String(user.id),String(quote.id),requestId])).digest("hex");
  const result=await sendResendEmail({from:"MG Express Documents <documents@notify.migenteexpress.com>",to,cc,...email,attachments,idempotencyKey});
  if(!result.configured||!result.data?.id)return toJsonResponse(503,{error:"Email service is not available."});
  return toJsonResponse(200,{ok:true,sent_to:to.join(", "),cc,items,attachments:attachments.length});
}

exports.handler = async event => {
  if (event.httpMethod !== "POST") return toJsonResponse(405, { error: "Method not allowed" });
  try {
    const auth = await requireDispatchAccess(event);
    const profiles = await supabaseRequest(`profiles?select=team_disabled_at&id=eq.${encodeURIComponent(auth.user.id)}&limit=1`);
    if (!profiles?.length || profiles[0].team_disabled_at) return toJsonResponse(403,{error:"Dispatch access required."});
    const body = JSON.parse(event.body || "{}");
    const quoteId = String(body.quote_id || "").trim();
    if (!quoteId) return toJsonResponse(400, { error: "Missing quote_id" });
    const quote = await loadQuoteById(quoteId, "*");
    if (!quote) return toJsonResponse(404, { error: "Delivery not found" });
    if (body.customer_items !== undefined) return await handleCustomerEmail(event,body,quote,auth.user);
    const podOnly = body.pod_only === true;
    const wantsPod = podOnly || body.preview_document === "pod";
    if (wantsPod && !canIssuePod(quote)) return toJsonResponse(409,{error:"Proof of Delivery is available only for completed deliveries."});
    if (body.preview_photos === true) {
      const url=String(process.env.SUPABASE_URL||"").trim(),key=String(process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
      if(!url||!key)throw Error("Photo storage unavailable.");
      const photos=await listEvidence(quote,{supabaseRequest,storageList:makeStorageList(url,key)});
      return toJsonResponse(200,{ok:true,photos});
    }
    if (body.preview_email === true) {
      const {to,cc}=documentRecipients(body,quote.customer_email,auth.user);
      const subject=(podOnly?"MG Express Proof of Delivery - ":body.bol_only === true?"MG Express Bill of Lading - ":"MG Express delivery documents - ")+jobNumber(quote);
      return toJsonResponse(200,{ok:true,preview:true,to,cc,subject});
    }
    const previewType = body.preview_bol === true ? "bol" : body.preview_document;
    if (previewType !== undefined && !["bol","invoice","label","pod"].includes(previewType)) return toJsonResponse(400,{error:"Invalid document preview type."});
    if (previewType) {
      const extras = previewType==="pod" ? await loadPodExtras(quote,body.photo_ids) : previewType==="bol" ? await loadBolExtras(quote,body.photo_ids) : {stops:[],evidence:[]};
      const pdf = previewType==="pod" ? await buildPod(quote,extras) : previewType==="bol" ? await buildBol(quote,extras) : previewType==="invoice" ? await buildInvoice(quote,await loadSingleInvoice(quote)) : await buildLabel(quote);
      if (pdf.length > 4 * 1024 * 1024) return toJsonResponse(413,{error:"This PDF is too large for online preview. No email was sent."});
      const label = {bol:"BOL",invoice:"Invoice",label:"Delivery-Label",pod:"POD"}[previewType];
      return toJsonResponse(200,{ok:true,preview:true,filename:`MG-Express-${label}-${jobNumber(quote)}.pdf`,pdf_base64:pdf.toString("base64"),photos:extras.evidence.filter(e=>e.bytes).length,stops:extras.stops.length});
    }
    if(quote.status==="awaiting_reschedule")return toJsonResponse(409,{error:"Send delivery documents after the revised schedule is confirmed."});
    const extras = podOnly ? await loadPodExtras(quote,body.photo_ids) : await loadBolExtras(quote,body.photo_ids);
    const {to,cc} = documentRecipients(body,quote.customer_email,auth.user);
    if (!isProductionRequest(event) && String(process.env.PAYMENT_MESSAGES_ENABLED || "") !== "true") {
      return toJsonResponse(409, { error: "Preview deploy: customer emails are disabled. Use the BOL preview download instead." });
    }

    const requestId=body.send_request_id;
    if(requestId!==undefined&&(typeof requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)))return toJsonResponse(400,{error:"Invalid document send request ID."});
    const idempotencyKey=requestId ? "document-"+createHash("sha256").update(JSON.stringify([String(auth.user.id),quoteId,podOnly?"pod":body.bol_only===true,requestId])).digest("hex") : undefined;
    const bol = podOnly ? await buildPod(quote,extras) : await buildBol(quote,extras);
    const job = jobNumber(quote);
    const bolOnly = body.bol_only === true;
    const attachments = [{filename:`MG-Express-${podOnly?"POD":"BOL"}-${job}.pdf`,content:bol.toString("base64")}];
    if(!bolOnly&&!podOnly){
      const [invoice,label]=await Promise.all([loadSingleInvoice(quote).then(invoice=>buildInvoice(quote,invoice)),buildLabel(quote)]);
      attachments.unshift({filename:`MG-Express-Invoice-${job}.pdf`,content:invoice.toString("base64")});
      attachments.push({filename:`MG-Express-Delivery-Label-${job}.pdf`,content:label.toString("base64")});
    }
    const subject=podOnly?"MG Express Proof of Delivery - "+job:bolOnly?"MG Express Bill of Lading - "+job:"MG Express delivery documents - "+job;
    const message=podOnly?"Attached is your Proof of Delivery, including available selected delivery evidence.":bolOnly?"Attached is your Bill of Lading, including available delivery evidence.":"Attached are your invoice, Bill of Lading, and delivery label.";
    const result=await sendResendEmail({
      from:"MG Express Documents <documents@notify.migenteexpress.com>",to,cc,subject,
      text:message+" Thank you for choosing MG Express.",attachments,idempotencyKey
    });
    if(!result.configured)return toJsonResponse(503,{error:"Email service is not configured."});
    return toJsonResponse(200,{ok:true,sent_to:to.join(", "),cc,attachments:attachments.length,photos:extras.evidence.filter(e=>e.bytes).length});
  } catch (error) {
    console.error("send-document-package failed", error);
    return toJsonResponse(error.statusCode || 500, { error: error.message || "Unable to email documents" });
  }
};

exports.buildInvoice = buildInvoice;
exports.loadSingleInvoice = loadSingleInvoice;
exports._test = { customerEmailItems, customerEmailContent, buildInvoice, buildBol, buildLabel, buildPod, canIssuePod, podEvidenceOnly };

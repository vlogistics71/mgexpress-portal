const { documentRecipients } = require("./_document-recipients");
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const fs = require("fs");
const path = require("path");
const { loadQuoteById, requireDispatchAccess, sendResendEmail, supabaseRequest, toJsonResponse } = require("./_shared");
const { appendEvidencePages, listEvidence, loadEvidence, makeStorageFetch } = require("./_bol-evidence");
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

async function buildInvoice(q) {
  return createDocument("INVOICE", `Invoice INV-${jobNumber(q)}`, [
    { title: "Customer", rows: [["Name", q.customer_name || q.company_name], ["Email", q.customer_email], ["Phone", q.customer_phone]] },
    { title: "Delivery / Service Summary", rows: [["Job Number", jobNumber(q)], ["Pickup", q.pickup_address], ["Delivery", q.delivery_address], ["Service", "Courier / Delivery Service"], ["Category", q.job_category]] },
    { title: "Invoice Line Item", rows: [["Description", `Courier Delivery Service - ${jobNumber(q)}`], ["Amount", money(customerAmount(q))], ["Payment", q.payment_status || "unpaid"]] },
    { title: "Service Classification", rows: [["Service", "Courier / Delivery Service"], ["Tax Notice", "Transportation service only. MG Express did not sell the transported goods."]] }
  ]);
}

function packedValue(q, labels) {
  const source = String(q.special_instructions || "");
  const knownLabels = ["Delivery instructions","Pickup instructions","Pickup contact","Delivery contact","Estimated total weight","Pieces / boxes","Pieces","Preferred pickup time","Deliver by time","Company","Pickup company","Delivery company"];
  for (const label of labels) {
    const marker = label + ":";
    const at = source.toLowerCase().indexOf(marker.toLowerCase());
    if (at < 0) continue;
    const valueStart = at + marker.length;
    let valueEnd = source.length;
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
function pickupTime(q) { return first(q.preferred_pickup_time,q.pickup_time,q.pickup_scheduled_at,q.pickup_at,packedValue(q,["Preferred pickup time","Pickup time"])); }
function deliveryTime(q) { return first(q.preferred_delivery_time,q.delivery_time,q.delivery_scheduled_at,q.deliver_by,q.delivery_at,packedValue(q,["Deliver by time","Preferred delivery time","Delivery time"])); }

async function buildBol(q, extras = {}) {
  const stops = Array.isArray(extras.stops) ? extras.stops : [];
  const evidence = Array.isArray(extras.evidence) ? extras.evidence : [];
  const hasExtra = stops.filter(s => s.stop_type === "drop").length >= 2 || evidence.length > 0;
  const first = await buildBolFirstPage(q, hasExtra);
  return hasExtra ? appendEvidencePages(first, { quote: q, stops, evidence }) : first;
}

async function buildBolFirstPage(q, extraPages) {
  const pi=first(q.pickup_instructions,packedValue(q,["Pickup instructions"])); const di=first(q.delivery_instructions,packedValue(q,["Delivery instructions"]));
  return createDocument("BILL OF LADING", `Job ${jobNumber(q)}`, [
    {title:"Pickup / Shipper",rows:[["Company",businessName(q,"pickup")],["Address",q.pickup_address],["Suite / Floor",q.pickup_suite_floor],["City / State / ZIP",[q.pickup_city,q.pickup_state,q.pickup_zip].filter(Boolean).join(", ")],["Contact",contactLine(q,"pickup")],["Pickup Instructions",pi||"None"]]},
    {title:"Delivery / Consignee",rows:[["Company",businessName(q,"delivery")],["Address",q.delivery_address],["Suite / Floor",q.delivery_suite_floor],["City / State / ZIP",[q.delivery_city,q.delivery_state,q.delivery_zip].filter(Boolean).join(", ")],["Contact",contactLine(q,"delivery")],["Delivery Instructions",di||"None"]]},
    {title:"Service Information",rows:[["Job Number",jobNumber(q)],["Service Date",first(q.scheduled_date,q.service_date,formatDate(q.created_at))],["Pickup Time",pickupTime(q)],["Deliver By",deliveryTime(q)],["Estimated Miles",first(q.estimated_miles,q.miles)],["Vehicle",q.vehicle_type],["Category",q.job_category]]},
    {title:"Package / Shipment",rows:[["Description",first(q.package_description,q.package_type)],["Pieces",pieces(q)],["Approx. Weight",weight(q)],["Reference",first(q.reference_number,q.po_number)]]}
  ], { extraPages });
}

async function loadBolExtras(q, photoIds) {
  const extras = { stops: [], evidence: [] };
  try {
    const rows = await supabaseRequest(`delivery_stops?select=*&quote_id=eq.${encodeURIComponent(q.id)}&order=sequence.asc`);
    extras.stops = Array.isArray(rows) ? rows.filter(row => String(row.quote_id) === String(q.id)) : [];
  } catch (_error) {
    // Table not migrated yet: single-stop BOL.
  }
  try {
    const url = String(process.env.SUPABASE_URL || "").trim();
    const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    if (url && key) extras.evidence = await loadEvidence(q, { supabaseRequest, storageFetch: makeStorageFetch(url, key), photoIds });
  } catch (error) {
    if (photoIds !== undefined) throw error;
    console.warn("BOL evidence skipped", error.message);
  }
  return extras;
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
    if (body.preview_photos === true) {
      const photos=await listEvidence(quote,{supabaseRequest});
      return toJsonResponse(200,{ok:true,photos});
    }
    if (body.preview_email === true) {
      const {to,cc}=documentRecipients(body,quote.customer_email,auth.user);
      const subject=(body.bol_only === true?"MG Express Bill of Lading - ":"MG Express delivery documents - ")+jobNumber(quote);
      return toJsonResponse(200,{ok:true,preview:true,to,cc,subject});
    }
    const previewType = body.preview_bol === true ? "bol" : body.preview_document;
    if (previewType !== undefined && !["bol","invoice","label"].includes(previewType)) return toJsonResponse(400,{error:"Invalid document preview type."});
    if (previewType) {
      const extras = previewType==="bol" ? await loadBolExtras(quote,body.photo_ids) : {stops:[],evidence:[]};
      const pdf = previewType==="bol" ? await buildBol(quote,extras) : previewType==="invoice" ? await buildInvoice(quote) : await buildLabel(quote);
      if (pdf.length > 4 * 1024 * 1024) return toJsonResponse(413,{error:"This PDF is too large for online preview. No email was sent."});
      const label = {bol:"BOL",invoice:"Invoice",label:"Delivery-Label"}[previewType];
      return toJsonResponse(200,{ok:true,preview:true,filename:`MG-Express-${label}-${jobNumber(quote)}.pdf`,pdf_base64:pdf.toString("base64"),photos:extras.evidence.filter(e=>e.bytes).length,stops:extras.stops.length});
    }
    const extras = await loadBolExtras(quote,body.photo_ids);
    const {to,cc} = documentRecipients(body,quote.customer_email,auth.user);
    if (!isProductionRequest(event) && String(process.env.PAYMENT_MESSAGES_ENABLED || "") !== "true") {
      return toJsonResponse(409, { error: "Preview deploy: customer emails are disabled. Use the BOL preview download instead." });
    }

    const bol = await buildBol(quote,extras);
    const job = jobNumber(quote);
    const bolOnly = body.bol_only === true;
    const attachments = [{filename:`MG-Express-BOL-${job}.pdf`,content:bol.toString("base64")}];
    if(!bolOnly){
      const [invoice,label]=await Promise.all([buildInvoice(quote),buildLabel(quote)]);
      attachments.unshift({filename:`MG-Express-Invoice-${job}.pdf`,content:invoice.toString("base64")});
      attachments.push({filename:`MG-Express-Delivery-Label-${job}.pdf`,content:label.toString("base64")});
    }
    const subject=bolOnly?"MG Express Bill of Lading - "+job:"MG Express delivery documents - "+job;
    const message=bolOnly?"Attached is your Bill of Lading, including available delivery evidence.":"Attached are your invoice, Bill of Lading, and delivery label.";
    const result=await sendResendEmail({
      from:"MG Express Documents <documents@notify.migenteexpress.com>",to,cc,subject,
      text:message+" Thank you for choosing MG Express.",attachments
    });
    if(!result.configured)return toJsonResponse(503,{error:"Email service is not configured."});
    return toJsonResponse(200,{ok:true,sent_to:to.join(", "),cc,attachments:attachments.length,photos:extras.evidence.filter(e=>e.bytes).length});
  } catch (error) {
    console.error("send-document-package failed", error);
    return toJsonResponse(error.statusCode || 500, { error: error.message || "Unable to email documents" });
  }
};

exports._test = { buildInvoice, buildBol, buildLabel };

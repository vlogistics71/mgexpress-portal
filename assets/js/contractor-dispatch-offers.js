(() => {
"use strict";
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
async function open(job,{onClose}={}){
 if(!job?.id||document.getElementById("mc-offer-dialog"))return;
 const d=el("dialog");d.id="mc-offer-dialog";d.setAttribute("aria-labelledby","mc-offer-title");
 const heading=el("h2","Master Contractor Offers");heading.id="mc-offer-title";
 const close=el("button","Close");close.type="button";close.className="mc-offer-close";close.onclick=()=>d.close();
 const head=el("div");head.className="mc-offer-head";const title=el("div");title.append(heading,el("p",job.job_number||"Delivery"));head.append(title,close);
 d.addEventListener("close",()=>{d.remove();if(onClose)onClose();},{once:true});
 const status=el("p","Loading offer history…");status.setAttribute("role","status");
 const body=el("div");
 status.className="mc-offer-status";body.className="mc-offer-body";d.append(head,status,body);document.body.append(d);d.showModal();
 async function api(action,extra={}){
  const token=await window.mgDeliveryBridge.accessToken();
  const r=await fetch("/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({action:"admin_offer_"+action,quote_id:job.id,...extra}),cache:"no-store"});
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||"Unable to manage offer.");return data;
 }
 let busy=false;
 async function run(fn){if(busy)return;busy=true;body.querySelectorAll("button,select").forEach(x=>x.disabled=true);try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;body.querySelectorAll("button,select").forEach(x=>x.disabled=false);}}
 const button=(label,fn)=>{const b=el("button",label);b.type="button";b.className=["Send offer","Confirm driver dispatch","Replace driver"].includes(label)?"mc-offer-primary":["Cancel contractor delivery","Withdraw offer","Release to dispatch"].includes(label)?"mc-offer-danger":"mc-offer-secondary";b.onclick=()=>run(fn);return b;};
 async function load(){
  const data=await api("status");if(!d.isConnected)return;
  body.replaceChildren();status.textContent=data.handoff?"Contractor assignment enabled":"Offers only · driver assignment not enabled";
  const rules=el("details");rules.className="mc-offer-rules";rules.append(el("summary","Eligibility & restrictions"),el("p","Paid, unassigned general or auto-parts deliveries in the contractor’s registered pickup city and state only. Airport, return, multi-stop and other specialty jobs are excluded. Verify vehicle capability and delivery requirements. No direct-driver payroll for contractor jobs; offers expire after 30 minutes."));body.append(rules);
  const q=el("select");q.setAttribute("aria-label","Select master contractor");const empty=el("option","Select master contractor");empty.value="";q.append(empty);
  const eligible=data.partners.filter(c=>String(c.state).toUpperCase()===String(job.pickup_state||"").trim().toUpperCase()&&String(c.market).trim().toLowerCase()===String(job.pickup_city||"").trim().toLowerCase());
  for(const c of eligible){const opt=el("option","MC-"+c.contractor_number+" · "+c.company_name+" · "+c.payout_percent+"%");opt.value=c.id;q.append(opt);}
  body.append(q);
  if(!eligible.length)body.append(el("p","No eligible contractors in this pickup market."));
  const estimate=el("p","Proposed payout: —");body.append(estimate);
  q.onchange=()=>{const c=eligible.find(x=>x.id===q.value);estimate.textContent=c?"Proposed payout: "+money(Number(job.approved_price||0)*Number(c.payout_percent)/100)+" · 30-minute offer":"Proposed payout: —";};
  body.append(button("Send offer",async()=>{if(!q.value)throw Error("Select an eligible contractor.");if(!confirm("Send this contractor a 30-minute delivery offer? This does not assign a driver."))return;await api("create",{contractor_id:q.value});await load();status.textContent="Delivery offer created in contractor portal.";}));
  body.append(button("Refresh status",load),el("h3","Offer history"));
  if(!data.offers.length)body.append(el("p","No contractor offers for this delivery."));
  for(const o of data.offers){const card=el("article"),partner=data.partners.find(c=>c.id===o.contractor_id),driver=data.drivers.find(x=>x.id===o.selected_driver_id);const expired=["offered","accepted","driver_selected"].includes(o.status)&&Date.parse(o.expires_at)<=Date.now();card.append(el("strong",partner?"MC-"+partner.contractor_number+" · "+partner.company_name:"Contractor offer"),el("p",o.status.replaceAll("_"," ")+(expired?" · expired":"")+" · "+money(o.proposed_pay)),el("p","Expires: "+new Date(o.expires_at).toLocaleString()));if(driver)card.append(el("p","Selected driver: "+driver.full_name),el("p",o.status==="dispatched"?"Contractor-funded job dispatched to the selected driver.":"Driver nomination / assignment history."));if(data.handoff&&o.status==="driver_selected"&&!expired&&!data.current?.master_contractor_offer_id)card.append(button("Confirm driver dispatch",async()=>{if(!confirm("Confirm the contractor-funded assignment? The driver will receive the job with $0 direct MG Express driver pay."))return;await api("confirm",{offer_id:o.id});await load();await window.mgDeliveryBridge.refresh(job.id);}));if(o.status==="dispatched"&&data.current?.master_contractor_offer_id===o.id){card.append(el("p","Delivery: "+data.current.status+" · Driver: "+(data.current.driver_acceptance_status||"pending")));if(data.current.status==="assigned"&&!data.current.picked_up_at&&["pending","rejected",null].includes(data.current.driver_acceptance_status))card.append(button("Release to dispatch",async()=>{if(!confirm("Release this job before driver acceptance or pickup? Verify the driver has not collected the package."))return;await api("release",{offer_id:o.id});await load();await window.mgDeliveryBridge.refresh(job.id);}));if(!data.current.completed_at&&!["cancelled","canceled","delivered","completed"].includes(data.current.status)){
 const picked=Boolean(data.current.picked_up_at||data.current.pickup_photo_uploaded_at||data.current.en_route_delivery_at||["picked_up","en_route_delivery","delivered"].includes(data.current.driver_workflow_status));
 async function resolve(action,driverId){
  if(!confirm("Confirm you have contacted the current driver and verified that they have stopped work. Do not proceed if the driver still has unresolved custody of the package."))return;
  const custody=prompt(picked?"Document verified return or authorized handoff: recipient, location and confirmation.":"Document how you verified the driver stopped and the package was not collected.");
  if(!custody?.trim())return;
  const reason=prompt("Enter the reason for "+(action==="cancel"?"cancelling the contractor delivery":"replacing the driver")+".");
  if(!reason?.trim())return;
  if(!confirm(action==="cancel"?"Cancel this contractor job? The payment remains on hold for review. No customer refund or email will be sent automatically.":"Replace this driver? The same contractor payout remains in place."))return;
  await api("resolve",{offer_id:o.id,resolution:action,driver_id:driverId,driver_stopped:true,reason:reason.trim(),custody:custody.trim()});await load();await window.mgDeliveryBridge.refresh(job.id);
 }
 card.append(button("Cancel contractor delivery",()=>resolve("cancel",null)));
 if(!picked&&data.current.payment_status==="paid"&&(data.replacements||[]).length){const replacement=el("select");replacement.setAttribute("aria-label","Select replacement driver");const first=el("option","Select replacement driver");first.value="";replacement.append(first);for(const r of data.replacements){const opt=el("option",r.name+" · "+(r.vehicle||"Vehicle not specified"));opt.value=r.id;replacement.append(opt);}card.append(replacement,button("Replace driver",async()=>{if(!replacement.value)throw Error("Select a replacement driver.");await resolve("replace",replacement.value);}));}
 }
 for(const e of data.events||[])card.append(el("p","Assignment history · "+e.kind+" · "+new Date(e.created_at).toLocaleString()+": "+e.reason+" | Custody: "+e.custody_resolution));
 }for(const issue of (data.issues||[]).filter(x=>x.offer_id===o.id))card.append(el("p",issue.kind+" · "+new Date(issue.created_at).toLocaleString()+": "+issue.note));if(["offered","accepted","driver_selected"].includes(o.status))card.append(button("Withdraw offer",async()=>{if(!confirm("Withdraw this offer?"))return;await api("withdraw",{offer_id:o.id});await load();}));body.append(card);}
 }
 try{await load();}catch(e){status.textContent=e.message;}
}
window.MGContractorOffers={open};
})();
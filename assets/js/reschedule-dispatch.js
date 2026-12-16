(()=>{"use strict";
const money=v=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(v/100);
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
async function api(job,action,extra={}){const token=await window.mgDeliveryBridge.accessToken();const r=await fetch("/.netlify/functions/reschedule-offer",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({quote_id:job.id,action,...extra})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Unable to manage offer.");return j;}
function localDate(offset=0){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const d=new Date(Date.UTC(+p.find(x=>x.type==="year").value,+p.find(x=>x.type==="month").value-1,+p.find(x=>x.type==="day").value+offset));return d.toISOString().slice(0,10);}
function mountainInstant(value){
 const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);if(!m)throw Error("Enter a valid expiration.");
 const target=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
 const f=new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 const localMs=t=>{const parts=Object.fromEntries(f.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);};
 const candidates=[target+6*3600000,target+7*3600000].filter(t=>localMs(t)===target);
 if(candidates.length!==1)throw Error("Choose an expiration outside the daylight-saving clock change.");
 return new Date(candidates[0]).toISOString();
}
function mountainLocal(ms){
 const f=new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 const p=Object.fromEntries(f.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
function suggestedExpiry(date,pickup,now=Date.now()){
 const pickupAt=Date.parse(mountainInstant(date+"T"+pickup));
 const latest=Math.min(pickupAt-30*60000,now+23*3600000+55*60000);
 if(latest<now+40*60000)return "";
 return mountainLocal(Math.min(Math.max(pickupAt-60*60000,now+40*60000),latest));
}
function defaultPickupDate(){
 const today=localDate();
 return suggestedExpiry(today,"08:00")?today:localDate(1);
}
async function open(job,options={}){
 const editMode=options.editAfterWithdraw===true;
 if(document.getElementById("mgRescheduleDialog"))return;
 const d=el("dialog");d.id="mgRescheduleDialog";d.setAttribute("aria-labelledby","mgRescheduleTitle");
 const head=el("div");head.className="mg-offer-head";const h=el("h3",editMode?"Edit Job — Review Offer":"Manage Schedule Offer");h.id="mgRescheduleTitle";
 const close=el("button","Close");close.type="button";head.append(h,close);d.append(head,el("p",job.job_number||"Delivery"));
 const body=el("div","Loading offer…");d.append(body);document.body.append(d);d.addEventListener("close",()=>d.remove(),{once:true});close.onclick=()=>d.close();d.showModal();
 const refresh=()=>window.mgDeliveryBridge.refresh(job.id);
 function error(e){let n=d.querySelector("[data-offer-error]");if(!n){n=el("p");n.dataset.offerError="";n.setAttribute("role","alert");d.append(n);}n.textContent=e.message;}
 try{
 const context=await api(job,"context");if(!d.open)return;body.replaceChildren();
 if(editMode&&(!context.held||!context.offer)){body.append(el("p","This offer is no longer active. Close and refresh the job before editing."));return;}
 if(context.held&&!context.offer){body.append(el("p","The active offer could not be loaded. Refresh before making changes."));return;}
 if(context.held&&context.offer){
  const o=context.offer;
  body.append(el("h4",o.state==="pending"?"Awaiting customer approval":o.state==="accepted"?"Customer approved · awaiting payment":o.state==="review"?"Payment review required":o.state==="declined"?"Customer declined":o.state));
  body.append(el("p",o.schedule),el("p","Total: "+money(o.amount_cents)),el("p","Expires: "+o.deadline),el("p",o.sent_at?"Email sent to "+o.recipient_email:"Email delivery not confirmed."));
  if(o.review_reason)body.append(el("p",o.review_reason));
  if(o.state==="review")body.append(el("p","Resolve the payment review before editing or withdrawing this offer."));
  if(o.state!=="review"){
    const withdraw=el("button",editMode?"Withdraw Offer & Edit Job":"Withdraw Offer");withdraw.type="button";
    withdraw.disabled=o.state==="accepted"&&Date.parse(o.expires_at)>Date.now();
    if(withdraw.disabled)body.append(el("p","Customer checkout is active. Editing is unavailable until the offer expires or payment is resolved."));
    else body.append(el("p",editMode?"Withdraw the current offer and invalidate its payment link before editing. The job returns to pending; nothing is sent automatically.":"Withdraw to return to pending and restore normal payment options, or send a replacement offer from Manage Job."));
    withdraw.onclick=async()=>{if(!confirm("Withdraw this offer? The current offer and checkout links will be closed. The job returns to pending, not ready for dispatch."))return;withdraw.disabled=true;try{await api(job,"withdraw");}catch(e){error(e);withdraw.disabled=false;return;}try{await refresh();d.close();if(editMode&&typeof options.onWithdraw==="function")await options.onWithdraw();}catch(e){window.mgDeliveryBridge.toast(e.message||"Offer withdrawn. Refresh the job before editing.","error");}};
    body.append(withdraw);
  }
  return;
 }
 const form=el("form"),grid=el("div");grid.className="mg-offer-grid";
 function field(label,type,name,value,wide=false){const l=el("label",label),n=el(type==="textarea"?"textarea":"input");if(type!=="textarea")n.type=type;n.name=name;n.value=value??"";n.required=true;if(wide)l.className="wide";l.append(n);grid.append(l);return n;}
 const date=field("Pickup date","date","pickup_date",defaultPickupDate());date.min=localDate();
 const pickup=field("Pickup time","time","pickup_time","08:00");
 const deliver=field("Deliver by","time","deliver_by","10:00");
 const expiry=field("Offer expires (Mountain time)","datetime-local","expiration",suggestedExpiry(date.value,pickup.value));
 function updateExpiry(){try{expiry.value=suggestedExpiry(date.value,pickup.value);expiry.min=mountainLocal(Date.now()+35*60000);expiry.max=mountainLocal(Math.min(Date.now()+24*3600000,Date.parse(mountainInstant(date.value+"T"+pickup.value))-30*60000));}catch(_){expiry.value="";}}
 date.addEventListener("change",updateExpiry);pickup.addEventListener("change",updateExpiry);updateExpiry();
 const amount=field("Approved customer price ($)","number","amount",context.amount??"");amount.step=".01";amount.min=".01";amount.max="100000";
 if(!context.amount&&Number(context.preliminary_amount)>0){const note=el("p","Preliminary estimate: "+money(Math.round(Number(context.preliminary_amount)*100))+". Review and enter the final price.");note.className="wide";grid.append(note);}
 field("Send to","email","recipient_email",context.customer_email,true);
 field("Reason (internal)","text","reason","Fully booked",true).maxLength=120;
 const message=field("Customer message","textarea","message","We apologize that we were unable to accommodate your original delivery request. We can prioritize your delivery at the revised pickup and delivery times below.",true);message.maxLength=2000;message.rows=4;
 const notice=el("p","The revised schedule is confirmed only after approval and payment. Old payment links will close.");
 const submit=el("button","Send Reschedule Offer");submit.type="submit";form.append(grid,notice,submit);body.append(form);
 form.onsubmit=async event=>{event.preventDefault();submit.disabled=true;try{
  const values=Object.fromEntries(new FormData(form));values.expires_at=mountainInstant(values.expiration);delete values.expiration;
  const now=Date.now(),cutoff=Date.parse(values.expires_at),pickupAt=Date.parse(mountainInstant(values.pickup_date+"T"+values.pickup_time));
  if(values.deliver_by<=values.pickup_time)throw Error("Delivery time must be after pickup.");
  if(cutoff<now+35*60000||cutoff>now+24*3600000||cutoff>pickupAt-30*60000)throw Error("Choose an expiration 35 minutes to 24 hours from now, at least 30 minutes before pickup.");
  if(!confirm("Send this revised schedule and price to "+values.recipient_email+"?")){submit.disabled=false;return;}
  const r=await api(job,"send",values);
  body.replaceChildren(el("h4",r.sent?"Offer emailed":"Offer created — email not confirmed"),el("p",r.offer.schedule),el("p","Total: "+money(r.offer.amount_cents)));
  const copy=el("button","Copy Customer Offer Link");copy.type="button";copy.onclick=async()=>{try{await navigator.clipboard.writeText(r.url);copy.textContent="Copied";}catch(_){const input=el("input");input.readOnly=true;input.value=r.url;body.append(input);input.select();}};body.append(copy);
  await refresh();
 }catch(e){error(e);submit.disabled=false;try{await refresh();}catch(_){}}};
 }catch(e){body.textContent=e.message;}
}
window.MGReschedule={open};
})();
(() => {
"use strict";
const $=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
let token=location.hash.slice(1);history.replaceState(null,"",location.pathname);
const preview=location.hostname.startsWith("deploy-preview-");
async function api(action,extra={}){const r=await fetch(action.startsWith("password_")?"/api/contractor-auth":"/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify({action,...extra})});const j=await r.json();if(!r.ok||!j.ok)throw Object.assign(Error(j.error||"Request failed."),{status:r.status});return j;}
function say(s){$("message").textContent=s;}
let passwordMode=false;
function login(view){$("workspace").hidden=true;$("sign-out").hidden=true;$("login").hidden=false;
 const selected=view||(passwordMode?(/^[a-f0-9]{64}$/.test(token)?"setup":"login"):"legacy");
 $("login-title").textContent=selected==="setup"?"Create your password":selected==="recovery"?"Reset your password":"Contractor sign-in";
 $("legacy-login").hidden=selected!=="legacy";$("redeem").hidden=!/^[a-f0-9]{64}$/.test(token);
 for(const name of ["login","setup","recovery"])$("password-"+name).hidden=selected!==name;
 for(const form of ["password-login","password-setup"])for(const field of $(form).querySelectorAll("input[type=password]"))field.value="";
}
function list(id,items,empty,describe){const root=$(id);root.replaceChildren();if(!items.length){root.append(el("p",empty));return;}for(const item of items){const row=el("div","");row.className="item";const [name,detail]=describe(item);row.append(el("strong",name),el("small",detail));root.append(row);}}
function render(data){const c=data.contractor;$("number").textContent="MC-"+c.number;$("company").textContent=c.company;$("market").textContent=c.market+", "+c.state;$("email").textContent=c.email;$("rate").textContent=Number(c.payout_percent).toFixed(2).replace(/\.00$/,"")+"%";$("drivers-count").textContent=data.drivers.filter(d=>d.approved&&d.active).length;$("pending-count").textContent=data.requests.filter(r=>r.status==="pending").length;list("driver-list",data.drivers,"No linked drivers yet.",d=>[d.name||"Driver",String(d.vehicle||"Vehicle not specified")+" · "+(!d.active?"Inactive":d.approved?"Approved":"Pending approval")]);list("requests",data.requests,"No requests submitted.",r=>[r.name,r.vehicle+" · "+r.status]);$("login").hidden=true;$("workspace").hidden=false;$("sign-out").hidden=preview;}
async function refresh(){try{render(await api("snapshot"));say("");}catch(e){login();say(e.status===401?(passwordMode?"Sign in with your contractor number and password.":"Request a private sign-in link from dispatch."):e.message);}}
async function loadOffers(){
 const root=$("offer-list");root.replaceChildren();
 if(preview){root.append(el("p","Example offers are not connected to live deliveries."));return;}
 try{
  const data=await api("job_offers");
  if(!data.offers.length){root.append(el("p","No available delivery offers."));return;}
  for(const offer of data.offers){
   const box=el("article","");box.append(el("h3",offer.job_number||"Delivery offer"),el("p",offer.pickup_city+" → "+offer.delivery_city+", "+offer.state),el("p",String(offer.vehicle||"Vehicle to be confirmed")),el("p","Proposed contractor payout: "+new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(offer.proposed_pay)),el("p","Expires: "+new Date(offer.expires_at).toLocaleString()),el("p",offer.status.replaceAll("_"," ")));
   if(offer.pickup_at)box.append(el("p","Pickup: "+new Date(offer.pickup_at).toLocaleString()));
   if(offer.delivery_by)box.append(el("p","Delivery by: "+new Date(offer.delivery_by).toLocaleString()));
   const actions=el("div","");actions.className="offer-actions";
   function control(label,response,getDriver){
    const b=el("button",label);b.type="button";b.onclick=async()=>{const driver=getDriver?.();if(getDriver&&!driver){say("Select an approved driver.");return;}if(!confirm(label+" for "+(offer.job_number||"this delivery")+"?"))return;actions.querySelectorAll("button,select").forEach(x=>x.disabled=true);try{await api("respond_offer",{offer_id:offer.id,response,driver_id:driver});await loadOffers();say(response==="select_driver"?"Driver selection sent to dispatch. Do not begin pickup until dispatch confirms.":"Response saved.");}catch(e){if(e.status===401)login();say(e.message);actions.querySelectorAll("button,select").forEach(x=>x.disabled=false);}};actions.append(b);
   }
   if(offer.status==="offered"){control("Accept offer","accept");control("Decline","decline");}
   if(offer.status==="accepted"){const select=el("select","");select.setAttribute("aria-label","Choose approved driver");const first=el("option","Select approved driver");first.value="";select.append(first);for(const d of data.drivers){const o=el("option",d.name+" · "+(d.vehicle||"Vehicle not specified"));o.value=d.id;select.append(o);}actions.append(select);control("Submit driver selection","select_driver",()=>select.value);control("Decline","decline");}
   if(offer.status==="driver_selected"){box.append(el("p","Selected driver: "+(offer.driver||"Driver pending review")),el("p","Waiting for MG Express dispatch. This is not permission to begin the pickup."));control("Decline","decline");}
   box.append(actions);root.append(box);
  }
 }catch(e){if(e.status===401)login();root.append(el("p",e.message));}
}
async function loadActiveDeliveries(){
 const root=$("active-delivery-list");root.replaceChildren();
 if(preview){root.append(el("p","Design preview only — no active deliveries."));return;}
 try{
  const data=await api("active_deliveries");const rows=data.rows||[];
  if(!rows.length){root.append(el("p","No contractor deliveries dispatched yet."));return;}
  for(const job of rows){
   const card=el("article","");card.append(el("h3",job.job_number||"Delivery"),el("p",job.pickup_city+" → "+job.delivery_city),el("p","Driver: "+(job.driver||"Assigned driver")),el("p","Status: "+String(job.status||"assigned").replaceAll("_"," ")+" · "+String(job.driver_status||"pending")),el("p","Proof: "+(job.pickup_proof?"Pickup photo received":"Pickup photo not recorded")+" · "+(job.delivery_proof?"Delivery photo received":"Delivery photo not recorded")+" · "+(job.signature?"Signature recorded":"No signature recorded")));
   if(job.completed_at)card.append(el("p","Completion: "+new Date(job.completed_at).toLocaleString()+" · Subject to MG Express settlement review."));
   if(job.issue_reported)card.append(el("p","Driver reported an issue — contact dispatch."));
   if(!job.completed_at&&!["cancelled","canceled"].includes(job.status)){
    const actions=el("div","");actions.className="offer-actions";
    for(const [kind,label] of [["issue","Report issue"],["replacement","Request replacement"]]){
     const b=el("button",label);b.type="button";b.onclick=async()=>{const note=prompt(label+" — provide details (max 500 characters). For urgent matters call dispatch directly.");if(!note?.trim())return;b.disabled=true;try{await api("delivery_issue",{offer_id:job.id,kind,note:note.trim()});say("Request recorded for dispatch review. No driver change has been made.");}catch(e){if(e.status===401)login();say(e.message);}finally{b.disabled=false;}};actions.append(b);
    }
    card.append(actions);
   }root.append(card);
  }
 }catch(e){if(e.status===401)login();root.append(el("p",e.message));}
}
$("refresh-deliveries").onclick=loadActiveDeliveries;
async function loadPayouts(){
 const root=$("payout-list");root.replaceChildren();$("planned-total").textContent="—";$("payable-total").textContent="—";
 if(preview){root.append(el("p","Design preview only. No actual payout records."));return;}
 const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
 try{const data=await api("payout_planning");const rows=data.rows||[];$("planned-total").textContent=money(rows.filter(x=>x.status==="planned").reduce((n,x)=>n+Math.round(Number(x.amount)*100),0)/100);$("payable-total").textContent=money(rows.filter(x=>x.status==="completion_review").reduce((n,x)=>n+Math.round(Number(x.amount)*100),0)/100);list("payout-list",rows,"No contractor payout planning records yet.",r=>[String(r.job_number||"Job")+" · "+money(r.amount),({planned:"Proposed — awaiting final assignment",in_progress:"Dispatched — not earned",completion_review:"Completed — see weekly settlements for approval status",hold:"On hold — contact dispatch",void:"Void — offer no longer eligible"})[r.status]||"Review required"]);}catch(e){if(e.status===401)login();root.append(el("p",e.message));}
}
function weekStart(v){const d=new Date(v+"T00:00:00Z");if(!Number.isFinite(d.getTime()))throw Error("Choose a valid date.");d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}
const denverDay=v=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(v)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
$("settlement-week").value=weekStart(denverDay(new Date()));
async function loadSettlements(){
 const root=$("settlement-list"),summary=$("settlement-summary");root.replaceChildren();summary.replaceChildren();
 if(preview){root.append(el("p","Fictional design preview; no actual statements."));return;}
 const cents=n=>Math.round(Number(n)*100),money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100),sum=rows=>rows.reduce((n,x)=>n+cents(x.amount),0);
 try{
  const week=weekStart($("settlement-week").value);$("settlement-week").value=week;
  const {data}=await api("settlements",{week});const rows=data.deliveries||[],batches=data.settlements||[],total=state=>batches.filter(x=>x.status===state).reduce((n,b)=>n+sum(b.items),0);
  for(const [label,value] of [["Pending approval",sum(rows.filter(x=>x.status==="pending"))],["Approved unpaid",total("approved")],["Recorded paid",total("paid")],["Held",sum(rows.filter(x=>x.status==="hold"))+total("hold")]]){const card=el("article","");card.append(el("strong",money(value)),el("small",label));summary.append(card);}
  const daily=new Map();for(const row of [...rows,...batches.flatMap(b=>b.items)]){const key=denverDay(row.completed_at);daily.set(key,(daily.get(key)||0)+cents(row.amount));}
  if(daily.size){root.append(el("h3","Daily delivery compensation"));for(const [d,amount] of [...daily].sort((a,b)=>a[0].localeCompare(b[0])))root.append(el("p",d+" · "+money(amount)+" (includes pending or held amounts)"));}
  if(!rows.length&&!batches.length)root.append(el("p","No completed deliveries or settlements this week."));
  for(const b of batches){const card=el("article","");card.append(el("h3","Settlement · "+b.status),el("p",money(sum(b.items))+" · "+b.items.length+" deliveries"),el("p","Approved: "+denverDay(b.approved_at)));if(b.paid_at)card.append(el("p","Payment recorded: "+denverDay(b.paid_at)));if(b.review_required)card.append(el("p","A delivery requires review. Contact dispatch."));for(const i of b.items)card.append(el("p",(i.job_number||"Delivery")+" · "+denverDay(i.completed_at)+" · "+money(cents(i.amount))));const button=el("button","Download CSV statement");button.type="button";button.onclick=()=>{const safe=v=>{let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const data=[["Week",b.week_start],["Status",b.status],["Job","Completed","Amount USD"],...b.items.map(i=>[i.job_number,i.completed_at,Number(i.amount).toFixed(2)]),["Total","",(sum(b.items)/100).toFixed(2)]];const url=URL.createObjectURL(new Blob([data.map(r=>r.map(safe).join(",")).join("\r\n")],{type:"text/csv"}));const a=el("a","");a.href=url;a.download="MG-Express-settlement-"+week+"-"+b.id.slice(0,8)+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};card.append(button);root.append(card);}
 }catch(e){if(e.status===401)login();root.append(el("p",e.message));}
}
$("refresh-settlements").onclick=loadSettlements;
$("settlement-week").onchange=loadSettlements;
$("refresh-payouts").onclick=loadPayouts;
$("refresh-offers").onclick=loadOffers;
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));document.querySelectorAll("[data-panel]").forEach(x=>x.hidden=x.dataset.panel!==b.dataset.tab);if(b.dataset.tab==="jobs"){loadOffers();loadActiveDeliveries();}if(b.dataset.tab==="pay"){loadPayouts();loadSettlements();}});
$("forgot").onclick=()=>{login("recovery");say("");$("password-recovery").elements.number.value=$("login-number").value;};
$("back-login").onclick=()=>{login("login");say("");};
for(const kind of ["login","setup","recovery"]){
 const form=$("password-"+kind);
 form.onsubmit=async e=>{
  e.preventDefault();if(preview){say("Design preview only — no credentials are sent.");form.reset();return;}
  const data=Object.fromEntries(new FormData(form)),button=form.querySelector("button[type=submit]");
  if(kind==="setup"&&data.password!==data.confirm){say("Passwords do not match.");return;}
  button.disabled=true;
  try{
   if(kind==="setup"){await api("password_setup",{token,password:data.password});token="";form.reset();login("login");say("Password saved. Sign in with your MC number and new password.");}
   else if(kind==="recovery"){await api("password_recovery",{number:data.number});form.reset();say("If eligible, a reset link will be sent to the registered business email. Check your inbox and spam folder.");}
   else{await api("password_login",{number:data.number,password:data.password});form.reset();token="";await refresh();}
  }catch(err){say(err.message);if(kind==="login")form.elements.password.value="";}
  finally{button.disabled=false;}
 };
}
$("redeem").onclick=async()=>{const b=$("redeem");b.disabled=true;try{await api("redeem",{token});token="";await refresh();}catch(e){say(e.message);}finally{b.disabled=false;}};
$("sign-out").onclick=async()=>{try{await api("logout");token="";login();say("Signed out.");}catch(e){say("Sign-out could not be confirmed. "+e.message);}};
$("refresh").onclick=refresh;
$("request-form").onsubmit=async e=>{e.preventDefault();if(preview)return;const f=e.target,b=f.querySelector("button");b.disabled=true;try{const data=Object.fromEntries(new FormData(f));await api("request_driver",{name:data.name,email:data.email,vehicle:data.vehicle});f.reset();await refresh();say("Driver request submitted for MG Express review.");}catch(e){if(e.status===401)login();say(e.message);}finally{b.disabled=false;}};
async function init(){
 if(preview){
  passwordMode=true;login("login");$("preview-dashboard").hidden=false;
  $("preview-dashboard").onclick=()=>{render({contractor:{number:101,company:"Example Denver Fleet",market:"Denver",state:"CO",email:"fleet@example.com",payout_percent:56},drivers:[{name:"Example Driver",vehicle:"Cargo van",approved:true,active:true}],requests:[]});$("request-form").querySelectorAll("input,button").forEach(x=>x.disabled=true);$("refresh").hidden=true;say("Design preview — fictional data; no live access or writes.");};
  say("Design preview — credentials are not submitted.");return;
 }
 try{const config=await api("auth_mode");passwordMode=config.password_login===true;}
 catch(e){login();say(e.message);return;}
 if(/^[a-f0-9]{64}$/.test(token)){login();say(passwordMode?"Private invitation received. Set or reset your password.":"Private sign-in link received. Select Sign in to continue.");}
 else await refresh();
}
init();
})();
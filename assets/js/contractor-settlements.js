(()=>{
"use strict";
const $=id=>document.getElementById(id),el=(tag,t)=>{const n=document.createElement(tag);if(t!==undefined)n.textContent=t;return n;};
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const cents=n=>Math.round(Number(n)*100);
const sum=(r,k)=>r.reduce((a,x)=>a+cents(x[k]),0);
const day=v=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Denver",month:"short",day:"numeric",year:"numeric"}).format(new Date(v));
const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));return parts.year+"-"+parts.month+"-"+parts.day;};
function monday(v){const d=new Date(v+"T00:00:00Z");if(!Number.isFinite(d.getTime()))throw Error("Choose a date.");d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}
const preview=location.hostname.startsWith("deploy-preview-");
let auth,data={contractors:[],deliveries:[],settlements:[]},selected=new Set(),busy=false;
function say(s){$("status").textContent=s;}
async function api(action,extra={}){
 const r=await fetch("/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action:"admin_settlement_"+action,...extra}),cache:"no-store"});
 const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Unable to load settlements.");return j;
}
function exportCSV(batch){
 const safe=v=>{let s=String(v??"");if(/^[\s]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const rows=[["Settlement ID",batch.id],["Contractor","MC-"+batch.number,batch.company],["Week starting",batch.week_start],["Status",batch.status],["Approved at",batch.approved_at],["Recorded paid at",batch.paid_at||""],["Payment method",batch.payment_method||""],["Payment reference",batch.payment_reference||""],[],["Job","Completed at","Rate %","Contractor amount USD"],...batch.items.map(i=>[i.job_number,i.completed_at,i.rate,Number(i.amount).toFixed(2)]),["Total","","", (sum(batch.items,"amount")/100).toFixed(2)]];
 const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(safe).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));const a=el("a");a.href=url;a.download="MG-Express-MC-"+batch.number+"-"+batch.week_start+"-"+batch.id.slice(0,8)+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function button(t,fn){const b=el("button",t);b.type="button";b.onclick=fn;if(t==="Record external payment"||t==="Download statement (CSV)")b.classList.add("mc-primary");return b;}
function render(){
 const current=$("contractor").value,root=$("deliveries"),out=$("settlements"),metrics=$("metrics");root.replaceChildren();out.replaceChildren();metrics.replaceChildren();
 const d=data.deliveries||[],s=data.settlements||[],approved=s.filter(x=>x.status==="approved"),paid=s.filter(x=>x.status==="paid"),holds=s.filter(x=>x.status==="hold");
 const totals=arr=>arr.reduce((n,b)=>n+sum(b.items,"amount"),0);
 for(const [label,value] of [["Pending approval",sum(d.filter(x=>x.status==="pending"),"amount")],["Approved, unpaid",totals(approved)],["Recorded paid",totals(paid)],["On hold",sum(d.filter(x=>x.status==="hold"),"amount")+totals(holds)]]){
  const a=el("article"),icon=el("span"),content=el("div");const key=({"Pending approval":"pending","Approved, unpaid":"approved","Recorded paid":"paid","On hold":"hold"})[label];a.dataset.metric=key;icon.className="settlement-metric-icon";icon.setAttribute("aria-hidden","true");const paths={pending:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',approved:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-13 5h3"/>',paid:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',hold:'<path d="M12 3 2 21h20L12 3zM12 9v4m0 4h.01"/>'};icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths[key]+'</svg>';content.append(el("small",label),el("strong",money(value)));a.append(icon,content);metrics.append(a);
 }
 const end=new Date($("week").value+"T00:00:00Z");end.setUTCDate(end.getUTCDate()+6);$("week-label").textContent=$("week").value+" – "+end.toISOString().slice(0,10)+" · Mountain time · completion week";
 if(!d.length)root.append(el("p","No unapproved completed deliveries for this week."));
 for(const j of d){const row=el("label");row.className="settlement-row";const ck=el("input");ck.type="checkbox";ck.checked=selected.has(j.id);ck.disabled=preview||busy||!current||j.status!=="pending";ck.onchange=()=>{ck.checked?selected.add(j.id):selected.delete(j.id);$("approve").disabled=!selected.size;};const info=el("div");const c=data.contractors.find(x=>x.id===j.contractor_id);info.append(el("strong",j.job_number||"Delivery"),el("small",(c?"MC-"+c.number+" · ":"")+day(j.completed_at)+" · "+j.status+" · "+j.rate+"%"));row.append(ck,info,el("strong",money(cents(j.amount))));root.append(row);}
 $("approve").hidden=preview||!current;$("approve").disabled=busy||!selected.size;
 if(!s.length)out.append(el("p","No approved settlements for this week."));
 for(const batch of s){const card=el("article");card.className="settlement-card";card.append(el("h3","MC-"+batch.number+" · "+batch.company),el("p",batch.status.toUpperCase()+" · "+batch.items.length+" deliveries · "+money(sum(batch.items,"amount"))),el("p","Approved: "+day(batch.approved_at)));
  if(batch.review_required)card.append(el("p","Review required: a delivery or payment condition changed. Do not make another payment."));
  if(batch.paid_at)card.append(el("p","Recorded paid: "+day(batch.paid_at)+" · "+batch.payment_method+" · "+batch.payment_reference));
  const detail=el("details");detail.append(el("summary","Delivery breakdown"));for(const i of batch.items){const item=el("div");item.className="settlement-item";item.append(el("span",(i.job_number||"Delivery")+" · "+day(i.completed_at)+" · "+i.rate+"%"),el("strong",money(cents(i.amount))));detail.append(item);}detail.append(el("p","Recorded gross delivery charges: "+money(sum(batch.items,"customer_charge"))+" · Less contractor compensation: "+money(sum(batch.items,"customer_charge")-sum(batch.items,"amount"))+" before refunds, fees and expenses."));card.append(detail);
  const actions=el("div");actions.className="settlement-actions";actions.append(button("Download statement (CSV)",()=>exportCSV(batch)));
  if(batch.status==="approved"&&!preview){const mark=button("Record external payment",async()=>{const method=prompt("Payment already made outside MG Express? Enter ACH, CHECK or OTHER.");if(!method)return;const m=method.trim().toLowerCase();if(!["ach","check","other"].includes(m)){say("Choose ACH, CHECK or OTHER.");return;}const reference=prompt("Enter the unique external payment reference (no bank account or routing numbers).");if(!reference?.trim())return;if(!confirm("Record an already completed payment of "+money(sum(batch.items,"amount"))+" to "+batch.company+"? This does not transfer money."))return;await run(async()=>{await api("paid",{settlement_id:batch.id,method:m,reference:reference.trim(),already_paid:true});await load();say("External payment recorded.");});});mark.disabled=busy;actions.append(mark);}
  card.append(actions);out.append(card);
 }
}
async function load(){
 const week=monday($("week").value);$("week").value=week;const current=$("contractor").value;selected.clear();data={contractors:data.contractors,deliveries:[],settlements:[]};render();
 const res=await api("list",{week,contractor_id:current||null});data=res.data; if(!current){$("contractor").replaceChildren(new Option("All contractors",""));for(const c of data.contractors)$("contractor").append(new Option("MC-"+c.number+" · "+c.company,c.id));}render();
}
async function run(fn){if(busy)return;busy=true;$("refresh").disabled=true;$("week").disabled=true;$("contractor").disabled=true;render();try{await fn();}catch(e){say(e.message||"Unable to complete request.");}finally{busy=false;$("refresh").disabled=false;$("week").disabled=false;$("contractor").disabled=false;render();}}
$("week").value=monday(today());
$("refresh").onclick=()=>run(load);$("week").onchange=()=>run(load);$("contractor").onchange=()=>run(load);
$("approve").onclick=()=>run(async()=>{const ids=[...selected];if(!ids.length||!$("contractor").value)return;if(!confirm("Approve "+ids.length+" completed deliveries? Confirm you reviewed proof of delivery and contractual compensation. No money will be transferred."))return;await api("approve",{contractor_id:$("contractor").value,week:$("week").value,payout_ids:ids,proof_reviewed:true});await load();say("Settlement approved. No money was sent.");});
async function init(){
 if(preview){say("Design preview — fictional data. All payment and approval actions disabled.");$("workspace").hidden=false;const c={id:"demo",number:101,company:"Example Denver Fleet"};data={contractors:[c],deliveries:[{id:"demo1",contractor_id:"demo",job_number:"EXAMPLE-001",completed_at:new Date().toISOString(),amount:84,rate:56,status:"pending",customer_charge:150}],settlements:[]};$("contractor").append(new Option("MC-101 · Example Denver Fleet","demo"));$("week").disabled=true;$("contractor").disabled=true;$("refresh").disabled=true;render();return;}
 try{auth=await window.MG_AUTH.requireDispatch();if(!auth)return;await load();$("workspace").hidden=false;say("");}catch(e){say(e.message||"Unable to load payroll.");}
}
init();
})();
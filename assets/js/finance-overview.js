(() => {
"use strict";
const db=window.mgSupabase;
window.mgDispatchClient=db;
const el=id=>document.getElementById(id);
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const dayFmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"});
const dayKey=v=>{if(!v)return "";const d=new Date(v);if(!Number.isFinite(d.getTime()))return "";const p=Object.fromEntries(dayFmt.formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
const normalize=v=>String(v??"").trim().toLowerCase();
const cents=v=>{if(v===null||v===undefined||v==="")return null;const n=Number(v);return Number.isFinite(n)&&n>=0?Math.round(n*100):null;};
const fmt=n=>n===null?"—":money.format(n/100);
const paid=v=>["paid","succeeded"].includes(normalize(v));
const done=j=>["completed","delivered"].includes(normalize(j.status))||["completed","delivered"].includes(normalize(j.driver_workflow_status));
const isTest=j=>String(j.customer_name||"").startsWith("TEST JOB — DO NOT DISPATCH")||String(j.special_instructions||"").includes("[TEST JOB]");
const cancelled=j=>["cancelled","canceled","void","test"].includes(normalize(j.status));
const openInvoice=i=>["unpaid","pending","overdue","open","sent","invoiced"].includes(normalize(i.payment_status));
function periodStart(period,today){
 const d=new Date(today+"T00:00:00Z");
 if(period==="week")d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
 if(period==="month")d.setUTCDate(1);
 if(period==="year"){d.setUTCMonth(0,1);}
 return d.toISOString().slice(0,10);
}
function summarize(jobs,payments,invoices,period,today){
 const start=periodStart(period,today),inPeriod=v=>{const d=dayKey(v);return !!d&&d>=start&&d<=today;};
 const eligible=jobs.filter(j=>!isTest(j)&&!cancelled(j)&&done(j)&&inPeriod(j.completed_at));
 const costs=eligible.map(j=>cents(j.driver_pay)),charges=eligible.map(j=>cents(j.customer_charge)??cents(j.approved_price));
 const sum=a=>a.reduce((n,v)=>n+v,0);
 const cost=costs.includes(null)?null:sum(costs),billed=charges.includes(null)?null:sum(charges);
 const margin=cost===null||billed===null?null:billed-cost;
 const paidJobCharges=eligible.filter(j=>paid(j.payment_status)).map(j=>cents(j.customer_charge)??cents(j.approved_price));
 const markedPaid=paidJobCharges.includes(null)?null:sum(paidJobCharges);
 const recorded=payments.filter(p=>paid(p.payment_status)&&inPeriod(p.created_at));
 const amounts=recorded.map(p=>cents(p.amount));
 const revenue=payments.length===0||amounts.includes(null)?null:sum(amounts);
 const balances=invoices.filter(openInvoice).map(i=>cents(i.amount));
 const outstanding=invoices.length===0||balances.includes(null)?null:sum(balances);
 const ledgerIds=new Set(payments.filter(p=>paid(p.payment_status)).map(p=>p.quote_id));
 const unreconciled=jobs.filter(j=>!isTest(j)&&paid(j.payment_status)&&!ledgerIds.has(j.id)).length;
 return {start,cost,billed,margin,revenue,markedPaid,outstanding,unreconciled,recorded,completed:eligible.length};
}
let period="week",jobs=[],payments=[],invoices=[],loading=false;
async function allRows(table,fields){
 const rows=[];for(let from=0;;from+=500){const {data,error}=await db.from(table).select(fields).order("id",{ascending:true}).range(from,from+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)return rows;}
}
function row(text,value){const r=document.createElement("div");r.className="transaction";const left=document.createElement("span");left.textContent=text;const right=document.createElement("strong");right.textContent=value;r.append(left,right);return r;}
function render(){
 const today=dayKey(new Date()),s=summarize(jobs,payments,invoices,period,today);
 el("periodcaption").textContent=s.start===today?today:s.start+" – "+today+" · Mountain time";
 for(const [id,n] of Object.entries({revenue:s.billed,cost:s.cost,margin:s.margin,outstanding:s.outstanding,costline:s.cost,marginline:s.margin,markedPaid:s.markedPaid,receipts:s.revenue}))el(id).textContent=fmt(n);
 el("receiptStatus").textContent=s.revenue===null?"Payment ledger not reconciled": "Recorded gross payments by payment date";
 el("outstandingNote").textContent=invoices.length?"All open recorded invoices":"Invoice ledger not populated";
 const ratio=n=>s.billed>0&&n!==null?Math.max(0,Math.min(100,n/s.billed*100)):0;
 el("costbar").style.width=ratio(s.cost)+"%";el("marginbar").style.width=ratio(s.margin)+"%";
 el("breaknote").textContent=s.completed+" completed job"+(s.completed===1?"":"s")+" · "+fmt(s.billed)+" in recorded job charges.";
 const notes=[];
 if(!payments.length)notes.push("Payment ledger not populated; job revenue is based on completion date, not payment date.");
 if(s.unreconciled)notes.push(s.unreconciled+" job(s) marked paid need payment reconciliation.");
 if(!invoices.length)notes.push("No saved invoice records yet.");
 notes.push("Fees, refunds and operating expenses are not fully tracked.");
 el("notice").textContent=notes.join(" ");
 const list=el("transactionList");list.replaceChildren();
 const h=document.createElement("h2");h.textContent="Recorded payments";list.append(h);
 if(!s.recorded.length){const p=document.createElement("p");p.className="note";p.textContent="No recorded paid transactions for this period.";list.append(p);}
 const numbers=new Map(jobs.map(j=>[j.id,j.job_number]));
 for(const p of s.recorded.slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))))list.append(row((numbers.get(p.quote_id)||"Payment")+" · "+dayKey(p.created_at),fmt(cents(p.amount))));
}
async function load(){
 if(loading)return;loading=true;el("refresh").disabled=true;el("finance").hidden=true;el("status").hidden=false;el("status").textContent="Loading Finances…";
 try{
 if(!db)throw Error("Connection unavailable.");
 const {data:{user},error}=await db.auth.getUser();if(error||!user){location.replace("/index.html");return;}
 const p=await db.from("profiles").select("role,team_disabled_at").eq("id",user.id).maybeSingle();
 if(p.error||!p.data||p.data.team_disabled_at||!["admin","staff","dispatcher"].includes(normalize(p.data.role)))throw Error("Dispatch access required.");
 const aal=await db.auth.mfa.getAuthenticatorAssuranceLevel();
 if(aal.error||!aal.data)throw Error("Unable to verify sign-in security.");
 if(aal.data.nextLevel==="aal2"&&aal.data.currentLevel!=="aal2"){location.replace("/index.html");return;}
 [jobs,payments,invoices]=await Promise.all([allRows("quotes","id,job_number,customer_name,special_instructions,status,driver_workflow_status,payment_status,customer_charge,approved_price,driver_pay,completed_at"),allRows("payments","id,quote_id,amount,payment_status,created_at"),allRows("invoices","id,amount,payment_status")]);
 render();el("status").hidden=true;el("finance").hidden=false;
 window.dispatchEvent(new CustomEvent("mg-dispatch-ready",{detail:{email:user.email}}));
 }catch(e){el("status").textContent="Unable to load financial figures. "+(e?.message||"Try signing in again.");console.error("Finance overview load failed",e);}
 finally{loading=false;el("refresh").disabled=false;}
}
document.querySelectorAll("[data-period]").forEach(b=>b.addEventListener("click",()=>{period=b.dataset.period;document.querySelectorAll("[data-period]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));render();}));
for(const [button,panel] of [["transactions","transactionList"],["expenses","expenseInfo"]])el(button).addEventListener("click",()=>{const open=el(panel).hidden;el(panel).hidden=!open;el(button).setAttribute("aria-expanded",String(open));});
el("refresh").addEventListener("click",load);
db?.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"){el("finance").hidden=true;location.replace("/index.html");}});
load();
})();
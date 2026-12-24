(() => {
"use strict";
const db=window.mgSupabase;
const livePortal=["portal.migenteexpress.com","mgexportal.netlify.app","main--mgexportal.netlify.app"].includes(location.hostname);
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
 const costs=eligible.map(j=>j.master_contractor_offer_id?(contractorCosts.get(j.id)??null):cents(j.driver_pay)),charges=eligible.map(j=>cents(j.customer_charge)??cents(j.approved_price));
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
function summarizeStripe(rows,period,today){
 const start=periodStart(period,today);
 const relevant=rows.filter(r=>r.transaction_status==="succeeded"&&dayKey(r.created_at)>=start&&dayKey(r.created_at)<=today);
 const charges=relevant.filter(r=>r.transaction_type==="charge"),refunds=relevant.filter(r=>r.transaction_type==="refund");
 const sum=(arr,field)=>arr.reduce((n,r)=>n+Number(r[field]),0);
 const gross=rows.length?sum(charges,"amount_cents"):null;
 const refunded=rows.length?sum(refunds,"amount_cents"):null;
 const fees=rows.length&&!relevant.some(r=>r.fee_cents===null||r.fee_cents===undefined)?sum(relevant,"fee_cents"):null;
 const net=gross===null||fees===null?null:gross-refunded-fees;
 return {gross,refunded,fees,net,relevant};
}
let contractorCosts=new Map();
let period="week",jobs=[],payments=[],invoices=[],stripeRows=[],loading=false,syncing=false,syncCursor=null,syncVerified=0,syncIgnored=0,ledgerReady=false,syncComplete=false;
async function allRows(table,fields){
 const rows=[];for(let from=0;;from+=500){const {data,error}=await db.from(table).select(fields).order("id",{ascending:true}).range(from,from+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)return rows;}
}
function row(text,value){const r=document.createElement("div");r.className="transaction";const left=document.createElement("span");left.textContent=text;const right=document.createElement("strong");right.textContent=value;r.append(left,right);return r;}
function render(){
 const today=dayKey(new Date()),s=summarize(jobs,payments,invoices,period,today);
 el("periodcaption").textContent=s.start===today?today:s.start+" – "+today+" · Mountain time";
 for(const [id,n] of Object.entries({revenue:s.billed,cost:s.cost,margin:s.margin,outstanding:s.outstanding,costline:s.cost,marginline:s.margin,markedPaid:s.markedPaid,receipts:s.revenue}))el(id).textContent=fmt(n);
 const st=summarizeStripe(stripeRows,period,today);
 el("receipts").textContent=fmt(st.gross);
 el("receiptStatus").textContent=st.gross===null?"Stripe ledger not populated":"Verified Stripe charges · transaction date";
 for(const [id,value] of Object.entries({stripeFees:st.fees,stripeRefunds:st.refunded,stripeNet:st.net}))el(id).textContent=fmt(value);
 el("stripeSync").disabled=syncing||!ledgerReady;
 el("stripeSync").textContent=syncing?"Reconciling…":syncCursor?"Continue Stripe scan":livePortal?"Sync Stripe":"Check Stripe (read-only)";
 el("stripeState").textContent=!ledgerReady?"Stripe ledger unavailable.":syncComplete?(livePortal?"Historical scan completed in this session.":"Read-only Stripe scan complete.") :stripeRows.length?"Verified Stripe entries saved. Sync to check for changes.":"No Stripe entries imported yet.";
 el("outstandingNote").textContent=invoices.length?"All open recorded invoices":"Invoice ledger not populated";
 const ratio=n=>s.billed>0&&n!==null?Math.max(0,Math.min(100,n/s.billed*100)):0;
 el("costbar").style.width=ratio(s.cost)+"%";el("marginbar").style.width=ratio(s.margin)+"%";
 el("breaknote").textContent=s.completed+" completed job"+(s.completed===1?"":"s")+" · "+fmt(s.billed)+" in recorded job charges.";
 const notes=[];
 if(!stripeRows.length)notes.push("Stripe ledger not populated; job revenue is based on completion date, not payment date.");
 const verifiedJobs=new Set(stripeRows.filter(r=>r.transaction_type==="charge"&&r.transaction_status==="succeeded").map(r=>r.quote_id));
 const unreconciled=jobs.filter(j=>!isTest(j)&&paid(j.payment_status)&&!verifiedJobs.has(j.id)).length;
 if(unreconciled)notes.push(unreconciled+" job(s) marked paid lack a linked verified Stripe charge; they may have been paid outside Stripe.");
 if(!invoices.length)notes.push("No saved invoice records yet.");
 if(jobs.some(j=>j.master_contractor_offer_id&&done(j)&&!contractorCosts.has(j.id)))notes.push("Some contractor delivery costs are not approved or are on hold. Affected delivery labor cost and margin totals are withheld rather than treating contractor compensation as zero.");
 if(contractorCosts.size)notes.push("Approved and recorded-paid contractor costs are included in delivery labor costs; cancelled-job claims and operating expenses are not included.");
 notes.push("Stripe figures exclude payouts, disputes, non-Stripe payments and operating expenses. Incomplete sync may omit transactions; this is not net profit.");
 el("notice").textContent=notes.join(" ");
 const list=el("transactionList");list.replaceChildren();
 const h=document.createElement("h2");h.textContent="Verified Stripe transactions";list.append(h);
 if(!st.relevant.length){const p=document.createElement("p");p.className="note";p.textContent="No verified Stripe transactions recorded for this period.";list.append(p);}
 const numbers=new Map(jobs.map(j=>[j.id,j.job_number]));
 for(const r of st.relevant.slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))))list.append(row((numbers.get(r.quote_id)||r.job_number||"Job")+" · "+(r.transaction_type==="refund"?"Refund":"Payment")+" · "+dayKey(r.created_at)+(r.fee_cents==null?" · fee pending":" · fee "+fmt(Number(r.fee_cents))),fmt((r.transaction_type==="refund"?-1:1)*Number(r.amount_cents))));
 if(s.recorded.length){const h2=document.createElement("h2");h2.textContent="Legacy payment records (not added to Stripe totals)";list.append(h2);for(const p of s.recorded)list.append(row((numbers.get(p.quote_id)||"Payment")+" · "+dayKey(p.created_at),fmt(cents(p.amount))));}

}
async function load(){
 if(loading||syncing)return;loading=true;el("refresh").disabled=true;el("finance").hidden=true;el("status").hidden=false;el("status").textContent="Loading Finances…";
 try{
 if(!db)throw Error("Connection unavailable.");
 const {data:{user},error}=await db.auth.getUser();if(error||!user){location.replace("/index.html");return;}
 const p=await db.from("profiles").select("role,team_disabled_at").eq("id",user.id).maybeSingle();
 if(p.error||!p.data||p.data.team_disabled_at||!["admin","staff","dispatcher"].includes(normalize(p.data.role)))throw Error("Dispatch access required.");
 const aal=await db.auth.mfa.getAuthenticatorAssuranceLevel();
 if(aal.error||!aal.data)throw Error("Unable to verify sign-in security.");
 if(aal.data.nextLevel==="aal2"&&aal.data.currentLevel!=="aal2"){location.replace("/index.html");return;}
 [jobs,payments,invoices]=await Promise.all([allRows("quotes","id,job_number,customer_name,special_instructions,status,driver_workflow_status,payment_status,customer_charge,approved_price,driver_pay,completed_at,master_contractor_offer_id"),allRows("payments","id,quote_id,amount,payment_status,created_at"),allRows("invoices","id,amount,payment_status")]);
 contractorCosts=new Map();
 try{const ids=jobs.filter(j=>j.master_contractor_offer_id&&done(j)).map(j=>j.id);const {data}=await db.auth.getSession();for(let i=0;i<ids.length;i+=200){const r=await fetch("/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify({action:"admin_finance_costs",quote_ids:ids.slice(i,i+200)}),cache:"no-store"});const result=await r.json();if(!r.ok||!result.ok)throw Error("Contractor cost reconciliation unavailable");for(const row of result.rows||[]){const value=cents(row.amount);if(value!==null)contractorCosts.set(row.quote_id,value);}}}catch(e){contractorCosts.clear();}
 try{stripeRows=await readStripeRows();ledgerReady=true;}catch(e){ledgerReady=false;stripeRows=[];console.warn("Stripe ledger unavailable",e?.code||"unknown");}
 render();el("status").hidden=true;el("finance").hidden=false;
 window.dispatchEvent(new CustomEvent("mg-dispatch-ready",{detail:{email:user.email}}));
 }catch(e){el("status").textContent="Unable to load financial figures. "+(e?.message||"Try signing in again.");console.error("Finance overview load failed",e);}
 finally{loading=false;el("refresh").disabled=false;}
}
async function readStripeRows(){
 const rows=[];for(let from=0;;from+=500){const {data,error}=await db.from("mg_stripe_transactions").select("stripe_id,quote_id,job_number,transaction_type,amount_cents,fee_cents,transaction_status,created_at,verified_at").order("stripe_id",{ascending:true}).range(from,from+499);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<500)return rows;}
}
async function syncStripe(){
 if(syncing||!ledgerReady)return;
 if(!syncCursor){syncVerified=0;syncIgnored=0;syncComplete=false;}
 syncing=true;render();const message=el("stripeProgress");
 try{
  const {data,error}=await db.auth.getSession();if(error||!data?.session?.access_token)throw Error("Sign in again to sync Stripe.");
  // Bound each interactive run; another click continues from the exact next cursor.
  for(let i=0;i<8;i++){
   message.textContent="Checking Stripe · "+syncVerified+" verified records so far…";
   const response=await fetch("/.netlify/functions/stripe-finance-sync",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+data.session.access_token},body:JSON.stringify({write:livePortal,cursor:syncCursor})});
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||"Stripe reconciliation failed.");
   syncVerified+=Number(result.verified||0);syncIgnored+=Number(result.ignored||0);syncCursor=result.next_cursor||null;
   if(!syncCursor){syncComplete=true;break;}
  }
  stripeRows=await readStripeRows();
  message.textContent=syncComplete?(livePortal?"Scan complete · ":"Read-only scan complete · ")+syncVerified+" verified record checks, "+syncIgnored+" unpaid or unlinked sessions skipped. No charges or refunds were made.":"Batch complete · "+syncVerified+" verified record checks. Select Continue Stripe sync to finish.";
 }catch(e){message.textContent=e.message||"Sync failed. Try again.";try{stripeRows=await readStripeRows();}catch(_){}}
 finally{syncing=false;render();}
}
el("stripeSync").addEventListener("click",syncStripe);
document.querySelectorAll("[data-period]").forEach(b=>b.addEventListener("click",()=>{period=b.dataset.period;document.querySelectorAll("[data-period]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));render();}));
for(const [button,panel] of [["transactions","transactionList"],["expenses","expenseInfo"]])el(button).addEventListener("click",()=>{const open=el(panel).hidden;el(panel).hidden=!open;el(button).setAttribute("aria-expanded",String(open));});
el("refresh").addEventListener("click",load);
db?.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"){el("finance").hidden=true;location.replace("/index.html");}});
load();
})();
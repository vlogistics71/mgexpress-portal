(() => {
"use strict";
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;if(["Manage contractor","View contractor","Approve","+ Link driver","Mark reviewed","Email sign-in link","View payout planning"].includes(text))b.classList.add("mc-primary");if(["Revoke approval","Unlink","Revoke portal access"].includes(text))b.classList.add("mc-danger");return b;};
let auth,data={contractors:[],roster:[],drivers:[],can_edit:false},busy=false;
const mc=c=>"MC-"+String(c.contractor_number);
const linked=c=>data.roster.filter(r=>r.contractor_id===c.id&&r.active);
const eligible=c=>c.status==="active"&&c.insurance_verified&&c.insurance_expires&&c.insurance_expires>=new Date().toISOString().slice(0,10);
const driverBy=id=>data.drivers.find(d=>d.id===id);
const approved=c=>linked(c).filter(r=>r.approved&&driverBy(r.driver_id)?.active);
async function api(action,extra={}){
 const r=await fetch("/.netlify/functions/master-contractors",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,...extra}),cache:"no-store"});
 const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Request failed.");return j;
}
function render(){
 const active=data.contractors.filter(eligible);
 $("mc-active").textContent=active.length;$("mc-pending").textContent=data.contractors.filter(c=>c.status==="pending").length;
 $("mc-drivers").textContent=active.reduce((n,c)=>n+approved(c).length,0);$("mc-markets").textContent=new Set(active.map(c=>c.market.toLowerCase()+","+c.state)).size;
 const q=$("mc-search").value.toLowerCase().trim(),filter=$("mc-filter").value;
 const rows=data.contractors.filter(c=>(!filter||c.status===filter)&&[mc(c),c.company_name,c.owner_name,c.market,c.state].some(x=>String(x||"").toLowerCase().includes(q)));
 const list=$("mc-list");list.replaceChildren();
 const count=$("mc-count");if(count)count.textContent=rows.length===data.contractors.length?rows.length+" fleet partner"+(rows.length===1?"":"s"):rows.length+" of "+data.contractors.length;
 if(!rows.length){
  const empty=el("div",undefined,"mc-empty-state");
  const mark=el("div",undefined,"mc-empty-icon");mark.setAttribute("aria-hidden","true");mark.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20v-3a6 6 0 0 1 12 0v3M21 20v-3a5 5 0 0 0-4-5"/><circle cx="9" cy="7" r="3"/><path d="M16 4a3 3 0 0 1 0 6"/></svg>';
  empty.append(mark,el("h3",data.contractors.length?"No matching contractors":"No contractors yet"),el("p",data.contractors.length?"Try a different search or status.":data.can_edit?"Add your first fleet partner to manage their onboarding and driver roster.":"Fleet partners will appear here once added by dispatch."));
  if(data.contractors.length)empty.append(button("Clear filters",()=>{$("mc-search").value="";$("mc-filter").value="";render();}));
  list.append(empty);
 }
 for(const c of rows){
  const card=el("article",undefined,"mc-card"),top=el("div",undefined,"mc-card-top"),state=el("span",c.status==="active"&&!eligible(c)?"Insurance review":c.status,"mc-state");state.dataset.state=eligible(c)?"active":c.status==="inactive"?"inactive":"pending";top.append(el("strong",mc(c)),state);card.append(top,el("h2",c.company_name),el("p",c.market+", "+c.state));
  const dl=el("dl");for(const [k,v] of [["Fleet drivers",linked(c).length],["Approved drivers",approved(c).length],["Negotiated payout",Number(c.payout_percent).toFixed(2).replace(/\.00$/,"")+"%"],["Insurance",c.insurance_verified?(c.insurance_expires||"Date required"):"Not verified"]])dl.append(el("dt",k),el("dd",String(v)));
  card.append(dl,button(data.can_edit?"Manage contractor":"View contractor",()=>open(c)));list.append(card);
 }
}
async function load(){data=await api("list");$("mc-workspace").hidden=false;$("mc-add").hidden=!data.can_edit;$("mc-status").textContent=data.can_edit?"":"Read-only access";render();}
function open(c=null){
 const editable=data.can_edit,dialog=$("mc-dialog"),root=$("mc-dialog-content");root.replaceChildren();$("mc-dialog-status").textContent="";$("mc-dialog-title").textContent=c?mc(c)+" · "+c.company_name:"New master contractor";
 const f=el("form"),grid=el("div",undefined,"mc-form-grid");f.append(grid);const fields={};
 function field(key,label,type="text",opts={}){
  const wrap=el("label",label,opts.full?"mc-full":undefined),input=el(type==="select"?"select":type==="textarea"?"textarea":"input");input.name=key;
  if(type==="select")for(const [value,title] of opts.options){const option=el("option",title);option.value=value;input.append(option);}else if(type!=="textarea")input.type=type;
  if(type==="checkbox"){wrap.className="mc-check mc-full";wrap.replaceChildren(input,el("span",label));input.checked=c?.[key]===true;}
  else{input.value=c?.[key]??opts.default??"";wrap.append(input);}
  input.disabled=!editable;if(opts.required)input.required=true;if(opts.max)input.maxLength=opts.max;if(opts.min!==undefined)input.min=opts.min;if(opts.maxNumber)input.max=opts.maxNumber;if(opts.step)input.step=opts.step;fields[key]=input;grid.append(wrap);return input;
 }
 field("company_name","Company name","text",{required:true,max:160});field("owner_name","Owner / contact","text",{required:true,max:160});field("email","Business email","email",{required:true,max:200});field("phone","Business phone","tel",{max:40});field("market","Market / city","text",{required:true,max:100,default:"Denver"});field("state","State (2-letter code)","text",{required:true,max:2,default:"CO"});field("service_area","Service area / capabilities","textarea",{full:true,max:500});field("payout_percent","Negotiated payout (%)","number",{required:true,min:"0.01",maxNumber:"100",step:"0.01"});field("status","Status","select",{default:"pending",options:c?[["pending","Pending"],["active","Active"],["inactive","Inactive"]]:[["pending","Pending"]]});
 grid.append(el("h3","Onboarding verification","mc-full"));field("w9_verified","W-9 reviewed","checkbox");field("insurance_verified","Insurance coverage reviewed","checkbox");field("insurance_expires","Insurance expires","date");field("agreement_verified","Signed contractor agreement reviewed","checkbox");field("notes","Internal notes (no sensitive IDs or bank details)","textarea",{full:true,max:2000});
 grid.append(el("p","Activation requires verified W-9, signed agreement and current insurance. Portal invitations are managed separately. See Contractor Payroll for settlement availability.","mc-note mc-full"));
 if(editable){const save=el("button",c?"Save changes":"Create contractor","mc-primary mc-full");save.type="submit";grid.append(save);f.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;save.disabled=true;try{const record=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.type==="checkbox"?v.checked:v.value]));const r=await api(c?"update":"create",{id:c?.id,version:c?.updated_at,record});await load();open(r.contractor);}catch(e){$("mc-dialog-status").textContent=e.message;}finally{busy=false;save.disabled=false;}};}
 root.append(f);
 if(c){const roster=el("section");roster.append(el("h3","Driver roster"),el("p","Link existing active driver records. Roster approval does not change their existing direct-driver access, job assignments or payments."));
 for(const r of linked(c)){const d=driverBy(r.driver_id),row=el("div",undefined,"mc-roster-row");row.append(el("span",(d?.full_name||"Driver unavailable")+" · "+(r.approved?"Approved":"Pending")+(d?.active?"":" · Inactive driver")));
 if(editable){const change=async(active,approved)=>{if(busy)return;busy=true;try{await api("roster_update",{id:c.id,roster_id:r.id,active,approved});await load();open(data.contractors.find(x=>x.id===c.id));}catch(e){$("mc-dialog-status").textContent=e.message;}finally{busy=false;}};
 row.append(button(r.approved?"Revoke approval":"Approve",()=>change(true,!r.approved)),button("Unlink",()=>{if(confirm("Remove this roster link? Existing driver account remains unchanged."))change(false,false);}));}
 roster.append(row);}
 if(editable&&c.status!=="inactive"){const select=el("select");select.setAttribute("aria-label","Select driver to link");const empty=el("option","Select existing driver");empty.value="";select.append(empty);const occupied=new Set(data.roster.filter(r=>r.active).map(r=>r.driver_id));for(const d of data.drivers.filter(d=>d.active&&!occupied.has(d.id))){const o=el("option",d.full_name||"Unnamed driver");o.value=d.id;select.append(o);}
 roster.append(select,button("+ Link driver",async()=>{if(!select.value||busy)return;busy=true;try{await api("roster_add",{id:c.id,driver_id:select.value});await load();open(data.contractors.find(x=>x.id===c.id));}catch(e){$("mc-dialog-status").textContent=e.message;}finally{busy=false;}}));}
 root.append(roster);
 if(editable){
  const access=el("section");access.append(el("h3","Contractor portal"),el("p","Invite only after confirming the registered business email and onboarding. Issuing a new link ends the previous session."));
  const status=el("p","Check portal access to manage sign-in links and new driver requests.");status.setAttribute("role","status");
  const requests=el("div");
  async function portal(action,extra={}){
   const response=await fetch("/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,contractor_id:c.id,...extra}),cache:"no-store"});
   const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||"Portal request failed.");return result;
  }
  async function reloadAccess(){
   const result=await portal("admin_status");if(!access.isConnected)return;
   status.textContent=result.access?.enabled?"Access enabled. Links and sessions expire automatically.":"Portal access not enabled.";
   requests.replaceChildren();requests.append(el("h3","Driver requests"));
   if(!result.requests?.length)requests.append(el("p","No requests."));
   for(const item of result.requests||[]){
    const row=el("div",undefined,"mc-roster-row");
    row.append(el("span",item.full_name+" · "+item.email+" · "+item.vehicle_type+" · "+item.status));
    if(item.status==="pending")row.append(button("Mark reviewed",()=>run(async()=>{if(!confirm("Mark this request reviewed? This does not create or approve a driver account."))return;await portal("admin_review",{request_id:item.id});await reloadAccess();})));
    requests.append(row);
   }
  }
  async function run(fn){if(busy)return;busy=true;try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;}}
  access.append(status,button("Check portal access",()=>run(reloadAccess)));
  if(eligible(c))access.append(button("Email sign-in link",()=>run(async()=>{if(!confirm("Email a private, 30-minute sign-in link to "+c.email+"? This ends any previous session."))return;const result=await portal("admin_invite");await reloadAccess();status.textContent="Sign-in link email accepted for "+result.sent_to+".";}),"mc-primary"));
  access.append(button("Revoke portal access",()=>run(async()=>{if(!confirm("Revoke this contractor’s portal access and sign-in links?"))return;await portal("admin_revoke");await reloadAccess();})),requests);
  root.append(access);
  const payout=el("section");
  payout.append(el("h3","Contractor payouts"),el("p","Offer planning only. Open Contractor Payroll for approved and paid statements."));
  const payoutRows=el("div");
  payout.append(button("View payout planning",()=>run(async()=>{
   const result=await portal("admin_payout_planning");
   const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
   const rows=result.rows||[],planned=rows.filter(r=>r.status==="planned").reduce((n,r)=>n+Math.round(Number(r.amount)*100),0)/100;
   payoutRows.replaceChildren(el("p","Proposed: "+money(planned)+" · Offer planning only"));
   if(!rows.length)payoutRows.append(el("p","No planned contractor payouts yet."));
   for(const row of rows)payoutRows.append(el("p",String(row.job_number||"Job")+" · "+money(row.amount)+" · "+(({planned:"Proposed, not earned",in_progress:"Dispatched, not earned",completion_review:"Completed, awaiting settlement review",hold:"On hold",void:"Void"})[row.status]||"Review required")));
  })),payoutRows);
  root.append(payout);
 }
 }
 if(!dialog.open)dialog.showModal();
}
$("mc-add").onclick=()=>open();$("mc-close").onclick=()=>$("mc-dialog").close();$("mc-search").oninput=render;$("mc-filter").onchange=render;
async function init(){
 // Preview is isolated, displays no real business records and cannot write.
 if(location.hostname.startsWith("deploy-preview-")){
  $("mc-status").textContent="Isolated design preview — no live contractor data or changes.";
  data={contractors:[{id:"demo",contractor_number:101,company_name:"Example Denver Fleet",owner_name:"Example Owner",email:"example@example.com",market:"Denver",state:"CO",payout_percent:56,status:"pending",w9_verified:false,insurance_verified:false,agreement_verified:false}],roster:[],drivers:[],can_edit:false};
  $("mc-workspace").hidden=false;render();return;
 }
 try{auth=await window.MG_AUTH.requireDispatch();if(!auth)return;await load();}catch(e){$("mc-status").textContent=e.message||"Unable to load contractor management.";}
}
init();
})();
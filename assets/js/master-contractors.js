(() => {
"use strict";
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,cls)=>{const b=el("button",text,cls);b.type="button";b.onclick=fn;if(["Manage contractor","View contractor","Approve","+ Link driver","Mark reviewed","Email sign-in link","View payout planning"].includes(text))b.classList.add("mc-primary");if(["Revoke approval","Unlink","Revoke portal access"].includes(text))b.classList.add("mc-danger");return b;};
let auth,data={contractors:[],roster:[],drivers:[],can_edit:false},busy=false;
const mc=c=>"MC-"+String(c.contractor_number);
const linked=c=>data.roster.filter(r=>r.contractor_id===c.id&&r.active);
const verified=c=>c.w9_verified===true&&c.insurance_verified===true&&c.agreement_verified===true&&c.insurance_expires&&c.insurance_expires>=new Date().toISOString().slice(0,10);
const eligible=c=>c.status==="active"&&verified(c);
const displayStatus=c=>eligible(c)?"active":"inactive";
const driverBy=id=>data.drivers.find(d=>d.id===id);
const approved=c=>linked(c).filter(r=>r.approved&&driverBy(r.driver_id)?.active);
async function api(action,extra={}){
 const r=await fetch("/.netlify/functions/master-contractors",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,...extra}),cache:"no-store"});
 const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Request failed.");return j;
}
let tab="contractors",jobs=null,jobsLimited=false,jobError=false,loading=false;
const jobCount=id=>jobs===null?"—":String(jobs.filter(j=>j.contractor_id===id).length)+(jobsLimited?"+":"");
const marketKey=c=>String(c.market||"").trim().toLowerCase()+","+c.state;
function render(){
 const active=data.contractors.filter(eligible);
 $("mc-active").textContent=active.length;$("mc-pending").textContent=data.contractors.filter(c=>!eligible(c)).length;
 $("mc-drivers").textContent=active.reduce((n,c)=>n+approved(c).length,0);$("mc-markets").textContent=new Set(active.map(marketKey)).size;
 const stateSelect=$("mc-state-filter"),selectedState=stateSelect.value;
 stateSelect.replaceChildren();
 for(const code of ["",...new Set(data.contractors.map(c=>c.state).filter(Boolean).sort())]){
  const option=el("option",code||"All states");option.value=code;stateSelect.append(option);
 }
 stateSelect.value=selectedState;
 const q=$("mc-search").value.toLowerCase().trim(),filter=$("mc-filter").value,state=stateSelect.value;
 $("mc-status-filter-label").hidden=tab!=="contractors";
 $("mc-search").placeholder=tab==="jobs"?"Job number, contractor or driver":tab==="markets"?"City or state":"Company, MC number or market";
 const matches=(...values)=>values.some(x=>String(x||"").toLowerCase().includes(q));
 const list=$("mc-list");list.replaceChildren();list.dataset.view=tab;
 const count=$("mc-count"),title=$("mc-directory-title");
 for(const btn of document.querySelectorAll("[data-mc-tab]"))btn.setAttribute("aria-pressed",String(btn.dataset.mcTab===tab));
 const empty=(heading,copy)=>{const box=el("div",undefined,"mc-empty-state");box.append(el("h3",heading),el("p",copy));list.append(box);return box;};
 const metric=(label,value)=>{const box=el("div",undefined,"mc-command-metric");box.append(el("small",label),el("strong",String(value)));return box;};
 const makeRow=(name,subtitle,stateLabel)=>{const card=el("article",undefined,"mc-command-card"),identity=el("div",undefined,"mc-command-identity");identity.append(el("h3",name),el("p",subtitle));card.append(identity);if(stateLabel)card.dataset.state=stateLabel;return card;};
 if(tab==="contractors"){
  title.textContent="Fleet partners";
  const rows=data.contractors.filter(c=>(!state||c.state===state)&&(!filter||displayStatus(c)===filter)&&matches(mc(c),c.company_name,c.owner_name,c.market,c.state));
  count.textContent=rows.length+" of "+data.contractors.length+" partners";
  if(!rows.length){
   const box=empty(data.contractors.length?"No matching contractors":"No contractors yet",data.contractors.length?"Try another search or filter.":"Add your first fleet partner to get started.");
   if(data.contractors.length)box.append(button("Clear filters",()=>{$("mc-search").value="";$("mc-filter").value="";$("mc-state-filter").value="";render();}));
  }
  for(const c of rows){
   const status=displayStatus(c);
   const card=makeRow(c.company_name,mc(c)+" · "+c.market+", "+c.state,status);
   const tag=el("span",c.status==="active"&&!eligible(c)?"Inactive · review required":status,"mc-state");tag.dataset.state=status;card.firstChild.append(tag);
   const stats=el("div",undefined,"mc-command-metrics");stats.append(metric("Fleet drivers",linked(c).length),metric("Active deliveries",jobCount(c.id)),metric("Payout",Number(c.payout_percent).toFixed(2).replace(/\.00$/,"")+"%"));card.append(stats);
   const manage=button(data.can_edit?"Manage contractor":"View contractor",()=>open(c),"mc-command-manage");card.append(manage);card.onclick=e=>{if(!e.target.closest("button,a,input,select"))open(c);};list.append(card);
  }
 }else if(tab==="jobs"){
  title.textContent="Active contractor jobs";
  const rows=(jobs||[]).filter(j=>{const c=data.contractors.find(c=>c.id===j.contractor_id);return (!state||(c?.state||j.pickup_state)===state)&&matches(j.job_number,c?.company_name,c?.market,driverBy(j.assigned_driver_id)?.full_name,j.pickup_city,j.status);});
  count.textContent=jobs===null?"Unavailable":rows.length+(jobsLimited?"+":"")+" active";
  if(jobs===null)empty("Job summary unavailable",jobError?"Refresh to retry. Counts are not assumed to be zero.":"Loading contractor jobs…");
  else if(!rows.length)empty("No active contractor jobs","Dispatched contractor deliveries will appear here.");
  for(const j of rows){
   const c=data.contractors.find(c=>c.id===j.contractor_id),card=makeRow(j.job_number||"Delivery",c?.company_name||"Contractor","active");
   const stats=el("div",undefined,"mc-command-metrics");stats.append(metric("Driver",driverBy(j.assigned_driver_id)?.full_name||"Not available"),metric("Progress",String(j.driver_workflow_status||j.status||"Assigned").replaceAll("_"," ")),metric("Pickup market",[j.pickup_city,j.pickup_state].filter(Boolean).join(", ")));card.append(stats);list.append(card);
  }
 }else{
  title.textContent="Registered markets";
  const groups=new Map();
  for(const c of data.contractors){const key=marketKey(c);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(c);}
  const rows=[...groups.values()].filter(g=>(!state||g[0].state===state)&&matches(g[0].market,g[0].state));
  count.textContent=rows.length+" markets";
  if(!rows.length)empty("No markets found","Markets appear when a fleet partner is registered.");
  for(const group of rows){
   const c=group[0],current=group.filter(eligible),card=makeRow(c.market+", "+c.state,current.length?"Active market":"Onboarding / inactive",current.length?"active":"pending");
   const stats=el("div",undefined,"mc-command-metrics");stats.append(metric("Active contractors",current.length),metric("Approved drivers",current.reduce((n,x)=>n+approved(x).length,0)),metric("Active deliveries",jobs===null?"—":String(jobs.filter(j=>group.some(x=>x.id===j.contractor_id)).length)+(jobsLimited?"+":"")));card.append(stats);
   card.append(button("View contractors",()=>{tab="contractors";$("mc-state-filter").value=c.state;$("mc-filter").value="";$("mc-search").value=c.market;render();},"mc-command-manage"));list.append(card);
  }
 }
}
async function load(){
 if(loading)return;loading=true;$("mc-refresh").disabled=true;
 try{data=await api("list");$("mc-workspace").hidden=false;$("mc-add").hidden=!data.can_edit;
  jobs=null;jobError=false;jobsLimited=false;render();
  try{const result=await api("active_jobs");jobs=result.jobs;jobsLimited=Boolean(result.limited);}catch{jobError=true;}
  $("mc-status").textContent=[data.can_edit?"":"Read-only access",jobError?"Active job summary unavailable; refresh to retry.":jobsLimited?"Active job summary limited to 1,000 records.":""].filter(Boolean).join(" · ");render();
 }finally{loading=false;$("mc-refresh").disabled=false;}
}
function open(c=null){
 const editable=data.can_edit,dialog=$("mc-dialog"),root=$("mc-dialog-content");root.replaceChildren();$("mc-dialog-status").textContent="";$("mc-dialog-title").textContent=c?mc(c)+" · "+c.company_name:"New master contractor";
 const footer=$("mc-dialog-actions");footer.replaceChildren();footer.hidden=!editable;
 dialog.scrollTop=0;root.scrollTop=0;
 const f=el("form",undefined,"mc-compact-editor");f.id="mc-contractor-form";const fields={};
 const panels=el("div",undefined,"mc-editor-panels");f.append(panels);
 function section(title,cls=""){
  const panel=el("section",undefined,"mc-editor-section "+cls);
  panel.append(el("h3",title,"mc-section-title"));
  const grid=el("div",undefined,"mc-form-grid");panel.append(grid);panels.append(panel);return grid;
 }
 const business=section("Business information","mc-business-section");
 const market=section("Market & compensation","mc-market-section");
 const verification=section("Onboarding verification","mc-verification-section mc-full");
 const optional=el("details",undefined,"mc-editor-optional mc-full");
 const optionalTitle=el("summary","Service area & additional notes");optionalTitle.append(el("span","Optional","mc-optional-label"));
 const extra=el("div",undefined,"mc-form-grid");optional.append(optionalTitle,extra);panels.append(optional);
 optional.open=Boolean(c?.service_area||c?.notes);
 function field(grid,key,label,type="text",opts={}){
  const wrap=el("label",label,opts.full?"mc-full":undefined),input=el(type==="select"?"select":type==="textarea"?"textarea":"input");input.name=key;
  if(type==="select")for(const [value,title] of opts.options){const option=el("option",title);option.value=value;input.append(option);}else if(type!=="textarea")input.type=type;
  if(type==="checkbox"){wrap.className="mc-check"+(opts.full?" mc-full":"");wrap.replaceChildren(input,el("span",label));input.checked=c?.[key]===true;}
  else{input.value=c?.[key]??opts.default??"";wrap.append(input);}
  input.disabled=!editable;if(opts.required)input.required=true;if(opts.max)input.maxLength=opts.max;if(opts.min!==undefined)input.min=opts.min;if(opts.maxNumber)input.max=opts.maxNumber;if(opts.step)input.step=opts.step;if(opts.placeholder)input.placeholder=opts.placeholder;if(opts.autocomplete)input.autocomplete=opts.autocomplete;fields[key]=input;grid.append(wrap);return input;
 }
 const states=[["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["DC","District of Columbia"],["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],["PA","Pennsylvania"],["RI","Rhode Island"],["SC","South Carolina"],["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"]];
 field(business,"company_name","Company name","text",{required:true,max:160,placeholder:"Company LLC",autocomplete:"organization"});
 field(business,"owner_name","Owner / contact","text",{required:true,max:160,placeholder:"Full name",autocomplete:"name"});
 field(business,"email","Business email","email",{required:true,max:200,placeholder:"name@company.com",autocomplete:"email"});
 field(business,"phone","Business phone","tel",{max:40,placeholder:"Optional",autocomplete:"tel"});
 field(market,"market","City / market","text",{required:true,max:100,default:"Denver"});
 field(market,"state","State","select",{required:true,default:"CO",options:states.map(([code,name])=>[code,name])});
 const pay=field(market,"payout_percent","Negotiated payout (%)","number",{required:true,min:"0.01",maxNumber:"100",step:"0.01",placeholder:"Enter rate"});
 const statusField=field(market,"status","Status","select",{default:"inactive",options:[["inactive","Inactive"],["active","Active"]]});statusField.value=c?.status==="active"?"active":"inactive";
 if(editable){
  const quick=el("div",undefined,"mc-payout-presets mc-full");quick.append(el("span","Quick payout options","mc-presets-label"));
  const choices=el("div",undefined,"mc-payout-options");choices.setAttribute("role","group");choices.setAttribute("aria-label","Negotiated payout shortcuts");
  const options=[50,55,56,60].map(n=>[n,button(n+"%",()=>{pay.value=String(n);syncPresets();pay.focus();},"mc-preset")]);
  function syncPresets(){for(const [n,b] of options)b.setAttribute("aria-pressed",String(pay.value!==""&&Number(pay.value)===n));}
  for(const [,b] of options)choices.append(b);quick.append(choices);market.append(quick);pay.addEventListener("input",syncPresets);syncPresets();
 }
 field(verification,"w9_verified","W-9 reviewed","checkbox");
 field(verification,"insurance_verified","Insurance verified","checkbox");
 field(verification,"agreement_verified","Signed agreement reviewed","checkbox");
 field(verification,"insurance_expires","Insurance expiration","date");
 field(extra,"service_area","Service area / capabilities","textarea",{full:true,max:500,placeholder:"Coverage and vehicle capabilities"});
 field(extra,"notes","Internal notes (no sensitive IDs or bank details)","textarea",{full:true,max:2000,placeholder:"Optional notes"});
 verification.append(el("p","Save inactive to finish onboarding later, or verify the documents and choose Save & Send Invite to activate and email a sign-in link in one step.","mc-note mc-full"));
 if(editable){
  const cancel=button("Cancel",()=>{if(!busy)dialog.close();},"mc-editor-cancel");
  const save=el("button",c?"Save changes":"Save contractor","mc-editor-save");save.type="submit";save.setAttribute("form",f.id);
  const invite=el("button","Save & Send Invite","mc-primary mc-editor-invite");invite.type="submit";invite.setAttribute("form",f.id);
  footer.append(cancel,save,invite);
  f.onsubmit=async e=>{
   e.preventDefault();if(busy)return;
   const send=e.submitter===invite,record=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.type==="checkbox"?v.checked:v.value]));
   if(send){
    record.status="active";
    if(!verified(record)){$("mc-dialog-status").textContent="Verify the W-9, signed agreement and current insurance before sending an invitation. You can save as inactive instead.";return;}
    if(!confirm("Save and activate this contractor, then email a private 30-minute sign-in link to "+record.email.trim()+"? This ends any previous portal session."))return;
   }
   busy=true;save.disabled=true;invite.disabled=true;cancel.disabled=true;$("mc-close").disabled=true;$("mc-dialog-status").textContent="";
   let saved=null,message="";
   try{
    const r=await api(c?"update":"create",{id:c?.id,version:c?.updated_at,record});saved=r.contractor;
    if(send){
     try{
      const response=await fetch("/.netlify/functions/contractor-portal",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action:"admin_invite",contractor_id:saved.id}),cache:"no-store"});
      const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||"Invitation request failed.");
      message="Contractor saved. Sign-in link email accepted for "+result.sent_to+".";
     }catch(err){message="Contractor saved. Invitation could not be confirmed: "+(err.message||"Unknown error")+". Use Email sign-in link to retry; do not create another contractor.";}
    }else message="Contractor saved.";
    // Use the returned record even if refreshing the directory fails, to avoid duplicate creation on retry.
    data.contractors=[...data.contractors.filter(x=>x.id!==saved.id),saved];
    try{await load();}catch{message+=" Directory refresh unavailable; refresh when ready.";}
    open(saved);$("mc-dialog-status").textContent=message;
   }catch(err){$("mc-dialog-status").textContent=err.message||"Unable to save contractor.";}
   finally{busy=false;save.disabled=false;invite.disabled=false;cancel.disabled=false;$("mc-close").disabled=false;}
  };
 }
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
$("mc-add").onclick=()=>open();$("mc-close").onclick=()=>$("mc-dialog").close();$("mc-dialog").addEventListener("cancel",e=>{if(busy)e.preventDefault();});$("mc-search").oninput=render;$("mc-filter").onchange=render;$("mc-state-filter").onchange=render;for(const btn of document.querySelectorAll("[data-mc-tab]"))btn.onclick=()=>{tab=btn.dataset.mcTab;$("mc-search").value="";render();};$("mc-refresh").onclick=()=>load().catch(e=>{$("mc-status").textContent=e.message;});
async function init(){
 // Preview is isolated, displays no real business records and cannot write.
 if(location.hostname.startsWith("deploy-preview-")){
  $("mc-status").textContent="Isolated design preview — no live contractor data or changes.";
  data={contractors:[{id:"demo",contractor_number:101,company_name:"Example Denver Fleet",owner_name:"Example Owner",email:"example@example.com",market:"Denver",state:"CO",payout_percent:56,status:"pending",w9_verified:false,insurance_verified:false,agreement_verified:false}],roster:[],drivers:[],can_edit:false};
  $("mc-workspace").hidden=false;jobs=[];render();return;
 }
 try{auth=await window.MG_AUTH.requireDispatch();if(!auth)return;await load();}catch(e){$("mc-status").textContent=e.message||"Unable to load contractor management.";}
}
init();
})();
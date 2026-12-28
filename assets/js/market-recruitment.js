(() => {
"use strict";
const $=id=>document.getElementById(id), el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const preview=location.hostname.startsWith("deploy-preview-");
const stages={new:"New",contacted:"Contacted",reviewing:"Reviewing",ready_for_review:"Ready for review",not_proceeding:"Not proceeding"};
let auth,data,busy=false,previewRecords=[];
const exampleMarkets=[{id:"denver-co",name:"Denver",state:"CO",status:"active"},{id:"phoenix-az",name:"Phoenix",state:"AZ",status:"planning"}];
async function api(action,extra={}){
 if(preview){
  if(action==="list")return {ok:true,markets:exampleMarkets,records:previewRecords,can_edit:true,limited:false};
  if(action==="create"){const record={...extra.record,id:String(Date.now()),stage:"new",updated_at:new Date().toISOString()};previewRecords.unshift(record);return {ok:true,record};}
  if(action==="stage"){const record=previewRecords.find(r=>r.id===extra.id);if(record)record.stage=extra.stage;return {ok:true,record};}
  throw Error("Unknown preview action.");
 }
 const r=await fetch("/.netlify/functions/market-recruitment",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,...extra}),cache:"no-store"});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Recruitment unavailable.");return j;
}
function status(text,error=false){$("status").textContent=text;$("status").className=error?"error":"muted";}
function fields(){const contractor=$("kind").value==="contractor";$("company-wrap").hidden=!contractor;$("fleet-wrap").hidden=!contractor;$("vehicle-wrap").hidden=contractor;$("company").required=contractor;$("company").disabled=!contractor;$("fleet").disabled=!contractor;$("vehicle").disabled=contractor;}
function marketOptions(id,all=false){const select=$(id),current=select.value;select.replaceChildren();if(all){const o=el("option","All markets");o.value="all";select.append(o);}for(const m of data.markets){const o=el("option",m.name+", "+m.state+(m.status==="planning"?" — Planning":""));o.value=m.id;select.append(o);}select.value=[...select.options].some(o=>o.value===current)?current:all?"all":data.markets.some(m=>m.id==="phoenix-az")?"phoenix-az":data.markets[0].id;}
function render(){
 const market=$("filter").value,type=$("type").value,records=data.records.filter(r=>(market==="all"||r.market_id===market)&&(type==="all"||r.kind===type));const current=records.filter(r=>r.stage!=="not_proceeding");const contractors=current.filter(r=>r.kind==="contractor");$("counts").textContent=(data.limited?"Loaded records only · ":"")+contractors.length+" master contractor candidates · "+contractors.reduce((n,r)=>n+Number(r.fleet_size||0),0)+" potential fleet drivers · "+current.filter(r=>r.kind==="driver").length+" independent driver candidates";
 const list=$("records");list.replaceChildren();
 for(const r of records){const m=data.markets.find(m=>m.id===r.market_id);const card=el("article",undefined,"record"),row=el("div",undefined,"row"),info=el("div");info.append(el("h3",r.kind==="contractor"?r.company_name:r.contact_name),el("p",(m?m.name+", "+m.state:"Unknown market")+" · "+(r.kind==="contractor"?r.fleet_size+" fleet drivers · "+r.contact_name:r.vehicle_type.replaceAll("_"," ")),"muted"),el("p",r.email+(r.phone?" · "+r.phone:""),"contact"));row.append(info);const label=el("label","Recruitment stage","stage"),select=el("select");for(const [v,t] of Object.entries(stages)){const o=el("option",t);o.value=v;select.append(o);}select.value=r.stage;select.disabled=busy||!data.can_edit;select.onchange=()=>changeStage(r,select.value);label.append(select);row.append(label);card.append(row);list.append(card);}
 if(!records.length)list.append(el("p","No candidates in this view.","muted"));
}
async function load(){data=await api("list");marketOptions("market");marketOptions("filter",true);if(!$("filter").dataset.initialized){const params=new URLSearchParams(location.search),market=params.get("market"),type=params.get("type");if(data.markets.some(m=>m.id===market)){$("market").value=market;$("filter").value=market;}if(["driver","contractor"].includes(type)){$("kind").value=type;$("type").value=type;}$("filter").dataset.initialized="true";}$("editor").hidden=!data.can_edit;$("workspace").hidden=false;fields();render();status(preview?"Design preview only · use fictional details; records disappear on refresh.":data.can_edit?"Recruitment pipeline · admin access":"Recruitment pipeline · read-only");}
async function changeStage(r,stage){if(busy)return;busy=true;render();try{await api("stage",{id:r.id,version:r.updated_at,stage});await load();status(preview?"Preview stage changed.":"Recruitment stage updated.");}catch(e){status(e.message,true);}finally{busy=false;render();}}
async function save(e){e.preventDefault();if(busy)return;const kind=$("kind").value,record={kind,market_id:$("market").value,contact_name:$("contact").value,company_name:$("company").value,email:$("email").value,phone:$("phone").value,fleet_size:kind==="contractor"?Number($("fleet").value):null,vehicle_type:$("vehicle").value};busy=true;$("save").disabled=true;try{await api("create",{record});$("candidate").reset();fields();await load();status(preview?"Preview candidate saved for this page only.":"Candidate saved. No account or invitation created.");}catch(e){status(e.message,true);}finally{busy=false;$("save").disabled=false;render();}}
async function init(){
 if(!window.matchMedia("(min-width:721px)").matches)return;try{if(!preview){auth=await window.MG_AUTH.requireDispatch();if(!auth)return;}$("kind").onchange=fields;$("filter").onchange=render;$("type").onchange=render;$("candidate").onsubmit=save;$("refresh").onclick=()=>{if(!busy)load().catch(e=>status(e.message,true));};await load();}catch(e){status(e.message||"Recruitment unavailable.",true);}}
init();
})();
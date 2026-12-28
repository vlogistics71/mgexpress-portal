(() => {
"use strict";
const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const cities=["Phoenix","Tempe","Scottsdale","Mesa","Chandler","Glendale"];
const keys={public_quotes_enabled:"Customer quotes",dispatch_enabled:"Driver assignments",contractor_assignment_enabled:"Master contractor assignments",payments_enabled:"Customer payments"};
const preview=location.hostname.startsWith("deploy-preview-");
const sample={ok:true,can_edit:true,markets:[{id:"denver-co",name:"Denver",state:"CO",status:"active",time_zone:"America/Denver",...Object.fromEntries(Object.keys(keys).map(k=>[k,true]))},{id:"phoenix-az",name:"Phoenix",state:"AZ",status:"planning",time_zone:"America/Phoenix",...Object.fromEntries(Object.keys(keys).map(k=>[k,false]))}],draft:{market_id:"phoenix-az",opening_time:"07:00",closing_time:"17:00",service_cities:cities.slice(0,4),updated_at:"2026-12-27T00:00:00Z"}};
let auth,data,busy=false;
function status(message,error=false){$("status").className=error?"error":"";$("status").textContent=message;}
async function api(action,extra={}){
 if(preview){if(action==="list")return structuredClone(sample);if(action==="save"){sample.draft={...extra.record,updated_at:new Date().toISOString()};return {ok:true};}throw Error("Unknown preview action.");}
 const r=await fetch("/.netlify/functions/market-settings",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,...extra}),cache:"no-store"});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Market settings unavailable.");return j;
}
function draw(){
 const m=data.markets.find(m=>m.id===$("market").value);if(!m)return;
 const phoenix=m.id==="phoenix-az",editable=phoenix&&data.can_edit&&!busy;
 $("market-state").textContent=m.status==="planning"?"Planning":"Active";$("market-state").className=m.status==="planning"?"planning":"active";$("zone").textContent=m.time_zone;
 $("opening").value=phoenix?data.draft.opening_time.slice(0,5):"07:00";$("closing").value=phoenix?data.draft.closing_time.slice(0,5):"17:00";$("opening").disabled=$("closing").disabled=!editable;
 $("hours-note").textContent=phoenix?"Proposed daily operating hours. Public booking is not enabled.":"Reference: 7 AM–5 PM public hours; existing Denver rules are unchanged.";
 $("cities").replaceChildren();
 if(phoenix){for(const city of cities){const label=el("label",undefined,"city"),input=el("input");input.type="checkbox";input.value=city;input.checked=data.draft.service_cities.includes(city);input.disabled=!editable;label.append(input,document.createTextNode(city));$("cities").append(label);}}
 else $("cities").append(el("p","Denver metro and surrounding areas — existing coverage."));
 $("controls").replaceChildren();for(const [k,v] of Object.entries(keys)){const row=el("div",undefined,"row control");row.append(el("span",v),el("strong",m[k]===true?"Enabled":"Disabled",m[k]===true?"active":"muted"));$("controls").append(row);}
 $("save").hidden=!phoenix||!data.can_edit;$("save").disabled=!editable;
}
async function load(){
 data=await api("list");const select=$("market"),previous=select.value||new URLSearchParams(location.search).get("market")||"phoenix-az";select.replaceChildren();for(const m of data.markets){const o=el("option",m.name+", "+m.state);o.value=m.id;select.append(o);}select.value=data.markets.some(m=>m.id===previous)?previous:"phoenix-az";draw();$("workspace").hidden=false;
}
async function save(e){
 e.preventDefault();if(busy||!data.can_edit||$("market").value!=="phoenix-az")return;
 const record={market_id:"phoenix-az",opening_time:$("opening").value,closing_time:$("closing").value,service_cities:[...$("cities").querySelectorAll("input:checked")].map(n=>n.value)};
 if(!record.service_cities.length){status("Choose at least one service city.",true);return;}
 busy=true;$("save").disabled=true;
 try{await api("save",{record,version:data.draft.updated_at});await load();status(preview?"Preview settings saved for this page only.":"Phoenix planning settings saved. No operational controls changed.");}
 catch(e){status(e.message,true);}
 finally{busy=false;$("save").disabled=!data.can_edit||$("market").value!=="phoenix-az";if($("market").value==="phoenix-az"&&data.can_edit){$("opening").disabled=$("closing").disabled=false;for(const n of $("cities").querySelectorAll("input"))n.disabled=false;}}
}
async function init(){try{if(matchMedia("(max-width:720px), (hover:none) and (pointer:coarse)").matches)return;if(!preview){auth=await window.MG_AUTH.requireDispatch();if(!auth)return;}$("market").onchange=draw;$("settings").onsubmit=save;await load();status(preview?"Isolated preview · no live changes":"Market planning settings");}catch(e){status(e.message,true);}}
init();
})();
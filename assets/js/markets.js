(() => {
"use strict";
const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
let markets=[];
function validate(config){
 if(config?.version!==1||!Array.isArray(config.markets)||!config.markets.length)throw Error("Invalid market registry.");
 const ids=new Set();
 for(const m of config.markets){
  if(!m||typeof m.id!=="string"||ids.has(m.id)||typeof m.name!=="string"||!/^([A-Z]{2})$/.test(m.state)||!["active","planning"].includes(m.status))throw Error("Invalid market configuration.");
  ids.add(m.id);
  new Intl.DateTimeFormat("en-US",{timeZone:m.timeZone}).format();
  if(m.status==="planning"&&[m.publicQuotesEnabled,m.dispatchEnabled,m.contractorAssignmentEnabled].some(v=>v!==false))throw Error("Unsafe planning market configuration.");
 }
 if(!config.markets.some(m=>m.id===config.defaultMarketId&&m.status==="active"))throw Error("Missing active default market.");
 return config.markets;
}
function draw(){
 const filter=$("market-filter").value;
 const list=$("market-list");list.replaceChildren();
 for(const m of markets.filter(x=>filter==="all"||x.status===filter||x.id===filter)){
  const card=node("article",undefined,"market "+m.status);
  const head=node("div",undefined,"card-head");
  head.append(node("h2",m.name+", "+m.state),node("span",m.status==="active"?"Active":"Planning","status"));
  const label=node("p",m.id==="denver-co"?"Headquarters · Existing operations":"Expansion · Not accepting orders","eyebrow");
  const rows=node("dl");
  const zone=node("span",new Intl.DateTimeFormat("en-US",{timeZone:m.timeZone,hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date()),"clock");
  function row(k,v){const dd=node("dd");dd.append(v instanceof Node?v:document.createTextNode(v));rows.append(node("dt",k),dd);}
  row("Local time",zone);
  row("Coverage",m.serviceCities?.join(", ")||"Existing service area");
  row("Pricing",m.pricingPolicy==="existing-production"?"Existing rates":"Pending approval");
  row("Dispatch",m.status==="active"?"Existing operations":"Not enabled");
  row("Public orders",m.status==="active"?"Existing intake":"Not enabled");
  card.append(head,label,rows);
  const details=node("details");
  details.append(node("summary",m.status==="planning"?"Launch requirements":"Market details"));
  const ul=node("ul");
  for(const text of (m.status==="planning"?["Arizona registration and insurance review","Approve pricing and recruit verified contractors","Test market-specific dispatch, payment and delivery","Owner approval before activation"]:["Current Denver coverage and rates remain unchanged.","Time zone: "+m.timeZone]))ul.append(node("li",text));
  details.append(ul);card.append(details);list.append(card);
 }
 if(!list.children.length)list.append(node("p","No markets match this filter."));
}
async function init(){
 if(!window.matchMedia("(min-width:721px)").matches)return;
 const status=$("market-status");
 try{
  if(location.hostname.startsWith("deploy-preview-")){
   $("market-home").hidden=true;
   status.textContent="Isolated design preview — no live data or actions.";
  }else{
   const auth=await window.MG_AUTH.requireDispatch();
   if(!auth)return;
   status.textContent="Internal planning view · Denver operations unchanged";
  }
  const response=await fetch("/config/markets.json",{cache:"no-store",credentials:"same-origin"});
  if(!response.ok)throw Error("Market registry unavailable.");
  markets=validate(await response.json());
  $("total-markets").textContent=markets.length;
  $("active-markets").textContent=markets.filter(m=>m.status==="active").length;
  $("planning-markets").textContent=markets.filter(m=>m.status==="planning").length;
  const filter=$("market-filter");
  for(const m of markets){const option=node("option",m.name+", "+m.state);option.value=m.id;filter.append(option);}
  const requested=new URLSearchParams(location.search).get("market");
  if(markets.some(m=>m.id===requested))filter.value=requested;
  filter.addEventListener("change",draw);draw();$("market-workspace").hidden=false;
 }catch(e){status.classList.add("error");status.textContent="Unable to open market management. "+(e.message||"Try again.");}
}
init();
})();

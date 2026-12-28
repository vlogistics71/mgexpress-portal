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
const icons={driver:["M1 3h15v13H1z","M16 8h4l3 3v5h-7","M7 19a2 2 0 1 0-4 0 2 2 0 0 0 4 0","M21 19a2 2 0 1 0-4 0 2 2 0 0 0 4 0"],contractor:["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8","M22 21v-2a4 4 0 0 0-3-4","M16 3a4 4 0 0 1 0 8"],pricing:["M12 2v20","M17 5H9a3 3 0 0 0 0 6h6a4 4 0 0 1 0 8H6"],settings:["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6","M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"]};
function icon(key){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");for(const [k,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);for(const d of icons[key]){const p=document.createElementNS("http://www.w3.org/2000/svg","path");p.setAttribute("d",d);svg.append(p);}return svg;}
function tile(m,key,label){
 const params=new URLSearchParams({market:m.id});
 let target;
 if(key==="driver"||key==="contractor"){params.set("type",key);target=m.status==="planning"?"/market-recruitment.html":"/market-directory.html";}
 else target=key==="pricing"?"/market-pricing.html":"/market-settings.html";
 const a=node("a",undefined,"market-tile");a.href=target+"?"+params.toString();a.append(icon(key),node("span",label));return a;
}
function draw(){
 const filter=$("market-filter").value,list=$("market-list");list.replaceChildren();
 for(const m of markets.filter(x=>filter==="all"||x.status===filter||x.id===filter)){
  const card=node("article",undefined,"market "+m.status),head=node("div",undefined,"card-head");
  head.append(node("h2",m.name+", "+m.state),node("span",m.status==="active"?"● Active":"● Planning","status"));
  const tiles=node("div",undefined,"market-tiles");
  for(const [key,label] of [["driver","Drivers"],["contractor","Master Contractors"],["pricing","Pricing"],["settings","Settings"]])tiles.append(tile(m,key,label));
  const action=m.status==="active"&&!location.hostname.startsWith("deploy-preview-")?node("a","Manage Market","market-action"):node("button",m.status==="planning"?"Activate Market · Locked":"Manage Market · Preview","market-action");
  if(action.tagName==="A")action.href="/dashboard.html";else{action.type="button";action.disabled=true;}
  card.append(head,node("p",m.status==="active"?"Existing operations":"Planning · Not accepting orders","eyebrow"),tiles,action);
  list.append(card);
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
   status.textContent="Select a market to manage its operations.";
  }
  const response=await fetch("/config/markets.json",{cache:"no-store",credentials:"same-origin"});
  if(!response.ok)throw Error("Market registry unavailable.");
  markets=validate(await response.json());
  const filter=$("market-filter");
  for(const m of markets){const option=node("option",m.name+", "+m.state);option.value=m.id;filter.append(option);}
  const requested=new URLSearchParams(location.search).get("market");
  if(markets.some(m=>m.id===requested))filter.value=requested;
  filter.addEventListener("change",draw);draw();$("market-workspace").hidden=false;
 }catch(e){status.classList.add("error");status.textContent="Unable to open market management. "+(e.message||"Try again.");}
}
init();
})();

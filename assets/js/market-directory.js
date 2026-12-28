(() => {
"use strict";
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const preview=location.hostname.startsWith("deploy-preview-");
let auth,data,busy=false;
const labels={orders:"Orders",drivers:"Driver records",contractors:"Master contractors",sales_leads:"Sales leads"};
const fixture={ok:true,can_edit:false,markets:[
 {id:"denver-co",name:"Denver",state:"CO",status:"active",counts:{orders:8,drivers:1,contractors:1,sales_leads:0}},
 {id:"phoenix-az",name:"Phoenix",state:"AZ",status:"planning",counts:{orders:0,drivers:0,contractors:0,sales_leads:0}}],
 unassigned:{orders:1,drivers:2,contractors:0,sales_leads:0},
 people:[{id:"example1",type:"driver",name:"Example driver",active:true,market_id:"denver-co"},{id:"example2",type:"contractor",name:"Example contractor",active:false,market_id:"denver-co"},{id:"example3",type:"driver",name:"Example unassigned driver",active:false,market_id:null}]};
async function api(action,extra={}){
 if(preview){if(action==="list")return fixture;throw Error("Preview cannot change production records.");}
 const response=await fetch("/.netlify/functions/market-directory",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+auth.session.access_token},body:JSON.stringify({action,...extra}),cache:"no-store"});
 const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||"Market directory unavailable.");return result;
}
function draw(){
 const params=new URLSearchParams(location.search);
 const current=$("filter").value,filter=$("filter");filter.replaceChildren();
 for(const [v,t] of [["all","All markets"],...data.markets.map(m=>[m.id,m.name+", "+m.state]),["unassigned","Needs review"]]){const option=el("option",t);option.value=v;filter.append(option);}
 const wanted=!filter.dataset.initialized?(params.get("market")||current):current;
 filter.value=[...filter.options].some(o=>o.value===wanted)?wanted:"all";
 if(!filter.dataset.initialized){const type=params.get("type");if(["driver","contractor","all"].includes(type))$("type").value=type;filter.dataset.initialized="true";}
 const cards=$("market-cards");cards.replaceChildren();
 for(const m of data.markets){const card=el("article",undefined,"card"),head=el("div",undefined,"row");head.append(el("h2",m.name+", "+m.state),el("span",m.status==="active"?"Active":"Planning",m.status==="active"?"active pill":"planning pill"));card.append(head);const dl=el("dl");for(const k of Object.keys(labels)){dl.append(el("dt",labels[k]),el("dd",String(m.counts[k]??"—")));}card.append(dl);cards.append(card);}
 $("unassigned").textContent="Needs review: "+Object.keys(labels).map(k=>String(data.unassigned[k]??"—")+" "+labels[k].toLowerCase()).join(" · ");
 const people=$("people");people.replaceChildren();
 const type=$("type").value,market=filter.value;
 const rows=data.people.filter(p=>(type==="all"||p.type===type)&&(market==="all"||(market==="unassigned"?!p.market_id:p.market_id===market)));
 for(const p of rows){
  const row=el("article",undefined,"person row"),info=el("div");
  info.append(el("h3",p.name),el("p",(p.type==="driver"?"Driver record":"Master contractor")+" · "+(p.active?"Active record":"Inactive record"),"muted"));
  const m=data.markets.find(m=>m.id===p.market_id);
  const marketLabel=el("p",m?m.name+", "+m.state:"Market needs review",m?"muted":"review");info.append(marketLabel);row.append(info);
  if(data.can_edit&&!p.market_id&&p.type==="driver"&&p.can_confirm===true){
   const button=el("button","Confirm Denver");button.type="button";button.disabled=busy;button.addEventListener("click",()=>confirmDriver(p));row.append(button);
  }
  if(!p.market_id&&p.type==="driver"&&p.can_confirm===false)info.append(el("p","Review application in Driver Onboarding first.","muted"));
  people.append(row);
 }
 if(!rows.length)people.append(el("p","No records match this filter.","muted"));
}
async function confirmDriver(p){
 if(busy||!confirm("Confirm that "+p.name+" belongs to Denver, CO? This changes market classification only, not account activation or assignments."))return;
 busy=true;draw();
 try{await api("confirm_denver_driver",{id:p.id,confirmed:true});await load();$("status").textContent="Denver market confirmed.";}
 catch(e){$("status").textContent=e.message;$("status").className="error";}
 finally{busy=false;draw();}
}
async function load(){
 $("refresh").disabled=true;
 try{data=await api("list");draw();$("workspace").hidden=false;$("status").className="";$("status").textContent=preview?"Isolated design preview · sample records only":data.can_edit?"Live market classification · administrator access":"Live market classification · read-only access";}
 finally{$("refresh").disabled=false;}
}
async function init(){
 if(!window.matchMedia("(min-width:721px)").matches)return;
 try{
 if(!preview){auth=await window.MG_AUTH.requireDispatch();if(!auth)return;}
 $("filter").addEventListener("change",draw);$("type").addEventListener("change",draw);
 $("refresh").addEventListener("click",()=>{if(!busy)load().catch(e=>{$("status").textContent=e.message;$("status").className="error";});});
 await load();
 }catch(e){$("status").textContent=e.message||"Unable to open market directory.";$("status").className="error";}
}
init();
})();
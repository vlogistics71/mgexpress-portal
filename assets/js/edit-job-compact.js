/* Single-page Edit Job. Existing field IDs and quote validation are preserved. */
(()=>{
"use strict";
const form=document.getElementById("editJobForm"),modal=document.getElementById("editJobModal");
if(!form||!modal)return;
const core=window.mgRouteStopsCore;
const $=id=>document.getElementById(id);
const field=id=>$(id).closest(".edit-field");
const sections=[...form.querySelectorAll(":scope > .edit-section")];
if(sections.length!==6||!core)return;
const [customer,pickup,delivery,service,returns,billing]=sections;
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
const disclosure=(title,fields,open=false)=>{
 const d=el("details","mg-edit-disclosure");d.open=open;d.append(el("summary","",title));
 const body=el("div","mg-edit-optional-grid");body.append(...fields);d.append(body);return d;
};
customer.classList.add("mg-edit-wide");
const customerGrid=customer.querySelector(".edit-grid");
const customerDetails=disclosure("Customer details",[...customerGrid.children]);
customer.querySelector("h4").hidden=true;customerGrid.replaceWith(customerDetails);
const customerSummary=customerDetails.querySelector("summary");
pickup.classList.add("mg-edit-route-card");delivery.classList.add("mg-edit-route-card");
delivery.querySelector("h4").textContent="Delivery #1";
for(const [sec,pre,time,title] of [[pickup,"Pickup","editPreferredPickupTime","Contact & instructions"],[delivery,"Delivery","editPreferredDeliveryTime","Contact & instructions"]]){
 const grid=sec.querySelector(".edit-grid");
 const addr=field("edit"+pre+"Address"),city=field("edit"+pre+"City"),state=field("edit"+pre+"State"),zip=field("edit"+pre+"Zip"),t=field(time);
 addr.querySelector("label").textContent="Street address";
 city.querySelector("label").textContent="City";state.querySelector("label").textContent="State";zip.querySelector("label").textContent="ZIP";
 t.querySelector("label").textContent=pre==="Pickup"?"Ready at":"Deliver by";
 const details=disclosure(title,["BusinessName","SuiteFloor","ContactName","ContactPhone","Instructions"].map(k=>field("edit"+pre+k)));
 grid.replaceChildren(addr,city,state,zip,t,details);
}

service.classList.add("mg-edit-wide");service.querySelector("h4").textContent="Service & Package";
const serviceGrid=service.querySelector(".edit-grid");
const serviceOptional=disclosure("Package description & notes",["editDeliveryType","editPackageType","editSpecialInstructions"].map(field));
serviceGrid.append(serviceOptional);
returns.classList.add("mg-edit-wide");
const returnGrid=returns.querySelector(".edit-grid");
const returnDetails=disclosure("Return service",[...returnGrid.children]);
returns.querySelector("h4").hidden=true;returnGrid.replaceWith(returnDetails);
billing.classList.add("mg-edit-wide");billing.querySelector("h4").textContent="Pricing";
const billingGrid=billing.querySelector(".edit-grid");
const charges=disclosure("Additional charges",["editPriceAdditionalStops","editPriceWaitBlocks","editPriceHandlingFee","editPriceTolls","editPriceAfterHours","editPriceWeekend"].map(field));
billingGrid.append(charges);
const driverSummary=el("div","mg-edit-finance-summary");
const pay=el("span","","Driver pay —"),margin=el("span","","Delivery margin —");
driverSummary.append(pay,margin);billingGrid.append(driverSummary);
const recalcLabel=el("label","mg-edit-pay-recalc");const recalc=document.createElement("input");recalc.type="checkbox";recalcLabel.append(recalc,document.createTextNode(" Recalculate driver pay when price changes"));recalcLabel.hidden=true;billingGrid.append(recalcLabel);
recalc.addEventListener("change",()=>updateFinance());
const addSection=el("section","edit-section mg-edit-wide mg-edit-add-stops");
const stopList=el("div","mg-edit-extra-list");
const add=el("button","mg-edit-route-button","+ Add Delivery Address");add.type="button";
const routeStatus=el("p","mg-edit-route-status","Loading route…");routeStatus.setAttribute("aria-live","polite");
const calc=el("button","mg-edit-route-button","Calculate route miles");calc.type="button";
const tools=el("div","mg-edit-stop-tools");tools.append(add,calc);
addSection.append(stopList,tools,routeStatus);delivery.after(addSection);
const actions=form.querySelector(".edit-actions"),panel=modal.querySelector(".edit-panel");
const footer=el("div","mg-edit-fixed-footer");const count=el("span","mg-edit-route-count","");
const save=$("saveEditJobButton");save.setAttribute("form","editJobForm");
footer.append(count,actions);panel.append(footer);
const header=modal.querySelector(".edit-panel-sub");
let context=null,loadVersion=0,extras=[],legMiles=[],busy=false,calcVersion=0;
const read=id=>String($(id)?.value||"").trim();
function firstDrop(){return {address:read("editDeliveryAddress"),city:read("editDeliveryCity"),state:read("editDeliveryState"),zip:read("editDeliveryZip"),suite_floor:read("editDeliverySuiteFloor"),business_name:read("editDeliveryBusinessName"),contact_name:read("editDeliveryContactName"),contact_phone:read("editDeliveryContactPhone"),instructions:read("editDeliveryInstructions"),deliver_by:read("editPreferredDeliveryTime")};}
function pickupValue(){return {address:read("editPickupAddress"),city:read("editPickupCity"),state:read("editPickupState"),zip:read("editPickupZip"),suite_floor:read("editPickupSuiteFloor"),business_name:read("editPickupBusinessName"),contact_name:read("editPickupContactName"),contact_phone:read("editPickupContactPhone"),instructions:read("editPickupInstructions")};}
function readExtras(){return [...stopList.querySelectorAll(".mg-edit-extra")].map(row=>{const out={};row.querySelectorAll("[data-stop-field]").forEach(n=>out[n.dataset.stopField]=n.value.trim());return out;});}
function drops(){return [firstDrop(),...readExtras()].map((d,i)=>({...d,leg_miles:legMiles[i]??null}));}
function routeKey(){return JSON.stringify([pickupValue(),...drops()].map(({address,city,state,zip})=>({address,city,state,zip})));}
let mileageKey="";
function updateFinance(){
 const raw=read("editApprovedPrice").replace(/[^0-9.-]/g,"");
 const amount=raw!==""?Number(raw):NaN;
 const quote=context?.quote;
 const preview=window.MGDriverPayPolicy.preview(quote,amount,read("editVehicleType"),recalc.checked);
 recalcLabel.hidden=!preview.allowed;recalc.disabled=!preview.allowed;
 const driver=preview.driverPay==null?NaN:preview.driverPay;
 const money=v=>Number.isFinite(v)?v.toLocaleString("en-US",{style:"currency",currency:"USD"}):"—";
 pay.textContent=(preview.allowed&&recalc.checked?"Updated driver pay ":"Driver pay ")+money(driver);margin.textContent="Delivery margin "+money(Number.isFinite(amount)&&Number.isFinite(driver)?amount-driver:NaN);
 margin.classList.toggle("mg-negative-margin",Number.isFinite(amount)&&Number.isFinite(driver)&&amount-driver<0);
 customerSummary.textContent="Customer · "+(read("editCustomerName")||"Enter name");
}
function updateCount(){
 const n=stopList.children.length;count.textContent="1 pickup · "+(n+1)+" deliver"+(n?"ies":"y");
 $("editPriceAdditionalStops").value=String(n);
 add.disabled=busy||!context||!!context.locked_reason||n+1>=core.MAX_DROPS;
 calc.disabled=busy||!context||!!context.locked_reason;
}
function invalidate(){
 calcVersion++;legMiles=[];mileageKey="";
 $("editPriceMiles").value="";
 routeStatus.textContent="Route changed. Calculate miles or enter a reviewed total before saving.";updateCount();
}
const specs=[["address","Street address"],["city","City"],["state","State"],["zip","ZIP"],["deliver_by","Deliver by"],["suite_floor","Suite / Floor"],["business_name","Business"],["contact_name","Recipient"],["contact_phone","Phone"],["instructions","Instructions"]];
function renderExtras(data,expandLast=false){
 stopList.replaceChildren();
 data.forEach((d,i)=>{
  const card=el("div","mg-edit-extra");
  const top=el("div","mg-edit-extra-top");top.append(el("strong","","Delivery #"+(i+2)));
  for(const [label,delta] of [["↑",-1],["↓",1],["Remove",0]]){
   const b=el("button","mg-edit-mini",label);b.type="button";b.setAttribute("aria-label",delta?"Move delivery "+(i+2)+(delta<0?" up":" down"):"Remove delivery "+(i+2));
   b.disabled=delta<0?i===0:delta>0?i===data.length-1:false;
   b.onclick=()=>{if(busy)return;const a=readExtras();if(delta){[a[i],a[i+delta]]=[a[i+delta],a[i]];}else a.splice(i,1);invalidate();renderExtras(a);};top.append(b);
  }
  const grid=el("div","mg-edit-extra-grid"),optionalFields=[];
  specs.forEach(([key,label],k)=>{
   const wrap=el("label","mg-edit-stop-field");wrap.append(el("span","",label));
   const input=el("input");input.dataset.stopField=key;input.value=String(d[key]??(key==="state"?"CO":"")).slice(0,key==="deliver_by"?5:undefined);
   if(key==="deliver_by")input.type="time";
   if(key==="state")input.maxLength=2;if(key==="zip")input.maxLength=10;
   if(["address","city","state","zip"].includes(key))input.required=true;
   wrap.append(input);if(k<5)grid.append(wrap);else optionalFields.push(wrap);
  });
  grid.append(disclosure("Contact & instructions",optionalFields));
  card.append(top,grid);stopList.append(card);
 });
 updateCount();
 if(expandLast)stopList.lastElementChild?.querySelector("[data-stop-field=address]")?.focus();
}
function lockFields(locked){
 form.querySelectorAll("input:not([type=hidden]),textarea,select,button").forEach(n=>{
   if(n===add||n===calc||n===save||n.hasAttribute("data-close-modal"))return;
   if(locked){if(!n.disabled){n.dataset.editLocked="1";n.disabled=true;}}else if(n.dataset.editLocked){n.disabled=false;delete n.dataset.editLocked;}
 });
}
async function request(method,body){
 const token=await window.mgDeliveryBridge.accessToken();
 const res=await fetch("/api/delivery-stops"+(method==="GET"?"?quote_id="+encodeURIComponent(body.quote_id)+"&edit_context=1":""),{method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},...(method==="POST"?{body:JSON.stringify(body)}:{})});
 const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||"Unable to load or save route.");return data;
}
function applyFirst(d){
 const fields={address:"Address",city:"City",state:"State",zip:"Zip",suite_floor:"SuiteFloor",business_name:"BusinessName",contact_name:"ContactName",contact_phone:"ContactPhone",instructions:"Instructions"};
 for(const [key,suffix] of Object.entries(fields))$("editDelivery"+suffix).value=d[key]??"";
 $("editPreferredDeliveryTime").value=String(d.deliver_by||"").slice(0,5);
}
async function open(job,populate){
 const v=++loadVersion;calcVersion++;context=null;busy=true;save.disabled=true;legMiles=[];mileageKey="";header.textContent=job.job_number||"Edit existing job";
 form.querySelectorAll("details").forEach(d=>d.open=false);renderExtras([]);lockFields(true);
 routeStatus.textContent="Loading saved route…";
 try{
  const data=await request("GET",{quote_id:job.id});
  if(v!==loadVersion||!modal.classList.contains("open"))return;
  context=data;lockFields(false);populate(data.quote);recalc.checked=window.MGDriverPayPolicy.inferredPercent(data.quote)!==null;
  $("editSpecialInstructions").value=core.stripRouteSummary($("editSpecialInstructions").value);
  const saved=(data.stops||[]).filter(s=>s.stop_type==="drop");
  if(saved.length){applyFirst(saved[0]);legMiles=saved.map(s=>s.leg_miles);renderExtras(saved.slice(1));}
  else renderExtras([]);
  const total=core.totalMiles(saved);
  if(total!==null)$("editPriceMiles").value=String(total);
  mileageKey=routeKey();
  routeStatus.textContent=data.locked_reason||"Add stops in delivery order. Customer price changes only when you approve them.";
  if(data.locked_reason)lockFields(true);
  if(["paid","refunded","partially_refunded"].includes(String(data.quote.payment_status||"").toLowerCase())){
    $("editApprovedPrice").readOnly=true;$("editCalculatePriceBtn").disabled=true;
  }else{$("editApprovedPrice").readOnly=false;$("editCalculatePriceBtn").disabled=!!data.locked_reason;}
  updateFinance();
 }catch(e){if(v===loadVersion){routeStatus.textContent=e.message+" Close and reopen Edit Job to retry.";}}
 finally{if(v===loadVersion){busy=false;save.disabled=!context||!!context.locked_reason;updateCount();}}
}
add.onclick=()=>{if(busy||!context||context.locked_reason)return;const a=readExtras();if(a.length+1>=core.MAX_DROPS)return;a.push({state:"CO"});invalidate();renderExtras(a,true);};
form.addEventListener("input",event=>{
 const t=event.target;if(t.matches("[data-stop-field=address],[data-stop-field=city],[data-stop-field=state],[data-stop-field=zip]")||/^edit(Pickup|Delivery)(Address|City|State|Zip)$/.test(t.id)){if(routeKey()!==mileageKey)invalidate();}
 if(["editCustomerName","editApprovedPrice","editVehicleType"].includes(t.id))updateFinance();
});
$("editCalculatePriceBtn").addEventListener("click",()=>queueMicrotask(updateFinance));
form.addEventListener("invalid",event=>{let n=event.target;while(n&&n!==form){if(n.tagName==="DETAILS")n.open=true;n=n.parentElement;}},true);
calc.onclick=async()=>{
 if(busy||!context||context.locked_reason)return;
 const checked=core.normalizeDrops(drops(),{requireCityOrZip:true});if(checked.errors.length){routeStatus.textContent=checked.errors[0].message;return;}
 const start=pickupValue();if(!start.address||!start.city||!start.zip){routeStatus.textContent="Complete the pickup address first.";return;}
 const key=window.mgDeliveryBridge.geoapifyKey();if(!key){routeStatus.textContent="Mileage service unavailable. Enter the reviewed route total manually.";return;}
 const v=++calcVersion,k=routeKey();calc.disabled=true;routeStatus.textContent="Calculating route miles…";
 try{
  const points=await Promise.all([start,...checked.drops].map(async stop=>{
    const qs=new URLSearchParams({text:core.geocodeText(stop),format:"json",limit:"1",lang:"en",filter:"countrycode:us",apiKey:key});
    const res=await fetch("https://api.geoapify.com/v1/geocode/search?"+qs);if(!res.ok)throw Error("Address lookup unavailable.");
    const point=(await res.json()).results?.[0];if(!point||!Number.isFinite(point.lat)||!Number.isFinite(point.lon))throw Error("Could not locate "+stop.address);
    return point;
  }));
  const qs=new URLSearchParams({waypoints:points.map(p=>p.lat+","+p.lon).join("|"),mode:"drive",units:"metric",format:"json",apiKey:key});
  const res=await fetch("https://api.geoapify.com/v1/routing?"+qs);if(!res.ok)throw Error("Routing unavailable.");
  const legs=core.legsToMiles((await res.json()).results?.[0]?.legs,checked.drops.length);
  if(v!==calcVersion||k!==routeKey())return;
  legMiles=legs;mileageKey=k;$("editPriceMiles").value=String(Math.round(legs.reduce((a,b)=>a+b,0)*10)/10);
  routeStatus.textContent="Route miles calculated. Review pricing before saving.";
 }catch(e){if(v===calcVersion)routeStatus.textContent=e.message+" Enter reviewed miles manually if needed.";}
 finally{if(v===calcVersion)updateCount();}
};
async function saveJob(id,patch){
 if(busy||!context||context.locked_reason||String(context.quote.id)!==String(id))throw Error("Route is not ready to save.");
 const checked=core.normalizeDrops(drops(),{requireCityOrZip:true});
 if(checked.errors.length)throw Error(checked.errors[0].message);
 for(const [i,d] of checked.drops.entries())if(!d.city||!d.zip)throw Error("Delivery #"+(i+1)+" requires city and ZIP.");
 const manual=read("editPriceMiles");
 if(manual!==""&&(!Number.isFinite(Number(manual))||Number(manual)<=0))throw Error("Enter valid route miles.");
 if(core.totalMiles(checked.drops)===null&&checked.drops.length>1&&manual===""&&!window.confirm("Route miles have not been calculated. Save addresses without a mileage estimate?"))throw Error("Save cancelled.");
 if(Object.hasOwn(context.quote,"quoted_route_miles"))patch.quoted_route_miles=manual!==""?Number(manual):null;
 busy=true;save.disabled=true;updateCount();
 try{return await request("POST",{action:"edit_job",quote_id:id,revision:context.revision,patch,recalculate_driver_pay:recalc.checked&&!recalc.disabled,pickup:pickupValue(),drops:checked.drops});}
 finally{busy=false;save.disabled=false;updateCount();}
}
window.MGCompactEdit={open,saveJob};
})();
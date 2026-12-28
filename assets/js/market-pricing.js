(() => {
"use strict";
const $=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
const names={car:"Car",suv:"SUV",cargo_van:"Cargo van",sprinter_van:"Sprinter van",box_truck:"Box truck"};
const speeds={next_day:"Next day","6_hr":"6 hours","5_hr":"5 hours","4_hr":"4 hours","3_hr":"3 hours","2_hr":"2 hours"};
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n);
const valid=(n,min,max)=>typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;
let config;
function validate(c){
 if(c?.version!==1||!c.markets)throw Error("Invalid draft pricing registry.");
 for(const id of ["denver-co","phoenix-az"]){const p=c.markets[id];if(!p||p.liveQuotesEnabled!==false||p.status!==(id==="denver-co"?"reference":"draft")||!valid(p.discountPercent,0,99))throw Error("Invalid market draft.");
 for(const key of Object.keys(names)){const r=p.vehicles?.[key];if(!r||!["base","perMile","minimum","driverMinimum"].every(k=>valid(r[k],0,10000)))throw Error("Invalid vehicle rate.");}
 for(const key of Object.keys(speeds))if(!valid(p.speedMultipliers?.[key],.01,10))throw Error("Invalid service multiplier.");
 for(const key of ["additionalStop","waitBlock","extraPiece","heavyWeight"])if(!valid(p.fees?.[key],0,10000))throw Error("Invalid fees.");
 }
 return c;
}
function draw(){
 const p=config.markets[$("market").value];if(!p)return;
 $("discount").textContent=p.discountPercent+"% introductory delivery discount";
 const body=$("rates");body.replaceChildren();
 for(const [k,name] of Object.entries(names)){const r=p.vehicles[k],tr=document.createElement("tr");for(const v of [name,money(r.base),money(r.perMile),money(r.minimum),money(r.driverMinimum)])tr.append(el("td",v));body.append(tr);}
 $("fees").textContent="Additional stop "+money(p.fees.additionalStop)+" · Waiting block "+money(p.fees.waitBlock)+" · Extra piece after first two "+money(p.fees.extraPiece)+" · Over 75 lb "+money(p.fees.heavyWeight);
 calculate();
}
function calculate(){
 const p=config.markets[$("market").value],r=p.vehicles[$("vehicle").value],mult=p.speedMultipliers[$("speed").value];
 const miles=$("miles").valueAsNumber,stops=$("stops").valueAsNumber,wait=$("wait").valueAsNumber,pieces=$("pieces").valueAsNumber;
 if(!r||!mult||!valid(miles,.1,10000)||!Number.isInteger(stops)||!valid(stops,0,24)||!Number.isInteger(wait)||!valid(wait,0,100)||!Number.isInteger(pieces)||!valid(pieces,1,100)){$("estimate").textContent="—";$("estimate-detail").textContent="Enter valid miles and whole-number counts.";return;}
 const subtotal=Math.max(r.minimum,(r.base+miles*r.perMile)*mult);
 const fees=stops*p.fees.additionalStop+wait*p.fees.waitBlock+Math.max(0,pieces-2)*p.fees.extraPiece;
 const total=Math.round((subtotal*(1-p.discountPercent/100)+fees)*100)/100;
 $("estimate").textContent=money(total);
 $("estimate-detail").textContent="Delivery before discount "+money(subtotal)+" · Additional fees "+money(fees)+" · Estimate only; no order is created.";
}
async function init(){
 try{
 if(matchMedia("(max-width:720px), (hover:none) and (pointer:coarse)").matches)return;
 const preview=location.hostname.startsWith("deploy-preview-");
 if(!preview){const auth=await window.MG_AUTH.requireDispatch();if(!auth)return;}
 const res=await fetch("/config/market-pricing-drafts.json",{cache:"no-store"});if(!res.ok)throw Error("Draft rate chart unavailable.");config=validate(await res.json());
 for(const [id,opts] of [["vehicle",names],["speed",speeds]])for(const [k,v] of Object.entries(opts)){const o=el("option",v);o.value=k;$(id).append(o);}
 $("vehicle").value="car";$("speed").value="4_hr";
 const requested=new URLSearchParams(location.search).get("market");if(["denver-co","phoenix-az"].includes(requested)&&config.markets[requested])$("market").value=requested;
 $("market").onchange=draw;
 for(const id of ["vehicle","speed","miles","stops","wait","pieces"])$(id).addEventListener("input",calculate);
 draw();$("workspace").hidden=false;$("status").textContent=preview?"Isolated preview · draft rates only":"Draft pricing reference · no live price changes";
 }catch(e){$("status").className="error";$("status").textContent=e.message||"Unable to load draft pricing.";}
}
init();
})();
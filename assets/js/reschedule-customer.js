(()=>{"use strict";
const $=id=>document.getElementById(id),token=location.hash.slice(1);
const status=$("status"),controls=$("controls"),agree=$("agree"),accept=$("accept"),decline=$("decline");
let offer=null,busy=false;
async function request(action,extra={}){const r=await fetch("/.netlify/functions/reschedule-offer",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({action,token,...extra})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||"Unable to load your offer.");return j;}
function sync(){accept.disabled=busy||!agree.checked||!offer?.can_accept;decline.disabled=busy||!offer?.can_decline;decline.hidden=!offer?.can_decline;}
function show(o){offer=o;$("offer").hidden=false;$("message").textContent=o.message;
$("summary").textContent=o.schedule+"\n\nTotal: "+new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(o.amount_cents/100)+"\nOffer expires: "+o.deadline;
controls.hidden=!o.can_accept&&!o.can_decline;
status.textContent=o.state==="confirmed"?"Your payment and revised delivery schedule are confirmed.":o.state==="review"?"Your offer needs dispatch review. Please contact MG Express.":o.state==="declined"?"You declined this offer. No delivery has been confirmed.":o.state==="withdrawn"?"This offer was withdrawn.":o.can_accept?"Please review and approve the updated schedule.":o.can_decline?"The payment window has closed. You may decline this offer.":"This offer is no longer available for payment. Contact MG Express for an updated schedule.";
sync();}
async function load(){if(!/^[a-f0-9]{64}$/.test(token)){status.textContent="Open the original offer link from your MG Express email.";return;}try{show((await request("view")).offer);}catch(e){status.textContent=e.message;}}
agree.onchange=sync;accept.onclick=async()=>{if(accept.disabled)return;busy=true;sync();status.textContent="Preparing secure checkout…";try{const j=await request("accept",{approved:agree.checked});const u=new URL(j.checkout_url);if(u.protocol!=="https:"||u.hostname!=="checkout.stripe.com")throw Error("Invalid checkout link.");location.assign(u.href);}catch(e){status.textContent=e.message;busy=false;sync();}};
decline.onclick=async()=>{if(decline.disabled||!confirm("Decline this revised delivery schedule?"))return;busy=true;sync();try{show((await request("decline")).offer);}catch(e){status.textContent=e.message;}finally{busy=false;sync();}};
load();
})();
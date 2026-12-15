"use strict";
const crypto=require("node:crypto");
const {supabaseRequest,loadQuoteById,getStripeSecretKey,sendResendEmail}=require("./_shared");
const {listJobSessions,isStripeCheckoutUrl}=require("./_checkout-sessions");
const {paymentDecision}=require("./_payment-verification");
const ROOT="https://portal.migenteexpress.com/reschedule-offer.html";
const fail=(message,statusCode=409)=>Object.assign(new Error(message),{statusCode});
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v||""));
const hash=t=>crypto.createHash("sha256").update(t).digest("hex");
const money=c=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
const escape=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const time=t=>{const [h,m]=String(t).split(":").map(Number);return (h%12||12)+":"+String(m).padStart(2,"0")+(h<12?" AM":" PM");};
const schedule=o=>new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(new Date(o.pickup_date+"T12:00:00Z"))+" | Pickup "+time(o.pickup_time)+" | Deliver by "+time(o.deliver_by)+" (Mountain time)";
const deadline=o=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Denver"}).format(new Date(o.expires_at))+" MT";
const publicOffer=o=>({state:o.state,pickup_date:o.pickup_date,pickup_time:o.pickup_time,deliver_by:o.deliver_by,expires_at:o.expires_at,amount_cents:o.amount_cents,schedule:schedule(o),deadline:deadline(o),message:o.message,can_accept:["pending","accepted"].includes(o.state)&&Date.parse(o.expires_at)>Date.now()+(o.stripe_session_id?0:31*60000),can_decline:o.state==="pending"&&Date.parse(o.expires_at)>Date.now()});
async function latest(id){const r=await supabaseRequest("delivery_reschedule_offers?quote_id=eq."+encodeURIComponent(id)+"&order=created_at.desc&limit=1");return r?.[0]||null;}
async function byId(id){if(!uuid(id))return null;const r=await supabaseRequest("delivery_reschedule_offers?id=eq."+id+"&limit=1");return r?.[0]||null;}
async function byToken(t){if(!/^[a-f0-9]{64}$/.test(String(t||"")))throw fail("Invalid offer link.",404);const r=await supabaseRequest("delivery_reschedule_offers?token_hash=eq."+hash(t)+"&limit=1");if(!r?.[0])throw fail("Offer not found.",404);return r[0];}
async function action(name,q,id,data={}){
 try{const r=await supabaseRequest("rpc/mg_reschedule_action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({p_action:name,p_quote:q,p_offer:id,p_data:data})});return r;}
 catch(e){throw fail(e.statusCode>=500?"Unable to update the offer. Try again.":String(e.message||"Offer cannot be updated."),e.statusCode>=500?502:409);}
}
async function stripe(method,path,params,key){
 const r=await fetch("https://api.stripe.com/v1"+path,{method,headers:{Authorization:"Bearer "+getStripeSecretKey(),...(method==="POST"?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(key?{"Idempotency-Key":key}:{})},...(method==="POST"?{body:new URLSearchParams(params||{}).toString()}:{} )});
 const j=await r.json();if(!r.ok)throw fail("Stripe could not verify the payment link. Please contact MG Express.",502);return j;
}
async function closeOld(q,keepOffer){
 const sessions=await listJobSessions(q);
 for(const s of sessions){
  if(s.status==="complete"||s.payment_status==="paid")throw fail("Stripe shows a completed checkout. Review payment before rescheduling.");
  if(s.status==="open"&&(!keepOffer||s.metadata?.reschedule_offer_id!==keepOffer)){
   const expired=await stripe("POST","/checkout/sessions/"+encodeURIComponent(s.id)+"/expire");
   if(expired.status!=="expired")throw fail("Old payment link could not be closed.");
  }
 }
}
function validate(b,q){
 const date=String(b.pickup_date||""),pickup=String(b.pickup_time||""),deliver=String(b.deliver_by||""),expires=String(b.expires_at||"");
 const amount=String(b.amount||"").trim(),cents=Math.round(Number(amount)*100),email=String(b.recipient_email||q.customer_email||"").trim();
 const reason=String(b.reason||"").trim(),message=String(b.message||"").trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(deliver)||pickup>=deliver||!Number.isFinite(Date.parse(expires)))throw fail("Enter a valid revised date, pickup time, delivery time and expiration.",400);
 if(!/^\d+(?:\.\d{1,2})?$/.test(amount)||!Number.isSafeInteger(cents)||cents<1||cents>10000000)throw fail("Enter the reviewed final price.",400);
 if(!/^[^\s@<>"\x27,;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)||email.length>254)throw fail("Enter a valid customer email.",400);
 if(Date.parse(expires)>Date.now()+24*3600000||Date.parse(expires)<Date.now()+35*60000)throw fail("Choose an expiration between 35 minutes and 24 hours from now.",400);
 if(!reason||reason.length>120||!message||message.length>2000)throw fail("Enter a reason and customer message.",400);
 return {pickup_date:date,pickup_time:pickup,deliver_by:deliver,expires_at:new Date(expires).toISOString(),amount_cents:cents,recipient_email:email,reason,message};
}
function emailContent(q,o,url){
 const title="MG Express — Updated Delivery Offer — "+q.job_number;
 const body=["Hello "+(q.customer_name||"Customer")+",",o.message,"Proposed schedule: "+schedule(o),"Total: "+money(o.amount_cents),"Offer expires: "+deadline(o),"Review and accept the updated schedule, then pay securely to confirm. You can also decline the offer.",url,"Thank you for choosing MG Express."];
 return {subject:title,text:body.join("\n\n"),html:"<div style='font:16px/1.6 Arial,sans-serif;color:#142332;max-width:620px'><h2>MG EXPRESS</h2>"+body.slice(0,6).map(x=>"<p>"+escape(x)+"</p>").join("")+"<p><a style='display:inline-block;background:#142b39;color:white;padding:12px 20px;border-radius:6px;text-decoration:none' href='"+escape(url)+"'>Review Schedule &amp; Pay</a></p><p>Thank you for choosing MG Express.</p></div>"};
}
async function createOffer(b,q,user){
 const data=validate(b,q),token=crypto.randomBytes(32).toString("hex");
 // Lock the quote before closing legacy checkout links. Old webhook payments
 // are held for review, never released against an unapproved new schedule.
 const r=await action("create",q.id,null,{...data,token_hash:hash(token),actor:user.id});
 const o=r.offer,url=ROOT+"#"+token;
 try{await closeOld(q.id);}
 catch(e){await action("review",q.id,o.id,{reason:e.message});throw fail("Offer held for payment review. No email was sent.");}
 let sent=false;
 try{
  const result=await sendResendEmail({from:"MG Express Quotes <quotes@notify.migenteexpress.com>",to:o.recipient_email,...emailContent(q,o,url),idempotencyKey:"reschedule-"+o.id});
  sent=!!result.configured;
  if(sent)await supabaseRequest("delivery_reschedule_offers?id=eq."+o.id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({sent_at:new Date().toISOString()})});
 }catch(_){/* Link remains valid and can be copied manually. */}
 return {offer:publicOffer(o),sent,url};
}
async function acceptOffer(o,approved){
 if(approved!==true)throw fail("Please explicitly approve the revised schedule.",400);
 if(!["pending","accepted"].includes(o.state)||Date.parse(o.expires_at)<=Date.now())throw fail("Offer is no longer available.");
 if(o.stripe_session_id){
  const old=await stripe("GET","/checkout/sessions/"+encodeURIComponent(o.stripe_session_id));
  if(old.status==="open"&&isStripeCheckoutUrl(old.url)&&old.metadata?.reschedule_offer_id===o.id&&o.state==="accepted"&&Date.parse(o.expires_at)>Date.now())return {checkout_url:old.url};
  throw fail("Checkout is no longer open. Review the offer status.");
 }
 if(Date.parse(o.expires_at)<Date.now()+31*60000)throw fail("The payment window has closed.");
 await closeOld(o.quote_id,o.id);
 const r=await action("accept",o.quote_id,o.id);o=r.offer;
 const q=await loadQuoteById(o.quote_id,"id,job_number,customer_email,status");
 if(!q||q.status!=="awaiting_reschedule")throw fail("Offer no longer available.");
 // Stable creation parameters and idempotency key prevent duplicate payable
 // sessions when a customer clicks twice or retries an interrupted response.
 const params={mode:"payment",success_url:"https://migenteexpress.com/payment-success/",cancel_url:ROOT,"payment_method_types[0]":"card",client_reference_id:q.id,expires_at:String(Math.floor(Date.parse(o.expires_at)/1000)),"line_items[0][quantity]":"1","line_items[0][price_data][currency]":"usd","line_items[0][price_data][unit_amount]":String(o.amount_cents),"line_items[0][price_data][product_data][name]":"MG Express "+q.job_number+" - "+schedule(o),"metadata[quote_id]":q.id,"metadata[job_number]":q.job_number,"metadata[amount_cents]":String(o.amount_cents),"metadata[reschedule_offer_id]":o.id,"payment_intent_data[metadata][quote_id]":q.id,"payment_intent_data[metadata][job_number]":q.job_number,"payment_intent_data[metadata][reschedule_offer_id]":o.id,customer_email:o.recipient_email};
 // Stripe Checkout permits at most 24 hours to expiry.
 if(Date.parse(o.expires_at)>Date.now()+24*3600000)throw fail("Offer is not yet within the Stripe payment window.");
 const session=await stripe("POST","/checkout/sessions",params,"mg-reschedule-"+o.id);
 if(session.status!=="open"||session.metadata?.reschedule_offer_id!==o.id||session.amount_total!==o.amount_cents||!isStripeCheckoutUrl(session.url))throw fail("Checkout could not be verified.");
 await action("session",o.quote_id,o.id,{session_id:session.id});
 return {checkout_url:session.url};
}
async function handleOfferPayment(event,q,key){
 const session=event.data?.object;
 const offerId=session?.metadata?.reschedule_offer_id;
 if(!offerId&&q.status!=="awaiting_reschedule")return null;
 const o=offerId?await byId(offerId):await latest(q.id);
 const decision=paymentDecision(event,{...q,status:"waiting_payment",payment_status:"waiting_payment",approved_price:o?.amount_cents/100,customer_charge:o?.amount_cents/100},key);
 if(!["accept","amount_or_currency_mismatch","approved_amount_invalid","job_mismatch"].includes(decision))return {ignored:true,reason:decision};
 if(!o||o.quote_id!==q.id||!offerId||decision!=="accept"){
  if(o&&o.quote_id===q.id)await action("review",q.id,o.id,{reason:"Unexpected or old checkout payment. Verify Stripe payment before dispatch."});
  return {review:true,reason:"unmatched_reschedule_payment"};
 }
 try{
  const result=await action("confirm",q.id,o.id,{session_id:session.id,amount_cents:session.amount_total,paid_at:new Date(event.created*1000).toISOString()});
  if(!result.already_confirmed){
   try{await sendResendEmail({from:"MG Express Quotes <quotes@notify.migenteexpress.com>",to:o.recipient_email,subject:"MG Express — Revised Delivery Confirmed — "+q.job_number,text:"Payment received: "+money(o.amount_cents)+"\nYour revised schedule is confirmed:\n"+schedule(o)+"\nThank you for choosing MG Express.",html:"<h2>Delivery confirmed</h2><p>Payment received: "+escape(money(o.amount_cents))+"</p><p>"+escape(schedule(o))+"</p><p>Thank you for choosing MG Express.</p>",idempotencyKey:"reschedule-confirmed-"+o.id});}catch(_){}
  }
  return {processed:true,confirmed:true,already_confirmed:!!result.already_confirmed};
 }catch(e){if(e.statusCode>=500)throw e;await action("review",q.id,o.id,{reason:"Payment received; revised schedule requires dispatch review."});return {review:true,reason:"offer_confirmation_conflict"};}
}
module.exports={latest,byToken,action,publicOffer,validate,createOffer,acceptOffer,closeOld,handleOfferPayment,uuid,emailContent};

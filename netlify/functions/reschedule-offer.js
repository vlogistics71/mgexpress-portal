"use strict";
const {requireDispatchAccess,loadQuoteById,supabaseRequest,getStripeSecretKey,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const R=require("./_reschedule");
const reply=(status,body)=>{const r=toJsonResponse(status,body);r.headers={...r.headers,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"};return r;};
exports.handler=async event=>{
 try{
  if(event.httpMethod!=="POST")return reply(405,{error:"Method not allowed."});
  if(!isProductionRequest(event)||(process.env.CONTEXT&&process.env.CONTEXT!=="production")||! /^(sk|rk)_live_/.test(getStripeSecretKey()))return reply(409,{error:"Reschedule offers are disabled outside live production."});
  let b;try{b=JSON.parse(event.body||"{}");}catch(_){return reply(400,{error:"Invalid request."});}
  if(["view","accept","decline"].includes(b.action)){
   const o=await R.byToken(b.token);
   if(b.action==="view")return reply(200,{ok:true,offer:R.publicOffer(o)});
   if(b.action==="accept")return reply(200,{ok:true,...await R.acceptOffer(o,b.approved)});
   const r=await R.action("decline",o.quote_id,o.id);return reply(200,{ok:true,offer:R.publicOffer(r.offer)});
  }
  const {user}=await requireDispatchAccess(event);
  const profiles=await supabaseRequest("profiles?select=team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1");
  if(!profiles?.length||profiles[0].team_disabled_at)return reply(403,{error:"Dispatch access required."});
  if(!R.uuid(b.quote_id))return reply(400,{error:"Job required."});
  const q=await loadQuoteById(b.quote_id,"*");if(!q)return reply(404,{error:"Job not found."});
  const o=await R.latest(q.id);
  if(b.action==="context")return reply(200,{ok:true,job_number:q.job_number,customer_email:q.customer_email,amount:Number(q.approved_price)>0?q.approved_price:null,preliminary_amount:q.preliminary_quote_amount,offer:o?{...R.publicOffer(o),sent_at:o.sent_at,recipient_email:o.recipient_email,review_reason:o.review_reason}:null,held:q.status==="awaiting_reschedule"});
  if(b.action==="send")return reply(200,{ok:true,...await R.createOffer(b,q,user)});
  if(b.action==="withdraw"){
   if(!o||q.status!=="awaiting_reschedule")return reply(409,{error:"No active offer."});
   if(o.state==="review")return reply(409,{error:"Review the Stripe payment first."});
   if(o.state==="accepted"&&Date.parse(o.expires_at)>Date.now())return reply(409,{error:"The customer has started checkout. Withdraw after the offer expires."});
   await R.closeOld(q.id);
   const r=await R.action("withdraw",q.id,o.id);
   return reply(200,{ok:true,offer:R.publicOffer(r.offer)});
  }
  return reply(400,{error:"Unknown action."});
 }catch(e){return reply(e.statusCode||500,{error:e.statusCode?e.message:"Unable to process the offer."});}
};

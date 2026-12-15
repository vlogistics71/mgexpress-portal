"use strict";
// Reconciliation uses Stripe GETs only. Never creates, refunds, expires or charges anything.
const {getStripeSecretKey,loadQuoteById,supabaseRequest}=require("./_shared");
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stripeId=(v,p)=>typeof v==="string"&&new RegExp("^"+p+"_[A-Za-z0-9_]+$").test(v);
const objectId=v=>typeof v==="string"?v:v?.id;
const amount=v=>Number.isSafeInteger(v)&&v>0;
function liveKey(key){return /^(sk|rk)_live_/.test(key||"");}
function fail(msg){throw Object.assign(Error(msg),{statusCode:409});}
async function stripeGet(path,params={}){
 const key=getStripeSecretKey();
 if(!liveKey(key))fail("Live Stripe credentials required for financial reconciliation.");
 const qs=new URLSearchParams(params).toString();
 const response=await fetch("https://api.stripe.com/v1/"+path+(qs?"?"+qs:""),{method:"GET",headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Object.assign(Error("Stripe financial read failed ("+response.status+")."),{statusCode:502});
 return response.json();
}
function row(quote,pi,obj,type){
 const status=type==="charge"?"succeeded":obj.status;
 if(!stripeId(obj.id,type==="charge"?"ch":"re")||obj.currency!=="usd"||!amount(type==="charge"?obj.amount_captured:obj.amount)||!Number.isSafeInteger(obj.created)||obj.created<=0||!["succeeded","pending","requires_action","failed","canceled"].includes(status))fail("Unsupported Stripe transaction.");
 const bt=obj.balance_transaction;
 const fee=bt&&typeof bt==="object"&&bt.currency==="usd"&&Number.isSafeInteger(bt.fee)?bt.fee:null;
 return {stripe_id:obj.id,quote_id:quote.id,job_number:quote.job_number||quote.id,payment_intent_id:pi,transaction_type:type,amount_cents:type==="charge"?obj.amount_captured:obj.amount,fee_cents:fee,currency:"usd",transaction_status:status,created_at:new Date(obj.created*1000).toISOString()};
}
async function collectSession(session,{get=stripeGet,load=loadQuoteById}={}){
 if(session?.livemode!==true||session.mode!=="payment"||session.status!=="complete"||session.payment_status!=="paid")return {rows:[],reason:"not_live_paid"};
 const qid=session.metadata?.quote_id;
 if(!uuid.test(qid||""))return {rows:[],reason:"unlinked"};
 const quote=await load(qid,"id,job_number");
 if(!quote)return {rows:[],reason:"job_not_found"};
 if(session.metadata?.job_number&&session.metadata.job_number!==quote.job_number)fail("Checkout job number mismatch.");
 const piId=objectId(session.payment_intent);
 if(!stripeId(piId,"pi")||session.currency!=="usd"||!amount(session.amount_total))fail("Invalid paid checkout amount or reference.");
 const pi=await get("payment_intents/"+encodeURIComponent(piId),{"expand[]":"latest_charge.balance_transaction"});
 const charge=pi.latest_charge;
 if(pi.id!==piId||pi.livemode!==true||pi.status!=="succeeded"||pi.currency!=="usd"||pi.amount_received!==session.amount_total||
 !charge||typeof charge!=="object"||charge.livemode!==true||charge.paid!==true||charge.captured!==true||charge.status!=="succeeded"||objectId(charge.payment_intent)!==piId||
 charge.currency!=="usd"||charge.amount_captured!==pi.amount_received)fail("Stripe payment and charge do not match.");
 if(pi.metadata?.quote_id&&pi.metadata.quote_id!==qid)fail("Payment intent job mismatch.");
 const rows=[row(quote,piId,charge,"charge")];
 if(charge.amount_refunded>0||charge.refunded||charge.refunds?.data?.length){
  // List individual refunds, not a cumulative amount on the charge.
  let cursor;
  for(let page=0;page<10;page++){
   const result=await get("refunds",{charge:charge.id,limit:"100","expand[]":"data.balance_transaction",...(cursor?{starting_after:cursor}:{})});
   if(!Array.isArray(result.data))fail("Invalid Stripe refund list.");
   for(const refund of result.data){
    if(objectId(refund.charge)!==charge.id||objectId(refund.payment_intent)!==piId)fail("Refund does not match its charge.");
    rows.push(row(quote,piId,refund,"refund"));
   }
   if(!result.has_more)break;
   if(!result.data.length||page===9)fail("Refund history requires manual review.");
   cursor=result.data[result.data.length-1].id;
  }
 }
 return {rows,reason:"verified"};
}
async function persist(rows){
 if(!rows.length)return;
 // Upserts retain immutable identities and never mutate the underlying order.
 // Deduplicate within a batch; the database also enforces a unique source ID.
 const unique=[...new Map(rows.map(r=>[r.stripe_id,r])).values()];
 for(let i=0;i<unique.length;i+=101)await supabaseRequest("rpc/mg_record_stripe_transactions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({p_rows:unique.slice(i,i+101)})});
}
async function reconcileSession(session){
 const result=await collectSession(session);
 await persist(result.rows);
 return result.rows.length;
}
async function reconcilePage(cursor,{write=false,get=stripeGet,collect=collectSession,save=persist}={}){
 if(cursor&&!stripeId(cursor,"cs"))fail("Invalid reconciliation cursor.");
 // Small pages bound function runtime; caller continues until has_more=false.
 const page=await get("checkout/sessions",{limit:"2",...(cursor?{starting_after:cursor}:{})});
 if(!Array.isArray(page.data)||page.has_more&&!page.data.length)fail("Invalid Stripe page.");
 let verified=0,ignored=0;
 for(const session of page.data){
  const result=await collect(session,{get});
  if(result.rows.length){if(write)await save(result.rows);verified+=result.rows.length;}
  else ignored++;
 }
 const next=page.has_more?page.data[page.data.length-1].id:null;
 if(next&&!stripeId(next,"cs"))fail("Invalid next Stripe cursor.");
 return {verified,ignored,next_cursor:next};
}
async function reconcileRefundIntent(piId){
 if(!stripeId(piId,"pi"))return 0;
 const page=await stripeGet("checkout/sessions",{payment_intent:piId,limit:"10"});
 if(!Array.isArray(page.data)||page.has_more)fail("Ambiguous Checkout session for refund.");
 const matching=page.data.filter(s=>s.livemode===true&&s.payment_status==="paid"&&objectId(s.payment_intent)===piId&&uuid.test(s.metadata?.quote_id||""));
 if(matching.length>1)fail("Multiple paid Checkout sessions for refund.");
 return matching.length?reconcileSession(matching[0]):0;
}
module.exports={stripeGet,collectSession,persist,reconcileSession,reconcilePage,reconcileRefundIntent,liveKey};

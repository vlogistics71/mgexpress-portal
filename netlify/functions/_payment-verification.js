"use strict";
// Pure, side-effect-free decision used by the Stripe webhook and regression tests.
function paymentDecision(event,quote,key){
  const session=event?.data?.object;
  if(!["checkout.session.completed","checkout.session.async_payment_succeeded"].includes(event?.type))return "unhandled_event";
  if(!session||session.object!=="checkout.session"||session.mode!=="payment"||session.status!=="complete"||session.payment_status!=="paid")return "payment_not_confirmed";
  const mode=/^(?:sk|rk)_(live|test)_/.exec(key||"")?.[1];
  if(!mode||event.livemode!==(mode==="live")||session.livemode!==event.livemode)return "wrong_payment_mode";
  if(!quote||String(session.metadata?.quote_id||"")!==String(quote.id))return "quote_not_found";
  if(session.metadata?.job_number&&quote.job_number&&session.metadata.job_number!==quote.job_number)return "job_mismatch";
  const payment=String(quote.payment_status||"").trim().toLowerCase();
  const status=String(quote.status||"").trim().toLowerCase();
  if(["paid","partially_refunded","refunded"].includes(payment))return "already_processed";
  if(!["new","pending","pending_approval","approved","waiting_payment","awaiting_payment","unpaid","review"].includes(status))return "job_not_eligible";
  if(!["","pending","unpaid","waiting_payment","awaiting_payment"].includes(payment))return "payment_state_not_eligible";
  const approved=Math.round(Number(quote.approved_price)*100);
  const charge=Math.round(Number(quote.customer_charge)*100);
  if(!Number.isSafeInteger(approved)||approved<=0||(charge>0&&charge!==approved))return "approved_amount_invalid";
  if(session.currency!=="usd"||!Number.isSafeInteger(session.amount_total)||session.amount_total!==approved||String(session.metadata?.amount_cents||"")!==String(approved))return "amount_or_currency_mismatch";
  return "accept";
}
module.exports = { paymentDecision };

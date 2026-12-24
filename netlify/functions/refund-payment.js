const { reconcileSession } = require("./_stripe-financial-ledger");
const { isProductionRequest } = require("./_payment-environment");
const crypto = require("crypto");
const {
  getStripeSecretKey,
  loadQuoteById,
  parseAmountToCents,
  requireDispatchAccess,
  sendResendEmail,
  supabaseRequest,
  toJsonResponse
} = require("./_shared");

async function stripeRequest(path, options = {}) {
  const response = await fetch(`https://api.stripe.com/v1/${path.replace(/^\//, "")}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${getStripeSecretKey()}`,
      ...(options.headers || {})
    }
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data?.error?.message || `Stripe request failed (${response.status})`);
    error.statusCode = response.status;
    throw error;
  }
  return data;
}

async function findCompletedCheckoutSession(quoteId) {
  let startingAfter = "";
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({ limit: "100" });
    if (startingAfter) params.set("starting_after", startingAfter);
    const result = await stripeRequest(`checkout/sessions?${params.toString()}`);
    const sessions = Array.isArray(result.data) ? result.data : [];
    const match = sessions.find(session =>
      String(session?.metadata?.quote_id || "") === String(quoteId) &&
      session?.payment_status === "paid" &&
      session?.payment_intent
    );
    if (match) return match;
    if (!result.has_more || !sessions.length) break;
    startingAfter = String(sessions[sessions.length - 1].id || "");
    if (!startingAfter) break;
  }
  return null;
}

const rpc=(name,args)=>supabaseRequest("rpc/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});
async function reconcileReservedRefund(quoteId,refundId){
 if(!/^re_[a-zA-Z0-9]+$/.test(refundId))return toJsonResponse(400,{error:"Enter the Stripe refund ID (re_...)."});
 const refund=await stripeRequest("refunds/"+encodeURIComponent(refundId));
 const request=String(refund.metadata?.mg_request_id||"");
 if(refund.metadata?.quote_id!==quoteId||!request||!/^[a-zA-Z0-9_-]{1,80}$/.test(request))return toJsonResponse(409,{error:"Refund does not match a reserved MG Express request."});
 const rows=await supabaseRequest("mc_refund_attempts?select=request_id,amount_cents,state,reason&quote_id=eq."+encodeURIComponent(quoteId)+"&request_id=eq."+encodeURIComponent(request)+"&state=eq.unresolved");
 const pending=rows?.[0];
 if(!pending||Number(pending.amount_cents)!==Number(refund.amount))return toJsonResponse(409,{error:"No matching unresolved refund reservation."});
 const session=await findCompletedCheckoutSession(quoteId);
 if(!session||String(session.payment_intent)!==String(refund.payment_intent))return toJsonResponse(409,{error:"Refund payment could not be matched to this delivery."});
 if(["failed","canceled"].includes(refund.status)){
  if(await rpc("mc_fail_refund",{p_quote:quoteId,p_request:request,p_stripe:refund.id})!==true)return toJsonResponse(409,{error:"Refund reservation changed."});
  return toJsonResponse(200,{ok:true,message:"Verified failed or canceled refund recorded. No refund was initiated."});
 }
 if(refund.status!=="succeeded")return toJsonResponse(409,{error:"Refund remains pending or unresolved. No new refund initiated."});
 const charge=await stripeRequest("charges/"+encodeURIComponent(refund.charge));
 const refunded=Number(charge.amount_refunded),paid=Number(charge.amount);
 if(!Number.isFinite(refunded)||!Number.isFinite(paid)||paid<=0||refunded<Number(refund.amount))return toJsonResponse(409,{error:"Stripe charge totals require review."});
 const status=refunded>=paid?"refunded":"partially_refunded";
 const note="[REFUND RECONCILED "+new Date().toISOString()+"] "+money(Number(refund.amount))+"; Stripe refund: "+refund.id+"; reason: "+pending.reason;
 if(await rpc("mc_record_refund",{p_quote:quoteId,p_request:request,p_stripe:refund.id,p_status:status,p_audit:note})!==true)return toJsonResponse(409,{error:"Refund reservation changed."});
 try{await reconcileSession(session);}catch(error){console.warn("Refund ledger sync pending",{code:error?.statusCode||500});}
 return toJsonResponse(200,{ok:true,message:"Verified Stripe refund recorded. No new refund or email was sent."});
}
function money(cents) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

exports.handler = async function handler(event) {
  try {
    if (event.httpMethod !== "POST") return toJsonResponse(405, { error: "Method not allowed" });
    if(!isProductionRequest(event)||(process.env.CONTEXT&&process.env.CONTEXT!=="production"))return toJsonResponse(403,{error:"Refunds are available only in production."});
    const dispatch = await requireDispatchAccess(event);
    const body = event.body ? JSON.parse(event.body) : {};
    const quoteId = String(body.quote_id || "").trim();
    const refundType = String(body.refund_type || "partial").trim().toLowerCase();
    const reason = String(body.reason || "").trim().slice(0, 500);
    const requestId = String(body.request_id || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(quoteId)) return toJsonResponse(400, { error: "Valid quote_id is required" });
    if(body.reconcile_only===true)return await reconcileReservedRefund(quoteId,String(body.stripe_refund_id||"").trim());
    if (!reason) return toJsonResponse(400, { error: "A refund reason is required." });
    if (!["full", "partial"].includes(refundType)) return toJsonResponse(400, { error: "Choose a full or partial refund." });

    const quote = await loadQuoteById(quoteId, "id,job_number,customer_name,customer_email,approved_price,customer_charge,payment_status,status,special_instructions,master_contractor_offer_id");
    if (!quote) return toJsonResponse(404, { error: "Job not found" });
    if (!["paid", "partially_refunded"].includes(String(quote.payment_status || "").toLowerCase())) {
      return toJsonResponse(409, { error: "Only paid Stripe jobs can be refunded." });
    }

    if(quote.master_contractor_offer_id&&!["cancelled","canceled","delivered","completed"].includes(quote.status))return toJsonResponse(409,{error:"Resolve contractor custody and cancel or complete the job before refunding."});
    const session = await findCompletedCheckoutSession(quote.id);
    if (!session) {
      return toJsonResponse(404, { error: "No completed Stripe payment was found for this job. A manually marked-paid job must be refunded outside Stripe." });
    }

    const paymentIntent = await stripeRequest(`payment_intents/${encodeURIComponent(session.payment_intent)}`);
    const chargeId = String(paymentIntent.latest_charge || "");
    if (!chargeId) return toJsonResponse(409, { error: "Stripe did not return a refundable charge for this job." });
    const charge = await stripeRequest(`charges/${encodeURIComponent(chargeId)}`);
    const paidCents = Number(charge.amount || 0);
    const refundedBefore = Number(charge.amount_refunded || 0);
    const remainingCents = Math.max(0, paidCents - refundedBefore);
    if (!remainingCents) return toJsonResponse(409, { error: "This payment has already been fully refunded." });

    const requestedCents = refundType === "full" ? remainingCents : parseAmountToCents(body.amount);
    if (!requestedCents || requestedCents <= 0) return toJsonResponse(400, { error: "Enter a valid partial refund amount." });
    if (requestedCents > remainingCents) {
      return toJsonResponse(400, { error: `The maximum refundable amount is ${money(remainingCents)}.` });
    }

    const params = new URLSearchParams({
      payment_intent: String(session.payment_intent),
      amount: String(requestedCents),
      reason: "requested_by_customer",
      "metadata[quote_id]": String(quote.id),
      "metadata[mg_request_id]": requestId,
      "metadata[job_number]": String(quote.job_number || ""),
      "metadata[dispatch_reason]": reason,
      "metadata[authorized_by]": String(dispatch.user?.email || dispatch.user?.id || "dispatch")
    });
    // Serialize refunds and contractor handoffs on the quote row before external money movement.
    const reserved=await rpc("mc_reserve_refund",{p_quote:quote.id,p_request:requestId,p_actor:dispatch.user.id,p_amount:requestedCents,p_reason:reason});
    if(reserved!==true)return toJsonResponse(409,{error:"Refund cannot start: job changed, contractor custody unresolved, or a previous refund requires reconciliation. Check Stripe before retrying."});
    let refund;
    try{refund = await stripeRequest("refunds", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `mg-refund-${quote.id}-${requestId}`
      },
      body: params.toString()
    });}catch(error){console.warn("Refund outcome requires reconciliation",{quote_id:quote.id,request_id:requestId,status:error.statusCode});return toJsonResponse(409,{error:"Refund outcome not confirmed. Check Stripe and reconcile the reserved request before retrying. No second refund will be initiated."});}
    if(refund.status!=="succeeded"||!refund.id)return toJsonResponse(409,{error:"Stripe refund is not confirmed as succeeded. Reconcile the reserved request in Stripe before retrying.",refund_id:refund.id||null,refund_status:refund.status||"unknown"});

    const totalRefunded = refundedBefore + Number(refund.amount || requestedCents);
    const fullyRefunded = totalRefunded >= paidCents;
    const timestamp = new Date().toISOString();
    const auditLine = `[REFUND ${timestamp}] ${money(Number(refund.amount || requestedCents))} ${fullyRefunded ? "full" : "partial"}; reason: ${reason}; Stripe refund: ${refund.id}; authorized by: ${dispatch.user?.email || dispatch.user?.id || "dispatch"}`;
    try{
      const recorded=await rpc("mc_record_refund",{p_quote:quote.id,p_request:requestId,p_stripe:refund.id,p_status:fullyRefunded?"refunded":"partially_refunded",p_audit:auditLine});
      if(recorded!==true)throw Error("Recording failed");
    }catch(error){console.warn("Stripe refund succeeded, database reconciliation pending",{quote_id:quote.id,refund_id:refund.id});return toJsonResponse(409,{error:"Stripe refund succeeded, but recording requires reconciliation. Do not refund again.",refund_id:refund.id});}

    let customerEmailSent = false;
    if (quote.customer_email) {
      try{const email = await sendResendEmail({
        from: "MG Express Billing <billing@notify.migenteexpress.com>",
        to: quote.customer_email,
        subject: `MG Express Refund Issued — ${quote.job_number || quote.id}`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#17221e"><h2>Your refund has been issued</h2><p>MG Express issued a refund of <strong>${money(Number(refund.amount || requestedCents))}</strong> for job ${quote.job_number || quote.id}.</p><p>The credit will return to the original payment method. Your bank controls when it appears on your account.</p><p><strong>Reason:</strong> ${reason.replace(/[&<>"']/g, value => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[value]))}</p></div>`,
        text: `MG Express issued a refund of ${money(Number(refund.amount || requestedCents))} for job ${quote.job_number || quote.id}. The credit will return to the original payment method. Reason: ${reason}`
      });
      customerEmailSent = Boolean(email.configured);}catch(error){console.warn("Refund recorded; customer notification failed",{quote_id:quote.id});}
    }

    // Accounting only: do not repeat an already-issued refund if ledger sync fails.
    if(isProductionRequest(event)&&(!process.env.CONTEXT||process.env.CONTEXT==="production")){
      try{await reconcileSession(session);}catch(error){console.warn("Stripe refund ledger sync pending",{code:error?.statusCode||500});}
    }
    return toJsonResponse(200, {
      ok: true,
      refund_id: refund.id,
      refund_status: refund.status,
      amount_refunded: Number(refund.amount || requestedCents) / 100,
      amount_label: money(Number(refund.amount || requestedCents)),
      total_refunded: totalRefunded / 100,
      remaining_refundable: Math.max(0, paidCents - totalRefunded) / 100,
      payment_status: fullyRefunded ? "refunded" : "partially_refunded",
      customer_email_sent: customerEmailSent
    });
  } catch (error) {
    console.error("refund-payment failed", error);
    return toJsonResponse(error.statusCode || 500, { error: error.message || "Unable to issue refund" });
  }
};

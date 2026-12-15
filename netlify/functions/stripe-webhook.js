const {handleOfferPayment}=require("./_reschedule");
const { reconcileSession, reconcileRefundIntent, liveKey } = require("./_stripe-financial-ledger");
const { isProductionRequest } = require("./_payment-environment");
const {
  getStripeWebhookSecret,
  getStripeSecretKey,
  loadQuoteById,
  sendResendEmail,
  sendTwilioSms,
  supabaseRequest,
  toJsonResponse,
  verifyStripeWebhookSignature
} = require("./_shared");

const { paymentDecision } = require("./_payment-verification");
const { expireOtherOpenSessions } = require("./_checkout-sessions");

function parseEvent(rawBody) {
  try {
    return JSON.parse(rawBody);
  } catch (_error) {
    return null;
  }
}

async function maybeSendCustomerConfirmation({ quote, amountLabel, checkoutUrl }) {
  const confirmations = [];

  if (quote.customer_email) {
    const emailResult = await sendResendEmail({
      from: "MG Express Quotes <quotes@notify.migenteexpress.com>",
      to: quote.customer_email,
      subject: `MG Express Payment Received — ${quote.job_number || quote.id}`,
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#17221e">
          <p>MG Express</p>
          <p>Payment received for ${quote.job_number || quote.id}.</p>
          <p><strong>Amount Paid:</strong> ${amountLabel}</p>
          <p>Your delivery has been released to dispatch.</p>
          <p>Thank you.</p>
        </div>
      `,
      text: [
        "MG Express",
        `Payment received for ${quote.job_number || quote.id}.`,
        `Amount Paid: ${amountLabel}`,
        "Your delivery has been released to dispatch.",
        "Thank you."
      ].join("\n\n")
    });

    if (emailResult.configured) {
      confirmations.push("email");
    }
  }

  if (quote.customer_phone) {
    const smsResult = await sendTwilioSms({
      to: quote.customer_phone,
      body: `MG Express: Payment received for ${quote.job_number || quote.id}. Amount paid: ${amountLabel}. Your delivery has been released to dispatch.`
    });

    if (smsResult.configured) {
      confirmations.push("text");
    }
  }

  return confirmations;
}

exports.handler = async function handler(event) {
  try {
    if (event.httpMethod !== "POST") {
      return toJsonResponse(405, { error: "Method not allowed" });
    }

    const rawBody = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    const signatureHeader = event.headers["stripe-signature"] || event.headers["Stripe-Signature"] || event.headers["STRIPE-SIGNATURE"] || "";
    const webhookSecret = getStripeWebhookSecret();

    if (!verifyStripeWebhookSignature(rawBody, signatureHeader, webhookSecret)) {
      return toJsonResponse(400, { error: "Invalid Stripe signature" });
    }

    const stripeEvent = parseEvent(rawBody);
    if (!stripeEvent) {
      return toJsonResponse(400, { error: "Invalid webhook payload" });
    }

    // Refunds created outside the dispatch portal can be reconciled when Stripe
    // delivers one of these signed events. No order update or customer email here.
    if(["charge.refunded","refund.created","refund.updated","refund.failed"].includes(stripeEvent.type)){
      if(!stripeEvent.livemode||!liveKey(getStripeSecretKey())||!isProductionRequest(event)||(process.env.CONTEXT&&process.env.CONTEXT!=="production"))return toJsonResponse(200,{received:true,ignored:true});
      const obj=stripeEvent.data?.object;
      if(obj?.livemode!==true)return toJsonResponse(200,{received:true,ignored:true});
      const pi=typeof obj.payment_intent==="string"?obj.payment_intent:obj.payment_intent?.id;
      const recorded=await reconcileRefundIntent(pi);
      return toJsonResponse(200,{received:true,ledger_records:recorded});
    }
    if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(stripeEvent.type)) {
      return toJsonResponse(200, { received: true, ignored: true, type: stripeEvent.type });
    }

    const session = stripeEvent.data && stripeEvent.data.object ? stripeEvent.data.object : null;
    const quoteId = String(session?.metadata?.quote_id || "").trim();
    const jobNumber = String(session?.metadata?.job_number || "").trim();

    if (!quoteId) {
      return toJsonResponse(200, { received: true, ignored: true, reason: "missing_quote_id" });
    }

    const quote = await loadQuoteById(
      quoteId,
      "id,job_number,customer_name,customer_email,customer_phone,approved_price,customer_charge,payment_status,status"
    );

    if (!quote) {
      return toJsonResponse(200, { received: true, ignored: true, reason: "quote_not_found", quote_id: quoteId, job_number: jobNumber });
    }

    const decision = paymentDecision(stripeEvent, quote, getStripeSecretKey());
    async function recordLedger() {
      if (!stripeEvent.livemode || !isProductionRequest(event) || (process.env.CONTEXT && process.env.CONTEXT !== "production")) return;
      try { await reconcileSession(session); }
      catch (error) { console.warn("Stripe ledger sync pending", { event_id: stripeEvent.id, code: error?.statusCode || 500 }); }
    }
    if (session?.metadata?.reschedule_offer_id || quote.status==="awaiting_reschedule") {
      if(!stripeEvent.livemode||!liveKey(getStripeSecretKey())||!isProductionRequest(event)||(process.env.CONTEXT&&process.env.CONTEXT!=="production"))return toJsonResponse(200,{received:true,ignored:true});
      const outcome=await handleOfferPayment(stripeEvent,quote,getStripeSecretKey());
      await recordLedger();
      return toJsonResponse(200,{received:true,...outcome});
    }
    if (decision !== "accept") {
      if(decision==="already_processed") await recordLedger();
      if (!["already_processed", "payment_not_confirmed"].includes(decision)) {
        console.warn("Stripe payment requires dispatch review", { quote_id: quote.id, reason: decision, event_id: stripeEvent.id });
      }
      return toJsonResponse(200, { received: true, ignored: true, reason: decision, quote_id: quote.id });
    }

    const amountLabel = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(session.amount_total / 100);

    // Compare-and-set: concurrent events, cancellations and price edits cannot
    // overwrite a newer order state or send the confirmation twice.
    const filters = new URLSearchParams({id: "eq." + quote.id});
    for (const field of ["status", "payment_status", "approved_price", "customer_charge"]) {
      filters.set(field, quote[field] == null ? "is.null" : "eq." + quote[field]);
    }
    const updated = await supabaseRequest("quotes?" + filters.toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payment_status: "paid", status: "ready_to_dispatch" })
    });
    if (!Array.isArray(updated) || updated.length === 0) {
      const current = await loadQuoteById(quote.id, "id,payment_status,status");
      if (["paid", "refunded", "partially_refunded"].includes(String(current?.payment_status || "").toLowerCase())) {
        return toJsonResponse(200, { received: true, ignored: true, reason: "already_processed", quote_id: quote.id });
      }
      console.warn("Stripe payment order changed before confirmation", { quote_id: quote.id, event_id: stripeEvent.id });
      return toJsonResponse(409, { error: "Order changed during payment verification; retry required." });
    }

    try {
      // Close any other still-open link for this job so it cannot be paid twice.
      await expireOtherOpenSessions(quote.id, session.id);
    } catch (error) {
      console.error("Payment recorded but other checkout links could not be expired", { quote_id: quote.id, message: error?.message });
    }

    let confirmations = [];
    try {
      confirmations = await maybeSendCustomerConfirmation({ quote, amountLabel, checkoutUrl: String(session?.url || "") });
    } catch (error) {
      // Payment is already recorded. Never reopen or repeat it if messaging fails.
      console.error("Payment recorded but customer confirmation failed", { quote_id: quote.id, message: error?.message });
    }

    await recordLedger();
    return toJsonResponse(200, {
      received: true,
      processed: true,
      quote_id: quote.id,
      job_number: quote.job_number || jobNumber,
      updated: true,
      payment_status: "paid",
      job_status: "ready_to_dispatch",
      confirmations
    });
  } catch (error) {
    console.error("stripe-webhook failed", error);
    return toJsonResponse(error.statusCode || 500, {
      error: error.message || "Stripe webhook processing failed"
    });
  }
};
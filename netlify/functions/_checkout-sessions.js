"use strict";
// Resolves the ONE payable Stripe Checkout session for a job.
// Stripe is the source of truth: sessions are tied to the job by metadata
// (quote_id, job_number, amount_cents) and their real status is read from Stripe
// every time, so a resend never creates a second payable link for the same job.
const crypto = require("crypto");

const {loadQuoteById}=require("./_shared");
async function ensureNoOffer(quoteId){const q=await loadQuoteById(quoteId,"id,status");if(!q||q.status==="awaiting_reschedule")throw Object.assign(new Error("Use the revised schedule offer instead of a normal payment link."),{statusCode:409});}
const STRIPE_API = "https://api.stripe.com/v1";
// Checkout sessions live at most 24h; look slightly further back.
const LOOKBACK_SECONDS = 25 * 60 * 60;
const MAX_PAGES = 5;
// Never send a link that expires within the next hour.
const MIN_REMAINING_SECONDS = 60 * 60;

function stripeKey() {
  const key = String(process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key) throw Object.assign(new Error("Stripe is not configured."), { statusCode: 503 });
  return key;
}

function stripeMode(key = stripeKey()) {
  return /^(?:sk|rk)_(live|test)_/.exec(key)?.[1] || "unknown";
}

function isStripeCheckoutUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && url.hostname === "checkout.stripe.com" && !url.port;
  } catch (_error) {
    return false;
  }
}

async function stripeRequest(method, path, params, { idempotencyKey } = {}) {
  const body = params ? new URLSearchParams(params).toString() : "";
  const url = method === "GET" && body ? `${STRIPE_API}${path}?${body}` : `${STRIPE_API}${path}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      ...(method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
    },
    ...(method === "GET" ? {} : { body })
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(json?.error?.message || `Stripe request failed (${response.status})`);
    error.statusCode = response.status >= 500 ? 502 : response.status;
    error.stripeCode = json?.error?.code || "";
    throw error;
  }
  return json;
}

async function listJobSessions(quoteId, nowSeconds = Math.floor(Date.now() / 1000)) {
  const matches = [];
  let startingAfter = "";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = { limit: "100", "created[gte]": String(nowSeconds - LOOKBACK_SECONDS) };
    if (startingAfter) params.starting_after = startingAfter;
    const result = await stripeRequest("GET", "/checkout/sessions", params);
    const rows = Array.isArray(result?.data) ? result.data : [];
    rows.forEach(session => {
      if (String(session?.metadata?.quote_id || "") === String(quoteId)) matches.push(session);
    });
    if (!result?.has_more || !rows.length) return matches;
    startingAfter = rows[rows.length - 1].id;
  }
  // Fail closed: if we cannot see every recent session we cannot rule out a
  // second payable link, so refuse rather than risk a duplicate charge.
  throw Object.assign(new Error("Unable to verify existing Stripe sessions for this job. Try again shortly."), { statusCode: 503 });
}

function isPaidOrComplete(session) {
  return session?.status === "complete" || session?.payment_status === "paid" || session?.payment_status === "no_payment_required";
}

function sessionMatches(session, quote, amountCents, nowSeconds) {
  return !session?.metadata?.reschedule_offer_id && session?.status === "open" &&
    session.mode === "payment" &&
    session.currency === "usd" &&
    session.amount_total === amountCents &&
    String(session.metadata?.amount_cents || "") === String(amountCents) &&
    String(session.metadata?.job_number || "") === String(quote.job_number || "") &&
    Number(session.expires_at) - nowSeconds >= MIN_REMAINING_SECONDS &&
    isStripeCheckoutUrl(session.url);
}

function idempotencyKeyFor(quote, amountCents, generation) {
  const email = String(quote.customer_email || "").trim().toLowerCase();
  const digest = crypto.createHash("sha256").update(`${quote.id}|${quote.job_number || ""}|${amountCents}|${email}|${generation}`).digest("hex").slice(0, 32);
  return `mgx-checkout-${digest}`;
}

function checkoutParams(quote, amountCents) {
  const params = {
    mode: "payment",
    // Customer-facing Checkout must never return to the authenticated dispatch application.
    success_url: "https://migenteexpress.com/payment-success/",
    cancel_url: "https://migenteexpress.com/",
    "payment_method_types[0]": "card",
    client_reference_id: String(quote.id),
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(amountCents),
    "line_items[0][price_data][product_data][name]": `MG Express Delivery ${quote.job_number || quote.id}`,
    "metadata[quote_id]": String(quote.id),
    "metadata[job_number]": String(quote.job_number || ""),
    "metadata[amount_cents]": String(amountCents),
    "payment_intent_data[metadata][quote_id]": String(quote.id),
    "payment_intent_data[metadata][job_number]": String(quote.job_number || "")
  };
  const email = String(quote.customer_email || "").trim();
  if (email) params.customer_email = email;
  if (quote.customer_name) params["metadata[customer_name]"] = String(quote.customer_name).slice(0, 400);
  return params;
}

async function expireSession(session) {
  try {
    return await stripeRequest("POST", `/checkout/sessions/${encodeURIComponent(session.id)}/expire`, null);
  } catch (error) {
    // A session that completed between listing and expiring must block the resend.
    const fresh = await stripeRequest("GET", `/checkout/sessions/${encodeURIComponent(session.id)}`, null).catch(() => null);
    if (fresh && isPaidOrComplete(fresh)) {
      throw Object.assign(new Error("Stripe shows this job was just paid. Refresh before sending anything."), { statusCode: 409, code: "already_paid_in_stripe" });
    }
    if (fresh && fresh.status === "expired") return fresh;
    throw error;
  }
}

/**
 * Returns { session, reused, expired_session_ids } for the job and amount.
 * dryRun: read Stripe only; never create or expire (used on deploy previews
 * running with a live Stripe key).
 */
async function resolveCheckoutSession({ quote, amountCents, dryRun = false, nowSeconds = Math.floor(Date.now() / 1000), checkQuote = ensureNoOffer }) {
  if (!quote?.id) throw Object.assign(new Error("Job not found"), { statusCode: 404 });
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw Object.assign(new Error("Invalid amount"), { statusCode: 400 });

  await checkQuote(quote.id);
  const sessions = await listJobSessions(quote.id, nowSeconds);
  if (sessions.some(isPaidOrComplete)) {
    throw Object.assign(new Error("Stripe already shows a completed payment for this job. Wait for the payment confirmation instead of sending another link."), { statusCode: 409, code: "already_paid_in_stripe" });
  }

  if(sessions.some(session=>session.status==="open"&&session.metadata?.reschedule_offer_id))throw Object.assign(new Error("A revised schedule checkout is open. Manage the offer instead."),{statusCode:409});
  const open = sessions.filter(session => session.status === "open").sort((a, b) => Number(b.created) - Number(a.created));
  const keep = open.find(session => sessionMatches(session, quote, amountCents, nowSeconds)) || null;
  const stale = open.filter(session => session !== keep);

  if (dryRun) {
    return { session: keep, reused: Boolean(keep), dry_run: true, would_expire: stale.map(s => s.id), would_create: !keep };
  }

  // Expire every other open link first (old price, expiring soon, or a duplicate)
  // so exactly one payable Checkout exists for the job.
  const expired = [];
  for (const session of stale) {
    await checkQuote(quote.id);
    await expireSession(session);
    expired.push(session.id);
  }

  await checkQuote(quote.id);
  if (keep) return { session: keep, reused: true, expired_session_ids: expired };

  const created = await stripeRequest("POST", "/checkout/sessions", checkoutParams(quote, amountCents), {
    idempotencyKey: idempotencyKeyFor(quote, amountCents, sessions.length)
  });
  if (!isStripeCheckoutUrl(created?.url) || String(created?.metadata?.quote_id || "") !== String(quote.id) || created.amount_total !== amountCents) {
    throw Object.assign(new Error("Stripe returned an unexpected checkout session."), { statusCode: 502 });
  }
  if (created.status !== "open") {
    // Idempotent replay of a session that already closed: never send it.
    throw Object.assign(new Error("The previous Stripe link for this job just closed. Try again."), { statusCode: 409 });
  }
  try{await checkQuote(quote.id);}catch(e){await expireSession(created);throw e;}
  return { session: created, reused: false, expired_session_ids: expired };
}

/** After a confirmed payment, close every other open link so it cannot be paid twice. */
async function expireOtherOpenSessions(quoteId, paidSessionId) {
  const sessions = await listJobSessions(quoteId);
  const others = sessions.filter(session => session.status === "open" && session.id !== paidSessionId);
  const results = await Promise.allSettled(others.map(session => stripeRequest("POST", `/checkout/sessions/${encodeURIComponent(session.id)}/expire`, null)));
  return results.filter(result => result.status === "fulfilled").length;
}

module.exports = {
  expireOtherOpenSessions,
  isStripeCheckoutUrl,
  listJobSessions,
  resolveCheckoutSession,
  stripeMode,
  _test: { sessionMatches, idempotencyKeyFor, checkoutParams }
};

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStripe, freshRequire, openSession, stubModule } = require("./_helpers");

process.env.STRIPE_SECRET_KEY = "sk_test_simulated";
delete process.env.PAYMENT_MESSAGES_ENABLED;
delete process.env.PAYMENT_PREVIEW_STRIPE_WRITES;
const ID = "11111111-1111-4111-8111-111111111111";

function setup({ quote = {}, sessions = [openSession()], dispatchOk = true } = {}) {
  const sent = { email: [], sms: [], patches: [] };
  const row = { id: ID, job_number: "DSP-100", customer_name: "Real Customer", customer_email: "owner@customer.test", customer_phone: "303-555-0100", approved_price: 45, customer_charge: 45, payment_status: "waiting_payment", status: "waiting_payment", ...quote };
  stubModule("netlify/functions/_shared.js", {
    requireDispatchAccess: async () => { if (!dispatchOk) throw Object.assign(new Error("Dispatch access required"), { statusCode: 403 }); return { user: { id: "dispatcher" } }; },
    loadQuoteById: async id => (id === ID ? { ...row } : null),
    parseAmountToCents: value => { const n = Number(String(value ?? "").replace(/[^0-9.-]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) : null; },
    supabaseRequest: async (path, options) => { sent.patches.push({ path, body: JSON.parse(options.body) }); return [{ id: ID }]; },
    sendResendEmail: async message => { sent.email.push(message); return { configured: true }; },
    sendTwilioSms: async message => { sent.sms.push(message); return { configured: true }; },
    toJsonResponse: (statusCode, body) => ({ statusCode, body: JSON.stringify(body) })
  });
  freshRequire("netlify/functions/_checkout-sessions.js");
  freshRequire("netlify/functions/_payment-environment.js");
  const handler = freshRequire("netlify/functions/send-payment-link.js").handler;
  const stripe = fakeStripe({ sessions });
  global.fetch = stripe.fetch;
  const call = async (body, host = "portal.migenteexpress.com") => {
    const res = await handler({ httpMethod: "POST", headers: { host, authorization: "Bearer t" }, body: JSON.stringify({ quote_id: ID, ...body }) });
    return { status: res.statusCode, data: JSON.parse(res.body) };
  };
  return { call, sent, stripe };
}

const noPortalLinks = text => assert.doesNotMatch(String(text), /portal\.migenteexpress\.com|netlify\.app|invoice\.html|bol\.html/);

test("resend by email reuses the open Stripe link and emails only the Stripe URL", async () => {
  const { call, sent, stripe } = setup();
  const { status, data } = await call({ mode: "email" });
  assert.equal(status, 200);
  assert.equal(data.reused, true);
  assert.equal(data.checkout_url, openSession().url);
  assert.equal(sent.email.length, 1);
  assert.equal(sent.email[0].to, "owner@customer.test");
  assert.ok(sent.email[0].text.includes(openSession().url));
  noPortalLinks(sent.email[0].html); noPortalLinks(sent.email[0].text);
  assert.ok(sent.email[0].idempotencyKey.startsWith("payment-link-cs_test_open-"));
  assert.equal(stripe.created, 0);
});

test("alternate email is used for this send only and never written to the job", async () => {
  const { call, sent } = setup();
  const { status, data } = await call({ mode: "email", recipient_email: "ap@other.test" });
  assert.equal(status, 200);
  assert.equal(sent.email[0].to, "ap@other.test");
  assert.equal(data.used_alternate.email, true);
  assert.equal(sent.patches.length, 0);
  assert.equal(data.recipients.email, "ap***@other.test");
});

test("SMS to alternate number is normalized to E.164 and contains only the Stripe link", async () => {
  const { call, sent } = setup();
  const { status } = await call({ mode: "text", recipient_phone: "(720) 555-0199" });
  assert.equal(status, 200);
  assert.equal(sent.sms[0].to, "+17205550199");
  assert.match(sent.sms[0].body, /https:\/\/checkout\.stripe\.com\//);
  noPortalLinks(sent.sms[0].body);
});

test("invalid alternate recipients are rejected before Stripe is touched", async () => {
  const { call, stripe } = setup();
  assert.equal((await call({ mode: "email", recipient_email: "not-an-email" })).status, 400);
  assert.equal((await call({ mode: "text", recipient_phone: "12345" })).status, 400);
  assert.equal((await call({ mode: "text", recipient_phone: "303-555-0100; DROP" })).status, 400);
  assert.equal(stripe.calls.length, 0);
});

test("copy-link mode returns the real Stripe URL and sends nothing", async () => {
  const { call, sent } = setup();
  const { status, data } = await call({ mode: "link" });
  assert.equal(status, 200);
  assert.equal(data.checkout_url, openSession().url);
  assert.equal(data.sent, false);
  assert.equal(sent.email.length + sent.sms.length, 0);
});

test("client-supplied checkout URLs are ignored", async () => {
  const { call, sent } = setup();
  const { data } = await call({ mode: "email", checkout_url: "https://checkout.stripe.com/c/pay/cs_someone_else" });
  assert.equal(data.checkout_url, openSession().url);
  assert.ok(!sent.email[0].text.includes("cs_someone_else"));
});

test("deploy preview hosts never message customers", async () => {
  const { call, sent } = setup();
  const { status, data } = await call({ mode: "both" }, "deploy-preview-42--mgexportal.netlify.app");
  assert.equal(status, 200);
  assert.equal(data.sent, false);
  assert.equal(sent.email.length + sent.sms.length, 0);
  assert.match(data.errors.join(" "), /Preview mode/);
});

test("deploy preview with a LIVE Stripe key is read-only", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_simulated";
  try {
    const { call, stripe, sent } = setup({ sessions: [] });
    const { status, data } = await call({ mode: "email", final_amount: "45.00", expected_approved_amount: "45.00" }, "deploy-preview-42--mgexportal.netlify.app");
    assert.equal(status, 200);
    assert.equal(data.dry_run, true);
    assert.equal(stripe.calls.filter(c => c.method === "POST").length, 0);
    assert.equal(sent.patches.length + sent.email.length, 0);
  } finally {
    process.env.STRIPE_SECRET_KEY = "sk_test_simulated";
  }
});

test("paid, account-billed, test and cancelled jobs are refused", async () => {
  for (const quote of [{ payment_status: "paid" }, { payment_status: "account_billing" }, { status: "cancelled" }, { customer_name: "TEST JOB — DO NOT DISPATCH" }, { status: "ready_to_dispatch" }]) {
    const { call, stripe } = setup({ quote });
    assert.equal((await call({ mode: "email" })).status, 409, JSON.stringify(quote));
    assert.equal(stripe.calls.length, 0);
  }
});

test("Stripe already showing a completed payment blocks the resend", async () => {
  const { call, sent } = setup({ sessions: [openSession({ status: "complete", payment_status: "paid" })] });
  const { status, data } = await call({ mode: "email" });
  assert.equal(status, 409);
  assert.equal(data.code, "already_paid_in_stripe");
  assert.equal(sent.email.length, 0);
});

test("stale approved amount is rejected", async () => {
  const { call } = setup();
  assert.equal((await call({ mode: "email", final_amount: "50.00", expected_approved_amount: "50.00" })).status, 409);
});

test("approval uses compare-and-set and creates a session for the new amount", async () => {
  const { call, sent } = setup({ quote: { approved_price: null, customer_charge: null, status: "pending_approval", payment_status: "unpaid" }, sessions: [] });
  const { status, data } = await call({ mode: "link", final_amount: "62.50" });
  assert.equal(status, 200);
  assert.equal(data.amount_cents, 6250);
  assert.match(sent.patches[0].path, /approved_price=is\.null/);
  assert.match(sent.patches[0].path, /status=eq\.pending_approval/);
  assert.equal(sent.patches[0].body.approved_price, 62.5);
});

test("dispatch authorization is required", async () => {
  const { call, stripe } = setup({ dispatchOk: false });
  assert.equal((await call({ mode: "email" })).status, 403);
  assert.equal(stripe.calls.length, 0);
});

test("legacy 'both' sends what exists when the phone is missing", async () => {
  const { call, sent } = setup({ quote: { customer_phone: null } });
  const { status, data } = await call({ mode: "both" });
  assert.equal(status, 200);
  assert.deepEqual(data.sent_via, ["email"]);
  assert.equal(sent.sms.length, 0);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStripe, freshRequire, openSession } = require("./_helpers");

process.env.STRIPE_SECRET_KEY = "sk_test_simulated";
const QUOTE = { id: "11111111-1111-4111-8111-111111111111", job_number: "DSP-100", customer_email: "customer@example.test", customer_name: "Test Customer" };
const load = () => freshRequire("netlify/functions/_checkout-sessions.js");

test("resend reuses the open session for the same job and amount (no new session)", async () => {
  const stripe = fakeStripe({ sessions: [openSession()] });
  global.fetch = stripe.fetch;
  const result = await load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} });
  assert.equal(result.reused, true);
  assert.equal(result.session.id, "cs_test_open");
  assert.equal(stripe.calls.filter(c => c.method === "POST").length, 0);
});

test("price change expires the old link before creating exactly one new session", async () => {
  const stripe = fakeStripe({ sessions: [openSession({ amount_total: 4000, metadata: { ...openSession().metadata, amount_cents: "4000" } })] });
  global.fetch = stripe.fetch;
  const result = await load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} });
  assert.equal(result.reused, false);
  assert.deepEqual(result.expired_session_ids, ["cs_test_open"]);
  assert.equal(stripe.sessions.filter(s => s.status === "open").length, 1);
  assert.equal(result.session.amount_total, 4500);
  const create = stripe.calls.find(c => c.method === "POST" && c.path === "/v1/checkout/sessions");
  assert.match(create.headers["Idempotency-Key"], /^mgx-checkout-[0-9a-f]{32}$/);
  const body = new URLSearchParams(create.body);
  assert.equal(body.get("metadata[quote_id]"), QUOTE.id);
  assert.equal(body.get("success_url"), "https://migenteexpress.com/payment-success/");
});

test("concurrent resolves for a job with no sessions converge on one session via idempotency", async () => {
  const stripe = fakeStripe();
  global.fetch = stripe.fetch;
  const mod = load();
  const [a, b] = await Promise.all([mod.resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} }), mod.resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} })]);
  assert.equal(a.session.id, b.session.id);
  assert.equal(stripe.created, 1);
});

test("a completed Stripe payment blocks any new or resent link", async () => {
  const stripe = fakeStripe({ sessions: [openSession({ id: "cs_paid", status: "complete", payment_status: "paid" }), openSession()] });
  global.fetch = stripe.fetch;
  await assert.rejects(load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} }), err => err.statusCode === 409 && err.code === "already_paid_in_stripe");
  assert.equal(stripe.calls.filter(c => c.method === "POST").length, 0);
});

test("sessions for other jobs are ignored and never expired", async () => {
  const other = openSession({ id: "cs_other", metadata: { quote_id: "other", job_number: "X", amount_cents: "4500" } });
  const stripe = fakeStripe({ sessions: [other] });
  global.fetch = stripe.fetch;
  const result = await load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} });
  assert.equal(result.reused, false);
  assert.equal(stripe.sessions.find(s => s.id === "cs_other").status, "open");
});

test("a link expiring within the hour is replaced, not resent", async () => {
  const now = Math.floor(Date.now() / 1000);
  const stripe = fakeStripe({ sessions: [openSession({ expires_at: now + 600 })] });
  global.fetch = stripe.fetch;
  const result = await load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} });
  assert.equal(result.reused, false);
  assert.deepEqual(result.expired_session_ids, ["cs_test_open"]);
});

test("dry run reads Stripe but never creates or expires", async () => {
  const stripe = fakeStripe({ sessions: [openSession({ amount_total: 4000 })] });
  global.fetch = stripe.fetch;
  const plan = await load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{}, dryRun: true });
  assert.equal(plan.would_create, true);
  assert.deepEqual(plan.would_expire, ["cs_test_open"]);
  assert.equal(stripe.calls.filter(c => c.method === "POST").length, 0);
});

test("fails closed when Stripe history cannot be fully read", async () => {
  const stripe = fakeStripe({ pages: { data: [openSession({ id: "cs_x", metadata: { quote_id: "other" } })], has_more: true } });
  global.fetch = stripe.fetch;
  await assert.rejects(load().resolveCheckoutSession({ quote: QUOTE, amountCents: 4500, checkQuote: async()=>{} }), err => err.statusCode === 503);
  assert.equal(stripe.calls.filter(c => c.method === "POST").length, 0);
});

test("webhook helper expires every other open link after payment", async () => {
  const stripe = fakeStripe({ sessions: [openSession({ id: "cs_paid", status: "complete", payment_status: "paid" }), openSession({ id: "cs_a" }), openSession({ id: "cs_b" })] });
  global.fetch = stripe.fetch;
  const count = await load().expireOtherOpenSessions(QUOTE.id, "cs_paid");
  assert.equal(count, 2);
  assert.equal(stripe.sessions.filter(s => s.status === "open").length, 0);
});

test("only https checkout.stripe.com URLs are accepted", () => {
  const { isStripeCheckoutUrl } = load();
  assert.equal(isStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_1"), true);
  for (const bad of ["http://checkout.stripe.com/x", "https://portal.migenteexpress.com/invoice.html", "https://checkout.stripe.com.evil.test/x", "https://checkout.stripe.com:8443/x", "javascript:alert(1)"]) assert.equal(isStripeCheckoutUrl(bad), false, bad);
});

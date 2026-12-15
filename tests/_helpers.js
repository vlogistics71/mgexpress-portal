"use strict";
// Test helpers: stub CommonJS modules and a fake Stripe API. No network access.
const path = require("node:path");

function stubModule(relativeFromRepo, exportsObject) {
  const file = require.resolve(path.join(__dirname, "..", relativeFromRepo));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObject };
}

function freshRequire(relativeFromRepo) {
  const file = require.resolve(path.join(__dirname, "..", relativeFromRepo));
  delete require.cache[file];
  return require(file);
}

/** In-memory Stripe Checkout Sessions API with call log. */
function fakeStripe({ sessions = [], pages = null } = {}) {
  const state = { sessions: sessions.map(s => ({ ...s })), calls: [], created: 0, idempotency: new Map() };
  const now = () => Math.floor(Date.now() / 1000);
  state.fetch = async (url, options = {}) => {
    const u = new URL(url);
    const method = options.method || "GET";
    state.calls.push({ method, path: u.pathname, headers: options.headers || {}, body: options.body || "" });
    if (!u.hostname.endsWith("stripe.com")) throw new Error("Unexpected network call to " + u.hostname);
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (method === "GET" && u.pathname === "/v1/checkout/sessions") {
      if (pages) return json(200, { data: pages.data, has_more: pages.has_more });
      return json(200, { data: state.sessions, has_more: false });
    }
    const expire = /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/.exec(u.pathname);
    if (method === "POST" && expire) {
      const s = state.sessions.find(x => x.id === decodeURIComponent(expire[1]));
      if (!s || s.status !== "open") return json(400, { error: { message: "not open" } });
      s.status = "expired";
      return json(200, s);
    }
    const one = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(u.pathname);
    if (method === "GET" && one) return json(200, state.sessions.find(x => x.id === decodeURIComponent(one[1])) || {});
    if (method === "POST" && u.pathname === "/v1/checkout/sessions") {
      const key = options.headers["Idempotency-Key"];
      if (key && state.idempotency.has(key)) return json(200, state.idempotency.get(key));
      const p = new URLSearchParams(options.body);
      const s = {
        id: "cs_test_new_" + (++state.created), object: "checkout.session", mode: "payment", status: "open", payment_status: "unpaid",
        currency: p.get("line_items[0][price_data][currency]"), amount_total: Number(p.get("line_items[0][price_data][unit_amount]")),
        created: now(), expires_at: now() + 86400, url: "https://checkout.stripe.com/c/pay/cs_test_new_" + state.created,
        metadata: { quote_id: p.get("metadata[quote_id]"), job_number: p.get("metadata[job_number]"), amount_cents: p.get("metadata[amount_cents]") }
      };
      state.sessions.push(s);
      if (key) state.idempotency.set(key, s);
      return json(200, s);
    }
    return json(404, { error: { message: "unhandled " + method + " " + u.pathname } });
  };
  return state;
}

function openSession(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: "cs_test_open", object: "checkout.session", mode: "payment", status: "open", payment_status: "unpaid", currency: "usd",
    amount_total: 4500, created: now - 600, expires_at: now + 80000, url: "https://checkout.stripe.com/c/pay/cs_test_open",
    metadata: { quote_id: "11111111-1111-4111-8111-111111111111", job_number: "DSP-100", amount_cents: "4500" },
    ...overrides
  };
}

module.exports = { fakeStripe, freshRequire, openSession, stubModule };

"use strict";
// Deploy previews share production data and keys. Customer messaging and live
// Stripe writes are therefore only allowed on the production hostnames unless
// an operator explicitly opts a context in.
const { stripeMode } = require("./_checkout-sessions");

const PRODUCTION_HOSTS = new Set(["portal.migenteexpress.com", "mgexportal.netlify.app", "main--mgexportal.netlify.app"]);

function requestHost(event) {
  const headers = event?.headers || {};
  return String(headers.host || headers.Host || "").trim().toLowerCase().replace(/:\d+$/, "");
}

function isProductionRequest(event) {
  return PRODUCTION_HOSTS.has(requestHost(event));
}

function paymentEnvironment(event) {
  const production = isProductionRequest(event);
  const mode = stripeMode(String(process.env.STRIPE_SECRET_KEY || ""));
  return {
    production,
    // Real customer email / SMS only from production, or when explicitly enabled.
    messagingEnabled: production || String(process.env.PAYMENT_MESSAGES_ENABLED || "") === "true",
    // Creating / expiring sessions with a LIVE key is only allowed from production.
    stripeDryRun: !production && mode !== "test" && String(process.env.PAYMENT_PREVIEW_STRIPE_WRITES || "") !== "true"
  };
}

module.exports = { isProductionRequest, paymentEnvironment, requestHost };

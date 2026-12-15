const {
  loadQuoteById,
  parseAmountToCents,
  requireDispatchAccess,
  sendResendEmail,
  sendTwilioSms,
  supabaseRequest,
  toJsonResponse
} = require("./_shared");
const { isStripeCheckoutUrl, resolveCheckoutSession } = require("./_checkout-sessions");
const { paymentEnvironment } = require("./_payment-environment");

const QUOTE_FIELDS = "id,job_number,customer_name,customer_email,customer_phone,approved_price,customer_charge,payment_status,status";
// "link" creates/reuses the Stripe Checkout and returns it for copying; nothing is sent.
const MODES = new Set(["email", "text", "both", "link"]);

function normalizeMode(value) {
  const mode = String(value || "email").trim().toLowerCase();
  if (mode === "sms") return "text";
  if (mode === "copy") return "link";
  return MODES.has(mode) ? mode : null;
}

function formatAmount(amountCents) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amountCents / 100);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function normalizeEmail(value) {
  const email = String(value || "").trim();
  if (!email) return "";
  return /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(email) && email.length <= 254 ? email : null;
}

/** US numbers to E.164; other countries must already be +E.164. */
function normalizePhone(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/[^0-9+().\-\s]/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1") && /^[2-9]/.test(digits[1])) return `+${digits}`;
  return null;
}

function maskEmail(email) {
  const [user, domain] = String(email).split("@");
  return user && domain ? `${user.slice(0, 2)}***@${domain}` : "";
}

function maskPhone(phone) {
  const digits = String(phone).replace(/\D/g, "");
  return digits ? `***-***-${digits.slice(-4)}` : "";
}

function paymentEmail(quote, amountLabel, checkoutUrl) {
  const job = escapeHtml(quote.job_number || quote.id);
  return {
    subject: `Your MG Express Payment Link — ${quote.job_number || quote.id}`,
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.5;color:#17221e">
        <p>MG Express</p>
        <p>Dispatch reviewed and approved your delivery quote ${job}.</p>
        <p><strong>Amount Due:</strong> ${escapeHtml(amountLabel)}</p>
        <p><a href="${escapeHtml(checkoutUrl)}">Pay Securely with Stripe</a></p>
        <p>After payment is received, your delivery will be released to dispatch.</p>
        <p>Thank you for choosing MG Express.</p>
      </div>
    `,
    text: [
      "MG Express",
      `Dispatch reviewed and approved your delivery quote ${quote.job_number || quote.id}.`,
      `Amount Due: ${amountLabel}`,
      `Pay Securely with Stripe: ${checkoutUrl}`,
      "After payment is received, your delivery will be released to dispatch.",
      "Thank you for choosing MG Express."
    ].join("\n\n")
  };
}

function paymentSms(quote, amountLabel, checkoutUrl) {
  return `MG Express: Payment for delivery ${quote.job_number || quote.id} is ready. Amount due: ${amountLabel}. Pay securely with Stripe: ${checkoutUrl}`;
}

exports.handler = async function handler(event) {
  try {
    if (event.httpMethod !== "POST") return toJsonResponse(405, { error: "Method not allowed" });

    await requireDispatchAccess(event);

    let body;
    try {
      body = event.body ? JSON.parse(event.body) : {};
    } catch (_error) {
      return toJsonResponse(400, { error: "Invalid request body" });
    }
    const quoteId = String(body.quote_id || body.quoteId || "").trim();
    if (!quoteId) return toJsonResponse(400, { error: "quote_id is required" });

    const mode = normalizeMode(body.mode || body.method);
    if (!mode) return toJsonResponse(400, { error: "Choose email, text, both or link." });

    // Optional alternate recipients. They are used for this send only and never
    // overwrite the customer record.
    const alternateEmail = normalizeEmail(body.recipient_email);
    const alternatePhone = normalizePhone(body.recipient_phone);
    const secondEmail = normalizeEmail(body.secondary_email);
    if (secondEmail === null) return toJsonResponse(400, { error: "Enter a valid second email address." });
    if (alternateEmail === null) return toJsonResponse(400, { error: "Enter a valid alternate email address." });
    if (alternatePhone === null) return toJsonResponse(400, { error: "Enter a valid mobile number (10-digit US number or +country code)." });

    const quote = await loadQuoteById(quoteId, QUOTE_FIELDS);
    if(quote?.status==="awaiting_reschedule")return toJsonResponse(409,{error:"Use Reschedule & Send Offer for this job."});
    if (!quote) return toJsonResponse(404, { error: "Job not found" });

    const requestedAmount = body.final_amount ?? body.approved_amount ?? body.amount;
    const isApproval = requestedAmount !== undefined && requestedAmount !== null && requestedAmount !== "";
    if (body.expected_approved_amount != null) {
      const expected = parseAmountToCents(body.expected_approved_amount);
      if (!(expected > 0) || expected !== parseAmountToCents(quote.approved_price) || (isApproval && expected !== parseAmountToCents(requestedAmount))) {
        return toJsonResponse(409, { error: "The approved price changed. Refresh the job and confirm the current amount before sending." });
      }
    }
    if (!isApproval && !(Number(quote.approved_price) > 0)) {
      return toJsonResponse(409, { error: "Enter and approve a final customer price before sending a payment link." });
    }

    const emailTo = alternateEmail || normalizeEmail(quote.customer_email) || "";
    const phoneTo = alternatePhone || normalizePhone(quote.customer_phone) || "";
    const emailRecipients = [...new Map([emailTo, secondEmail].filter(Boolean).map(email => [email.toLowerCase(), email])).values()];
    if (mode === "email" && !emailTo) return toJsonResponse(400, { error: "No valid customer email. Enter an alternate email to send to." });
    if (mode === "text" && !phoneTo) return toJsonResponse(400, { error: "No valid customer mobile number. Enter an alternate number to text." });
    if (mode === "both" && !emailTo && !phoneTo) return toJsonResponse(400, { error: "No valid customer email or mobile number for this job." });

    const paymentState = String(quote.payment_status || "").trim().toLowerCase();
    const jobStatus = String(quote.status || "").trim().toLowerCase();
    if (["cancelled", "canceled", "completed", "delivered"].includes(jobStatus)) {
      return toJsonResponse(409, { error: "Cancelled or completed jobs cannot receive a payment link." });
    }
    if (["paid", "refunded", "partially_refunded", "test", "test_job", "account_billing"].includes(paymentState) || jobStatus === "ready_to_dispatch" || jobStatus === "ready" || String(quote.customer_name || "").startsWith("TEST JOB")) {
      return toJsonResponse(409, { error: "This job is already paid, billed to account, or ready for dispatch." });
    }

    const amountCents = isApproval ? parseAmountToCents(requestedAmount) : parseAmountToCents(Number(quote.customer_charge) > 0 ? quote.customer_charge : quote.approved_price);
    if (!amountCents || amountCents <= 0 || amountCents > 10000000) {
      return toJsonResponse(400, { error: "Enter a valid final customer price between $0.01 and $100,000." });
    }
    if (!isApproval && Number(quote.customer_charge) > 0 && parseAmountToCents(quote.customer_charge) !== parseAmountToCents(quote.approved_price)) {
      return toJsonResponse(409, { error: "Customer charge and approved price differ. Re-approve the final price first." });
    }

    const env = paymentEnvironment(event);
    const amountLabel = formatAmount(amountCents);

    if (env.stripeDryRun) {
      // Preview with a live Stripe key: read Stripe state, change nothing.
      const plan = await resolveCheckoutSession({ quote: { ...quote }, amountCents, dryRun: true });
      return toJsonResponse(200, {
        ok: true, sent: false, dry_run: true, sent_via: [],
        errors: ["Preview mode: no Stripe link was created or expired and nothing was sent."],
        quote_id: quote.id, job_number: quote.job_number || "",
        checkout_url: plan.session?.url || "", checkout_session_id: plan.session?.id || "",
        reused: plan.reused, would_create: plan.would_create, would_expire_count: plan.would_expire.length,
        amount_cents: amountCents, amount_label: amountLabel, approved: false,
        payment_status: quote.payment_status || "waiting_payment", job_status: quote.status || "waiting_payment"
      });
    }

    if (isApproval) {
      // Compare-and-set so a concurrent edit / payment cannot be overwritten.
      const filters = new URLSearchParams({ id: `eq.${quote.id}` });
      ["status", "payment_status", "approved_price", "customer_charge"].forEach(field => {
        filters.set(field, quote[field] == null ? "is.null" : `eq.${quote[field]}`);
      });
      const finalAmount = amountCents / 100;
      const updated = await supabaseRequest(`quotes?${filters.toString()}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved_price: finalAmount, customer_charge: finalAmount, payment_status: "waiting_payment", status: "waiting_payment" })
      });
      if (!Array.isArray(updated) || !updated.length) {
        return toJsonResponse(409, { error: "This job changed while you were approving it. Refresh and try again." });
      }
      Object.assign(quote, { approved_price: finalAmount, customer_charge: finalAmount, payment_status: "waiting_payment", status: "waiting_payment" });
    }

    // Any client-supplied URL is ignored: the link always comes from Stripe and
    // is verified to belong to this job and amount.
    const resolved = await resolveCheckoutSession({ quote, amountCents });
    const checkoutUrl = resolved.session.url;
    if (!isStripeCheckoutUrl(checkoutUrl)) return toJsonResponse(502, { error: "Stripe did not return a valid checkout link." });

    const sentVia = [];
    const errors = [];
    const recipients = {};
    let emailSentCount = 0;

    if (mode !== "link" && !env.messagingEnabled) {
      errors.push("Preview mode: customer messages are disabled. Copy the Stripe link instead.");
    } else {
      if (mode === "both" && !emailTo) errors.push("No customer email is stored for this job.");
      if (mode === "both" && !phoneTo) errors.push("No customer phone number is stored for this job.");
      if ((mode === "email" || mode === "both") && emailTo) {
        const message = paymentEmail(quote, amountLabel, checkoutUrl);
        // Separate messages avoid exposing the other recipient's email address.
        // Both receive the same verified checkout session, never a second charge.
        const sentEmails = [];
        for (const address of emailRecipients) {
          try {
            const result = await sendResendEmail({
              from: "MG Express Quotes <quotes@notify.migenteexpress.com>",
              to: address,
              subject: message.subject,
              html: message.html,
              text: message.text,
              idempotencyKey: `payment-link-${resolved.session.id}-${address.toLowerCase()}-${Math.floor(Date.now() / 600000)}`.slice(0, 256)
            });
            if (result.configured) sentEmails.push(maskEmail(address));
            else errors.push("Email sending is not configured.");
          } catch (_error) {
            errors.push("Email delivery failed for " + maskEmail(address) + ".");
          }
        }
        emailSentCount = sentEmails.length;
        if (emailSentCount) {
          sentVia.push("email");
          recipients.email = sentEmails[0];
          recipients.emails = sentEmails;
        }
      }
      if ((mode === "text" || mode === "both") && phoneTo) {
        try {
          const result = await sendTwilioSms({ to: phoneTo, body: paymentSms(quote, amountLabel, checkoutUrl) });
          if (result.configured) { sentVia.push("text"); recipients.text = maskPhone(phoneTo); }
          else errors.push("SMS sending is not configured.");
        } catch (error) {
          errors.push(`Text failed: ${error.message}`);
        }
      }
    }

    return toJsonResponse(200, {
      ok: true,
      sent: sentVia.length > 0,
      sent_via: sentVia,
      recipients,
      email_sent_count: emailSentCount,
      email_requested_count: (mode === "email" || mode === "both") ? emailRecipients.length : 0,
      used_alternate: { email: Boolean(alternateEmail), text: Boolean(alternatePhone) },
      errors,
      quote_id: quote.id,
      job_number: quote.job_number || "",
      checkout_url: checkoutUrl,
      checkout_session_id: resolved.session.id,
      checkout_expires_at: resolved.session.expires_at || null,
      reused: resolved.reused,
      expired_previous: resolved.expired_session_ids.length,
      amount_cents: amountCents,
      amount_label: amountLabel,
      approved: isApproval,
      payment_status: "waiting_payment",
      job_status: "waiting_payment"
    });
  } catch (error) {
    console.error("send-payment-link failed", { message: error?.message, code: error?.code });
    return toJsonResponse(error.statusCode || 500, { error: error.message || "Unable to send payment link", code: error.code || undefined });
  }
};

exports._test = { normalizeEmail, normalizePhone, normalizeMode };

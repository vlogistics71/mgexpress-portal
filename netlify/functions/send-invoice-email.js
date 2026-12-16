const { documentRecipients } = require("./_document-recipients");
const { createHash } = require("node:crypto");
const { isProductionRequest } = require("./_payment-environment");
const {
  getSiteUrl,
  loadQuoteById,
  sendResendEmail,
  supabaseRequest,
  toJsonResponse
} = require("./_shared");

const INVOICE_SENDER = "MG Express Billing <billing@notify.migenteexpress.com>";
const DISPATCH_ROLES = new Set(["admin", "staff", "dispatcher"]);

function clean(value) {
  return String(value || "").trim().toLowerCase();
}

function hasValue(value) {
  if (value === null || value === undefined) {
    return false;
  }

  if (typeof value === "number") {
    return Number.isFinite(value);
  }

  return String(value).trim() !== "";
}

function firstPresentValue(values) {
  for (const value of values) {
    if (hasValue(value)) {
      return String(value).trim();
    }
  }

  return "";
}

function isMissingColumnError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("column") && (message.includes("does not exist") || message.includes("schema cache") || message.includes("not found"));
}

function parseJsonBody(rawBody) {
  if (!rawBody) {
    return {};
  }

  try {
    return JSON.parse(rawBody);
  } catch (_error) {
    const error = new Error("Invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

function readBearerToken(headers) {
  const authHeader = String(headers?.authorization || headers?.Authorization || "").trim();
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return "";
  }

  return authHeader.slice(7).trim();
}

async function requireDispatchAccess(event) {
  const accessToken = readBearerToken(event.headers || {});
  if (!accessToken) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim();
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    const error = new Error("Server authentication is not configured");
    error.statusCode = 500;
    throw error;
  }

  const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!authResponse.ok) {
    const error = new Error("Invalid or expired session");
    error.statusCode = 401;
    throw error;
  }

  const user = await authResponse.json();
  const profileRows = await supabaseRequest(`profiles?select=id,role,team_disabled_at&id=eq.${encodeURIComponent(user.id)}&limit=1`);
  const profile = Array.isArray(profileRows) ? profileRows[0] || null : null;
  const role = clean(profile?.role);

  if (profile?.team_disabled_at || !DISPATCH_ROLES.has(role)) {
    const error = new Error("Not authorized to send invoice emails");
    error.statusCode = 403;
    throw error;
  }
  return user;
}

function resolveInvoiceNumber(quote, invoice) {
  const existing = firstPresentValue([invoice?.invoice_number]);
  if (existing) {
    return existing;
  }

  const jobNumber = firstPresentValue([quote?.job_number]);
  if (jobNumber) {
    return "INV-" + jobNumber;
  }

  return "INV-PENDING";
}

function resolveInvoiceTotal(quote, invoice) {
  const invoiceAmount = Number(invoice?.amount);
  if (hasValue(invoice?.amount) && Number.isFinite(invoiceAmount)) {
    return invoiceAmount;
  }

  const customerCharge = Number(quote?.customer_charge);
  if (hasValue(quote?.customer_charge) && Number.isFinite(customerCharge)) {
    return customerCharge;
  }

  const approvedPrice = Number(quote?.approved_price);
  if (hasValue(quote?.approved_price) && Number.isFinite(approvedPrice)) {
    return approvedPrice;
  }

  return 0;
}

function money(value) {
  return Number(value || 0).toLocaleString("en-US", {
    style: "currency",
    currency: "USD"
  });
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? "UTC" : "America/Denver"
  }).format(date);
}

function normalizePaymentStatusLabel(value) {
  const token = clean(value);
  if (token === "paid") {
    return "PAID";
  }

  if (["pending", "payment_sent", "sent"].includes(token)) {
    return "PENDING";
  }

  return "UNPAID";
}

function resolveInvoiceLinks(quote, invoice) {
  const invoiceUrl = firstPresentValue([
    invoice?.invoice_url,
    invoice?.hosted_invoice_url,
    invoice?.pdf_url,
    invoice?.invoice_pdf_url,
    invoice?.invoice_link
  ]);

  const paymentUrl = firstPresentValue([
    invoice?.payment_link_url,
    invoice?.payment_url,
    invoice?.payment_link,
    invoice?.checkout_url,
    quote?.payment_link_url,
    quote?.customer_payment_link,
    quote?.invoice_payment_link,
    quote?.payment_url
  ]);

  return {
    invoiceUrl,
    paymentUrl,
    actionUrl: invoiceUrl || paymentUrl || ""
  };
}

function buildInvoiceEmail({ quote, invoice, invoiceNumber, serviceDate, invoiceTotal, paymentStatusLabel, actionUrl, siteUrl }) {
  const customerName = firstPresentValue([quote?.customer_name, invoice?.customer_name, "Customer"]);
  const jobNumber = firstPresentValue([quote?.job_number, quote?.id, "Delivery"]);
  const pickupLocation = firstPresentValue([quote?.pickup_address, "Not provided"]);
  const deliveryLocation = firstPresentValue([quote?.delivery_address, "Not provided"]);
  const contactLine = firstPresentValue([siteUrl, "https://portal.migenteexpress.com"]);

  const actionButton = actionUrl
    ? `<p style="margin:20px 0;"><a href="${actionUrl}" style="display:inline-block;background:#0f6a4f;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">View / Pay Invoice</a></p>`
    : "";

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#17221e;max-width:640px;">
      <p style="margin:0 0 10px;font-size:14px;font-weight:700;letter-spacing:0.04em;">MG EXPRESS</p>
      <h2 style="margin:0 0 14px;color:#0e4032;">Invoice Ready</h2>
      <p style="margin:0 0 12px;">Hello ${customerName},</p>
      <p style="margin:0 0 14px;">Your MG Express invoice is ready.</p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 14px;">
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Invoice Number</td><td style="padding:6px 0;text-align:right;">${invoiceNumber}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Job Number</td><td style="padding:6px 0;text-align:right;">${jobNumber}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Pickup</td><td style="padding:6px 0;text-align:right;">${pickupLocation}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Delivery</td><td style="padding:6px 0;text-align:right;">${deliveryLocation}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Service Date</td><td style="padding:6px 0;text-align:right;">${serviceDate}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Invoice Total</td><td style="padding:6px 0;text-align:right;">${invoiceTotal}</td></tr>
        <tr><td style="padding:6px 0;color:#6a776f;font-weight:700;">Payment Status</td><td style="padding:6px 0;text-align:right;">${paymentStatusLabel}</td></tr>
      </table>
      ${actionButton}
      <p style="margin:14px 0 0;">If you need help with this invoice, reply to this email or contact MG Express through the portal.</p>
      <p style="margin:8px 0 0;color:#44524b;">${contactLine}</p>
    </div>
  `;

  const textLines = [
    "MG EXPRESS",
    "",
    `Hello ${customerName},`,
    "",
    "Your MG Express invoice is ready.",
    "",
    `Invoice Number: ${invoiceNumber}`,
    `Job Number: ${jobNumber}`,
    `Pickup: ${pickupLocation}`,
    `Delivery: ${deliveryLocation}`,
    `Service Date: ${serviceDate}`,
    `Invoice Total: ${invoiceTotal}`,
    `Payment Status: ${paymentStatusLabel}`
  ];

  if (actionUrl) {
    textLines.push("", `View / Pay Invoice: ${actionUrl}`);
  }

  textLines.push("", "If you need help with this invoice, reply to this email or contact MG Express through the portal.", contactLine);

  return {
    subject: `MG Express Invoice — ${invoiceNumber}`,
    html,
    text: textLines.join("\n")
  };
}

async function loadLatestInvoiceForJob(quoteId) {
  const encoded = encodeURIComponent(`eq.${quoteId}`);
  const data = await supabaseRequest(`invoices?select=*&job_id=${encoded}&order=created_at.desc&limit=1`);
  return Array.isArray(data) ? data[0] || null : null;
}

async function tryPatchSingleColumn(path, fieldName, value) {
  try {
    await supabaseRequest(path, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ [fieldName]: value })
    });
    return true;
  } catch (error) {
    if (isMissingColumnError(error)) {
      return false;
    }

    throw error;
  }
}

async function recordInvoiceSentMetadata({ quoteId, invoiceId, sentAt }) {
  const methodFields = ["invoice_delivery_method", "delivery_method", "send_method", "sent_via"];
  const timeFields = ["invoice_sent_at", "email_sent_at", "sent_at", "emailed_at"];

  if (invoiceId) {
    const invoicePath = `invoices?id=eq.${encodeURIComponent(invoiceId)}`;
    for (const field of methodFields) {
      const updated = await tryPatchSingleColumn(invoicePath, field, "email");
      if (updated) {
        break;
      }
    }

    for (const field of timeFields) {
      const updated = await tryPatchSingleColumn(invoicePath, field, sentAt);
      if (updated) {
        break;
      }
    }
  }

  const quotePath = `quotes?id=eq.${encodeURIComponent(quoteId)}`;
  for (const field of methodFields) {
    const updated = await tryPatchSingleColumn(quotePath, field, "email");
    if (updated) {
      break;
    }
  }

  for (const field of timeFields) {
    const updated = await tryPatchSingleColumn(quotePath, field, sentAt);
    if (updated) {
      break;
    }
  }
}

exports.handler = async function handler(event) {
  try {
    if (event.httpMethod !== "POST") {
      return toJsonResponse(405, { error: "Method not allowed" });
    }

    const user = await requireDispatchAccess(event);
    const body = parseJsonBody(event.body);
    if (body.preview_email !== true && !isProductionRequest(event)) return toJsonResponse(409, {error:"Preview deploy: customer emails are disabled."});
    const quoteId = String(body.quote_id || body.quoteId || body.job_id || body.jobId || "").trim();

    if (!quoteId) {
      return toJsonResponse(400, { error: "quote_id is required" });
    }

    // Optional scheduling and payment fields vary across database versions.
    // This server-side, dispatch-authorized lookup must not request nonexistent columns.
    const quote = await loadQuoteById(quoteId);

    if (!quote) {
      return toJsonResponse(404, { error: "Job not found" });
    }

    if(quote.status==="awaiting_reschedule"&&body.preview_email!==true)return toJsonResponse(409,{error:"Send the revised schedule offer instead of an invoice until the customer confirms."});
    const invoice = await loadLatestInvoiceForJob(quote.id);
    const {to,cc} = documentRecipients(body, quote.customer_email || invoice?.customer_email, user);
    const customerEmail = to.join(", ");
    const invoiceNumber = resolveInvoiceNumber(quote, invoice);
    const invoiceTotal = money(resolveInvoiceTotal(quote, invoice));
    const serviceDate = formatDate(firstPresentValue([
      quote.delivery_scheduled_at,
      quote.scheduled_at,
      quote.scheduled_date,
      quote.estimated_delivery_start,
      quote.completed_at,
      quote.created_at,
      invoice?.created_at
    ]));
    const paymentStatusLabel = normalizePaymentStatusLabel(firstPresentValue([
      invoice?.payment_status,
      quote.payment_status,
      "unpaid"
    ]));

    const links = resolveInvoiceLinks(quote, invoice);
    const email = buildInvoiceEmail({
      quote,
      invoice,
      invoiceNumber,
      serviceDate,
      invoiceTotal,
      paymentStatusLabel,
      actionUrl: links.actionUrl,
      siteUrl: getSiteUrl()
    });

    if (body.preview_email === true) return toJsonResponse(200,{ok:true,preview:true,subject:email.subject,text:email.text,html:email.html,to,cc});

    const requestId=body.send_request_id;
    if(requestId!==undefined&&(typeof requestId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)))return toJsonResponse(400,{error:"Invalid invoice send request ID."});
    const idempotencyKey=requestId ? "invoice-"+createHash("sha256").update(JSON.stringify([String(user.id),quoteId,requestId])).digest("hex") : undefined;
    const emailResult = await sendResendEmail({
      from: INVOICE_SENDER,
      to,
      cc,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey
    });

    if (!emailResult.configured) {
      return toJsonResponse(500, { error: "Email sending is not configured." });
    }

    const sentAt = new Date().toISOString();
    await recordInvoiceSentMetadata({
      quoteId: quote.id,
      invoiceId: invoice?.id || "",
      sentAt
    });

    return toJsonResponse(200, {
      ok: true,
      sent: true,
      sent_via: ["email"],
      quote_id: quote.id,
      invoice_id: invoice?.id || null,
      invoice_number: invoiceNumber,
      sent_at: sentAt,
      customer_email: customerEmail,
      cc
    });
  } catch (error) {
    console.error("send-invoice-email failed", {
      message: error?.message,
      statusCode: error?.statusCode,
      data: error?.data
    });

    return toJsonResponse(error.statusCode || 500, {
      error: error.message || "Unable to send invoice email"
    });
  }
};

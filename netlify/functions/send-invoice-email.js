const { documentRecipients } = require("./_document-recipients");
const { createHash } = require("node:crypto");
const { isProductionRequest } = require("./_payment-environment");
const {
  loadQuoteById,
  sendResendEmail,
  supabaseRequest,
  toJsonResponse
} = require("./_shared");

const { buildInvoice, loadSingleInvoice } = require("./send-document-package");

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

  const fallback = Number(quote?.price);
  if (hasValue(quote?.price) && Number.isFinite(fallback)) return fallback;
  return null;
}

function money(value) {
  if (value === null || !Number.isFinite(value) || value < 0) return "Not recorded";
  return Number(value).toLocaleString("en-US", {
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

function normalizePaymentStatusLabel(value, quote) {
  const token = clean(value);
  if (["cancelled","canceled"].includes(clean(quote?.status))) return "CANCELLED";
  if (token === "paid") return "PAID IN FULL";
  if (token === "refunded") return "REFUNDED";
  if (token === "partially_refunded") return "PARTIAL REFUND";
  if (["biweekly","account","biweekly_account"].includes(token) || (quote?.customer_account_id && token === "account_billing")) return "ACCOUNT BILLING";
  if (["unpaid","waiting_payment","pending","payment_sent","sent","invoiced","open","overdue"].includes(token)) return "UNPAID";
  return "REVIEW REQUIRED";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function safeHttps(value) {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; }
  catch (_) { return ""; }
}
async function loadEmailLogo() {
  try {
    const response = await fetch("https://portal.migenteexpress.com/assets/images/mg-express-logo-2026.svg",{signal:AbortSignal.timeout(5000)});
    if (!response.ok) return "";
    const match = (await response.text()).match(/href=["']data:image\/jpeg;base64,([^"']+)["']/i);
    const content = match?.[1]?.replace(/\s+/g,"") || "";
    return content.length <= 2000000 && /^[A-Za-z0-9+/]+={0,2}$/.test(content) ? content : "";
  } catch (_) { return ""; }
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

function buildInvoiceEmail({ quote, invoice, invoiceNumber, serviceDate, invoiceTotal, paymentStatusLabel, actionUrl, logoSrc }) {
  const customerName = firstPresentValue([invoice?.customer_name, quote?.customer_name, "Customer"]);
  const jobNumber = firstPresentValue([quote?.job_number, quote?.id, "Delivery"]);
  const address = prefix => [quote?.[prefix+"_address"],quote?.[prefix+"_city"],[quote?.[prefix+"_state"],quote?.[prefix+"_zip"]].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Not provided";
  const paid = paymentStatusLabel === "PAID IN FULL";
  const rows = [
    ["Invoice Number",invoiceNumber],["Job Number",jobNumber],["Pickup",address("pickup")],
    ["Delivery",address("delivery")],["Service Date",serviceDate],["Invoice Total",invoiceTotal],
    ["Payment Status",paymentStatusLabel],...(paid?[["Amount Due","$0.00"]]:[])
  ];
  const title = paid ? "Paid Invoice" : "Invoice Ready";
  const intro = paid ? "Thank you for your payment. Your invoice PDF is attached for your records." : "Your MG Express invoice PDF is attached for your records.";
  const url = paymentStatusLabel === "UNPAID" ? safeHttps(actionUrl) : "";
  const button = url ? '<p style="margin:18px 0;"><a href="'+escapeHtml(url)+'" style="display:inline-block;background:#0f6a4f;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">View / Pay Invoice</a></p>' : "";
  const logo = logoSrc ? '<img src="'+escapeHtml(logoSrc)+'" alt="MG Express logo" width="88" style="display:block;width:88px;max-width:100%;height:auto;margin:0 0 10px;">' : "";
  const rowHtml = rows.map(([label,value]) => {
    const indicator = paid && label === "Payment Status";
    return '<tr><td style="padding:7px 8px 7px 0;color:#53635c;font-weight:700;vertical-align:top;border-bottom:1px solid #e5ebe8;width:40%;">'+escapeHtml(label)+'</td><td style="padding:7px 0;text-align:right;vertical-align:top;border-bottom:1px solid #e5ebe8;overflow-wrap:anywhere;">'+(indicator?'<span style="display:inline-block;background:#e5f4e9;color:#116534;border-radius:5px;font-weight:700;padding:4px 7px;">'+escapeHtml(value)+'</span>':escapeHtml(value))+'</td></tr>';
  }).join("");
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#17221e;max-width:640px;margin:0 auto;padding:12px;box-sizing:border-box;">'+logo+
    '<p style="margin:0 0 8px;font-size:14px;font-weight:700;letter-spacing:.04em;">MG EXPRESS</p>'+
    '<h2 style="margin:0 0 12px;color:#0e4032;font-size:24px;">'+title+'</h2><p>Hello '+escapeHtml(customerName)+',</p><p>'+intro+'</p>'+
    '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin:0 0 14px;font-size:14px;">'+rowHtml+'</table>'+button+
    '<p>Thank you for choosing MG Express.</p><p style="color:#53635c;">Questions about your invoice? Reply to this email.</p></div>';
  const text = ["MG EXPRESS",title,"","Hello "+customerName+",","",intro,"",...rows.map(([label,value])=>label+": "+value),...(url?["","View / Pay Invoice: "+url]:[]),"","Thank you for choosing MG Express.","Questions about your invoice? Reply to this email."].join("\n");
  return {subject:"MG Express Invoice — "+invoiceNumber,html,text};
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
    const invoice = await loadSingleInvoice(quote);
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
      quote.payment_status,
      invoice?.payment_status
    ]), quote);

    const links = resolveInvoiceLinks(quote, invoice);
    const logoContent = await loadEmailLogo();
    const pdf = await buildInvoice(quote, invoice);
    const filename = "MG-Express-Invoice-"+String(quote.job_number||quote.id).replace(/[^a-zA-Z0-9_-]/g,"-")+".pdf";
    const pdfContent = pdf.toString("base64");
    const email = buildInvoiceEmail({
      quote,
      invoice,
      invoiceNumber,
      serviceDate,
      invoiceTotal,
      paymentStatusLabel,
      actionUrl: links.actionUrl,
      logoSrc: logoContent ? (body.preview_email === true ? "data:image/jpeg;base64,"+logoContent : "cid:mg-express-logo") : ""
    });

    if (body.preview_email === true) {
      if (pdfContent.length + logoContent.length + email.html.length > 5 * 1024 * 1024) return toJsonResponse(413,{error:"Invoice preview is too large. No email was sent."});
      return toJsonResponse(200,{ok:true,preview:true,subject:email.subject,text:email.text,html:email.html,to,cc,filename,pdf_base64:pdfContent});
    }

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
      attachments: [{filename,content:pdfContent,content_type:"application/pdf"},...(logoContent?[{filename:"mg-express-logo.jpg",content:logoContent,content_type:"image/jpeg",content_id:"mg-express-logo"}]:[])],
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
      attachment_filename: filename,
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

exports._test = { buildInvoiceEmail, normalizePaymentStatusLabel, safeHttps, resolveInvoiceTotal };

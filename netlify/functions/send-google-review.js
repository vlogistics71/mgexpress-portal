const { requireDispatchAccess, loadQuoteById, sendResendEmail, toJsonResponse } = require("./_shared");
const REVIEW_URL = "https://g.page/r/CQkt0J2Z5Q1-ECE/review";
const clean = value => String(value || "").trim().toLowerCase();
exports.handler = async event => {
  if (event.httpMethod !== "POST") return toJsonResponse(405, {error:"Method not allowed"});
  try {
    await requireDispatchAccess(event);
    let input;
    try { input = JSON.parse(event.body || "{}"); } catch (_) { return toJsonResponse(400,{error:"Invalid request."}); }
    const id = String(input.quote_id || "").trim();
    if (!id || id.length > 128) return toJsonResponse(400,{error:"A valid job ID is required."});
    const quote = await loadQuoteById(id, "id,customer_email,status,driver_workflow_status");
    if (!quote) return toJsonResponse(404,{error:"Job not found."});
    const status = clean(quote.status);
    if (["canceled","cancelled"].includes(status) || !(["completed","delivered","closed"].includes(status) || clean(quote.driver_workflow_status)==="delivered"))
      return toJsonResponse(409,{error:"Review emails are only available after a successful delivery."});
    const to = String(quote.customer_email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return toJsonResponse(400,{error:"No valid customer email is saved for this delivery."});
    const result = await sendResendEmail({
      from: "MG Express <reviews@notify.migenteexpress.com>",
      to,
      subject:"Thank you for choosing MG Express!",
      html:'<div style="font-family:Arial,sans-serif;color:#20262e;line-height:1.6;max-width:560px"><h2 style="color:#123b59">Thank you for choosing MG Express!</h2><p>We appreciate the opportunity to handle your delivery. Your feedback helps our family-owned business grow and improve.</p><p>If you have a moment, we would love to hear about your experience in an honest Google review.</p><p><a href="'+REVIEW_URL+'" style="display:inline-block;background:#123b59;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Leave a Google Review</a></p><p>Thank you for your support.<br>From our family to yours,<br>MG Express</p></div>',
      text:"Thank you for choosing MG Express! We appreciate the opportunity to handle your delivery. If you have a moment, we would love to hear about your experience in an honest Google review: "+REVIEW_URL+"\n\nFrom our family to yours,\nMG Express",
      idempotencyKey:"mg-google-review-"+quote.id
    });
    if (!result.configured || !result.data?.id) return toJsonResponse(503,{error:"Email sending is not available."});
    return toJsonResponse(200,{ok:true,sent_to:to});
  } catch(error) {
    return toJsonResponse(error.statusCode || 500,{error:error.statusCode && error.statusCode < 500 ? error.message : "Unable to send Google review email."});
  }
};
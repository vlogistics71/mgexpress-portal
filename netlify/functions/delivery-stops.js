"use strict";
// Dispatch API for multi-stop deliveries: one pickup (sequence 0) and ordered drops (1..n).
// Jobs without rows in delivery_stops remain ordinary single-stop jobs that use the
// quotes.pickup_* / quotes.delivery_* columns, so nothing changes for them.
const { loadQuoteById, requireDispatchAccess, supabaseRequest, toJsonResponse } = require("./_shared");

const crypto = require("node:crypto");
const core = require("../../assets/js/route-stops-core.js");

const { MAX_DROPS, withRouteSummary } = core;
const totalMiles = core.totalMiles;
const STOP_STATUSES = new Set(["pending", "en_route", "arrived", "completed", "failed", "skipped"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STOP_FIELDS = "id,quote_id,stop_type,sequence,address,suite_floor,city,state,zip,business_name,contact_name,contact_phone,instructions,deliver_by,leg_miles,status,en_route_at,arrived_at,completed_at,failed_at,recipient_name,status_note,dispatch_resolved_at,dispatch_resolution_note,updated_at,route_mode";
const QUOTE_FIELDS = "id,job_number,status,payment_status,approved_price,driver_workflow_status,completed_at,pickup_address,pickup_suite_floor,pickup_city,pickup_zip,pickup_business_name,pickup_contact_name,pickup_contact_phone,pickup_instructions,special_instructions";
const CLOSED_STATUSES = ["cancelled", "canceled", "completed", "delivered", "closed"];
const CLOSED_WORKFLOW = ["delivered", "complete_delivery", "completed", "cancelled", "canceled"];

// Columns the Create Job form is allowed to set when a multi-stop job is created server-side.
// Anything else is rejected, never silently dropped.
const CREATE_QUOTE_COLUMNS = new Set([
  "customer_account_id", "customer_name", "request_source", "customer_email", "customer_phone", "reference_number",
  "company", "company_name",
  "pickup_address", "pickup_suite_floor", "pickup_city", "pickup_zip", "pickup_contact_name", "pickup_contact_phone", "pickup_instructions",
  "delivery_address", "delivery_suite_floor", "delivery_city", "delivery_zip", "delivery_recipient_name", "delivery_contact_name", "delivery_contact_phone", "delivery_instructions",
  "vehicle_type", "delivery_speed", "job_category", "delivery_type", "service_level", "scheduled_at",
  "return_required", "return_location_type", "return_address", "return_suite_floor", "return_zip", "return_timing",
  "package_type", "package_weight", "special_instructions", "internal_dispatch_notes",
  "approved_price", "customer_charge", "billing_notes", "status", "assigned_driver_id", "driver_pay",
  "driver_acceptance_status", "driver_workflow_status", "driver_accepted_at", "driver_rejected_at", "estimated_miles"
]);

function httpError(statusCode, message, code) {
  return Object.assign(new Error(message), { statusCode, code });
}

function isMissingTable(error) {
  const code = String(error?.data?.code || "");
  const message = String(error?.message || "");
  if (["PGRST205", "42P01", "PGRST202", "42883"].includes(code)) return true;
  return /(delivery_stops|dispatch_create_job_with_stops|job_create_requests)/.test(message) && /(does not exist|schema cache|could not find)/i.test(message);
}

function text(value, max, { required = false, label = "Value" } = {}) {
  const result = core.clean(value);
  if (!result) {
    if (required) throw httpError(400, `${label} is required.`);
    return null;
  }
  if (result.length > max) throw httpError(400, `${label} must be ${max} characters or fewer.`);
  return result;
}

function normalizeDrop(drop, index) {
  const { drop: out, errors } = core.normalizeDrop(drop, index);
  if (errors.length) throw httpError(400, errors[0].message);
  return out;
}

function normalizeDropList(list, options = {}) {
  const { drops, errors } = core.normalizeDrops(list, options);
  if (errors.length) throw httpError(400, errors[0].message);
  return drops;
}

function pickupFromQuote(quote) {
  const address = text(quote.pickup_address, 300, { required: true, label: "Pickup address" });
  return {
    stop_type: "pickup",
    sequence: 0,
    address,
    suite_floor: text(quote.pickup_suite_floor, 120),
    city: text(quote.pickup_city, 120),
    state: "CO",
    zip: /^\d{5}(?:-\d{4})?$/.test(String(quote.pickup_zip || "").trim()) ? String(quote.pickup_zip).trim() : null,
    business_name: text(quote.pickup_business_name, 160),
    contact_name: text(quote.pickup_contact_name, 160),
    contact_phone: text(quote.pickup_contact_phone, 40),
    instructions: text(quote.pickup_instructions, 1000),
    deliver_by: null,
    leg_miles: null
  };
}

function routeIsLocked(quote, stops) {
  const status = String(quote.status || "").toLowerCase();
  const workflow = String(quote.driver_workflow_status || "").toLowerCase();
  if (CLOSED_STATUSES.includes(status) || CLOSED_WORKFLOW.includes(workflow) || quote.completed_at) return "This job is closed.";
  if (status==="awaiting_reschedule") return "Withdraw the outstanding schedule offer before editing the route.";
  if (["picked_up", "driving_to_delivery", "arrived_at_delivery", "en_route_delivery", "in_transit"].includes(workflow)) return "The driver already picked up this job.";
  if (stops.some(stop => stop.status !== "pending")) return "Stop progress has started. Update stop progress instead of rebuilding the route.";
  return "";
}

async function loadStops(quoteId) {
  const rows = await supabaseRequest(`delivery_stops?select=${STOP_FIELDS}&quote_id=eq.${encodeURIComponent(quoteId)}&order=sequence.asc`);
  return Array.isArray(rows) ? rows : [];
}

async function patchQuoteRoute(quote, payload) {
  try {
    return await supabaseRequest(`quotes?id=eq.${encodeURIComponent(quote.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
    });
  } catch (error) {
    // Some environments do not have estimated_miles; keep the stops and summary anyway.
    if ("estimated_miles" in payload && /estimated_miles/.test(String(error.message || ""))) {
      const { estimated_miles: _ignored, ...rest } = payload;
      return supabaseRequest(`quotes?id=eq.${encodeURIComponent(quote.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rest)
      });
    }
    throw error;
  }
}

function summarize(quote, stops) {
  const drops = stops.filter(stop => stop.stop_type === "drop");
  return {
    quote_id: quote.id,
    job_number: quote.job_number || "",
    multi_stop: drops.length > 1,
    stops,
    drop_count: drops.length,
    completed_drops: drops.filter(stop => stop.status === "completed").length,
    total_route_miles: totalMiles(stops),
    route_mode: stops.find(s=>s.stop_type==="pickup")?.route_mode==="fixed"?"fixed":"flexible",
    locked_reason: editLocked(quote, stops) || (quote.assigned_driver_id ? "Route order is locked after assignment. Unassign before rearranging stops." : "")
  };
}

async function saveRoute(quote, body, userId) {
  const context=await editContext(quote.id,{id:userId});
  quote=context.quote;
  const existing=context.stops;
  const locked=context.locked_reason || (quote.assigned_driver_id ? "Unassign the driver before rearranging stops." : "");
  if(locked)throw httpError(409,locked);
  if(body.revision!==context.revision)throw httpError(409,"The job changed. Reopen Edit route before saving.");
  const drops=normalizeDropList(body.drops,{requireCityOrZip:true});
  const pickup=pickupFromQuote(quote);
  pickup.state=quote.pickup_state||"CO";
  const total=totalMiles(drops);
  const first=drops[0];
  const patch={};
  const fields={delivery_address:first.address,delivery_suite_floor:first.suite_floor,delivery_zip:first.zip,delivery_city:first.city,delivery_state:first.state,delivery_business_name:first.business_name,delivery_recipient_name:first.contact_name,delivery_contact_name:first.contact_name,delivery_contact_phone:first.contact_phone,delivery_instructions:first.instructions,special_instructions:withRouteSummary(quote.special_instructions,drops.length>1?drops:[])};
  for(const [k,v] of Object.entries(fields))if(Object.hasOwn(quote,k))patch[k]=v;
  if(total!==null&&Object.hasOwn(quote,"estimated_miles"))patch.estimated_miles=total;
  if(total!==null&&Object.hasOwn(quote,"quoted_route_miles"))patch.quoted_route_miles=total;
  try{
    const result=await supabaseRequest("rpc/dispatch_edit_job_route",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({p_quote_id:quote.id,p_expected_quote:quote,p_expected_stops:existing.map(s=>({id:s.id,status:s.status,updated_at:s.updated_at})),p_patch:patch,p_stops:[pickup,...drops],p_actor:userId})});
    const saved=Array.isArray(result)?result[0]:result;
    if(!saved?.quote?.id)throw httpError(502,"Save could not be confirmed. Reopen the job before retrying.");
    const resultView=summarize(saved.quote,saved.stops);
    resultView.warnings=Number(quote.approved_price)>0?["Route mileage updated. Approved price and driver pay were not changed."]:[];
    return resultView;
  }catch(error){if(/JOB_CHANGED|ROUTE_LOCKED/.test(error.message))throw httpError(409,"Route changed or progress started. Reopen the job.");throw error;}
}

async function setRouteMode(quote, body, userId) {
  if(!["flexible","fixed"].includes(body.route_mode))throw httpError(400,"Invalid route mode.");
  try {
    await supabaseRequest("rpc/dispatch_set_delivery_route_mode",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({p_quote_id:quote.id,p_mode:body.route_mode,p_actor:userId})});
  } catch(error){if(/ROUTE_LOCKED/.test(error.message))throw httpError(409,"Route mode cannot change after pickup or stop progress.");throw error;}
  return summarize(await loadQuoteById(quote.id,"*"),await loadStops(quote.id));
}

async function clearRoute(quote) {
  const existing = await loadStops(quote.id);
  const locked = routeIsLocked(quote, existing);
  if (locked) throw httpError(409, locked);
  const firstDrop = existing.find(stop => stop.sequence === 1);
  await supabaseRequest(`delivery_stops?quote_id=eq.${encodeURIComponent(quote.id)}`, { method: "DELETE" });
  const patch = { special_instructions: withRouteSummary(quote.special_instructions, []) };
  if (firstDrop?.leg_miles != null) patch.estimated_miles = Number(firstDrop.leg_miles);
  await patchQuoteRoute(quote, patch);
  return summarize(quote, []);
}

async function updateProgress(quote, body, userId) {
  const stopId = String(body.stop_id || "").trim();
  if (!UUID.test(stopId)) throw httpError(400, "stop_id is required.");
  const status = String(body.status || "").trim().toLowerCase();
  if (!STOP_STATUSES.has(status)) throw httpError(400, "Invalid stop status.");
  const jobStatus = String(quote.status || "").toLowerCase();
  if (["cancelled", "canceled"].includes(jobStatus)) throw httpError(409, "This job is cancelled.");
  const existing = await loadStops(quote.id);
  const stop = existing.find(row => row.id === stopId);
  if (!stop) throw httpError(404, "Stop not found on this job.");

  const now = new Date().toISOString();
  const note = text(body.note, 500, { label: "Note" });
  const patch = { status, updated_by: userId, updated_at: now, status_note: note };
  // Timestamps are kept per outcome so a failed or skipped drop is never recorded as completed.
  if (status === "pending") Object.assign(patch, { en_route_at: null, arrived_at: null, completed_at: null, failed_at: null, recipient_name: null, dispatch_resolved_at: null, dispatch_resolved_by: null, dispatch_resolution_note: null });
  if (status === "en_route") patch.en_route_at = stop.en_route_at || now;
  if (status === "arrived") patch.arrived_at = stop.arrived_at || now;
  if (status !== "completed") Object.assign(patch, { completed_at: null, recipient_name: null });
  if (status !== "failed") patch.failed_at = null;
  if (status === "completed") {
    patch.completed_at = now;
    patch.recipient_name = stop.stop_type === "drop" ? text(body.recipient_name, 160, { required: true, label: "Recipient name" }) : null;
  }
  if (status === "failed") patch.failed_at = now;
  if (status === "skipped" || (status === "failed" && body.resolve === true)) {
    // Dispatch explicitly resolves the drop so the job can still be closed.
    if (!note) throw httpError(400, "A dispatch note is required to skip or resolve a drop.");
    Object.assign(patch, { dispatch_resolved_at: now, dispatch_resolved_by: userId, dispatch_resolution_note: note });
  } else if (status !== "pending") Object.assign(patch, { dispatch_resolved_at: null, dispatch_resolved_by: null, dispatch_resolution_note: null });

  // Compare-and-set on the previous status prevents two people overwriting each other.
  const updated = await supabaseRequest(`delivery_stops?id=eq.${encodeURIComponent(stopId)}&quote_id=eq.${encodeURIComponent(quote.id)}&status=eq.${encodeURIComponent(stop.status)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch)
  });
  if (!Array.isArray(updated) || !updated.length) throw httpError(409, "This stop changed. Refresh and try again.");
  return summarize(quote, await loadStops(quote.id));
}

function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
  return JSON.stringify(value === undefined ? null : value);
}

/** Validates the Create Job payload and builds the exact quote row + ordered stops for the RPC. */
function buildCreateJob(body) {
  const requestKey = String(body.request_key || "").trim();
  if (!UUID.test(requestKey)) throw httpError(400, "request_key is required.");
  const input = body.quote && typeof body.quote === "object" && !Array.isArray(body.quote) ? body.quote : null;
  if (!input) throw httpError(400, "Job details are required.");
  const unknown = Object.keys(input).filter(key => !CREATE_QUOTE_COLUMNS.has(key));
  if (unknown.length) throw httpError(400, `Unsupported job fields: ${unknown.slice(0, 5).join(", ")}`);

  const drops = normalizeDropList(body.drops, { min: 2, requireCityOrZip: true });
  const quote = { ...input };
  if (!text(quote.customer_name, 200)) throw httpError(400, "Customer name is required.");
  const charge = Number(quote.customer_charge);
  if (!Number.isFinite(charge) || charge <= 0 || ("approved_price" in quote && Number(quote.approved_price) !== charge)) throw httpError(400, "Please enter a valid customer billing amount.");
  const pay = Number(quote.driver_pay);
  if (!Number.isFinite(pay) || pay < 0) throw httpError(400, "Please enter a valid driver pay amount.");
  // New jobs are never pre-assigned or pre-completed through this path.
  if (!["waiting_payment", "ready"].includes(String(quote.status || ""))) throw httpError(400, "Invalid job status for a new job.");
  Object.assign(quote, { assigned_driver_id: null, driver_acceptance_status: null, driver_workflow_status: null, driver_accepted_at: null, driver_rejected_at: null });

  const pickup = pickupFromQuote(quote);
  const first = drops[0];
  // Delivery #1 remains in the legacy delivery_* columns for invoices, labels and the current driver portal.
  // Only columns the client already sent (i.e. that exist in this schema) are overwritten.
  quote.delivery_address = first.address;
  if ("delivery_suite_floor" in quote) quote.delivery_suite_floor = first.suite_floor;
  if ("delivery_zip" in quote) quote.delivery_zip = first.zip;
  if ("delivery_city" in quote) quote.delivery_city = first.city;
  quote.special_instructions = withRouteSummary(quote.special_instructions, drops);
  const routeMiles = totalMiles(drops);
  if ("estimated_miles" in quote && routeMiles !== null) quote.estimated_miles = routeMiles;

  const stops = [pickup, ...drops];
  const hash = crypto.createHash("sha256").update(stableStringify({ quote, stops })).digest("hex");
  return { requestKey, quote, stops, hash, routeMiles };
}

async function createJob(body, userId) {
  const job = buildCreateJob(body);
  let result;
  try {
    // One transaction: request key, quote row and every stop commit together or not at all.
    result = await supabaseRequest("rpc/dispatch_create_job_with_stops", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_request_key: job.requestKey, p_payload_hash: job.hash, p_quote: job.quote, p_stops: job.stops, p_created_by: userId })
    });
  } catch (error) {
    const message = String(error?.message || "");
    if (/REQUEST_KEY_REUSED/.test(message)) throw httpError(409, "This submission was already used for a different job. Refresh the dashboard before creating another job.", "request_key_reused");
    if (/REQUEST_IN_PROGRESS/.test(message)) throw httpError(409, "This job is still being created. Wait a moment and refresh.", "request_in_progress");
    throw error;
  }
  const data = Array.isArray(result) ? result[0] : result;
  if (!data?.quote?.id) throw httpError(502, "The job could not be confirmed. Refresh before trying again.");
  const stops = Array.isArray(data.stops) ? data.stops : [];
  return { replayed: Boolean(data.replayed), job: data.quote, ...summarize(data.quote, stops) };
}


const driverPayPolicy = require("../../assets/js/driver-pay-policy.js");
const EDIT_FIELDS = new Set("customer_name customer_email customer_phone company company_name pickup_address pickup_business_name pickup_suite_floor pickup_zip pickup_city pickup_state pickup_contact_name pickup_contact_phone pickup_instructions delivery_address delivery_business_name delivery_suite_floor delivery_zip delivery_city delivery_state delivery_recipient_name delivery_contact_name delivery_contact_phone delivery_instructions job_category vehicle_type delivery_speed delivery_type service_level package_type package_weight piece_count weight special_instructions return_required return_location_type return_timing return_address return_suite_floor return_zip approved_price estimated_miles quoted_route_miles preferred_pickup_time preferred_delivery_time".split(" "));
function editRevision(quote, stops) {
  return crypto.createHash("sha256").update(stableStringify({quote,stops})).digest("hex");
}
function editLocked(quote,stops){
  return routeIsLocked(quote,stops) || (quote.picked_up_at || ["in_transit","picked_up"].includes(String(quote.status||"").toLowerCase()) ? "The driver already picked up this job." : "");
}
async function editContext(quoteId,user){
  const quote=await loadQuoteById(quoteId,"*");
  if(!quote)throw httpError(404,"Job not found.");
  const stops=await loadStops(quoteId);
  return {quote,stops,locked_reason:editLocked(quote,stops),revision:editRevision(quote,stops)};
}
async function editJobRoute(quoteId,body,user){
  const context=await editContext(quoteId,user),{quote,stops}=context;
  if(context.locked_reason)throw httpError(409,context.locked_reason);
  if(body.revision!==context.revision)throw httpError(409,"This job changed since you opened it. Close Edit Job and reopen it before saving.");
  const patch=body.patch;
  if(!patch||typeof patch!=="object"||Array.isArray(patch)||Object.keys(patch).some(k=>!EDIT_FIELDS.has(k)||!Object.hasOwn(quote,k)))throw httpError(400,"Unsupported edit fields.");
  const pickup={...normalizeDropList([body.pickup],{requireCityOrZip:true})[0],stop_type:"pickup",sequence:0,leg_miles:null,deliver_by:null};
  for(const [key,field] of Object.entries({address:"pickup_address",city:"pickup_city",state:"pickup_state",zip:"pickup_zip",suite_floor:"pickup_suite_floor",business_name:"pickup_business_name",contact_name:"pickup_contact_name",contact_phone:"pickup_contact_phone",instructions:"pickup_instructions"}))if(Object.hasOwn(quote,field))patch[field]=pickup[key];
  const drops=normalizeDropList(body.drops,{requireCityOrZip:true});
  if(!pickup.city||!pickup.zip||!/^[A-Z]{2}$/.test(pickup.state))throw httpError(400,"Pickup city, state and ZIP are required.");
  if(!text(patch.customer_name??quote.customer_name,200))throw httpError(400,"Customer name is required.");
  if("approved_price" in patch && patch.approved_price!==null && (!Number.isFinite(Number(patch.approved_price))||Number(patch.approved_price)<0))throw httpError(400,"Invalid approved price.");
  if(["paid","refunded","partially_refunded"].includes(String(quote.payment_status||"").toLowerCase())&&"approved_price" in patch&&Number(patch.approved_price)!==Number(quote.approved_price))throw httpError(409,"A paid or refunded job's approved price cannot be changed here.");
  if(body.recalculate_driver_pay===true){
    const preview=driverPayPolicy.preview(quote,patch.approved_price,patch.vehicle_type??quote.vehicle_type,true);
    if(!preview.allowed||!(preview.driverPay>0))throw httpError(409,"Driver pay cannot be recalculated for this job. Reopen the job before saving.");
    patch.driver_pay=preview.driverPay;
  }
  const first=drops[0];
  const map={delivery_address:first.address,delivery_suite_floor:first.suite_floor,delivery_city:first.city,delivery_state:first.state,delivery_zip:first.zip,delivery_business_name:first.business_name,delivery_recipient_name:first.contact_name,delivery_contact_name:first.contact_name,delivery_contact_phone:first.contact_phone,delivery_instructions:first.instructions,preferred_delivery_time:first.deliver_by};
  for(const [k,v] of Object.entries(map))if(Object.hasOwn(quote,k))patch[k]=v;
  // Keep legacy notes in sync with the ordered route and never overwrite price from mileage.
  const miles=totalMiles(drops);
  patch.special_instructions=withRouteSummary(patch.special_instructions??quote.special_instructions,drops.length>1?drops:[]);
  if(drops.length>1||stops.length){
    if(Object.hasOwn(quote,"estimated_miles")&&miles!==null)patch.estimated_miles=miles;
    if(Object.hasOwn(quote,"quoted_route_miles")&&miles!==null)patch.quoted_route_miles=miles;
  }
  if("quoted_route_miles" in patch && patch.quoted_route_miles!==null && (!Number.isFinite(Number(patch.quoted_route_miles))||Number(patch.quoted_route_miles)<=0))throw httpError(400,"Invalid route miles.");
  const rows=drops.length>1?[pickup,...drops]:[];
  try{
    const result=await supabaseRequest("rpc/dispatch_edit_job_route",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({p_quote_id:quoteId,p_expected_quote:quote,p_expected_stops:stops.map(s=>({id:s.id,status:s.status,updated_at:s.updated_at})),p_patch:patch,p_stops:rows,p_actor:user.id})});
    const saved=Array.isArray(result)?result[0]:result;
    if(!saved?.quote?.id)throw httpError(502,"Save could not be confirmed. Reopen the job before retrying.");
    return saved;
  }catch(error){
    if(/JOB_CHANGED/.test(error.message))throw httpError(409,"This job changed. Reopen it before saving.");
    if(/ROUTE_LOCKED/.test(error.message))throw httpError(409,"Route progress has started. Changes were not saved.");
    if(/PRICE_LOCKED/.test(error.message))throw httpError(409,"A paid or refunded job's price cannot be changed.");
    throw error;
  }
}

exports.handler = async function handler(event) {
  try {
    if (!["GET", "POST"].includes(event.httpMethod)) return toJsonResponse(405, { error: "Method not allowed" });
    const { user } = await requireDispatchAccess(event);

    let body = {};
    if (event.httpMethod === "POST") {
      try { body = JSON.parse(event.body || "{}"); } catch (_error) { return toJsonResponse(400, { error: "Invalid request body" }); }
    }
    if (event.httpMethod === "POST" && String(body.action || "").trim().toLowerCase() === "create_job") {
      return toJsonResponse(200, { ok: true, ...(await createJob(body, user.id)) });
    }
    const quoteId = String((event.httpMethod === "GET" ? event.queryStringParameters?.quote_id : body.quote_id) || "").trim();
    if (!UUID.test(quoteId)) return toJsonResponse(400, { error: "quote_id is required" });

    const editRequest = event.httpMethod === "GET" ? event.queryStringParameters?.edit_context === "1" : body.action === "edit_job";
    if(editRequest){
      const profiles=await supabaseRequest("profiles?select=team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1");
      if(!profiles?.length||profiles[0].team_disabled_at)throw httpError(403,"Dispatch access required.");
      return toJsonResponse(200,{ok:true,...(event.httpMethod==="GET"?await editContext(quoteId,user):await editJobRoute(quoteId,body,user))});
    }
    const quote = await loadQuoteById(quoteId, QUOTE_FIELDS).catch(async error => {
      // Older schemas may lack optional pickup_* detail columns.
      if (error.statusCode === 400) return loadQuoteById(quoteId, "id,job_number,status,payment_status,approved_price,driver_workflow_status,completed_at,pickup_address,pickup_suite_floor,pickup_zip,special_instructions");
      throw error;
    });
    if (!quote) return toJsonResponse(404, { error: "Job not found" });

    if (event.httpMethod === "GET") {
      const context=await editContext(quoteId,user);
      return toJsonResponse(200,{ok:true,migration_ready:true,...summarize(context.quote,context.stops),revision:context.revision,mode_locked_reason:context.locked_reason || (String(context.quote.status||"").toLowerCase()==="awaiting_reschedule"?"Withdraw the outstanding offer first.":"")});
    }

    const action = String(body.action || "").trim().toLowerCase();
    if (action === "set_mode") return toJsonResponse(200,{ok:true,...(await setRouteMode(quote,body,user.id))});
    if (action === "save") return toJsonResponse(200, { ok: true, ...(await saveRoute(quote, body, user.id)) });
    if (action === "clear") return toJsonResponse(200, { ok: true, ...(await clearRoute(quote)) });
    if (action === "progress") return toJsonResponse(200, { ok: true, ...(await updateProgress(quote, body, user.id)) });
    return toJsonResponse(400, { error: "Unknown action" });
  } catch (error) {
    if (isMissingTable(error)) {
      return toJsonResponse(503, { ok: false, migration_ready: false, code: "migration_required", error: "Multi-stop routes are not enabled yet. The delivery_stops migration must be applied first. Nothing was saved." });
    }
    console.error("delivery-stops failed", { message: error?.message, code: error?.code });
    return toJsonResponse(error.statusCode || 500, { ok: false, error: error.message || "Unable to update route stops", code: error.code });
  }
};

exports._test = { normalizeDrop, totalMiles, withRouteSummary, routeIsLocked, pickupFromQuote, isMissingTable, buildCreateJob, stableStringify, CREATE_QUOTE_COLUMNS };

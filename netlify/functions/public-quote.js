const { notifyDispatch } = require("./_dispatch-push");
const crypto = require("crypto");
const {
  supabaseRequest,
  toJsonResponse
} = require("./_shared");
const routeCore = require("../../assets/js/route-stops-core.js");

const ALLOWED_ORIGINS = new Set([
  "https://migenteexpress.com",
  "https://www.migenteexpress.com"
]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://migenteexpress.com",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

function response(statusCode, body, origin) {
  const base = toJsonResponse(statusCode, body);
  return { ...base, headers: { ...base.headers, ...corsHeaders(origin) } };
}

function clean(value, max = 1000) {
  return String(value || "").trim().slice(0, max);
}

function nullable(value, max = 1000) {
  const text = clean(value, max);
  return text || null;
}


function detectPublicMarket(locations) {
  const states = locations.map(location => String(location?.state || "").trim().toUpperCase());
  if (states.includes("AZ") || states.includes("ARIZONA")) return "phoenix-az";
  if (states.length && states.every(state => state === "CO" || state === "COLORADO")) return "denver-co";
  return null;
}
const US_STATE_CODES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
const STREET_SUFFIX = /\b(?:st(?:reet)?|rd|road|ave(?:nue)?|blvd|boulevard|ct|court|pl|place|dr|drive|ln|lane|way|cir(?:cle)?|ter(?:race)?|trl|trail|pkwy|parkway|hwy|highway|loop|pass|pike|plaza|sq|square|pt|point|run|path|aly|alley)\.?\b/i;
const STREET_NUMBER = /^\d{1,6}[a-z]?(?:-\d{1,6}[a-z]?)?\s+/i;

function addressFields(input, prefix, labelOverride) {
  const street = clean(input[prefix + "_address"], 500).replace(/\s+/g, " ");
  const city = clean(input[prefix + "_city"], 120).replace(/\s+/g, " ");
  const stateInput = clean(input[prefix + "_state"], 40);
  const state = /^colorado$/i.test(stateInput) ? "CO" : /^arizona$/i.test(stateInput) ? "AZ" : stateInput.toUpperCase();
  const zip = clean(input[prefix + "_zip"], 20);
  const label = labelOverride || (prefix === "pickup" ? "Pickup" : "Delivery");
  if (!STREET_NUMBER.test(street) || !STREET_SUFFIX.test(street)) {
    throw new Error(label + " street must contain a building number, street name and type (for example, 123 Main St or 45 Oak Blvd).");
  }
  if (!/^[a-z][a-z .'-]{1,79}$/i.test(city)) {
    throw new Error(label + " city is required. Enter the complete city name.");
  }
  if (!US_STATE_CODES.has(state)) {
    throw new Error(label + " state is required. Use a two-letter state abbreviation such as CO.");
  }
  if (!/^\d{5}(?:-\d{4})?$/.test(zip)) {
    throw new Error(label + " ZIP is required and must be 5 digits (or ZIP+4).");
  }
  return { street, city, state, zip,
    full: [street, city, state + " " + zip].join(", ") };
}
function normStreet(value) {
  return clean(value, 500).toLowerCase()
    .replace(/\b(street|st)\b/g,"st")
    .replace(/\b(road|rd)\b/g,"rd")
    .replace(/\b(avenue|ave)\b/g,"ave")
    .replace(/\b(boulevard|blvd)\b/g,"blvd")
    .replace(/\b(court|ct)\b/g,"ct")
    .replace(/\b(place|pl)\b/g,"pl")
    .replace(/\b(drive|dr)\b/g,"dr")
    .replace(/\b(lane|ln)\b/g,"ln")
    .replace(/\b(circle|cir)\b/g,"cir")
    .replace(/\b(north|n)\b/g,"n")
    .replace(/\b(south|s)\b/g,"s")
    .replace(/\b(east|e)\b/g,"e")
    .replace(/\b(west|w)\b/g,"w")
    .replace(/\b(parkway|pkwy)\b/g,"pkwy")
    .replace(/[^a-z0-9]/g,"");
}
function geocodeMatches(found, expected) {
  if (!found || !["building", "amenity"].includes(found.resultType)) return false;
  if (String(found.housenumber || "").toLowerCase() !==
      (expected.street.match(/^\S+/)?.[0] || "").toLowerCase()) return false;
  if (!found.street || !normStreet(expected.street).endsWith(normStreet(found.street))) {
    // Expected string can contain directional prefixes, so also compare the
    // street name after removing the street number, without requiring a prefix match.
    const enteredStreet = expected.street.replace(STREET_NUMBER, "").trim();
    if (normStreet(enteredStreet) !== normStreet(found.street)) return false;
  }
  if (found.postcode && found.postcode.slice(0, 5) !== expected.zip.slice(0, 5)) return false;
  if (!found.postcode || !found.stateCode ||
      found.stateCode.toUpperCase() !== expected.state ||
      (found.countryCode && found.countryCode !== "us")) return false;
  // Some valid postal addresses use a different municipal name from the
  // geocoder. Exact building + street + state + ZIP are stronger identifiers.
  // Confidence is used as a tie-breaker, never as the only address check.
  if (Number.isFinite(found.confidence) && found.confidence < 0.55) return false;
  return true;
}


function describeAddressIssue(found, expected, label) {
  if (!found) return label + " address could not be located on the map.";
  const pieces = [];
  if (found.postcode && found.postcode.slice(0,5) !== expected.zip.slice(0,5)) {
    pieces.push("ZIP " + expected.zip + " does not match the suggested ZIP " + found.postcode);
  }
  if (found.city && found.city.toLowerCase() !== expected.city.toLowerCase() && pieces.length) {
    pieces.push("suggested city is " + found.city);
  }
  if (pieces.length) {
    return label + ": " + pieces.join("; ") + ". Please check the full address.";
  }
  return label + ": The street number or address could not be confirmed. Dispatch will verify it.";
}

const INTRODUCTORY_DISCOUNT = 0.14;
// Primary local coverage: 35-mile radius around downtown Denver.
const LOCAL_COVERAGE_CENTER = { lat: 39.7392, lon: -104.9903 };
const LOCAL_COVERAGE_MILES = 35;
function distanceMiles(a, b) {
  const radians = value => value * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const PRICE_CHART = Object.freeze({
  car: { base: 25, mileage: 1.45, minimum: 35 },
  suv: { base: 25, mileage: 1.45, minimum: 35 },
  cargo_van: { base: 35, mileage: 1.90, minimum: 50 },
  sprinter_van: { base: 50, mileage: 2.50, minimum: 75 },
  box_truck: { base: 75, mileage: 3.25, minimum: 110 }
});

const SPEED_MULTIPLIERS = Object.freeze({
  next_day: 0.90,
  "6_hr": 0.95,
  "5_hr": 1,
  "4_hr": 1,
  "3_hr": 1.15,
  "2_hr": 1.30
});

function normalizeToken(value) {
  return clean(value, 100).toLowerCase().replace(/\s+/g, "_");
}

function normalizePreferredTime(value) {
  const match = clean(value, 10).match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 7 || hour > 21 || ![0, 15, 30, 45].includes(minute) || (hour === 21 && minute !== 0)) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function displayPreferredTime(value) {
  const normalized = normalizePreferredTime(value);
  if (!normalized) return "Not provided";
  const [hourText, minute] = normalized.split(":");
  const hour = Number(hourText);
  return `${hour % 12 || 12}:${minute} ${hour >= 12 ? "PM" : "AM"}`;
}

function publicDeliveryWindowMinutes(pickupTime, deliveryTime) {
  const pickup = normalizePreferredTime(pickupTime);
  const delivery = normalizePreferredTime(deliveryTime);
  if (!pickup || !delivery) return NaN;
  const [ph, pm] = pickup.split(':').map(Number);
  const [dh, dm] = delivery.split(':').map(Number);
  return dh * 60 + dm - ph * 60 - pm;
}

function deliverySpeedFromWindow(pickupTime, deliveryTime) {
  const pickup = normalizePreferredTime(pickupTime);
  const delivery = normalizePreferredTime(deliveryTime);
  if (!pickup || !delivery) return null;
  const [pickupHour, pickupMinute] = pickup.split(":").map(Number);
  const [deliveryHour, deliveryMinute] = delivery.split(":").map(Number);
  let minutes = deliveryHour * 60 + deliveryMinute - (pickupHour * 60 + pickupMinute);
  if (minutes <= 0) minutes += 24 * 60;
  
  return String(Math.max(2, Math.min(6, Math.ceil(minutes / 60)))) + "_hr";
}

function createReviewToken(quoteId) {
  return crypto
    .createHmac("sha256", String(process.env.SUPABASE_SERVICE_ROLE_KEY || ""))
    .update(String(quoteId || ""), "utf8")
    .digest("hex");
}

async function geocodeAddress(input, expected) {
  const apiKey = String(process.env.GEOAPIFY_API_KEY || "34d895e9c6cd4d1faf0692f758aac8ac").trim();
  const url = new URL("https://api.geoapify.com/v1/geocode/search");
  url.searchParams.set("text", input + ", USA");
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "5");
  url.searchParams.set("filter", "countrycode:us");
  url.searchParams.set("apiKey", apiKey);
  async function lookup(requestUrl) {
    let result;
    try { result = await fetch(requestUrl, { signal: AbortSignal.timeout(3500) }); }
    catch (_) { throw new Error("Address lookup timed out or network unavailable."); }
    if (!result.ok) throw new Error("Address lookup failed (HTTP " + result.status + ").");
    const payload = await result.json();
    return (Array.isArray(payload.results) ? payload.results : []).map(match => ({
    lat: Number(match?.lat),
    lon: Number(match?.lon),
    postcode: String(match?.postcode || "").trim(),
    resultType: String(match?.result_type || "").toLowerCase(),
    housenumber: String(match?.housenumber || "").trim(),
    street: String(match?.street || "").trim(),
    city: String(match?.city || match?.town || match?.village || match?.municipality || "").trim(),
    stateCode: String(match?.state_code || "").trim(),
    countryCode: String(match?.country_code || "").trim().toLowerCase(),
    confidence: match?.rank?.confidence == null ? null : Number(match.rank.confidence)
    })).filter(candidate => Number.isFinite(candidate.lat) && Number.isFinite(candidate.lon));
  }
  let candidates = [];
  let firstError = null;
  try { candidates = await lookup(url); } catch (error) { firstError = error; }
  const exact = candidates.find(candidate => geocodeMatches(candidate, expected));
  if (exact) return exact;
  // Try the structured address independently instead of relying on a single free-form lookup.
  const backup = new URL(url);
  backup.searchParams.delete("text");
  backup.searchParams.set("housenumber", expected.street.match(/^\S+/)?.[0] || "");
  backup.searchParams.set("street", expected.street.replace(STREET_NUMBER, "").trim());
  backup.searchParams.set("city", expected.city);
  backup.searchParams.set("state", expected.state);
  backup.searchParams.set("postcode", expected.zip.slice(0, 5));
  backup.searchParams.set("filter", "countrycode:us");
  try {
    const alternate = await lookup(backup);
    const match = alternate.find(candidate => geocodeMatches(candidate, expected));
    if (match) return match;
    candidates = [...candidates, ...alternate];
  } catch (error) { if (!firstError) firstError = error; }
  // Keep approximate results tentative, but do not route to an unrelated state or ZIP.
  const usable = candidates.find(candidate => candidate.stateCode.toUpperCase() === expected.state &&
    candidate.postcode.slice(0,5) === expected.zip.slice(0,5) &&
    candidate.housenumber.toLowerCase() === (expected.street.match(/^\S+/)?.[0] || "").toLowerCase() &&
    normStreet(expected.street.replace(STREET_NUMBER, "")) === normStreet(candidate.street));
  if (usable) return usable;
  const sameState = candidate => candidate.stateCode.toUpperCase() === expected.state &&
    (!candidate.countryCode || candidate.countryCode === "us");
  const sameCity = candidate => candidate.city.toLowerCase().replace(/[^a-z0-9]/g,"") === expected.city.toLowerCase().replace(/[^a-z0-9]/g,"");
  const sameZip = candidate => candidate.postcode.slice(0,5) === expected.zip.slice(0,5);
  const sameStreet = candidate => candidate.street &&
    normStreet(expected.street.replace(STREET_NUMBER,"")) === normStreet(candidate.street);
  const streetMatch = candidates.find(candidate => sameState(candidate) &&
    (sameCity(candidate) || sameZip(candidate)) && sameStreet(candidate) &&
    candidate.housenumber.toLowerCase() === (expected.street.match(/^\S+/)?.[0] || "").toLowerCase());
  if (streetMatch) return { ...streetMatch, approximate: true };
  const streetLevel = candidates.find(candidate => sameState(candidate) &&
    (sameCity(candidate) || sameZip(candidate)) && sameStreet(candidate) &&
    candidate.resultType === "street");
  if (streetLevel) return { ...streetLevel, approximate: true };
  // Use actual geocoded ZIP/city centers for provisional mileage, not guessed miles.
  const areaLookup = async (text, type, matches) => {
    const area = new URL(url);
    area.searchParams.set("text", text);
    area.searchParams.set("type", type);
    try {
      const options = await lookup(area);
      const found = options.find(candidate => sameState(candidate) && matches(candidate));
      return found ? { ...found, approximate: true } : null;
    } catch (_) { return null; }
  };
  const [zipCenter, cityCenter] = await Promise.all([
    areaLookup(expected.zip.slice(0,5) + ", " + expected.state + ", USA", "postcode", sameZip),
    areaLookup(expected.city + ", " + expected.state + ", USA", "city", sameCity)
  ]);
  if (zipCenter || cityCenter) return zipCenter || cityCenter;
  throw firstError || new Error("No matching street, ZIP or city could be located.");
}

async function calculateRouteMiles(start, finish) {
  const apiKey = String(process.env.GEOAPIFY_API_KEY || "34d895e9c6cd4d1faf0692f758aac8ac").trim();
  const url = new URL("https://api.geoapify.com/v1/routing");
  url.searchParams.set("waypoints", `${start.lat},${start.lon}|${finish.lat},${finish.lon}`);
  url.searchParams.set("mode", "drive");
  url.searchParams.set("units", "imperial");
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", apiKey);
  async function route(format) {
    url.searchParams.set("format", format);
    let result;
    try { result = await fetch(url, { signal: AbortSignal.timeout(3500) }); }
    catch (_) { throw new Error("Routing request timed out or network unavailable."); }
    if (!result.ok) throw new Error("Route calculation failed (HTTP " + result.status + ").");
    const payload = await result.json();
    const data = payload?.results?.[0] || payload?.features?.[0]?.properties;
    const distance = Number(data?.distance);
    const unit = String(data?.distance_units || "").toLowerCase();
    const miles = ["m","meter","meters"].includes(unit) ? distance / 1609.344 : distance;
    if (!Number.isFinite(miles) || miles <= 0) throw new Error("Route mileage was unavailable.");
    return miles;
  }
  let miles;
  try { miles = await route("json"); }
  catch (_) { miles = await route("geojson"); }
  return { miles: Math.max(0.1, Math.round(miles * 10) / 10), start, finish };

}

function calculatePackageFees(pieceCount, packageWeight) {
  const additionalPieces = Math.max(0, pieceCount - 2);
  const extraPieceFee = additionalPieces * 4;
  const heavyWeightFee = normalizeToken(packageWeight) === "over_75_lbs" ? 8 : 0;
  return { additionalPieces, extraPieceFee, heavyWeightFee, total: extraPieceFee + heavyWeightFee };
}

function calculatePriceBreakdown({ vehicleType, deliverySpeed, serviceLevel, miles, packageFees, additionalStops = 0 }) {
  const rate = PRICE_CHART[normalizeToken(vehicleType)];
  const speedMultiplier = SPEED_MULTIPLIERS[normalizeToken(deliverySpeed)];
  if (!rate || !speedMultiplier || !Number.isFinite(miles) || miles <= 0) return null;
  let multiplier = speedMultiplier;
  if (normalizeToken(serviceLevel) === "stat") multiplier = Math.max(multiplier, 1.50);
  const round = value => Math.round(value * 100) / 100;
  const mileageCharge = round(miles * rate.mileage);
  const deliveryBeforeDiscount = Math.max(rate.minimum, (rate.base + miles * rate.mileage) * multiplier);
  const discountedDelivery = round(deliveryBeforeDiscount * (1 - INTRODUCTORY_DISCOUNT));
  const discountAmount = round(deliveryBeforeDiscount - discountedDelivery);
  const extraStops = Number.isInteger(additionalStops) && additionalStops > 0 ? additionalStops : 0;
  const additionalStopsFee = extraStops * ADDITIONAL_STOP_FEE;
  const breakdown = {
    pickup_to_delivery_miles: miles,
    mileage_rate: rate.mileage,
    mileage_charge: mileageCharge,
    base_fee: rate.base,
    minimum_delivery_charge: rate.minimum,
    speed_multiplier: multiplier,
    delivery_before_discount: round(deliveryBeforeDiscount),
    discount_percent: Math.round(INTRODUCTORY_DISCOUNT * 100),
    discount_amount: discountAmount,
    additional_pieces_fee: packageFees.extraPieceFee,
    heavy_weight_fee: packageFees.heavyWeightFee,
    package_fees: packageFees.total,
    total: round(discountedDelivery + packageFees.total)
  };
  if (extraStops) {
    // Multi-stop only, so single-stop breakdowns keep their exact existing shape.
    breakdown.route_miles = miles;
    delete breakdown.pickup_to_delivery_miles;
    breakdown.additional_stops = extraStops;
    breakdown.additional_stop_fee = ADDITIONAL_STOP_FEE;
    breakdown.additional_stops_fee = additionalStopsFee;
    breakdown.total = round(discountedDelivery + additionalStopsFee + packageFees.total);
  }
  return breakdown;
}
function calculateCustomerPrice(args) {
  return calculatePriceBreakdown(args)?.total ?? null;
}

// ---------------------------------------------------------------------------
// Multi-stop public quotes: one pickup and 2..25 ordered drops.
// Route mileage, leg miles and price are always computed here; any client
// estimated_miles / leg_miles / price is ignored.
// ---------------------------------------------------------------------------
// Same rule as dispatch Create Job pricing: $12 per drop after the first,
// added after the introductory discount (dashboard "Additional Stops").
const ADDITIONAL_STOP_FEE = 12;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpError(statusCode, message, code) {
  return Object.assign(new Error(message), { statusCode, code, expose: true });
}

function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
  return JSON.stringify(value === undefined ? null : value);
}

function stopIdentity(location, suite) {
  return [normStreet(location.street), clean(suite, 120).toLowerCase().replace(/[^a-z0-9]/g, ""), location.zip.slice(0, 5)].join("|");
}

/**
 * Returns null for a single-stop request (no drops, or only the first drop),
 * otherwise the validated ordered drops. Drop 1 must be the delivery_* address.
 */
function parseMultiStopDrops(input, deliveryLocation, deliveryBusinessName, preferredDeliveryTime) {
  if (input.drops === undefined || input.drops === null) return null;
  if (!Array.isArray(input.drops)) throw httpError(400, "Delivery stops must be a list.");
  if (input.drops.length <= 1) return null;
  if (input.drops.length > routeCore.MAX_DROPS) {
    throw httpError(400, `A route can have at most ${routeCore.MAX_DROPS} delivery stops.`);
  }
  const seen = new Map();
  return input.drops.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw httpError(400, `Stop ${index + 1} is invalid.`);
    const label = `Stop ${index + 1}`;
    const location = addressFields({
      stop_address: raw.address, stop_city: raw.city, stop_state: raw.state, stop_zip: raw.zip
    }, "stop", label);
    if (location.street.length > 300) throw httpError(400, `${label} street address must be 300 characters or fewer.`);
    const { drop, errors } = routeCore.normalizeDrop({
      address: location.street, suite_floor: raw.suite_floor, city: location.city, state: location.state, zip: location.zip,
      business_name: raw.business_name, contact_name: raw.contact_name, contact_phone: raw.contact_phone,
      instructions: raw.instructions, deliver_by: raw.deliver_by
    }, index, { label });
    if (errors.length) throw httpError(400, errors[0].message);
    if (index === 0) {
      if (normStreet(location.street) !== normStreet(deliveryLocation.street) ||
          location.zip.slice(0, 5) !== deliveryLocation.zip.slice(0, 5) ||
          location.state !== deliveryLocation.state) {
        throw httpError(400, "Stop 1 must be the same as the delivery address.");
      }
      if (!drop.business_name && deliveryBusinessName) drop.business_name = deliveryBusinessName;
      if (!drop.deliver_by && preferredDeliveryTime) drop.deliver_by = preferredDeliveryTime;
    }
    const identity = stopIdentity(location, drop.suite_floor);
    if (seen.has(identity)) throw httpError(400, `${label} repeats Stop ${seen.get(identity) + 1}. Remove the duplicate stop.`);
    seen.set(identity, index);
    // Client leg miles are never trusted; the server route sets them below.
    return { ...drop, leg_miles: null, location };
  });
}

async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try { results[index] = { status: "fulfilled", value: await worker(items[index], index) }; }
      catch (reason) { results[index] = { status: "rejected", reason }; }
    }
  }));
  return results;
}

/** One driving route through pickup and every drop in the entered order (no return leg). */
async function calculateMultiStopRoute(points) {
  if (!Array.isArray(points) || points.length < 3) throw new Error("A multi-stop route needs a pickup and at least two drops.");
  const apiKey = String(process.env.GEOAPIFY_API_KEY || "34d895e9c6cd4d1faf0692f758aac8ac").trim();
  const url = new URL("https://api.geoapify.com/v1/routing");
  url.searchParams.set("waypoints", points.map(point => `${point.lat},${point.lon}`).join("|"));
  url.searchParams.set("mode", "drive");
  url.searchParams.set("units", "imperial");
  url.searchParams.set("apiKey", apiKey);
  async function route(format) {
    url.searchParams.set("format", format);
    let result;
    try { result = await fetch(url, { signal: AbortSignal.timeout(6000) }); }
    catch (_) { throw new Error("Routing request timed out or network unavailable."); }
    if (!result.ok) throw new Error("Route calculation failed (HTTP " + result.status + ").");
    const payload = await result.json();
    const data = format === "json" ? payload?.results?.[0] : payload?.features?.[0]?.properties;
    const units = String(data?.distance_units || "").toLowerCase();
    const factor = ["m", "meter", "meters"].includes(units) ? 1 / 1609.344 : ["km", "kilometer", "kilometers"].includes(units) ? 1 / 1.609344 : 1;
    const miles = Number(data?.distance) * factor;
    if (!Number.isFinite(miles) || miles <= 0) throw new Error("Route mileage was unavailable.");
    // Throws unless the router returned exactly one leg per drop, in order.
    const legMiles = routeCore.legsToMiles(data?.legs, points.length - 1, units || "meters");
    const legTotal = legMiles.reduce((sum, value) => sum + value, 0);
    if (Math.abs(legTotal - miles) > Math.max(0.5, miles * 0.02)) throw new Error("Route legs did not match the total route distance.");
    return { miles: Math.max(0.1, Math.round(miles * 10) / 10), legMiles };
  }
  try { return await route("json"); }
  catch (_) { return await route("geojson"); }
}

function multiStopRouteHtml(stops, show, pickupTimeLabel) {
  const [pickup, ...drops] = stops;
  const line = stop => [stop.address, stop.suite_floor, stop.city, [stop.state, stop.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const detail = (text) => '<p style="font-size:13px;color:#6b6b70;margin:0">' + text + '</p>';
  return `
                    <p style="font-size:11px;font-weight:800;letter-spacing:.6px;color:#208047;margin:0 0 3px">PICKUP</p>
                    ${pickup.business_name ? '<p style="font-size:14px;font-weight:700;margin:0 0 3px">' + show(pickup.business_name) + '</p>' : ''}
                    <p style="font-size:15px;font-weight:600;margin:0 0 2px;overflow-wrap:anywhere">${show(line(pickup))}</p>
                    ${detail('Pickup: ' + show(pickupTimeLabel))}
                    ${drops.map(drop => `
                    <div style="border-top:1px solid #ebebef;margin:16px 0"></div>
                    <p style="font-size:11px;font-weight:800;letter-spacing:.6px;color:#bb6a12;margin:0 0 3px">DROP ${drop.sequence} OF ${drops.length}</p>
                    ${drop.business_name ? '<p style="font-size:14px;font-weight:700;margin:0 0 3px">' + show(drop.business_name) + '</p>' : ''}
                    <p style="font-size:15px;font-weight:600;margin:0 0 2px;overflow-wrap:anywhere">${show(line(drop))}</p>
                    ${drop.contact_name || drop.contact_phone ? detail('Recipient: ' + show([drop.contact_name, drop.contact_phone].filter(Boolean).join(" · "))) : ''}
                    ${detail('Deliver by: ' + show(drop.deliver_by ? routeCore.timeLabel(drop.deliver_by) : "Not provided") + (drop.leg_miles != null ? ' · ' + show(drop.leg_miles) + ' mi from previous stop' : ''))}
                    ${drop.instructions ? '<p style="font-size:13px;color:#6b6b70;margin:0;white-space:pre-line">Instructions: ' + show(drop.instructions) + '</p>' : ''}`).join("")}`;
}

function multiStopCustomerRouteHtml(stops, show) {
  const line = stop => [stop.business_name, stop.address, stop.suite_floor, stop.city, [stop.state, stop.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const [pickup, ...drops] = stops;
  return '<p style="margin:18px 0 6px;font-weight:700">Your route (' + drops.length + ' delivery stops, in this order)</p>' +
    '<ol style="margin:0 0 12px;padding-left:20px">' +
    '<li style="margin:0 0 6px"><strong>Pickup:</strong> ' + show(line(pickup)) + '</li>' +
    drops.map(drop => '<li style="margin:0 0 6px"><strong>Drop ' + drop.sequence + ':</strong> ' + show(line(drop)) +
      (drop.deliver_by ? ' · Deliver by ' + show(routeCore.timeLabel(drop.deliver_by)) : '') + '</li>').join("") +
    '</ol>';
}

/**
 * Geocodes the pickup and every drop, then routes through all of them in order.
 * Prices are withheld (manual review) when routing fails or any stop resolved
 * only to a street, ZIP or city centre, so an inaccurate or first-leg-only
 * quote is never presented.
 */
async function assessMultiStopRoute(pickupLocation, drops) {
  const locations = [pickupLocation, ...drops.map(drop => drop.location)];
  const lookups = await mapWithLimit(locations, 5, location => geocodeAddress(location.full, location));
  const labels = ["Pickup", ...drops.map(drop => "Stop " + drop.sequence)];
  const resolved = lookups.map(result => result.status === "fulfilled" ? result.value : null);
  const verified = resolved.map((found, index) => !!found && !found.approximate && geocodeMatches(found, locations[index]));
  const verificationIssues = verified.map((ok, index) => ok ? null : describeAddressIssue(resolved[index], locations[index], labels[index])).filter(Boolean);
  const outsideStops = resolved.map((found, index) => found && distanceMiles(LOCAL_COVERAGE_CENTER, found) > LOCAL_COVERAGE_MILES ? labels[index] : null).filter(Boolean);
  const unresolved = resolved.map((found, index) => found ? null : labels[index]).filter(Boolean);
  const approximateStops = resolved.map((found, index) => found?.approximate ? labels[index] : null).filter(Boolean);
  let routeMiles = null;
  let legMiles = null;
  let routeError = null;
  if (!unresolved.length) {
    try { ({ miles: routeMiles, legMiles } = await calculateMultiStopRoute(resolved)); }
    catch (error) { routeError = error; }
  } else {
    const firstFailure = lookups.find(result => result.status === "rejected");
    routeError = new Error("Could not map " + unresolved.join(", ") + (firstFailure?.reason?.message ? ": " + firstFailure.reason.message : "."));
  }
  return {
    lookups,
    routeMiles,
    legMiles,
    routeError,
    verificationIssues,
    outsideStops,
    approximateStops,
    addressNeedsVerification: verified.some(ok => !ok),
    outsideServiceArea: outsideStops.length > 0,
    priceWithheld: routeMiles == null
  };
}

function publicMultiStopRows(pickupLocation, pickup, drops, legMiles) {
  const pickupStop = {
    stop_type: "pickup",
    sequence: 0,
    address: pickupLocation.street.slice(0, 300),
    suite_floor: nullable(pickup.suite_floor, 120),
    city: pickupLocation.city,
    state: pickupLocation.state,
    zip: pickupLocation.zip,
    business_name: nullable(pickup.business_name, 160),
    contact_name: nullable(pickup.contact_name, 160),
    contact_phone: nullable(pickup.contact_phone, 40),
    instructions: nullable(pickup.instructions, 1000),
    deliver_by: null,
    leg_miles: null
  };
  return [pickupStop, ...drops.map((drop, index) => {
    const { location: _location, ...row } = drop;
    return { ...row, leg_miles: Array.isArray(legMiles) ? legMiles[index] : null };
  })];
}

function isMissingMultiStopSchema(error) {
  const code = String(error?.data?.code || "");
  const message = String(error?.message || "");
  if (["PGRST202", "PGRST205", "42P01", "42883"].includes(code)) return true;
  return /(delivery_stops|dispatch_create_job_with_stops|job_create_requests)/.test(message) && /(does not exist|schema cache|could not find)/i.test(message);
}

/** One transaction: idempotency key, quote row and every stop commit together or not at all. */
async function persistMultiStopQuote({ requestKey, payloadHash, quote, stops }) {
  let result;
  try {
    result = await supabaseRequest("rpc/dispatch_create_job_with_stops", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_request_key: requestKey, p_payload_hash: payloadHash, p_quote: quote, p_stops: stops, p_created_by: null })
    });
  } catch (error) {
    const message = String(error?.message || "");
    if (isMissingMultiStopSchema(error)) throw httpError(503, "Multi-stop quotes are temporarily unavailable. Nothing was submitted. Please call dispatch or submit one delivery address.", "migration_required");
    if (/REQUEST_KEY_REUSED/.test(message)) throw httpError(409, "This quote request was already submitted with different details. Refresh the page before submitting a new quote.", "request_key_reused");
    if (/REQUEST_IN_PROGRESS/.test(message)) throw httpError(409, "This quote request is still being saved. Wait a moment before trying again.", "request_in_progress");
    throw error;
  }
  const data = Array.isArray(result) ? result[0] : result;
  if (!data?.quote?.id) throw httpError(502, "Your quote request could not be confirmed. Please try again.", "not_confirmed");
  return { replayed: Boolean(data.replayed), quote: data.quote, stops: Array.isArray(data.stops) ? data.stops : [] };
}

exports.handler = async function handler(event) {
  const origin = String(event.headers?.origin || event.headers?.Origin || "");

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(origin), body: "" };
  }

  if (event.httpMethod !== "POST") {
    return response(405, { error: "Method not allowed." }, origin);
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return response(403, { error: "Origin not allowed." }, origin);
  }

  try {
    if (/^deploy-preview-/.test(String(event.headers?.host || event.headers?.Host || "").toLowerCase())) {
      return response(503, {error:"Quote preview is isolated. No quote was submitted."}, origin);
    }
    const input = JSON.parse(event.body || "{}");

    if (clean(input.website, 200)) {
      return response(201, { ok: true, message: "Quote request received." }, origin);
    }

    const requestSource = clean(input.request_source, 50) === "voice" ? "voice" : "website";
    const customerName = clean(input.customer_name || input.name, 160);
    const customerPhone = clean(input.customer_phone || input.phone, 80);
    const pickupAddress = clean(input.pickup_address || input.pickup, 500);
    const deliveryAddress = clean(input.delivery_address || input.delivery, 500);

    if (!customerName || !customerPhone || !pickupAddress || !deliveryAddress) {
      return response(400, {
        error: "Name, phone, pickup address, and delivery address are required."
      }, origin);
    }

    let pickupLocation;
    let deliveryLocation;
    try {
      pickupLocation = addressFields({ ...input, pickup_address: pickupAddress }, "pickup");
      deliveryLocation = addressFields({ ...input, delivery_address: deliveryAddress }, "delivery");
    } catch (error) {
      return response(400, { error: error.message }, origin);
    }

    const legacyType = clean(input.type, 100);
    const categoryMap = {
      "Medical Courier": "medical",
      "Legal Documents": "legal"
    };

    const allowedCategories = new Set(["medical", "pallet", "legal", "general", "special"]);
    const requestedCategory = clean(input.job_category, 100) || categoryMap[legacyType] || "general";
    const jobCategory = allowedCategories.has(requestedCategory) ? requestedCategory : "general";

    const allowedDeliveryTypes = new Set([
      "business_to_business",
      "business_to_residential",
      "residential_to_business",
      "residential_to_residential",
      "airport_pickup"
    ]);
    const requestedDeliveryType = clean(input.delivery_type, 100);
    const deliveryType = allowedDeliveryTypes.has(requestedDeliveryType) ? requestedDeliveryType : null;
    const pickupBusinessName = clean(input.pickup_business_name, 160);
    const deliveryBusinessName = clean(input.delivery_business_name, 160);
    if (requestSource === "website" && !deliveryType) {
      return response(400, { error: "Select a delivery type." }, origin);
    }
    if (requestSource === "website" && deliveryType?.startsWith("business_to_") && !pickupBusinessName) {
      return response(400, { error: "Enter the pickup business name." }, origin);
    }
    if (requestSource === "website" && deliveryType?.endsWith("_to_business") && !deliveryBusinessName) {
      return response(400, { error: "Enter the delivery business name." }, origin);
    }

    const allowedServiceLevels = new Set(["routine", "priority", "stat", "scheduled", "on_demand"]);
    const requestedServiceLevel = clean(input.service_level, 100) || (legacyType === "Scheduled Route" ? "scheduled" : "on_demand");
    const serviceLevel = allowedServiceLevels.has(requestedServiceLevel) ? requestedServiceLevel : "on_demand";

    const returnRequired = String(input.return_required || "false") === "true";
    const allowedReturnLocations = new Set(["same_as_pickup", "different_location"]);
    const requestedReturnLocation = clean(input.return_location_type, 100) || "same_as_pickup";
    const returnLocationType = returnRequired && allowedReturnLocations.has(requestedReturnLocation)
      ? requestedReturnLocation
      : null;

    const allowedReturnTimings = new Set(["immediate", "later_today", "another_day"]);
    const requestedReturnTiming = clean(input.return_timing, 100) || "immediate";
    const returnTiming = returnRequired && allowedReturnTimings.has(requestedReturnTiming)
      ? requestedReturnTiming
      : null;

    const company = clean(input.company || input.business, 200);
    const pieceCount = Number(input.piece_count);
    if (!Number.isInteger(pieceCount) || pieceCount < 1 || pieceCount > 100) {
      return response(400, { error: "Number of pieces must be a whole number from 1 to 100." }, origin);
    }
    const packageWeight = clean(input.package_weight, 100) || "under_50_lbs";
    const packageFees = calculatePackageFees(pieceCount, packageWeight);
    const scheduledDate = clean(input.scheduled_date || input.date, 20);
    if (scheduledDate) {
      const parts = new Intl.DateTimeFormat('en-US', {timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
      const part = type => parts.find(p => p.type === type).value;
      const today = part('year') + '-' + part('month') + '-' + part('day');
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) ? new Date(scheduledDate + 'T12:00:00Z') : null;
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== scheduledDate || scheduledDate < today) {
        return response(400, {error:'Choose today or a future valid pickup date.'}, origin);
      }
    }
    const preferredPickupTime = normalizePreferredTime(input.preferred_pickup_time);
    const preferredDeliveryTime = normalizePreferredTime(input.preferred_delivery_time);
    if (!preferredPickupTime || !preferredDeliveryTime || !(publicDeliveryWindowMinutes(preferredPickupTime, preferredDeliveryTime) >= 60)) {
      return response(400, { error: 'Choose a delivery deadline at least 1 hour after pickup.' }, origin);
    }
    const deliverySpeed = deliverySpeedFromWindow(preferredPickupTime, preferredDeliveryTime);
    // Multi-stop: drops[] lists every delivery in order, including Stop 1 (= delivery_*).
    let multiDrops = null;
    try {
      multiDrops = parseMultiStopDrops(input, deliveryLocation,
        deliveryType?.endsWith("_to_business") ? deliveryBusinessName : "", preferredDeliveryTime);
    } catch (error) {
      return response(error.statusCode || 400, { error: error.message }, origin);
    }
    const multiStop = Array.isArray(multiDrops);
    // Market selection is derived from validated route fields, never a client-supplied market.
    // Arizona is planning-only. Block it before routing, prices, persistence or notifications.
    const market = detectPublicMarket([pickupLocation, deliveryLocation, ...(multiDrops || []).map(drop => drop.location)]);
    // A separate return location has only a ZIP in the current schema.
    const returnZip = returnRequired && returnLocationType === "different_location" ? clean(input.return_zip, 20) : "";
    const arizonaReturn = /^85\d{3}(?:-\d{4})?$/.test(returnZip) || /^86[0-5]\d{2}(?:-\d{4})?$/.test(returnZip);
    if (market === "phoenix-az" || arizonaReturn) {
      return response(422, { error: "Arizona service is not available for booking yet.", code: "MARKET_NOT_OPEN", market_id: "phoenix-az" }, origin);
    }

    if (multiStop && multiDrops.some(drop => drop.deliver_by && !(publicDeliveryWindowMinutes(preferredPickupTime, drop.deliver_by) >= 60))) {
      return response(400, { error: 'Every delivery stop deadline must be at least 1 hour after pickup.' }, origin);
    }
    const requestKey = multiStop ? clean(input.request_key, 80) : "";
    if (multiStop && !UUID_PATTERN.test(requestKey)) {
      return response(400, { error: "A valid request_key is required for multi-stop quotes." }, origin);
    }
    const instructionParts = [
      deliveryType === "airport_pickup" ? "AIRPORT PICKUP — DISPATCH VERIFICATION REQUIRED | Confirm pickup facility, shipment readiness and carrier release authorization by email before approval or assignment." : "",
      scheduledDate ? `Requested pickup date: ${scheduledDate}` : "",
      company ? `Company: ${company}` : "",
      pickupBusinessName && deliveryType?.startsWith("business_to_") ? `Pickup business: ${pickupBusinessName}` : "",
      deliveryBusinessName && deliveryType?.endsWith("_to_business") ? `Delivery business: ${deliveryBusinessName}` : "",
      clean(input.reference_number, 160) ? `Reference number: ${clean(input.reference_number, 160)}` : "",
      preferredPickupTime ? `Preferred pickup time: ${displayPreferredTime(preferredPickupTime)}` : "",
      preferredDeliveryTime ? `Deliver by time: ${displayPreferredTime(preferredDeliveryTime)}` : "",
      `Pieces / boxes: ${pieceCount}`,
      `Estimated total weight: ${packageWeight.replaceAll("_", " ")}`,
      packageFees.extraPieceFee ? `Additional-piece fee: ${packageFees.extraPieceFee.toFixed(2)}` : "",
      packageFees.heavyWeightFee ? `Over-75-lb fee: ${packageFees.heavyWeightFee.toFixed(2)}` : "",
      clean(input.pickup_contact_name, 160) ? `Pickup contact: ${clean(input.pickup_contact_name, 160)}` : "",
      clean(input.pickup_contact_phone, 80) ? `Pickup contact phone: ${clean(input.pickup_contact_phone, 80)}` : "",
      clean(input.pickup_instructions, 2000) ? `Pickup instructions: ${clean(input.pickup_instructions, 2000)}` : "",
      clean(input.delivery_contact_phone, 80) ? `Delivery contact phone: ${clean(input.delivery_contact_phone, 80)}` : "",
      clean(input.delivery_instructions, 2000) ? `Delivery instructions: ${clean(input.delivery_instructions, 2000)}` : "",
      !multiStop && input.estimated_miles !== "" && input.estimated_miles != null
        ? `Estimated miles: ${clean(input.estimated_miles, 50)}`
        : "",
      legacyType ? `Website delivery type: ${legacyType}` : "",
      input.date ? `Preferred date: ${clean(input.date, 30)}` : "",
      clean(input.special_instructions, 3000),
      clean(input.details, 3000)
    ].filter(Boolean);

    const pickupRouteAddress = pickupLocation.full;
    const deliveryRouteAddress = deliveryLocation.full;
    let routeMiles = null;
    let routeData = null;
    let routeError = null;
    // Multi-stop: geocode every stop and route pickup -> Stop 1 -> ... -> Stop N in order.
    const multi = multiStop ? await assessMultiStopRoute(pickupLocation, multiDrops) : null;
    const [pickupLookup, deliveryLookup] = multi ? multi.lookups.slice(0, 2) : await Promise.allSettled([
      geocodeAddress(pickupRouteAddress, pickupLocation),
      geocodeAddress(deliveryRouteAddress, deliveryLocation)
    ]);
    const start = pickupLookup.status === "fulfilled" ? pickupLookup.value : null;
    const finish = deliveryLookup.status === "fulfilled" ? deliveryLookup.value : null;
    if (multi) {
      routeMiles = multi.routeMiles;
      routeError = multi.routeError;
    } else if (start && finish) {
      try {
        routeData = await calculateRouteMiles(start, finish);
        routeMiles = routeData.miles;
      } catch (error) { routeError = error; }
    } else {
      routeError = pickupLookup.reason || deliveryLookup.reason || new Error("Map lookup unavailable.");
    }
    if (routeError) console.error("public quote route calculation failed", { message: routeError?.message });

    // Separate address verification from route availability. Approximate mapped
    // mileage is a preliminary estimate, not confirmation of the street address.
    const pickupAddressVerified = !!start && !start.approximate && geocodeMatches(start, pickupLocation);
    const deliveryAddressVerified = !!finish && !finish.approximate && geocodeMatches(finish, deliveryLocation);
    const addressNeedsVerification = multi ? multi.addressNeedsVerification : (!pickupAddressVerified || !deliveryAddressVerified);
    const verificationIssues = multi ? multi.verificationIssues : addressNeedsVerification ? [
      !pickupAddressVerified ? describeAddressIssue(start, pickupLocation, "Pickup") : null,
      !deliveryAddressVerified ? describeAddressIssue(finish, deliveryLocation, "Delivery") : null
    ].filter(Boolean) : [];
    const pickupOutside = !!start && distanceMiles(LOCAL_COVERAGE_CENTER, start) > LOCAL_COVERAGE_MILES;
    const deliveryOutside = !!finish && distanceMiles(LOCAL_COVERAGE_CENTER, finish) > LOCAL_COVERAGE_MILES;
    const outsideServiceArea = multi ? multi.outsideServiceArea : (pickupOutside || deliveryOutside);
    const approximateRoute = multi
      ? multi.approximateStops.length > 0 || addressNeedsVerification
      : !!(start?.approximate || finish?.approximate || addressNeedsVerification);
    const needsCustomReview = outsideServiceArea || addressNeedsVerification || routeMiles == null || !!multi?.priceWithheld;
    const additionalStops = multi ? multiDrops.length - 1 : 0;
    // A preliminary estimate is still helpful when the map returns driving miles
    // but address components or the service area require dispatch approval.
    // Never treat this estimated amount as payment approval.
    const priceBreakdown = calculatePriceBreakdown({
      vehicleType: input.vehicle_type,
      deliverySpeed,
      serviceLevel,
      miles: multi?.priceWithheld ? null : routeMiles,
      packageFees,
      additionalStops
    });
    // Only price a complete ordered route. Approximate map points yield a tentative estimate requiring dispatch verification; never price a partial route.
    const customerPrice = priceBreakdown?.total ?? null;
    const multiStopRows = multi ? publicMultiStopRows(pickupLocation, {
      suite_floor: input.pickup_suite_floor,
      business_name: deliveryType?.startsWith("business_to_") ? pickupBusinessName : null,
      contact_name: input.pickup_contact_name,
      contact_phone: input.pickup_contact_phone,
      instructions: input.pickup_instructions
    }, multiDrops, multi.legMiles) : null;
    // Every public request still requires dispatch approval before any payment.
    const needsReview = true;
    // Route miles and pricing have dedicated quote fields; address/service-area
    // warnings belong in internal_dispatch_notes. Never mix automatically
    // generated review diagnostics into customer Special/Additional Notes.

    const payload = {
      customer_name: customerName,
      customer_email: nullable(input.customer_email || input.email, 200),
      customer_phone: customerPhone,

      pickup_address: pickupLocation.street,
      pickup_business_name: deliveryType?.startsWith("business_to_") ? nullable(pickupBusinessName, 160) : null,
      pickup_suite_floor: nullable(input.pickup_suite_floor, 120),
      pickup_city: pickupLocation.city,
      pickup_state: pickupLocation.state,
      pickup_zip: pickupLocation.zip,

      delivery_address: deliveryLocation.street,
      delivery_business_name: deliveryType?.endsWith("_to_business") ? nullable(deliveryBusinessName, 160) : null,
      delivery_suite_floor: nullable(input.delivery_suite_floor, 120),
      delivery_city: deliveryLocation.city,
      delivery_state: deliveryLocation.state,
      delivery_zip: deliveryLocation.zip,
      delivery_recipient_name: nullable(input.delivery_recipient_name || input.delivery_contact_name || multiDrops?.[0]?.contact_name, 160),

      vehicle_type: nullable(input.vehicle_type, 100),
      delivery_speed: nullable(deliverySpeed, 100),
      job_category: jobCategory,
      delivery_type: deliveryType,
      service_level: serviceLevel,
      package_type: nullable(input.package_type, 160),
      weight: nullable(input.weight || packageWeight, 100),
      special_instructions: multi
        ? routeCore.withRouteSummary(instructionParts.join("\n"), multiStopRows.slice(1))
        : instructionParts.length ? instructionParts.join("\n") : null,
      internal_dispatch_notes: multi ? [
        `MULTI-STOP ROUTE: ${multiDrops.length} drops, pickup then drops in entered order, no return leg.` +
          (routeMiles != null ? ` ${routeMiles} driving miles (server route).` : " Driving miles unavailable."),
        `Additional stops: ${additionalStops} x $${ADDITIONAL_STOP_FEE.toFixed(2)} = $${(additionalStops * ADDITIONAL_STOP_FEE).toFixed(2)}.`,
        multi.priceWithheld ? "CUSTOM QUOTE REQUIRED: MULTI-STOP ROUTE MILEAGE UNAVAILABLE. No price was shown to the customer." : multi.approximateStops.length ? "CUSTOM QUOTE REQUIRED: MULTI-STOP ROUTE MILEAGE APPROXIMATE (" + multi.approximateStops.join(", ") + "). Tentative estimate; confirm every address and final price before payment." : "",
        outsideServiceArea ? "CUSTOM QUOTE REQUIRED: OUTSIDE SERVICE AREA (" + multi.outsideStops.join(", ") + ")" : "",
        addressNeedsVerification ? "ADDRESS VERIFICATION REQUIRED: CUSTOM QUOTE" : "",
        routeError ? "MAP LOOKUP: " + (routeError.message || "Unavailable") : "",
        ...verificationIssues
      ].filter(Boolean).join("\n") : needsCustomReview ? [
        outsideServiceArea ? "CUSTOM QUOTE REQUIRED: OUTSIDE SERVICE AREA" : "",
        addressNeedsVerification ? "ADDRESS VERIFICATION REQUIRED: CUSTOM QUOTE" : "",
        routeMiles != null && approximateRoute ? "MILEAGE ESTIMATE: approximate street, ZIP or city route; confirm exact mileage before approval." : "",
        routeError ? "MAP LOOKUP: " + (routeError.message || "Unavailable") : "",
        ...verificationIssues
      ].filter(Boolean).join("\n") : null,
      // Only a dispatch approval flow may set approved_price/customer_charge.
      approved_price: null,
      preliminary_quote_amount: customerPrice,
      quoted_route_miles: routeMiles,
      customer_charge: 0,
      payment_status: null,

      return_required: returnRequired,
      return_location_type: returnLocationType,
      return_timing: returnTiming,
      return_address: returnRequired && returnLocationType === "different_location" ? nullable(input.return_address, 500) : null,
      return_suite_floor: returnRequired && returnLocationType === "different_location" ? nullable(input.return_suite_floor, 120) : null,
      return_zip: returnRequired && returnLocationType === "different_location" ? nullable(input.return_zip, 20) : null,

      scheduled_date: scheduledDate || null,
      request_source: requestSource, // Store voice requests as phone calls, not website orders.
      status: "new"
    };

    let quote;
    let replayed = false;
    let persistedStops = null;
    if (multi) {
      // payment_status is protected in the RPC; the column default applies, and
      // approved_price stays null so dispatch approval is still required before payment.
      const { payment_status: _paymentStatus, ...multiQuote } = payload;
      const { website: _honeypot, ...hashInput } = input;
      // Hash the submitted request (not the map result) so an identical retry replays
      // the saved job, while reusing the key for different details is refused.
      const payloadHash = crypto.createHash("sha256").update(stableStringify({ source: "public-quote", v: 1, input: hashInput })).digest("hex");
      try {
        const saved = await persistMultiStopQuote({ requestKey, payloadHash, quote: multiQuote, stops: multiStopRows });
        quote = saved.quote;
        replayed = saved.replayed;
        persistedStops = saved.stops;
      } catch (error) {
        if (error.expose) {
          console.error("public multi-stop quote not saved", { code: error.code, message: error.message });
          return response(error.statusCode, { ok: false, error: error.message, code: error.code }, origin);
        }
        throw error;
      }
    } else {
      const created = await supabaseRequest("quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      quote = Array.isArray(created) ? created[0] : created;
    }

    if (replayed) {
      // Identical retry of a saved request: return the stored quote, never notify or email twice.
      const storedDrops = (persistedStops || []).filter(stop => stop.stop_type === "drop");
      const storedAmount = quote.preliminary_quote_amount == null ? null : Number(quote.preliminary_quote_amount);
      const storedMiles = quote.quoted_route_miles == null ? null : Number(quote.quoted_route_miles);
      const storedNotes = String(quote.internal_dispatch_notes || "");
      const storedReview = /CUSTOM QUOTE REQUIRED|ADDRESS VERIFICATION REQUIRED/.test(storedNotes);
      return response(200, {
        ok: true,
        replayed: true,
        id: quote.id,
        job_number: quote.job_number || null,
        multi_stop: true,
        drop_count: storedDrops.length,
        request_key: requestKey,
        quote_status: storedReview ? "custom_review" : "review",
        amount: Number.isFinite(storedAmount) ? storedAmount : null,
        amount_label: Number.isFinite(storedAmount) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(storedAmount) : null,
        provisional_estimate: storedReview,
        route_miles: Number.isFinite(storedMiles) ? storedMiles : null,
        leg_miles: storedDrops.map(stop => stop.leg_miles == null ? null : Number(stop.leg_miles)),
        mileage_basis: !Number.isFinite(storedMiles) ? "manual_review" : /MILEAGE APPROXIMATE/.test(storedNotes) ? "approximate_area_driving" : "pickup_through_all_drops_driving",
        checkout_url: null,
        review_token: createReviewToken(quote.id),
        customer_email_sent: false,
        message: "This quote request was already received. Dispatch will review your route and price and send a secure payment link only after approval. No payment has been taken."
      }, origin);
    }

    if (requestSource === "website" && quote?.id) {
      try { await notifyDispatch("quote-" + quote.id, {title:"New online quote",body:multi ? `A customer submitted a ${multiDrops.length}-drop quote. Open dispatch to review.` : "A customer submitted a quote. Open dispatch to review.",url:"/pending-approval.html",tag:"quote-" + quote.id}); }
      catch (_) { console.error("Online quote push could not be queued"); }
    }

    // Dispatch creates Checkout later with "Approve & Send Payment Link".
    const checkoutUrl = "";

    // Quote persistence is the primary operation. Email is intentionally best-effort:
    // a notification failure must never cause a successfully saved quote to fail.
    const resendApiKey = process.env.RESEND_API_KEY;
    let customerEmailSent = false;
    if (resendApiKey) {
      try {
        const quoteNumber = quote?.job_number || quote?.id || "New";
        const htmlEscape = (value) => String(value ?? "")
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#039;");
        const show = (value) => value ? htmlEscape(value) : "Not provided";

        const emailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${resendApiKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: "MG Express Quotes <quotes@notify.migenteexpress.com>",
            to: ["info@migenteexpress.com"],
            reply_to: payload.customer_email || undefined,
            subject: `New MG Express Order • ${quoteNumber}${multi ? ` • ${multiDrops.length} drops` : ""}`,
            html: `
              <div style="margin:0;padding:20px 12px;background:#f2f2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#1c1c1e;line-height:1.5">
                <div style="max-width:560px;margin:0 auto">
                  <p style="font-size:12px;font-weight:800;letter-spacing:1px;color:#24553e;margin:0 0 10px">MG EXPRESS · DISPATCH</p>
                  <div style="background:#fff;border:1px solid #e4e4e9;border-radius:20px;padding:22px 20px;margin-bottom:12px">
                    <h1 style="font-size:25px;line-height:1.2;margin:0 0 6px;color:#1c1c1e">New order received</h1>
                    <p style="font-size:13px;color:#77777d;margin:0 0 16px">Quote #${show(quoteNumber)}</p>
                    <span style="display:inline-block;background:#fff3dd;border-radius:99px;padding:6px 11px;color:#925b03;font-size:12px;font-weight:700">Dispatch approval needed</span>
                    <p style="font-size:12px;color:#75757b;margin:20px 0 2px">Estimated customer price</p>
                    <p style="font-size:38px;line-height:1.1;font-weight:750;letter-spacing:-1px;color:#0f4f32;margin:0">${customerPrice != null ? new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(customerPrice) : 'Pricing pending'}</p>
                    <p style="font-size:12px;color:#77777d;margin:8px 0 0">Quote only · Not approved or paid</p>
                    ${needsCustomReview ? '<p style="padding:11px 13px;margin:16px 0 0;background:#fff7e8;color:#82551a;border-radius:11px;font-size:13px;font-weight:600">' + (addressNeedsVerification ? 'Address needs verification' : 'Custom route needs review') + (outsideServiceArea ? ' · Outside standard service area' : '') + '</p>' : ''}
                  </div>
                  <div style="background:#fff;border:1px solid #e4e4e9;border-radius:18px;padding:18px 20px;margin-bottom:12px">
                    <h2 style="font-size:15px;margin:0 0 14px">Route</h2>
                    ${multi ? multiStopRouteHtml(multiStopRows, show, displayPreferredTime(preferredPickupTime)) : `
                    <p style="font-size:11px;font-weight:800;letter-spacing:.6px;color:#208047;margin:0 0 3px">PICKUP</p>
                    ${payload.pickup_business_name ? '<p style="font-size:14px;font-weight:700;margin:0 0 3px">' + show(payload.pickup_business_name) + '</p>' : ''}
                    <p style="font-size:15px;font-weight:600;margin:0 0 2px;overflow-wrap:anywhere">${show(pickupLocation.full)}</p>
                    <p style="font-size:13px;color:#6b6b70;margin:0">Pickup: ${show(displayPreferredTime(preferredPickupTime))}</p>
                    <div style="border-top:1px solid #ebebef;margin:16px 0"></div>
                    <p style="font-size:11px;font-weight:800;letter-spacing:.6px;color:#bb6a12;margin:0 0 3px">DELIVERY</p>
                    ${payload.delivery_business_name ? '<p style="font-size:14px;font-weight:700;margin:0 0 3px">' + show(payload.delivery_business_name) + '</p>' : ''}
                    <p style="font-size:15px;font-weight:600;margin:0 0 2px;overflow-wrap:anywhere">${show(deliveryLocation.full)}</p>
                    <p style="font-size:13px;color:#6b6b70;margin:0">Deliver by: ${show(displayPreferredTime(preferredDeliveryTime))}</p>
                    `}
                  </div>
                  <div style="background:#fff;border:1px solid #e4e4e9;border-radius:18px;padding:18px 20px;margin-bottom:12px">
                    <h2 style="font-size:15px;margin:0 0 8px">Order details</h2>
                    <p style="font-size:14px;color:#44444a;margin:0;line-height:1.7">
                      ${show(payload.vehicle_type)} · ${pieceCount} ${pieceCount === 1 ? 'piece' : 'pieces'} · ${show(packageWeight.replaceAll('_',' '))}
                      ${routeMiles != null ? ' · ' + show(routeMiles) + (multi ? ' route mi (pickup through all ' + multiDrops.length + ' drops)' : ' mi') : ''}
                      ${multi ? ' · ' + multiDrops.length + ' drops (' + additionalStops + ' additional × $' + ADDITIONAL_STOP_FEE + ')' : ''}
                      ${returnRequired ? ' · Return requested' : ''}
                    </p>
                    ${scheduledDate ? '<p style="font-size:13px;color:#6b6b70;margin:8px 0 0">Date: ' + show(scheduledDate) + '</p>' : ''}
                    ${clean(input.reference_number,160) ? '<p style="font-size:13px;color:#6b6b70;margin:8px 0 0">Ref: ' + show(input.reference_number) + '</p>' : ''}
                  </div>
                  <div style="background:#fff;border:1px solid #e4e4e9;border-radius:18px;padding:18px 20px;margin-bottom:12px">
                    <h2 style="font-size:15px;margin:0 0 8px">Customer</h2>
                    <p style="font-size:15px;font-weight:700;margin:0 0 5px">${show(payload.customer_name)}</p>
                    ${company ? '<p style="font-size:13px;color:#66666a;margin:0 0 6px">' + show(company) + '</p>' : ''}
                    ${payload.customer_phone ? '<p style="margin:5px 0;font-size:14px"><a style="color:#007aff;text-decoration:none" href="tel:' + encodeURIComponent(clean(payload.customer_phone,80)) + '">' + show(payload.customer_phone) + '</a></p>' : ''}
                    ${payload.customer_email ? '<p style="margin:5px 0;font-size:14px;overflow-wrap:anywhere"><a style="color:#007aff;text-decoration:none" href="mailto:' + encodeURIComponent(clean(payload.customer_email,160)) + '">' + show(payload.customer_email) + '</a></p>' : ''}
                  </div>
                  ${[input.pickup_contact_name,input.pickup_contact_phone,input.pickup_instructions,input.delivery_contact_phone,input.delivery_instructions,input.special_instructions,input.details].some(value => clean(value)) ? `
                    <div style="background:#fff;border:1px solid #e4e4e9;border-radius:18px;padding:18px 20px;margin-bottom:12px">
                      <h2 style="font-size:15px;margin:0 0 9px">Additional notes</h2>
                      ${input.pickup_contact_name ? '<p style="font-size:13px;margin:5px 0">Pickup contact: ' + show(input.pickup_contact_name) + '</p>' : ''}
                      ${input.pickup_contact_phone ? '<p style="font-size:13px;margin:5px 0">Pickup phone: ' + show(input.pickup_contact_phone) + '</p>' : ''}
                      ${input.pickup_instructions ? '<p style="font-size:13px;margin:5px 0;white-space:pre-line">Pickup: ' + show(input.pickup_instructions) + '</p>' : ''}
                      ${input.delivery_contact_phone ? '<p style="font-size:13px;margin:5px 0">Delivery phone: ' + show(input.delivery_contact_phone) + '</p>' : ''}
                      ${input.delivery_instructions ? '<p style="font-size:13px;margin:5px 0;white-space:pre-line">Delivery: ' + show(input.delivery_instructions) + '</p>' : ''}
                      ${input.special_instructions ? '<p style="font-size:13px;margin:5px 0;white-space:pre-line">' + show(input.special_instructions) + '</p>' : ''}
                      ${input.details ? '<p style="font-size:13px;margin:5px 0;white-space:pre-line">' + show(input.details) + '</p>' : ''}
                    </div>` : ''}
                  <a href="https://portal.migenteexpress.com/" style="display:block;background:#0f4f32;color:#fff;border-radius:14px;padding:15px 18px;font-size:15px;font-weight:700;text-decoration:none;text-align:center">Open Dispatch Portal</a>
                  <p style="margin:14px 0 0;color:#92929a;font-size:11px;text-align:center">MG Express · Internal order notification</p>
                </div>
              </div>
            `
          })
        });

        if (!emailResponse.ok) {
          const emailError = await emailResponse.text();
          console.error("quote notification email failed", {
            status: emailResponse.status,
            body: emailError.slice(0, 500)
          });
        }

        if (payload.customer_email) {
          const customerEmailResponse = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${resendApiKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              from: "MG Express Quotes <quotes@notify.migenteexpress.com>",
              to: [payload.customer_email],
              subject: "MG Express Quote Request Received",
              html: `
                <div style="font-family:Arial,sans-serif;max-width:540px;margin:0 auto;padding:24px;color:#1f3d2b;line-height:1.6">
                  <h2 style="margin:0 0 16px;color:#0f4f32">Quote Request Received</h2>
                  <p>Thank you, ${show(payload.customer_name)}. We received your delivery request.</p>
                  ${customerPrice != null
                    ? '<p style="margin:18px 0 4px;font-weight:700">Estimated Price</p><p style="margin:0 0 18px;font-size:32px;line-height:1.2;font-weight:800;color:#0f4f32">$' + customerPrice.toFixed(2) + '</p>'
                    : '<p style="margin:18px 0">Dispatch is preparing your estimate.</p>'}
                  ${multi ? multiStopCustomerRouteHtml(multiStopRows, show) : ''}
                  ${multi && approximateRoute ? '<p style="color:#82551a">Route mileage is approximate; dispatch must verify every address and the final price before payment.</p>' : ''}
                  <p>Dispatch will review your order and send you a secure payment link shortly if approved.</p>
                  <p style="font-size:13px;color:#5b655f;border-top:1px solid #e1e8e3;padding-top:12px;margin-top:20px">This is a quote only. The final price may change after review. No payment has been taken.</p>
                </div>
              `
            })
          });
          if (!customerEmailResponse.ok) {
            const customerEmailError = await customerEmailResponse.text();
            console.error("customer quote email failed", { status: customerEmailResponse.status, body: customerEmailError.slice(0, 500) });
          } else {
            customerEmailSent = true;
          }
        }
      } catch (emailError) {
        console.error("quote notification email failed", {
          message: emailError?.message
        });
      }
    } else {
      console.log("quote notification email skipped: RESEND_API_KEY is not configured");
    }

    return response(201, {
      ok: true,
      id: quote?.id || null,
      job_number: quote?.job_number || null,
      quote_status: needsCustomReview ? "custom_review" : "review",
      outside_service_area: outsideServiceArea,
      address_verification_required: addressNeedsVerification,
      verification_issues: verificationIssues,
      amount: customerPrice,
      provisional_estimate: needsCustomReview,
      pricing_breakdown: priceBreakdown,
      mileage_basis: multi
        ? (multi.priceWithheld ? "manual_review" : approximateRoute ? "approximate_area_driving" : "pickup_through_all_drops_driving")
        : approximateRoute ? "approximate_area_driving" : "pickup_to_delivery_driving",
      multi_stop: !!multi,
      drop_count: multi ? multiDrops.length : 1,
      ...(multi ? {
        replayed: false,
        request_key: requestKey,
        route_miles: routeMiles,
        leg_miles: multiStopRows.slice(1).map(stop => stop.leg_miles),
        additional_stops: additionalStops,
        additional_stops_fee: additionalStops * ADDITIONAL_STOP_FEE,
        manual_review_reason: multi.priceWithheld ? "route_unavailable" : approximateRoute ? "approximate_stop_location" : null
      } : {}),
      discount_percent: 14,
      amount_label: customerPrice != null
        ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(customerPrice)
        : null,
      checkout_url: null,
      review_token: quote?.id ? createReviewToken(quote.id) : null,
      customer_email_sent: customerEmailSent,
      message: multi
        ? (customerPrice != null
          ? `Your ${approximateRoute ? "tentative estimate uses approximate mapped mileage (street, ZIP or city-level locations may have been used):" : "preliminary estimate uses"} ${routeMiles} driving miles from pickup through all ${multiDrops.length} delivery stops in the order entered, ${additionalStops} additional stop${additionalStops === 1 ? "" : "s"} at $${ADDITIONAL_STOP_FEE} each and the 14% introductory delivery discount. ${needsCustomReview ? verificationIssues.join(" ") + (outsideServiceArea ? " Part of this route is outside our standard Denver metro coverage. " : " ") : ""}Dispatch will confirm the final price and send a secure payment link only after approval. No payment has been taken.`
          : `We could not calculate reliable driving miles for every stop on this route, so dispatch will prepare your estimate. ${verificationIssues.join(" ")} Dispatch will confirm the route and price before requesting payment. No payment has been taken.`)
        : needsCustomReview
        ? `${customerPrice != null ? "This is a tentative estimate using mapped driving miles, which may use street, ZIP or city locations if an exact address is unavailable. " : "We could not calculate reliable driving miles, so dispatch will prepare your estimate. "}${verificationIssues.join(" ")}${outsideServiceArea ? " Route is outside our standard Denver metro coverage. " : " "}Dispatch must verify your route, availability and final price. No payment has been taken.`
        : customerPrice != null
        ? `Your preliminary estimate uses ${routeMiles} pickup-to-delivery driving miles and the 14% introductory delivery discount. Dispatch will confirm the final price and send a secure payment link only after approval. No payment has been taken.`
        : "Driving mileage or pricing was unavailable. Dispatch will contact you with a manually calculated quote before requesting payment."
    }, origin);
  } catch (error) {
    console.error("public-quote error", {
      message: error?.message,
      statusCode: error?.statusCode,
      data: error?.data
    });

    const diagnostic = error?.statusCode
      ? `PQ-${error.statusCode}`
      : error?.message?.includes("Missing required environment variable")
        ? "PQ-CONFIG"
        : "PQ-500";

    return response(500, {
      error: "Unable to submit your quote request right now. Please try again.",
      diagnostic
    }, origin);
  }
};



exports._marketTest = { detectPublicMarket };

/* MG Express shared multi-stop route rules (browser + Netlify Functions).
 * One pickup (sequence 0) and ordered drops (sequence 1..MAX_DROPS).
 * Used by the Create Job form, the Delivery Details route editor and the
 * /api/delivery-stops function so validation and route math never drift. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.mgRouteStopsCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_DROPS = 25;
  const ROUTE_MARKER_START = "[MULTI-STOP ROUTE]";
  const ROUTE_MARKER_END = "[/MULTI-STOP ROUTE]";
  const ZIP = /^\d{5}(?:-\d{4})?$/;
  const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
  const STATE = /^[A-Z]{2}$/;
  const LIMITS = { address: 300, suite_floor: 120, city: 120, zip: 10, state: 2, business_name: 160, contact_name: 160, contact_phone: 40, instructions: 1000 };

  function clean(value) {
    return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  }

  function timeLabel(value) {
    const match = TIME.exec(String(value || ""));
    if (!match) return "";
    const hour = Number(match[1]);
    return (hour % 12 || 12) + ":" + match[2] + " " + (hour >= 12 ? "PM" : "AM");
  }

  /** Normalizes one drop. Returns { drop, errors[] } where each error names its field. */
  function normalizeDrop(input, index, options = {}) {
    const label = options.label || `Drop ${index + 1}`;
    const errors = [];
    const out = { stop_type: "drop", sequence: index + 1 };
    for (const [field, max] of Object.entries(LIMITS)) {
      const value = clean(input?.[field]);
      if (value.length > max) errors.push({ index, field, message: `${label} ${field.replace("_", " ")} must be ${max} characters or fewer.` });
      out[field] = value || null;
    }
    out.state = (out.state || "CO").toUpperCase();
    if (!out.address) errors.push({ index, field: "address", message: `${label} street address is required.` });
    else if (out.address.length < 3) errors.push({ index, field: "address", message: `${label} street address is too short.` });
    if (out.zip && !ZIP.test(out.zip)) errors.push({ index, field: "zip", message: `${label} ZIP must be 5 digits.` });
    if (options.requireCityOrZip && !out.city && !out.zip) errors.push({ index, field: "city", message: `${label} needs a city or ZIP.` });
    if (!STATE.test(out.state)) errors.push({ index, field: "state", message: `${label} state must be a 2-letter code.` });
    if (out.contact_phone && out.contact_phone.replace(/\D/g, "").length < 10) errors.push({ index, field: "contact_phone", message: `${label} phone must have at least 10 digits.` });
    const deliverBy = clean(input?.deliver_by);
    if (deliverBy && !TIME.test(deliverBy)) errors.push({ index, field: "deliver_by", message: `${label} deliver-by time is invalid.` });
    out.deliver_by = deliverBy && TIME.test(deliverBy) ? deliverBy.slice(0, 5) : null;
    const legRaw = input?.leg_miles;
    if (legRaw === null || legRaw === undefined || legRaw === "") out.leg_miles = null;
    else {
      const legs = Number(legRaw);
      if (!Number.isFinite(legs) || legs < 0 || legs > 2000) {
        errors.push({ index, field: "leg_miles", message: `${label} leg must be between 0 and 2000 miles.` });
        out.leg_miles = null;
      } else out.leg_miles = Math.round(legs * 10) / 10;
    }
    return { drop: out, errors };
  }

  /** Validates an ordered drop list. Throws nothing; callers decide how to report. */
  function normalizeDrops(list, options = {}) {
    const input = Array.isArray(list) ? list : [];
    const errors = [];
    const min = options.min ?? 1;
    if (input.length < min) errors.push({ index: -1, field: "drops", message: min > 1 ? `A multi-stop job needs at least ${min} drops.` : "Add at least one drop." });
    if (input.length > MAX_DROPS) errors.push({ index: -1, field: "drops", message: `A route can have at most ${MAX_DROPS} drops.` });
    const drops = input.slice(0, MAX_DROPS).map((drop, index) => {
      const result = normalizeDrop(drop, index, options);
      errors.push(...result.errors);
      return result.drop;
    });
    return { drops, errors };
  }

  function totalMiles(drops) {
    const legs = (drops || []).filter(stop => stop.stop_type !== "pickup").map(stop => stop.leg_miles);
    if (!legs.length || legs.some(value => value === null || value === undefined || !Number.isFinite(Number(value)))) return null;
    return Math.round(legs.reduce((sum, value) => sum + Number(value), 0) * 10) / 10;
  }

  function stopLine(stop) {
    return [stop.business_name, stop.address, stop.suite_floor, stop.city, [stop.state, stop.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  }

  /** Waypoint text for geocoding a stop (always Colorado by default). */
  function geocodeText(stop) {
    return [stop.address, stop.city, stop.state || "CO", stop.zip, "USA"].filter(Boolean).join(", ");
  }

  /** Converts routing legs (meters by default) into per-drop leg miles, in order. */
  function legsToMiles(legs, dropCount, units = "meters") {
    if (!Array.isArray(legs) || legs.length !== dropCount) throw new Error("Routing returned an incomplete route. Enter miles manually.");
    const unit = String(units || "meters").toLowerCase();
    const factor = ["meters", "meter", "m"].includes(unit) ? 1 / 1609.344 : ["kilometers", "kilometer", "km"].includes(unit) ? 1 / 1.609344 : 1;
    return legs.map(leg => {
      const distance = Number(leg?.distance);
      if (!Number.isFinite(distance) || distance < 0) throw new Error("Routing returned an invalid leg distance.");
      return Math.round(distance * factor * 10) / 10;
    });
  }

  function stripRouteSummary(existing) {
    const base = String(existing || "");
    const start = base.indexOf(ROUTE_MARKER_START);
    const end = base.indexOf(ROUTE_MARKER_END);
    return (start >= 0 && end > start ? base.slice(0, start) + base.slice(end + ROUTE_MARKER_END.length) : base).replace(/\n{3,}/g, "\n\n").trim();
  }

  /** Plain-text route block kept in special_instructions so legacy driver views list every drop in order. */
  function withRouteSummary(existing, drops) {
    const stripped = stripRouteSummary(existing);
    if (!drops || !drops.length) return stripped || null;
    const lines = drops.map(drop => `Drop ${drop.sequence}: ${stopLine(drop)}` +
      (drop.contact_name ? ` (Recipient: ${drop.contact_name}${drop.contact_phone ? " " + drop.contact_phone : ""})` : "") +
      (drop.deliver_by ? ` [Deliver by ${timeLabel(drop.deliver_by)}]` : "") +
      (drop.instructions ? ` - ${drop.instructions}` : ""));
    const block = [ROUTE_MARKER_START, `Multi-stop route: ${drops.length} drops, suggested order (follow fixed route if required).`, ...lines, ROUTE_MARKER_END].join("\n");
    return [stripped, block].filter(Boolean).join("\n\n");
  }

  return { MAX_DROPS, ROUTE_MARKER_START, ROUTE_MARKER_END, clean, timeLabel, normalizeDrop, normalizeDrops, totalMiles, stopLine, geocodeText, legsToMiles, stripRouteSummary, withRouteSummary };
});

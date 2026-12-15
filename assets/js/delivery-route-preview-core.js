/* MG Express Route Preview: pure helpers (no DOM, no network).
 * Shared by delivery-route-preview.js in the browser and by node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.mgRoutePreviewCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const METERS_PER_MILE = 1609.344;
  // Google Maps directions URLs reliably accept up to 9 intermediate waypoints.
  const GOOGLE_MAX_WAYPOINTS = 9;
  const ACCEPTED_RESULT_TYPES = new Set(["building", "amenity", "street"]);

  const clean = value => String(value == null ? "" : value).replace(/\s+/g, " ").trim();

  function joinAddress(street, city, state, zip) {
    street = clean(street);
    if (!street) return "";
    city = clean(city);
    state = clean(state);
    zip = clean(zip);
    // Legacy rows sometimes store the full address in the street column.
    const lower = street.toLowerCase();
    const fullAlready = /,/.test(street) && (/\b[A-Z]{2}\s+\d{5}/i.test(street) || (city && lower.includes(city.toLowerCase())));
    if (fullAlready) return street;
    const region = [state || "CO", zip].filter(Boolean).join(" ");
    return [street, city, region].filter(Boolean).join(", ");
  }

  function quoteAddress(delivery, type) {
    if (!delivery) return "";
    return joinAddress(delivery[type + "_address"], delivery[type + "_city"], delivery[type + "_state"], delivery[type + "_zip"]);
  }

  function dropAddress(stop) {
    if (!stop) return "";
    return joinAddress(stop.address, stop.city, stop.state, stop.zip);
  }

  /**
   * Ordered stops for the preview: pickup, then drops in stored sequence order.
   * stopsData is the delivery-stops API payload (or null/undefined when unavailable).
   */
  function buildPreviewStops(delivery, stopsData) {
    const drops = (Array.isArray(stopsData?.stops) ? stopsData.stops : [])
      .filter(stop => stop && stop.stop_type === "drop")
      .slice()
      .sort((a, b) => Number(a.sequence) - Number(b.sequence));
    const pickup = {
      role: "pickup",
      marker: "A",
      title: "Pickup",
      business: clean(delivery?.pickup_business_name),
      address: quoteAddress(delivery, "pickup")
    };
    let rest;
    if (drops.length) {
      rest = drops.map((stop, index) => ({
        role: index === drops.length - 1 ? "final" : "stop",
        marker: String(stop.sequence ?? index + 1),
        title: index === drops.length - 1 ? "Final drop-off" : "Stop " + (stop.sequence ?? index + 1),
        business: clean(stop.business_name),
        address: dropAddress(stop)
      }));
    } else {
      rest = [{
        role: "final",
        marker: "B",
        title: "Drop-off",
        business: clean(delivery?.delivery_business_name),
        address: quoteAddress(delivery, "delivery")
      }];
    }
    return [pickup].concat(rest);
  }

  const addressKey = address => clean(address).toLowerCase();

  function routeSignature(stops) {
    return (stops || []).map(stop => addressKey(stop.address)).join(" >> ");
  }

  function googleDirectionsUrl(stops) {
    const addresses = (stops || []).map(stop => clean(stop.address)).filter(Boolean);
    if (!addresses.length) return { url: "", truncated: 0 };
    const url = new URL("https://www.google.com/maps/dir/");
    url.searchParams.set("api", "1");
    url.searchParams.set("travelmode", "driving");
    if (addresses.length === 1) {
      url.searchParams.set("destination", addresses[0]);
      return { url: url.toString(), truncated: 0 };
    }
    url.searchParams.set("origin", addresses[0]);
    url.searchParams.set("destination", addresses[addresses.length - 1]);
    const middle = addresses.slice(1, -1);
    if (middle.length) url.searchParams.set("waypoints", middle.slice(0, GOOGLE_MAX_WAYPOINTS).join("|"));
    return { url: url.toString(), truncated: Math.max(0, middle.length - GOOGLE_MAX_WAYPOINTS) };
  }

  /** Accept only building / amenity / street-level geocodes with reasonable confidence. */
  function acceptGeocode(result) {
    if (!result) return null;
    const lat = Number(result.lat);
    const lon = Number(result.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const type = String(result.result_type || "").toLowerCase();
    if (!ACCEPTED_RESULT_TYPES.has(type)) return null;
    const confidence = Number(result.rank?.confidence);
    if (Number.isFinite(confidence) && confidence < 0.5) return null;
    return { lat, lon, approximate: type === "street" || (Number.isFinite(confidence) && confidence < 0.8) };
  }

  function toMiles(distance, units) {
    const token = String(units || "meters").toLowerCase();
    if (["meters", "meter", "m"].includes(token)) return distance / METERS_PER_MILE;
    if (["kilometers", "kilometer", "km"].includes(token)) return distance / 1.609344;
    if (["miles", "mile", "mi"].includes(token)) return distance;
    return NaN;
  }

  /**
   * Parse a Geoapify routing response (GeoJSON or JSON format).
   * Distance, time and geometry all come from the same response.
   */
  function parseRoute(payload, expectedLegs) {
    const feature = Array.isArray(payload?.features) ? payload.features[0] : null;
    const props = feature ? feature.properties : (Array.isArray(payload?.results) ? payload.results[0] : null);
    if (!props) throw new Error("No road route was returned.");
    const miles = toMiles(Number(props.distance), props.distance_units);
    const seconds = Number(props.time);
    if (!Number.isFinite(miles) || miles <= 0) throw new Error("Route distance was invalid.");
    if (expectedLegs && Array.isArray(props.legs) && props.legs.length !== expectedLegs) throw new Error("Route was incomplete.");
    let lines = [];
    if (feature?.geometry) {
      const g = feature.geometry;
      if (g.type === "MultiLineString") lines = g.coordinates;
      else if (g.type === "LineString") lines = [g.coordinates];
      lines = lines.map(line => (line || []).map(pair => [Number(pair[1]), Number(pair[0])]));
    } else if (Array.isArray(props.geometry)) {
      lines = props.geometry.map(line => (line || []).map(point => [Number(point.lat), Number(point.lon)]));
    }
    const path = [];
    lines.forEach(line => line.forEach(point => {
      if (Number.isFinite(point[0]) && Number.isFinite(point[1])) path.push(point);
    }));
    if (path.length < 2) throw new Error("Route geometry was unavailable.");
    return {
      miles: Math.round(miles * 10) / 10,
      seconds: Number.isFinite(seconds) && seconds >= 0 ? seconds : null,
      path
    };
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "";
    const minutes = Math.max(1, Math.round(seconds / 60));
    if (minutes < 60) return minutes + " min";
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours + " hr" + (rest ? " " + rest + " min" : "");
  }

  function formatMiles(miles) {
    return Number.isFinite(miles) ? miles.toFixed(1) + " mi" : "";
  }

  return {
    GOOGLE_MAX_WAYPOINTS,
    clean,
    joinAddress,
    quoteAddress,
    dropAddress,
    buildPreviewStops,
    addressKey,
    routeSignature,
    googleDirectionsUrl,
    acceptGeocode,
    toMiles,
    parseRoute,
    formatDuration,
    formatMiles
  };
});

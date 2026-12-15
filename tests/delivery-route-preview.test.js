"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../assets/js/delivery-route-preview-core.js");

const legacyJob = {
  pickup_address: "1701 Wynkoop St", pickup_city: "Denver", pickup_zip: "80202",
  delivery_address: "200 E Colfax Ave", delivery_city: "Denver", delivery_state: "CO", delivery_zip: "80203",
  pickup_business_name: "Union Station"
};

test("single-stop job: pickup A and drop-off B from quote columns", () => {
  const stops = core.buildPreviewStops(legacyJob, null);
  assert.equal(stops.length, 2);
  assert.deepEqual(stops.map(s => [s.role, s.marker]), [["pickup", "A"], ["final", "B"]]);
  assert.equal(stops[0].address, "1701 Wynkoop St, Denver, CO 80202");
  assert.equal(stops[1].address, "200 E Colfax Ave, Denver, CO 80203");
});

test("legacy full address in street column is not duplicated", () => {
  assert.equal(core.joinAddress("123 Main St, Aurora, CO 80012", "Aurora", "", "80012"), "123 Main St, Aurora, CO 80012");
});

test("missing addresses are reported as empty, not guessed", () => {
  const stops = core.buildPreviewStops({ pickup_address: "1 A St", delivery_address: "" }, null);
  assert.equal(stops[1].address, "");
});

test("multi-stop: drops sorted by stored sequence, intermediates numbered, last is final", () => {
  const data = { stops: [
    { stop_type: "pickup", sequence: 0, address: "ignored" },
    { stop_type: "drop", sequence: 3, address: "3 C St", city: "Denver", zip: "80203" },
    { stop_type: "drop", sequence: 1, address: "1 A St", city: "Denver", zip: "80202" },
    { stop_type: "drop", sequence: 2, address: "2 B St", city: "Denver", zip: "80204", business_name: "Shop" }
  ] };
  const stops = core.buildPreviewStops(legacyJob, data);
  assert.deepEqual(stops.map(s => [s.role, s.marker]), [["pickup", "A"], ["stop", "1"], ["stop", "2"], ["final", "3"]]);
  assert.equal(stops[2].business, "Shop");
  assert.equal(stops[1].address, "1 A St, Denver, CO 80202");
});

test("route signature changes when stops are added, removed or reordered", () => {
  const a = core.routeSignature([{ address: "1 A" }, { address: "2 B" }]);
  assert.notEqual(a, core.routeSignature([{ address: "1 A" }, { address: "2 B" }, { address: "3 C" }]));
  assert.notEqual(a, core.routeSignature([{ address: "2 B" }, { address: "1 A" }]));
  assert.equal(a, core.routeSignature([{ address: " 1  a " }, { address: "2 b" }]));
});

test("Google Maps URL is encoded, ordered and caps waypoints", () => {
  const stops = [{ address: "1 A St, Denver, CO" }, { address: "2 B & C St #4, Denver" }, { address: "3 C St" }];
  const { url, truncated } = core.googleDirectionsUrl(stops);
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://www.google.com/maps/dir/");
  assert.equal(parsed.searchParams.get("api"), "1");
  assert.equal(parsed.searchParams.get("origin"), "1 A St, Denver, CO");
  assert.equal(parsed.searchParams.get("waypoints"), "2 B & C St #4, Denver");
  assert.equal(parsed.searchParams.get("destination"), "3 C St");
  assert.ok(!url.includes("#4"), "hash must be encoded");
  assert.equal(truncated, 0);
  const many = Array.from({ length: 13 }, (_, i) => ({ address: i + " St" }));
  const big = core.googleDirectionsUrl(many);
  assert.equal(new URL(big.url).searchParams.get("waypoints").split("|").length, core.GOOGLE_MAX_WAYPOINTS);
  assert.equal(big.truncated, 2);
  assert.equal(core.googleDirectionsUrl([]).url, "");
});

test("geocode acceptance rejects city/postcode-level and low-confidence matches", () => {
  assert.deepEqual(core.acceptGeocode({ lat: 39.7, lon: -104.9, result_type: "building", rank: { confidence: 1 } }), { lat: 39.7, lon: -104.9, approximate: false });
  assert.equal(core.acceptGeocode({ lat: 39.7, lon: -104.9, result_type: "city", rank: { confidence: 1 } }), null);
  assert.equal(core.acceptGeocode({ lat: 39.7, lon: -104.9, result_type: "postcode" }), null);
  assert.equal(core.acceptGeocode({ lat: 39.7, lon: -104.9, result_type: "building", rank: { confidence: 0.3 } }), null);
  assert.equal(core.acceptGeocode({ lat: 39.7, lon: -104.9, result_type: "street", rank: { confidence: 0.9 } }).approximate, true);
  assert.equal(core.acceptGeocode(null), null);
});

test("parseRoute reads distance, time and road geometry from the same GeoJSON response", () => {
  const payload = { features: [{ properties: { distance: 4955, distance_units: "meters", time: 554.13, legs: [{}, {}] },
    geometry: { type: "MultiLineString", coordinates: [[[-105.0, 39.75], [-104.99, 39.74]], [[-104.99, 39.74], [-104.97, 39.73]]] } }] };
  const route = core.parseRoute(payload, 2);
  assert.equal(route.miles, 3.1);
  assert.equal(Math.round(route.seconds), 554);
  assert.deepEqual(route.path[0], [39.75, -105.0]);
  assert.equal(route.path.length, 4);
});

test("parseRoute refuses incomplete or geometry-less routes (no straight-line fallback)", () => {
  assert.throws(() => core.parseRoute({ features: [] }, 1));
  assert.throws(() => core.parseRoute({ features: [{ properties: { distance: 100, distance_units: "meters", time: 10, legs: [{}] }, geometry: null }] }, 1));
  assert.throws(() => core.parseRoute({ features: [{ properties: { distance: 100, distance_units: "meters", time: 10, legs: [{}] },
    geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] } }] }, 2), /incomplete/);
  assert.throws(() => core.parseRoute({ features: [{ properties: { distance: 0, distance_units: "meters", time: 10 },
    geometry: { type: "LineString", coordinates: [[1, 2], [3, 4]] } }] }, 1));
});

test("duration and distance formatting", () => {
  assert.equal(core.formatDuration(554), "9 min");
  assert.equal(core.formatDuration(3600 + 25 * 60), "1 hr 25 min");
  assert.equal(core.formatDuration(7200), "2 hr");
  assert.equal(core.formatDuration(null), "");
  assert.equal(core.formatMiles(3.08), "3.1 mi");
});

/* MG Express: Route Preview for Delivery Details (deliveries.html).
 * Additive only. Reads the job and its stored stops; never writes job data.
 * Map: Google Maps JavaScript API (same key loader the dashboard map uses).
 * Geocoding + road routing: Geoapify (same browser key the create-job mileage uses).
 * Distance and drive time come from the same routing response as the drawn road line. */
(function () {
  "use strict";

  const core = window.mgRoutePreviewCore;
  const body = document.getElementById("deliveryDetailsBody");
  const modal = document.getElementById("deliveryDetailsModal");
  if (!core || !body || !modal) return;

  const phone = window.matchMedia("(max-width: 720px)");
  const GEO_CACHE_KEY = "mgexpress.routePreview.geocode.v1";
  const GEO_CACHE_TTL = 12 * 60 * 60 * 1000;
  const ROUTE_CACHE_MAX = 40;
  const CO_BIAS = "rect:-109.06,36.99,-102.04,41.00";
  const COLORS = { pickup: "#22c55e", final: "#3b82f6", stop: "#161b23", route: "#22d3ee", routeCasing: "#0b3b4a" };

  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const bridge = () => window.mgDeliveryBridge || null;
  const geoKey = () => String(bridge()?.geoapifyKey?.() || window.MG_CONFIG?.geoapifyApiKey || "").trim();
  const timeoutSignal = ms => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

  /* ---------- caches (shared across jobs, so switching back costs no requests) ---------- */
  const geoCache = new Map(); // addressKey -> {point|null, at}
  const geoPending = new Map();
  const routeCache = new Map(); // coordinate signature -> parsed route
  const routePending = new Map();

  try {
    const rows = JSON.parse(sessionStorage.getItem(GEO_CACHE_KEY) || "[]");
    if (Array.isArray(rows)) rows.forEach(([key, item]) => {
      if (typeof key === "string" && item && item.point && Number.isFinite(item.at) && Date.now() - item.at < GEO_CACHE_TTL) geoCache.set(key, item);
    });
  } catch (_error) { /* cache optional */ }

  function saveGeoCache() {
    try {
      const rows = [...geoCache.entries()].filter(([, item]) => item.point).slice(-300);
      sessionStorage.setItem(GEO_CACHE_KEY, JSON.stringify(rows));
    } catch (_error) { /* cache optional */ }
  }

  async function geocode(address) {
    const key = core.addressKey(address);
    if (!key) return null;
    const cached = geoCache.get(key);
    if (cached && Date.now() - cached.at < GEO_CACHE_TTL) return cached.point;
    if (geoPending.has(key)) return geoPending.get(key);
    const apiKey = geoKey();
    if (!apiKey) throw Object.assign(new Error("Address lookup is not configured."), { code: "config" });
    const work = (async () => {
      const params = new URLSearchParams({ text: address, format: "json", limit: "1", lang: "en", filter: "countrycode:us", bias: CO_BIAS, apiKey });
      const response = await fetch("https://api.geoapify.com/v1/geocode/search?" + params, { signal: timeoutSignal(15000) });
      if (!response.ok) throw Object.assign(new Error("Address lookup unavailable (" + response.status + ")."), { code: "network" });
      const payload = await response.json();
      const point = core.acceptGeocode(Array.isArray(payload?.results) ? payload.results[0] : null);
      // Remember "not found" for this page session only so we don't re-query a bad address.
      geoCache.set(key, { point, at: Date.now() });
      if (point) saveGeoCache();
      return point;
    })();
    geoPending.set(key, work);
    try { return await work; } finally { geoPending.delete(key); }
  }

  async function route(points) {
    const signature = points.map(p => p.lat.toFixed(5) + "," + p.lon.toFixed(5)).join("|");
    if (routeCache.has(signature)) return routeCache.get(signature);
    if (routePending.has(signature)) return routePending.get(signature);
    const apiKey = geoKey();
    if (!apiKey) throw new Error("Routing is not configured.");
    const work = (async () => {
      const params = new URLSearchParams({ waypoints: signature, mode: "drive", apiKey });
      const response = await fetch("https://api.geoapify.com/v1/routing?" + params, { signal: timeoutSignal(20000) });
      if (!response.ok) throw new Error("Routing service unavailable (" + response.status + ").");
      const parsed = core.parseRoute(await response.json(), points.length - 1);
      routeCache.set(signature, parsed);
      if (routeCache.size > ROUTE_CACHE_MAX) routeCache.delete(routeCache.keys().next().value);
      return parsed;
    })();
    routePending.set(signature, work);
    try { return await work; } finally { routePending.delete(signature); }
  }

  /* ---------- Google Maps (loaded only when a preview actually needs a map) ---------- */
  let googlePromise = null;
  function loadGoogleMaps() {
    if (window.google?.maps?.Map) return Promise.resolve();
    if (googlePromise) return googlePromise;
    googlePromise = new Promise((resolve, reject) => {
      fetch("/.netlify/functions/google-maps-key", { credentials: "same-origin" })
        .then(response => { if (!response.ok) throw new Error("Map key unavailable."); return response.json(); })
        .then(({ apiKey }) => {
          if (!apiKey) throw new Error("Map key missing.");
          if (window.google?.maps?.Map) return resolve();
          const callback = "__mgRoutePreviewMapsReady";
          window[callback] = () => resolve();
          const script = document.createElement("script");
          script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(apiKey) + "&v=weekly&callback=" + callback;
          script.async = true;
          script.onerror = () => reject(new Error("Map could not load."));
          document.head.appendChild(script);
        })
        .catch(reject);
    }).catch(error => { googlePromise = null; throw error; });
    return googlePromise;
  }

  // Quiet basemap: the route and stop markers are the primary visual hierarchy.
  // Keep city names for orientation; hide road shields, neighborhood names and POIs.
  const MAP_STYLE = [
    { elementType: "geometry", stylers: [{ color: "#161b23" }] },
    { elementType: "labels", stylers: [{ visibility: "off" }] },
    { featureType: "administrative", elementType: "geometry", stylers: [{ visibility: "off" }] },
    { featureType: "administrative.locality", elementType: "labels.text", stylers: [{ visibility: "on" }] },
    { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#8292a3" }] },
    { featureType: "administrative.locality", elementType: "labels.text.stroke", stylers: [{ color: "#161b23" }, { weight: 2 }] },
    { featureType: "poi", stylers: [{ visibility: "off" }] },
    { featureType: "transit", stylers: [{ visibility: "off" }] },
    { featureType: "road", elementType: "geometry", stylers: [{ color: "#232a34" }] },
    { featureType: "road", elementType: "geometry.stroke", stylers: [{ visibility: "off" }] },
    { featureType: "road.local", stylers: [{ visibility: "off" }] },
    { featureType: "road.arterial", elementType: "geometry", stylers: [{ color: "#29333f" }] },
    { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#344250" }] },
    { featureType: "road", elementType: "labels", stylers: [{ visibility: "off" }] },
    { featureType: "water", elementType: "geometry", stylers: [{ color: "#101923" }] },
    { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#171d24" }] }
  ];

  // One map instance is reused for every job to avoid repeated map loads.
  let shared = null;
  function sharedMap() {
    if (shared) return shared;
    const element = document.createElement("div");
    element.className = "mg-rp-map";
    const map = new google.maps.Map(element, {
      center: { lat: 39.7392, lng: -104.9903 }, zoom: 10,
      styles: MAP_STYLE, backgroundColor: "#101113",
      disableDefaultUI: true, mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
      zoomControl: false, rotateControl: false, scaleControl: false, gestureHandling: "cooperative", clickableIcons: false
    });
    shared = { element, map, interacted: false };
    map.addListener("dragstart", () => { shared.interacted = true; });
    return shared;
  }

  function markerIcon(stop) {
    const fill = COLORS[stop.role] || COLORS.stop;
    const ring = stop.role === "stop" ? "#38bdf8" : "#f5faff";
    const text = stop.role === "stop" ? "#f5faff" : "#06130c";
    const label = esc(String(stop.marker).slice(0, 3));
    const size = label.length > 2 ? 10 : 13;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">'
      + '<path d="M17 1.5C8.4 1.5 1.5 8.3 1.5 16.8 1.5 28.4 17 40.5 17 40.5S32.5 28.4 32.5 16.8C32.5 8.3 25.6 1.5 17 1.5z" fill="' + fill + '" stroke="' + ring + '" stroke-width="2.4"/>'
      + '<text x="17" y="21.5" text-anchor="middle" font-family="Arial,sans-serif" font-size="' + size + '" font-weight="700" fill="' + (stop.role === "final" ? "#f5faff" : text) + '">' + label + '</text></svg>';
    return {
      url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(29, 36),
      anchor: new google.maps.Point(14.5, 34.5)
    };
  }

  /* ---------- per-render context ---------- */
  let current = null;

  function stopsDataFor(routeCard, id) {
    const host = routeCard.querySelector("[data-mg-route-stops]");
    if (!host) return { ready: true, data: null, failed: false };
    if (Object.prototype.hasOwnProperty.call(host, "_data")) {
      // null + "unavailable" message = request failed; null otherwise = multi-stop not enabled (legacy single stop).
      const failed = host._data === null && /route stops unavailable/i.test(host.textContent || "");
      return { ready: true, data: host._data, failed };
    }
    // multi-stop-route.js only loads stops for jobs in the loaded list; others render as single-stop.
    if (!bridge()?.getDelivery?.(id)) return { ready: true, data: null, failed: false };
    return { ready: false, data: null, failed: false };
  }

  function deliveryFor(id) {
    const b = bridge();
    return b?.getDetailsDelivery?.(id) || b?.getDelivery?.(id) || null;
  }

  function cardMarkup() {
    return `
      <button type="button" class="mg-rp-toggle" aria-expanded="false">
        <span class="mg-rp-toggle-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg></span>
        <span class="mg-rp-toggle-text"><strong>Route Preview</strong><small data-rp-toggle-sub>Show map</small></span>
        <span class="mg-rp-chevron" aria-hidden="true">▾</span>
      </button>
      <div class="mg-rp-panel">
        <div class="mg-rp-head">
          <h4>Route Preview</h4>
          <div class="mg-rp-tools">
            <a class="mg-rp-tool mg-rp-gmaps" data-rp-gmaps target="_blank" rel="noopener noreferrer">Google Maps</a>
            <button type="button" class="mg-rp-tool mg-rp-expand" data-rp-expand aria-label="Expand map" title="Expand map"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg><span>Expand</span></button>
          </div>
        </div>
        <div class="mg-rp-summary mg-rp-inline-summary" data-rp-summary></div>
        <div class="mg-rp-stage">
          <div class="mg-rp-slot"></div>
          <div class="mg-rp-summary mg-rp-expanded-summary" data-rp-expanded-summary aria-hidden="true"></div>
          <div class="mg-rp-status" data-rp-status role="status" aria-live="polite">Preparing route…</div>
          <button type="button" class="mg-rp-collapse" data-rp-collapse aria-label="Close expanded map">✕ Close</button>
        </div>
        <div class="mg-rp-note" data-rp-note></div>
      </div>`;
  }

  function attach(routeCard) {
    const host = routeCard.querySelector("[data-mg-route-stops]");
    const id = host?.dataset.mgRouteStops || "";
    if (!id) return;
    const card = document.createElement("section");
    card.className = "mg-route-map-card";
    card.dataset.routePreviewFor = id;
    card.setAttribute("aria-label", "Route preview");
    card.innerHTML = cardMarkup();
    routeCard.after(card);
    const ctx = {
      id, card, routeCard, alive: true, signature: "", stops: [], loadedSignature: "", run: 0,
      markers: [], lines: [], bounds: null, waitTimer: 0, open: false, resizeObserver: null, fitTimer: 0
    };
    current = ctx;
    card.querySelector(".mg-rp-toggle").addEventListener("click", () => setOpen(ctx, !ctx.open));
    card.querySelector("[data-rp-expand]").addEventListener("click", () => setExpanded(ctx, true));
    card.querySelector("[data-rp-collapse]").addEventListener("click", () => setExpanded(ctx, false));
    if ("ResizeObserver" in window) {
      ctx.resizeObserver = new ResizeObserver(() => scheduleFit(ctx));
      ctx.resizeObserver.observe(card.querySelector(".mg-rp-stage"));
    }
    // Fallback if the stops request never reports back (e.g. job not in the loaded list).
    ctx.waitTimer = window.setTimeout(() => { if (ctx.alive && !ctx.signature) refresh(ctx, true); }, 6000);
    refresh(ctx, false);
  }

  function teardown(ctx) {
    if (!ctx) return;
    ctx.alive = false;
    window.clearTimeout(ctx.waitTimer);
    window.clearTimeout(ctx.fitTimer);
    ctx.resizeObserver?.disconnect();
    clearOverlays(ctx);
    if (shared && ctx.card.contains(shared.element)) shared.element.remove();
    document.documentElement.classList.remove("mg-rp-expanded-open");
    if (current === ctx) current = null;
  }

  function clearOverlays(ctx) {
    ctx.markers.forEach(marker => marker.setMap(null));
    ctx.lines.forEach(line => line.setMap(null));
    ctx.markers = [];
    ctx.lines = [];
    ctx.bounds = null;
  }

  function setStatus(ctx, text, kind) {
    const node = ctx.card.querySelector("[data-rp-status]");
    node.textContent = text || "";
    node.hidden = !text;
    node.dataset.kind = kind || "";
  }

  function setSummary(ctx, html, toggleText) {
    ctx.card.querySelector("[data-rp-summary]").innerHTML = html || "";
    ctx.card.querySelector("[data-rp-expanded-summary]").innerHTML = html || "";
    const sub = ctx.card.querySelector("[data-rp-toggle-sub]");
    if (sub) sub.textContent = toggleText || (ctx.open ? "Hide map" : "Show map");
  }

  function setNote(ctx, lines) {
    const node = ctx.card.querySelector("[data-rp-note]");
    const list = (lines || []).filter(Boolean);
    node.innerHTML = list.map(line => "<span>" + esc(line) + "</span>").join(" ");
    node.title = list.join(" ");
    node.hidden = !list.length;
  }

  function wantsLoad(ctx) {
    return ctx.alive && (!phone.matches || ctx.open) && modal.classList.contains("open");
  }

  function setOpen(ctx, open) {
    ctx.open = open;
    ctx.card.classList.toggle("is-open", open);
    ctx.card.querySelector(".mg-rp-toggle").setAttribute("aria-expanded", open ? "true" : "false");
    const sub = ctx.card.querySelector("[data-rp-toggle-sub]");
    if (sub && !ctx.summaryText) sub.textContent = open ? "Hide map" : "Show map";
    if (open) maybeLoad(ctx);
  }

  function setExpanded(ctx, expanded) {
    ctx.card.classList.toggle("is-expanded", expanded);
    document.documentElement.classList.toggle("mg-rp-expanded-open", expanded);
    if (expanded) ctx.card.querySelector("[data-rp-collapse]").focus({ preventScroll: true });
    else ctx.card.querySelector("[data-rp-expand]")?.focus({ preventScroll: true });
    if (shared) { shared.interacted = false; shared.map.setOptions({ zoomControl: expanded }); }
    scheduleFit(ctx, 60);
  }

  function updateLink(ctx) {
    const link = ctx.card.querySelector("[data-rp-gmaps]");
    const usable = ctx.stops.filter(stop => stop.address);
    const { url, truncated } = core.googleDirectionsUrl(usable);
    if (url) { link.href = url; link.removeAttribute("aria-disabled"); }
    else { link.removeAttribute("href"); link.setAttribute("aria-disabled", "true"); }
    ctx.linkTruncated = truncated;
  }

  /** Recompute stops from the current job + stored stops; reload only when the address sequence changes. */
  function refresh(ctx, force) {
    if (!ctx.alive) return;
    const delivery = deliveryFor(ctx.id);
    const stopsState = stopsDataFor(ctx.routeCard, ctx.id);
    if (!delivery) {
      if (force) { setStatus(ctx, "Route preview unavailable for this job.", "error"); setSummary(ctx, "", "Unavailable"); }
      return;
    }
    if (!stopsState.ready && !force) { setStatus(ctx, "Loading stops…"); return; }
    const stops = core.buildPreviewStops(delivery, stopsState.data);
    const stopsFailed = stopsState.failed || !stopsState.ready;
    // A partial (stops-unknown) preview must reload once the stored stops arrive, even if addresses match.
    const signature = core.routeSignature(stops) + (stopsFailed ? " #partial" : "");
    ctx.returnService = Boolean(ctx.routeCard.querySelector(".ios-return-route"));
    if (signature === ctx.signature) return;
    ctx.stopsFailed = stopsFailed;
    ctx.signature = signature;
    ctx.stops = stops;
    ctx.loadedSignature = "";
    updateLink(ctx);
    maybeLoad(ctx);
  }

  function maybeLoad(ctx) {
    if (!ctx.signature) return;
    if (!wantsLoad(ctx)) {
      if (!ctx.loadedSignature) setStatus(ctx, phone.matches ? "" : "Preparing route…");
      return;
    }
    if (ctx.loadedSignature === ctx.signature) { scheduleFit(ctx); return; }
    ctx.loadedSignature = ctx.signature;
    load(ctx, ++ctx.run);
  }

  async function load(ctx, run) {
    const live = () => ctx.alive && ctx.run === run;
    const stops = ctx.stops;
    const notes = [];
    const missing = stops.filter(stop => !stop.address);
    if (ctx.stopsFailed) notes.push("Pins show the primary pickup and drop-off only.");
    if (ctx.returnService) notes.push("Return trip is not included in this preview.");
    setSummary(ctx, "", "Loading…");
    setStatus(ctx, "Locating stops…");

    const mapReady = loadGoogleMaps().then(() => true, error => {
      console.warn("[MG Route Preview] Map unavailable:", String(error?.message || error));
      return false;
    });

    // Geocode with small concurrency; shared caches dedupe repeat addresses and repeat jobs.
    const points = new Array(stops.length).fill(null);
    const lookupFailed = new Array(stops.length).fill(false);
    let cursor = 0;
    const worker = async () => {
      while (cursor < stops.length) {
        const index = cursor++;
        if (!stops[index].address) continue;
        try { points[index] = await geocode(stops[index].address); }
        catch (error) { lookupFailed[index] = true; console.warn("[MG Route Preview] Address lookup failed:", String(error?.message || error)); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, stops.length) }, worker));
    if (!live()) return;

    const unlocated = stops.filter((stop, index) => stop.address && !points[index] && !lookupFailed[index]);
    const lookupDown = lookupFailed.some(Boolean);
    let routed = null;
    let routeError = null;
    // Without the stored stop list we can't know the full route, so never show a partial distance.
    if (!ctx.stopsFailed && !missing.length && !unlocated.length && !lookupDown && stops.length >= 2) {
      setStatus(ctx, "Calculating road route…");
      try { routed = await route(points); }
      catch (error) { routeError = error; console.warn("[MG Route Preview] Routing failed:", String(error?.message || error)); }
      if (!live()) return;
    }

    const hasMap = await mapReady;
    if (!live()) return;

    // Summary: only real routed numbers, never guesses.
    if (routed) {
      const time = core.formatDuration(routed.seconds);
      setSummary(ctx,
        '<span class="mg-rp-metric" title="Road distance"><strong>' + esc(core.formatMiles(routed.miles)) + '</strong></span>'
        + (time ? '<span class="mg-rp-metric" title="Estimated driving time"><strong>' + esc(time) + '</strong> drive</span>' : "")
        + '<span class="mg-rp-metric mg-rp-stops-count">' + (stops.length - 1) + " drop" + (stops.length === 2 ? "" : "s") + "</span>",
        core.formatMiles(routed.miles) + (time ? " · " + time + " est. drive" : ""));
      ctx.summaryText = true;
      notes.push("Estimate without live traffic · job mileage and pricing unchanged.");
    } else {
      ctx.summaryText = false;
      const reason = ctx.stopsFailed
        ? "Stored stops couldn't be loaded, so the full route can't be drawn."
        : missing.length
          ? (missing.map(stop => stop.title).join(", ") + " address is missing.")
          : unlocated.length
            ? ("Couldn't locate " + unlocated.map(stop => stop.title).join(", ") + ". Verify the address.")
            : lookupDown
              ? "Address lookup is unavailable right now."
              : routeError ? "Road routing is unavailable right now." : "Route needs a pickup and a drop-off.";
      setSummary(ctx, '<span class="mg-rp-unavailable">Routing unavailable</span>', "Routing unavailable");
      notes.push(reason + " Distance and drive time aren't shown without a road route.");
    }
    if (ctx.linkTruncated) notes.push("Google Maps opens with the first " + core.GOOGLE_MAX_WAYPOINTS + " intermediate stops; " + ctx.linkTruncated + " more are not included in the link.");
    if (stops.some((stop, index) => points[index]?.approximate)) notes.push("Some pins are approximate (street-level match).");
    setNote(ctx, notes);

    if (!hasMap) {
      setStatus(ctx, "Map unavailable right now. Use Open in Google Maps for directions.", "error");
      return;
    }
    renderMap(ctx, stops, points, routed);
    if (!points.some(Boolean)) setStatus(ctx, "No stops could be placed on the map.", "error");
    else if (!routed) setStatus(ctx, "Pins only · road route unavailable", "warn");
    else setStatus(ctx, "");
  }

  function renderMap(ctx, stops, points, routed) {
    const s = sharedMap();
    const slot = ctx.card.querySelector(".mg-rp-slot");
    if (s.element.parentNode !== slot) slot.appendChild(s.element);
    clearOverlays(ctx);
    s.interacted = false;
    s.map.setOptions({ zoomControl: ctx.card.classList.contains("is-expanded") });
    const bounds = new google.maps.LatLngBounds();
    if (routed) {
      const path = routed.path.map(([lat, lng]) => ({ lat, lng }));
      ctx.lines.push(new google.maps.Polyline({ map: s.map, path, strokeColor: COLORS.routeCasing, strokeOpacity: 0.85, strokeWeight: 6, zIndex: 1, clickable: false }));
      ctx.lines.push(new google.maps.Polyline({ map: s.map, path, strokeColor: COLORS.route, strokeOpacity: 0.95, strokeWeight: 3.5, zIndex: 2, clickable: false }));
      path.forEach(point => bounds.extend(point));
    }
    stops.forEach((stop, index) => {
      const point = points[index];
      if (!point) return;
      const position = { lat: point.lat, lng: point.lon };
      bounds.extend(position);
      ctx.markers.push(new google.maps.Marker({
        map: s.map, position, icon: markerIcon(stop),
        title: stop.title + (stop.business ? " · " + stop.business : "") + " · " + stop.address,
        zIndex: stop.role === "pickup" ? 30 : stop.role === "final" ? 29 : 20 + Math.min(8, index)
      }));
    });
    ctx.bounds = ctx.markers.length ? bounds : null;
    scheduleFit(ctx, 30);
  }

  function scheduleFit(ctx, delay) {
    if (!ctx?.alive) return;
    window.clearTimeout(ctx.fitTimer);
    ctx.fitTimer = window.setTimeout(() => fit(ctx), delay == null ? 120 : delay);
  }

  function fit(ctx) {
    if (!ctx.alive || !shared || !ctx.bounds || !ctx.card.contains(shared.element)) return;
    const stage = ctx.card.querySelector(".mg-rp-stage");
    if (!stage.offsetWidth || !stage.offsetHeight || shared.interacted) return;
    const map = shared.map;
    if (ctx.markers.length === 1 && !ctx.lines.length) {
      map.setCenter(ctx.markers[0].getPosition());
      map.setZoom(14);
      return;
    }
    const expanded = ctx.card.classList.contains("is-expanded");
    map.fitBounds(ctx.bounds, expanded ? { top: 56, right: 48, bottom: 40, left: 32 } : { top: 28, right: 24, bottom: 32, left: 24 });
    google.maps.event.addListenerOnce(map, "idle", () => { if (map.getZoom() > 16) map.setZoom(16); });
  }

  /* ---------- lifecycle ---------- */
  let scanQueued = false;
  function scan() {
    scanQueued = false;
    if (current && !body.contains(current.card)) teardown(current);
    const routeCard = body.querySelector(":scope > .ios-route-card");
    if (!routeCard || !routeCard.querySelector("[data-mg-route-stops]")) return;
    if (!current) { attach(routeCard); return; }
    if (current.routeCard !== routeCard) { current.card.remove(); teardown(current); attach(routeCard); return; }
    refresh(current, false);
  }
  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    Promise.resolve().then(scan);
  }

  new MutationObserver(mutations => {
    // Ignore changes made inside our own card (map tiles, status text).
    if (mutations.every(m => current && current.card.contains(m.target))) return;
    queueScan();
  }).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });

  new MutationObserver(() => {
    if (!current) return;
    if (!modal.classList.contains("open")) { if (current.card.classList.contains("is-expanded")) setExpanded(current, false); }
    else maybeLoad(current);
  }).observe(modal, { attributes: true, attributeFilter: ["class"] });

  phone.addEventListener("change", () => { if (current) { maybeLoad(current); scheduleFit(current); } });

  // Escape closes the expanded map first instead of the whole dialog.
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !current?.card.classList.contains("is-expanded")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setExpanded(current, false);
  }, true);

  queueScan();
})();

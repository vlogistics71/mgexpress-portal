(function () {
  "use strict";

  const container = document.getElementById("dispatchPickupMap");
  const countNode = document.getElementById("dispatchPickupMapCount");
  const statusNode = document.getElementById("dispatchPickupMapStatus");
  const filterNode = document.getElementById("dispatchPickupMapFilter");
  const resetButton = document.getElementById("dispatchPickupMapReset");
  if (!container || !countNode || !statusNode || !filterNode || !resetButton) return;

  const geoKey = String(window.MG_CONFIG?.geoapifyApiKey || window.MG_GEOAPIFY_API_KEY || "").trim();
  const desktopQuery = window.matchMedia("(min-width: 721px)");
  const isDesktop = () => desktopQuery.matches;
  const cacheKey = "mgexpress.dispatch.pickup-map.locations.v3";
  const desktopCacheKey = "mgexpress.dispatch.pickup-map.locations.desktop.v3";
  const desktopCache = new Map();
  const currentCache = () => isDesktop() ? desktopCache : cache;
  const markerColors = {pending:"#ff4fa3",ready:"#f5faff",live:"#38bdf8"};
  const cacheLifetime = 12 * 60 * 60 * 1000;
  const cache = new Map();
  let jobs = [];
  let revision = 0;
  let firstFit = true;
  let markers = [];
  let map = null;
  let mapUsable = false;
  const failedLookupKeys = new Set();

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function statusKind(job) {
    const value = String(job?.status || "").trim().toLowerCase();
    const workflow = String(job?.driver_workflow_status || "").trim().toLowerCase();
    if (String(job?.driver_acceptance_status || "").trim().toLowerCase() === "rejected" || ["cancelled","canceled","rejected"].includes(value)) return "cancelled";
    if (["completed","delivered","closed"].includes(value) || workflow === "delivered") return "completed";
    if (value === "awaiting_reschedule") return "pending";
    const transit = ["assigned","in_progress","en_route","en_route_pickup","arrived_pickup","picked_up","en_route_delivery","arrived_delivery"];
    if (String(job?.assigned_driver_id || "").trim() || transit.includes(value) || transit.includes(workflow)) return "live";
    if (["ready","ready_to_dispatch"].includes(value)) return "ready";
    if (["new","pending","waiting_payment","awaiting_payment","pending_approval","pending approval","quoted","quote","approved","unpaid","review"].includes(value)) return "pending";
    return "excluded";
  }

  function kindLabel(kind) {
    if (isDesktop() && kind === "pending") return "New / Pending Payment";
    return ({ pending: "Pending review", ready: "Ready to dispatch", live: "Live / assigned",
      completed: "Completed", cancelled: "Cancelled / rejected" })[kind] || "Pending";
  }

  function pickupAddress(job) {
    const street = String(job?.pickup_address || "").trim();
    if (!street) return "";
    const city = String(job?.pickup_city || "").trim();
    const state = String(job?.pickup_state || "").trim();
    const zip = String(job?.pickup_zip || "").trim();
    const fullAlready = /,/.test(street) && (/\b[A-Z]{2}\s+\d{5}/i.test(street) || (city && street.toLowerCase().includes(city.toLowerCase())));
    return fullAlready ? street : [street, city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  }

  function addressKey(job) {
    return pickupAddress(job).toLowerCase().replace(/\s+/g, " ").trim();
  }

  function selectedJobs() {
    const filter = filterNode.value;
    // Closed, cancelled and rejected orders are excluded from jobs before
    // filtering, so no filter can reveal them on the pickup map.
    return jobs.filter(job => {
      const kind = statusKind(job);
      return filter === "pending" ? kind === "pending"
        : filter === "ready" && isDesktop() ? kind === "ready"
        : filter === "live" ? kind === "live"
        : ["pending", "ready", "live"].includes(kind);
    });
  }

  function saveCache() {
    try {
      const rows = [...currentCache().entries()].slice(-600).map(([key, value]) => [key, value]);
      sessionStorage.setItem(isDesktop() ? desktopCacheKey : cacheKey, JSON.stringify(rows));
    } catch (_error) { /* Cache is optional. */ }
  }

  try {
    const rows = JSON.parse(sessionStorage.getItem(cacheKey) || "[]");
    if (Array.isArray(rows)) {
      rows.forEach(([key, item]) => {
        if (typeof key === "string" && item && Number.isFinite(item.at)
          && Date.now() - item.at < cacheLifetime) cache.set(key, item);
      });
    }
  } catch (_error) { /* Continue without cache. */ }

  try {
    const rows = JSON.parse(sessionStorage.getItem(desktopCacheKey) || "[]");
    if (Array.isArray(rows)) rows.forEach(([key,item]) => {
      if (typeof key === "string" && item?.point && Number.isFinite(item.at)
          && Date.now() - item.at < cacheLifetime) desktopCache.set(key,item);
    });
  } catch (_error) { /* Cache is optional. */ }

  function storedPoint(job) {
    const latValue = job?.pickup_lat ?? job?.pickup_latitude;
    const lonValue = job?.pickup_lon ?? job?.pickup_longitude;
    if (latValue == null || lonValue == null || latValue === "" || lonValue === "") return null;
    const lat = Number(latValue);
    const lon = Number(lonValue);
    return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90
      && lon >= -180 && lon <= 180 ? [lat, lon] : null;
  }

  function pointForJob(job) {
    const direct = storedPoint(job);
    if (direct) return direct;
    const cached = currentCache().get(addressKey(job));
    return cached?.point || null;
  }

  function approximateForJob(job) {
    return !storedPoint(job) && currentCache().get(addressKey(job))?.approximate === true;
  }

  function validPoint(lat,lon) {
    return lat != null && lon != null && lat !== "" && lon !== "" && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && Math.abs(Number(lat))<=90 && Math.abs(Number(lon))<=180;
  }

  function normalizedStreet(value) {
    const words={street:"st",avenue:"ave",road:"rd",drive:"dr",boulevard:"blvd",lane:"ln",court:"ct",place:"pl",parkway:"pkwy",way:"way",north:"n",south:"s",east:"e",west:"w"};
    return String(value||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").trim().split(/\s+/).map(w=>words[w]||w).join(" ");
  }

  function streetMatch(candidate,job) {
    const raw=String(job?.pickup_address||"").split(",")[0].replace(/^\s*\d+[a-z]?(?:-\d+[a-z]?)?\s+/i,"");
    return !!candidate?.street && normalizedStreet(raw)===normalizedStreet(candidate.street);
  }

  function sameState(candidate,job) {
    const state=String(job?.pickup_state||"CO").trim().toUpperCase();
    return String(candidate?.country_code||"").toLowerCase()==="us" && String(candidate?.state_code||"").toUpperCase()===state;
  }

  function sameArea(candidate,job) {
    const zip=String(job?.pickup_zip||"").trim().slice(0,5);
    const city=String(job?.pickup_city||"").trim().toLowerCase();
    return (!!zip && String(candidate?.postcode||"").slice(0,5)===zip) || (!!city && [candidate?.city,candidate?.town,candidate?.municipality].some(v=>String(v||"").trim().toLowerCase()===city));
  }

  function approximateCandidate(candidate,job) {
    return validPoint(candidate?.lat,candidate?.lon) && sameState(candidate,job) && sameArea(candidate,job) &&
      (["street","building","amenity"].includes(String(candidate?.result_type||"").toLowerCase()) && streetMatch(candidate,job));
  }

  function isMatchingBuilding(candidate, address, job) {
    const street = String(job?.pickup_address || "").trim();
    const house = street.match(/^\s*(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?)(?:\s|$)/)?.[1];
    const found = String(candidate?.housenumber || "").trim();
    if (!house || !found || found.toLowerCase() !== house.toLowerCase() || !streetMatch(candidate,job) || !sameState(candidate,job)) return false;
    const zip = String(job?.pickup_zip || "").trim().slice(0, 5);
    if (zip && String(candidate?.postcode || "").slice(0, 5) !== zip) return false;
    const state = String(job?.pickup_state || "").trim().toUpperCase();
    if (state && candidate?.state_code && String(candidate.state_code).toUpperCase() !== state) return false;
    if (!["building", "amenity"].includes(String(candidate?.result_type || "").toLowerCase())) return false;
    return validPoint(candidate.lat,candidate.lon);
  }

  async function locateGoogleAddress(job) {
    await getGoogleMaps();
    if (!window.google?.maps?.Geocoder) return null;
    const response = await new google.maps.Geocoder().geocode({address:pickupAddress(job),region:"US",componentRestrictions:{country:"US"}});
    const house = String(job?.pickup_address || "").match(/^\s*(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?)(?:\s|$)/)?.[1];
    const zip = String(job?.pickup_zip || "").trim().slice(0,5);
    const state = String(job?.pickup_state || "").trim().toUpperCase();
    const match = (response.results || []).find(result => {
      if (result.partial_match || !["ROOFTOP","RANGE_INTERPOLATED"].includes(result.geometry?.location_type)) return false;
      const component = type => result.address_components?.find(c => c.types.includes(type))?.short_name || "";
      return Boolean(house) && component("street_number").toLowerCase() === house.toLowerCase()
        && streetMatch({street:component("route")},job) && component("country")==="US"
        && (!zip || component("postal_code") === zip)
        && component("administrative_area_level_1").toUpperCase() === (state||"CO");
    });
    return match && validPoint(match.geometry.location.lat(),match.geometry.location.lng()) ? {point:[match.geometry.location.lat(),match.geometry.location.lng()],approximate:match.geometry.location_type!=="ROOFTOP"} : null;
  }

  async function geoResults(text) {
    if (!geoKey || !text) return [];
    const url = new URL("https://api.geoapify.com/v1/geocode/search");
    url.search = new URLSearchParams({text,format:"json",limit:"5",filter:"countrycode:us",apiKey:geoKey}).toString();
    const response = await fetch(url.toString());
    if (!response.ok) throw new Error("Geocoding unavailable (" + response.status + ")");
    const body = await response.json();
    return body.results || [];
  }

  async function locateAddress(key, job) {
    let results=[];
    try { results=await geoResults(pickupAddress(job)); } catch (_error) { /* Google fallback below. */ }
    const exact=results.find(candidate=>isMatchingBuilding(candidate,key,job));
    if(exact)return {point:[Number(exact.lat),Number(exact.lon)],approximate:false};
    try {const googleMatch=await locateGoogleAddress(job);if(googleMatch)return googleMatch;} catch(_error) { /* Use a clearly marked area match if available. */ }
    const approx=results.find(candidate=>approximateCandidate(candidate,job));
    if(approx)return {point:[Number(approx.lat),Number(approx.lon)],approximate:true};
    // Only use an explicitly matching ZIP-area result, never an arbitrary city center.
    const zip=String(job?.pickup_zip||"").trim().slice(0,5);
    if(!/^\d{5}$/.test(zip))return null;
    const state=String(job?.pickup_state||"CO").trim();
    try{
      const area=(await geoResults(zip+" "+state+" USA")).find(candidate=>validPoint(candidate.lat,candidate.lon)&&sameState(candidate,job)&&String(candidate.postcode||"").slice(0,5)===zip&&["postcode","postal_code"].includes(String(candidate.result_type||"").toLowerCase()));
      if(area)return {point:[Number(area.lat),Number(area.lon)],approximate:true};
    }catch(_error){}
    return null;
  }

  function popupMarkup(list, address, approximate) {
    return '<div class="mg-map-popup"><div class="mg-map-popup-label">PICKUP LOCATION</div>'
      + '<div class="mg-map-popup-address">' + escapeHtml(address) + '</div>'
      + (approximate ? '<div role="note" style="color:#9a4b00;font-weight:700">Approximate pickup area — Address Verification Needed. Do not use as an exact pickup location.</div>' : '')
      + list.map(job => {
        const kind = statusKind(job);
        const number = job.job_number || "Open order";
        const id = encodeURIComponent(String(job.id || ""));
        const customer = job.customer_name || job.company_name || "Customer";
        const status = String(job.status || "").trim().toLowerCase() === "awaiting_reschedule" ? "Awaiting Customer Approval" : kindLabel(kind);
        return '<div class="mg-map-popup-job"><div class="mg-map-popup-job-info"><strong class="mg-map-popup-customer">' + escapeHtml(customer)
          + '</strong><span class="mg-map-popup-number">' + escapeHtml(number)
          + '</span><small class="mg-map-popup-status">' + escapeHtml(status) + '</small></div>'
          + '<a href="/deliveries.html?id=' + id + '">View job</a></div>';
      }).join("") + '</div>';
  }

  function updateSummary(list, located, unlocated, waiting, approximate, missingJobs) {
    countNode.textContent = located + " / " + list.length + " pickup jobs mapped";
    statusNode.parentElement?.classList.toggle("mg-map-has-location-warning", Boolean(unlocated || approximate));
    if (!geoKey) {
      statusNode.textContent = "Map geocoding is not configured. Contact dispatch setup.";
      return;
    }
    if (!list.length) {
      statusNode.textContent = "No active jobs in this filter.";
      return;
    }
    const parts=[];
    if(waiting)parts.push("Locating "+waiting+" pickup address"+(waiting===1?"":"es")+"…");
    if(approximate)parts.push(approximate+" approximate ( ! ) — address verification needed.");
    if(unlocated)parts.push(unlocated+" unmapped — missing or unverified pickup: "+missingJobs.map(j=>j.job_number||"Open job").join(", ")+".");
    statusNode.textContent=parts.join(" ")||"Tap any pickup pin to view its jobs. Zoom or drag to explore.";
  }

  function showVisibleJobs(options = {}) {
    if (!mapUsable) return;
    const visible = selectedJobs();
    const grouped = new Map();
    let located = 0, unlocated = 0, waiting = 0, approximate = 0;
    const missingJobs=[];
    visible.forEach(job => {
      const key = addressKey(job);
      const point = pointForJob(job);
      if ((!key && !isDesktop()) || !point) {
        if (key && !currentCache().has(key) && geoKey && !failedLookupKeys.has(key)) waiting++;
        else { unlocated++; missingJobs.push(job); }
        return;
      }
      located++;
      const approx=approximateForJob(job);
      if(approx)approximate++;
      const coordKey = point[0].toFixed(5) + "," + point[1].toFixed(5)+(approx?"|approx|"+key:"");
      if (!grouped.has(coordKey)) grouped.set(coordKey, {point, jobs: [], address: pickupAddress(job),approximate:approx});
      grouped.get(coordKey).jobs.push(job);
    });
    markers.forEach(marker => marker.setMap(null));
    markers = [];
    const bounds = new google.maps.LatLngBounds();
    grouped.forEach(({point, jobs: localJobs, address, approximate:approx}) => {
      const position = {lat: point[0], lng: point[1]};
      bounds.extend(position);
      const priorities = ["live", "ready", "pending", "completed", "cancelled"];
      const kind = priorities.find(k => localJobs.some(job => statusKind(job) === k)) || "pending";
      const color = isDesktop() ? markerColors[kind] : (({live:"#38bdf8",ready:"#f5faff",pending:"#ff626e",completed:"#64748b",cancelled:"#ef4444"})[kind] || "#ff626e");
      const kinds = [...new Set(localJobs.map(statusKind))];
      const stripes = isDesktop() && kinds.length > 1 ? '<defs><linearGradient id="mixed" x1="0%" x2="100%" y1="0%" y2="0%">' + kinds.map((k,i) => '<stop offset="' + (i/kinds.length*100) + '%" stop-color="' + markerColors[k] + '"/><stop offset="' + ((i+1)/kinds.length*100) + '%" stop-color="' + markerColors[k] + '"/>').join("") + '</linearGradient></defs>' : "";
      const fill = stripes ? "url(#mixed)" : color;
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="52" viewBox="0 0 44 52">'
        + stripes + '<path d="M22 2C10.4 2 1 11.2 1 22.5c0 15.4 21 28 21 28s21-12.6 21-28C43 11.2 33.6 2 22 2z" fill="' + fill + '" stroke="' + ((isDesktop() ? kinds.includes("ready") : kind === "ready") ? "#526477" : "white") + '" stroke-width="3"/>'
        + '<circle cx="22" cy="22" r="13" fill="white"/><text x="22" y="27" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#123b2e">' + (approx ? '!' : localJobs.length) + '</text></svg>';
      const marker = new google.maps.Marker({
        map, position, title: (approx ? "Approximate pickup — address verification needed · " : "") + localJobs.length + " pickup job" + (localJobs.length === 1 ? "" : "s") + (isDesktop() ? " · " + kinds.map(kindLabel).join(" / ") : ""),
        icon: {url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg), scaledSize: new google.maps.Size(44,52), anchor: new google.maps.Point(22,50)}
      });
      marker.addListener("click", () => {
        infoWindow.setContent(popupMarkup(localJobs, address, approx));
        infoWindow.open({map, anchor: marker});
      });
      markers.push(marker);
    });
    updateSummary(visible, located, unlocated, waiting, approximate, missingJobs);
    if ((options.recenter || firstFit) && grouped.size) {
      firstFit = false;
      if (grouped.size === 1) {
        const only = [...grouped.values()][0].point;
        map.setCenter({lat: only[0], lng: only[1]});
        map.setZoom(12);
      } else {
        map.fitBounds(bounds, 30);
        google.maps.event.addListenerOnce(map, "idle", () => {
          if (map.getZoom() > 13) map.setZoom(13);
        });
      }
    }
  }

  let sourceJobs = [];
  async function update(data, options = {}) {
    sourceJobs = Array.isArray(data) ? data : [];
    jobs = sourceJobs.filter(job => job && job.id
      && ["pending", "ready", "live"].includes(statusKind(job)));
    const lookupCache = currentCache();
    const desktopAtStart = isDesktop();
    const fitAfterLookup = desktopAtStart && firstFit;
    const current = ++revision;
    failedLookupKeys.clear();
    showVisibleJobs({recenter: Boolean(options.recenter)});
    const pending = new Map();
    jobs.forEach(job => {
      const key = addressKey(job);
      if (key && !storedPoint(job) && !lookupCache.has(key) && !pending.has(key)) pending.set(key, job);
    });
    const entries = [...pending];
    let cursor = 0;
    const workers = Array.from({length: Math.min(2, entries.length)}, async () => {
      while (cursor < entries.length && current === revision) {
        const [key, job] = entries[cursor++];
        try {
          const match = await locateAddress(key, job);
          if (current !== revision) return;
          if (match?.point) {
            lookupCache.set(key, {point:match.point, approximate:match.approximate===true, at:Date.now()});
            failedLookupKeys.delete(key);
          } else failedLookupKeys.add(key);
        } catch (error) {
          if (current !== revision) return;
          failedLookupKeys.add(key);
          console.warn("[MG Pickup Map] Address lookup failed:", String(error?.message || error));
          // Do not cache failures: allow refresh to retry when the provider recovers.
        }
        if (current === revision) {
          saveCache();
          showVisibleJobs();
        }
        await new Promise(resolve => setTimeout(resolve, 160));
      }
    });
    await Promise.all(workers);
    if (current === revision) showVisibleJobs({recenter:fitAfterLookup && entries.length > 0});
  }

  let infoWindow;
  let googleMapsPromise;
  function getGoogleMaps() {
    if (!googleMapsPromise) googleMapsPromise = loadGoogleMaps();
    return googleMapsPromise;
  }
  function loadGoogleMaps() {
    return new Promise((resolve, reject) => {
      if (window.google?.maps?.Map) return resolve();
      fetch("/.netlify/functions/google-maps-key", {credentials:"same-origin"})
        .then(response => {
          if (!response.ok) throw new Error("Google Maps key is not configured in Netlify.");
          return response.json();
        })
        .then(({apiKey}) => {
          if (!apiKey) throw new Error("Google Maps key is missing.");
          const callbackName = "__mgPickupGoogleMapsReady";
          window[callbackName] = () => resolve();
          const script = document.createElement("script");
          script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(apiKey)
            + "&v=weekly&callback=" + callbackName;
          script.async = true;
          script.onerror = () => reject(new Error("Google Maps could not load."));
          document.head.appendChild(script);
        }).catch(reject);
    });
  }

  if (geoKey) {
    statusNode.textContent = "Loading Google Maps…";
    getGoogleMaps().then(() => {
      map = new google.maps.Map(container, {
        center: {lat:39.7392, lng:-104.9903}, zoom:10,
        mapTypeControl:false, streetViewControl:false, fullscreenControl:false,
        zoomControl:true, gestureHandling:"greedy"
      });
      infoWindow = new google.maps.InfoWindow();
      mapUsable = true;
      window.setTimeout(() => google.maps.event.trigger(map, "resize"), 80);
      statusNode.textContent = "Loading pickup locations…";
      showVisibleJobs();
    }).catch(error => {
      console.error("[MG Pickup Map] Google Maps failed to load:", String(error?.message || error));
      statusNode.textContent = "Unable to load Google Maps. Check the API key, billing, and Maps JavaScript API access.";
      countNode.textContent = "Pickup map unavailable";
    });
  } else {
    statusNode.textContent = "Map geocoding is not configured. Contact dispatch setup.";
    countNode.textContent = "Pickup map unavailable";
  }

  function syncDesktopFilter() {
    let readyOption = filterNode.querySelector('option[value="ready"]');
    if (isDesktop() && !readyOption) {
      readyOption = document.createElement("option");
      readyOption.value = "ready";
      readyOption.textContent = "Ready only";
      filterNode.insertBefore(readyOption,filterNode.querySelector('option[value="live"]'));
    } else if (!isDesktop() && readyOption) {
      if (filterNode.value === "ready") filterNode.value = "active";
      readyOption.remove();
    }
  }
  syncDesktopFilter();
  desktopQuery.addEventListener("change", () => {
    syncDesktopFilter();
    update(sourceJobs,{recenter:true}).catch(error => console.warn("[MG Pickup Map] Resize update failed:",error));
  });

  filterNode.addEventListener("change", () => {
    showVisibleJobs({recenter: true});
  });
  resetButton.addEventListener("click", () => {
    if (!mapUsable) return;
    if (selectedJobs().some(job => pointForJob(job))) showVisibleJobs({recenter:true});
    else { map.setCenter({lat:39.7392, lng:-104.9903}); map.setZoom(10); }
  });

  window.MGDispatchPickupMap = {
    update,
    recenter: () => showVisibleJobs({recenter:true}),
    resize: () => {
      if (!mapUsable || !map || !window.google?.maps) return;
      const currentCenter = map.getCenter();
      google.maps.event.trigger(map, "resize");
      if (currentCenter) map.setCenter(currentCenter);
    }
  };
})();

/* MG Express multi-stop routes for Delivery Details.
 * One pickup, ordered drops, per-stop progress and total route mileage.
 * Jobs without stops render exactly as before (single pickup / delivery). */
(function () {
  "use strict";

  const ENDPOINT = "/api/delivery-stops";
  const STATUS_LABELS = { pending: "Pending", en_route: "En route", arrived: "Arrived", completed: "Delivered", failed: "Failed", skipped: "Skipped" };
  const CLOSED_JOB = ["cancelled", "canceled", "completed", "delivered", "closed"];
  const GEO_FILTER = "rect:-109.06,36.99,-102.04,41.00|countrycode:us";

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const bridge = () => window.mgDeliveryBridge || null;
  const toast = (message, type) => (bridge()?.toast ? bridge().toast(message, type) : window.alert(message));
  const mi = value => (value === null || value === undefined || value === "" ? "" : Number(value).toFixed(1) + " mi");
  const timeOf = value => { if (!value) return ""; const d = new Date(value); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
  const setLegacyHidden = (card, hide) => {
    const node = card?.querySelector(".ios-stop-delivery");
    if (!node) return;
    // Inline !important beats the page's high-specificity display rules.
    if (hide) node.style.setProperty("display", "none", "important"); else node.style.removeProperty("display");
  };
  const line = stop => [stop.address, stop.suite_floor, stop.city, [stop.state && stop.state !== "CO" ? stop.state : "", stop.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  function dropAddressLink(stop) {
    const street=String(stop.address||"").trim(),city=String(stop.city||"").trim(),zip=String(stop.zip||"").trim();
    if(!street||(!city&&!zip))return esc(line(stop));
    const query=[street,city,[String(stop.state||"").trim(),zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const href="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(query);
    return '<a class="mg-map-address-link" href="'+href+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" title="Open address in Google Maps">'+esc(line(stop))+'</a>';
  }
  const MAX_DROPS = 25;
  const byTime = value => { const m = /^(\d{2}):(\d{2})/.exec(String(value || "")); if (!m) return ""; const h = Number(m[1]); return (h % 12 || 12) + ":" + m[2] + " " + (h >= 12 ? "PM" : "AM"); };

  async function api(method, payload, quoteId) {
    const token = await bridge().accessToken();
    const url = method === "GET" ? ENDPOINT + "?quote_id=" + encodeURIComponent(quoteId) : ENDPOINT;
    const response = await fetch(url, {
      method,
      headers: { Authorization: "Bearer " + token, ...(method === "GET" ? {} : { "Content-Type": "application/json" }) },
      ...(method === "GET" ? {} : { body: JSON.stringify(payload) })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw Object.assign(new Error(data.error || "Route request failed."), { code: data.code, status: response.status });
    return data;
  }

  function jobClosed(delivery) {
    return CLOSED_JOB.includes(String(delivery?.status || "").toLowerCase());
  }

  function renderView(host, delivery, data) {
    const readOnly = host.dataset.readonly === "1" || jobClosed(delivery);
    const card = host.closest(".ios-route-card");
    const drops = (data.stops || []).filter(stop => stop.stop_type === "drop");
    setLegacyHidden(card, drops.length > 0);
    host.hidden = false;

    if (!drops.length) {
      host.innerHTML = readOnly ? "" : '<button type="button" class="mg-rs-link" data-rs="edit">+ Add drops (multi-stop)</button>';
      host.hidden = readOnly;
      return;
    }

    const total = data.total_route_miles;
    host.innerHTML = `
      <div class="mg-rs-head">
        <span>${drops.length} drop${drops.length === 1 ? "" : "s"} · ${total != null ? esc(mi(total)) + " total" : "miles pending"}</span>
        <span>${data.completed_drops}/${drops.length} delivered</span>
      </div>
      <div class="mg-rs-mode"><span>Route mode: <strong>${data.route_mode==="fixed"?"Fixed":"Flexible"}</strong></span>
        ${!readOnly&&!data.mode_locked_reason&&!data.locked_reason?.includes("already picked up")&&!data.locked_reason?.includes("progress")?`<button class="mg-rs-link" type="button" data-rs="mode">${data.route_mode==="fixed"?"Switch to flexible":"Switch to fixed"}</button>`:""}</div>
      <ol class="mg-rs-list">
        ${drops.map(stop => `
          <li class="mg-rs-stop" data-status="${esc(stop.status)}">
            <span class="mg-rs-num">${stop.sequence}</span>
            <div class="mg-rs-info">
              ${stop.business_name ? `<div class="mg-rs-biz">${esc(stop.business_name)}</div>` : ""}
              <div class="mg-rs-addr">${dropAddressLink(stop)}</div>
              <div class="mg-rs-meta">${[stop.contact_name ? "Recipient: " + esc(stop.contact_name) : "", stop.deliver_by ? "By " + esc(byTime(stop.deliver_by)) : "", stop.dispatch_resolved_at ? "Resolved by dispatch" : "", stop.leg_miles != null ? esc(mi(stop.leg_miles)) + " leg" : "", stop.status === "completed" && stop.recipient_name ? "Signed: " + esc(stop.recipient_name) : "", stop.completed_at ? esc(timeOf(stop.completed_at)) : stop.arrived_at ? "Arrived " + esc(timeOf(stop.arrived_at)) : ""].filter(Boolean).join(" · ")}</div>
              ${stop.instructions ? `<div class="mg-rs-meta">${esc(stop.instructions)}</div>` : ""}
            </div>
            <span class="mg-rs-chip" data-stop-status="${esc(stop.status)}">${esc(STATUS_LABELS[stop.status] || stop.status)}</span>
          </li>`).join("")}
      </ol>
      ${!readOnly && !data.locked_reason ? '<div class="mg-rs-actions"><button type="button" class="mg-rs-link" data-rs="edit">Edit route</button></div>' : ""}
      ${!readOnly && data.locked_reason ? `<div class="mg-rs-note">${esc(data.locked_reason)}</div>` : ""}`;
  }

  function dropRow(drop, index, count) {
    return `
      <div class="mg-rs-edit-row" data-index="${index}">
        <div class="mg-rs-edit-top"><strong>Drop ${index + 1}</strong>
          <span>
            <button type="button" data-move="-1" ${index === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
            <button type="button" data-move="1" ${index === count - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
            <button type="button" data-remove ${count === 1 ? "disabled" : ""} aria-label="Remove drop">✕</button>
          </span>
        </div>
        <input data-f="address" placeholder="Street address *" value="${esc(drop.address)}" maxlength="300">
        <div class="mg-rs-grid3">
          <input data-f="suite_floor" placeholder="Suite" value="${esc(drop.suite_floor)}" maxlength="120">
          <input data-f="city" placeholder="City" value="${esc(drop.city)}" maxlength="120">
          <input data-f="zip" placeholder="ZIP" value="${esc(drop.zip)}" maxlength="10" inputmode="numeric">
        </div>
        <div class="mg-rs-grid3">
          <input data-f="business_name" placeholder="Business" value="${esc(drop.business_name)}" maxlength="160">
          <input data-f="contact_name" placeholder="Recipient" value="${esc(drop.contact_name)}" maxlength="160">
          <input data-f="contact_phone" placeholder="Phone" value="${esc(drop.contact_phone)}" maxlength="40" inputmode="tel">
        </div>
        <input data-f="instructions" placeholder="Drop instructions" value="${esc(drop.instructions)}" maxlength="1000">
        <div class="mg-rs-grid3">
          <input data-f="deliver_by" type="time" step="900" aria-label="Deliver by" value="${esc(String(drop.deliver_by || "").slice(0, 5))}">
          <input data-f="state" placeholder="State" aria-label="State" value="${esc(drop.state || "CO")}" maxlength="2">
          <input data-f="leg_miles" placeholder="Leg mi" aria-label="Leg miles" value="${esc(drop.leg_miles ?? "")}" inputmode="decimal">
        </div>
      </div>`;
  }

  function readDrops(host) {
    return Array.from(host.querySelectorAll(".mg-rs-edit-row")).map(row => {
      const drop = {};
      row.querySelectorAll("[data-f]").forEach(input => { drop[input.dataset.f] = input.value.trim(); });
      drop.leg_miles = drop.leg_miles === "" ? null : Number(drop.leg_miles);
      return drop;
    });
  }

  function renderEditor(host, delivery, drops) {
    setLegacyHidden(host.closest(".ios-route-card"), true);
    const total = drops.reduce((sum, d) => sum + (Number.isFinite(d.leg_miles) ? d.leg_miles : NaN), 0);
    host.hidden = false;
    host.innerHTML = `
      <div class="mg-rs-head"><span>Ordered drops from pickup</span><span>${Number.isFinite(total) ? esc(mi(total)) + " total" : "miles pending"}</span></div>
      ${drops.map((drop, index) => dropRow(drop, index, drops.length)).join("")}
      <div class="mg-rs-actions">
        <button type="button" class="mg-rs-link" data-rs="add" ${drops.length >= MAX_DROPS ? "disabled" : ""}>+ Add drop</button>
        <button type="button" class="mg-rs-link" data-rs="miles">Calculate miles</button>
        <button type="button" class="mg-rs-link" data-rs="optimize" ${drops.length<2||drops.length>7?"disabled":""}>Optimize Route</button>
      </div>
      <div class="mg-rs-note" data-rs-opt-summary>${esc(host._optimizationSummary||"Optimize up to 7 drops using estimated driving distance and delivery deadlines. Review the suggested order before saving.")}</div>
      <div class="mg-rs-note">Pickup stays as shown above. Leg miles are driving miles from the previous stop; the route total replaces the job's estimated miles. Price is not changed automatically.</div>
      <div class="mg-rs-actions">
        <button type="button" class="action-btn" data-rs="save">Save route</button>
        <button type="button" class="action-btn secondary" data-rs="cancel">Cancel</button>
      </div>`;
    host._drops = drops;
  }

  async function geocode(text, key, signal) {
    const params = new URLSearchParams({ text, format: "json", limit: "1", lang: "en", filter: GEO_FILTER, apiKey: key });
    const response = await fetch("https://api.geoapify.com/v1/geocode/search?" + params, { signal });
    if (!response.ok) throw new Error("Address lookup unavailable. Enter leg miles manually.");
    const first = (await response.json()).results?.[0];
    if (!first || !Number.isFinite(first.lat) || !Number.isFinite(first.lon)) throw new Error("Could not locate: " + text);
    return first;
  }

  function clockMinutes(value) {
    const match=/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i.exec(String(value||"").trim());
    if(!match)return null;
    let hour=Number(match[1]);
    if(hour>23||(match[3]&&(hour<1||hour>12)))return null;
    if(match[3])hour=hour%12+(match[3].toUpperCase()==="PM"?12:0);
    return hour*60+Number(match[2]);
  }
  // Exhaustive search is bounded to 7 drops (5040 permutations).
  // Choose shortest driving distance among orders meeting same-day deadlines.
  function bestOrder(matrix, deadlines, startMinutes, serviceMinutes=5) {
    let best=null;
    const n=deadlines.length;
    function walk(order, used, from, meters, minutes, legs) {
      if(best&&meters>best.meters)return;
      if(order.length===n){
        if(!best||meters<best.meters)best={order:[...order],meters,minutes,legs:[...legs]};
        return;
      }
      for(let i=0;i<n;i++){
        if(used.has(i))continue;
        const edge=matrix[from]?.[i+1];
        if(!edge||edge.distance==null||edge.time==null||!Number.isFinite(edge.distance)||!Number.isFinite(edge.time)||edge.distance<0||edge.time<0)continue;
        const arrival=minutes+edge.time/60;
        if(deadlines[i]!=null&&arrival+serviceMinutes>deadlines[i])continue;
        used.add(i);walk([...order,i],used,i+1,meters+edge.distance,arrival+serviceMinutes,[...legs,edge.distance]);used.delete(i);
      }
    }
    if(n<2||n>7)return null;
    walk([],new Set(),0,0,startMinutes,[]);
    return best;
  }
  async function optimizeRoute(host, delivery) {
    const drops=readDrops(host);
    if(drops.length<2||drops.length>7)throw Error("Optimization supports 2–7 drops.");
    if(drops.some(d=>!d.address||(!d.city&&!d.zip)))throw Error("Enter each delivery address and city or ZIP first.");
    const deadlines=drops.map(d=>clockMinutes(d.deliver_by));
    const overall=[delivery.estimated_delivery_time,delivery.requested_delivery_time,delivery.preferred_delivery_time,/(?:^|\n)Deliver by time:\s*([^\n]+)/i.exec(String(delivery.special_instructions||""))?.[1]].map(clockMinutes).find(x=>x!==null);
    // Keep the job-level deadline as a bound for every drop.
    if(overall!=null)for(let i=0;i<deadlines.length;i++)deadlines[i]=deadlines[i]==null?overall:Math.min(deadlines[i],overall);
    const suggested=[delivery.requested_pickup_time,delivery.preferred_pickup_time,/(?:^|\n)Preferred pickup time:\s*([^\n]+)/i.exec(String(delivery.special_instructions||""))?.[1]].map(clockMinutes).find(x=>x!==null);
    let start=suggested??0;
    if(deadlines.some(x=>x!=null)){
      const defaultTime=suggested==null?"":String(Math.floor(suggested/60)).padStart(2,"0")+":"+String(suggested%60).padStart(2,"0");
      const entered=window.prompt("Departure from pickup (Mountain Time, HH:MM). Estimates allow 5 minutes per delivery; review actual timing.",defaultTime);
      if(entered===null)return;
      start=clockMinutes(entered);
      if(start===null)throw Error("Enter a valid pickup departure time.");
    }
    const key=bridge().geoapifyKey();
    if(!key)throw Error("Mileage service unavailable.");
    const pickup=[delivery.pickup_address,delivery.pickup_city,delivery.pickup_state||"CO",delivery.pickup_zip].filter(Boolean).join(", ");
    const texts=[pickup,...drops.map(d=>[d.address,d.city,d.state||"CO",d.zip].filter(Boolean).join(", "))];
    const points=await Promise.all(texts.map(t=>geocode(t,key)));
    // No optimization using a ZIP centroid or a street-only match.
    for(let i=0;i<points.length;i++){
      const house=/^\s*(\d+[a-z]?)/i.exec(i===0?delivery.pickup_address:drops[i-1].address)?.[1];
      const zip=String(i===0?delivery.pickup_zip||"":drops[i-1].zip||"").slice(0,5);
      if(!house||String(points[i].housenumber||"").toLowerCase()!==house.toLowerCase()||(zip&&String(points[i].postcode||"").slice(0,5)!==zip))throw Error("Verify address before optimizing: "+texts[i]);
    }
    const coords=points.map(p=>({location:[p.lon,p.lat]}));
    const response=await fetch("https://api.geoapify.com/v1/routematrix?apiKey="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:"drive",units:"metric",sources:coords,targets:coords})});
    if(!response.ok)throw Error("Route optimization service unavailable.");
    const matrix=(await response.json()).sources_to_targets;
    if(!Array.isArray(matrix))throw Error("Route optimization returned no distance matrix.");
    const plan=bestOrder(matrix,deadlines,start);
    if(!plan)throw Error("No route meets all deadlines in this estimate. Check addresses, departure time or delivery windows.");
    if(!host.isConnected||JSON.stringify(readDrops(host))!==JSON.stringify(drops))throw Error("Route changed during optimization. Run it again.");
    const ordered=plan.order.map((idx,i)=>({...drops[idx],leg_miles:Math.round(plan.legs[i]/1609.344*10)/10}));
    const before=drops.reduce((sum,d)=>sum+(Number.isFinite(d.leg_miles)?d.leg_miles:NaN),0);
    host._optimizationSummary="Suggested order · "+(Number.isFinite(before)?before.toFixed(1)+" → ":"")+(plan.meters/1609.344).toFixed(1)+" mi · estimated "+Math.ceil(plan.minutes-start)+" min including 5 min/stop. No live traffic. Not saved yet.";
    renderEditor(host,delivery,ordered);
    toast("Optimized order ready to review. Save route to apply.", "success");
  }

  async function calculateMiles(host, delivery) {
    const key = bridge().geoapifyKey();
    if (!key) throw new Error("Mileage service unavailable. Enter leg miles manually.");
    const drops = readDrops(host);
    if (drops.some(d => !d.address)) throw new Error("Every drop needs an address.");
    const pickupText = [delivery.pickup_address, delivery.pickup_city, "CO", delivery.pickup_zip].filter(Boolean).join(", ");
    const texts = [pickupText].concat(drops.map(d => [d.address, d.city, d.state || "CO", d.zip].filter(Boolean).join(", ")));
    const points = await Promise.all(texts.map(text => geocode(text, key)));
    const params = new URLSearchParams({ waypoints: points.map(p => p.lat + "," + p.lon).join("|"), mode: "drive", units: "metric", format: "json", apiKey: key });
    const response = await fetch("https://api.geoapify.com/v1/routing?" + params);
    if (!response.ok) throw new Error("Routing unavailable. Enter leg miles manually.");
    const legs = (await response.json()).results?.[0]?.legs || [];
    if (legs.length !== drops.length) throw new Error("Routing returned an incomplete route. Enter leg miles manually.");
    drops.forEach((drop, index) => { drop.leg_miles = Math.round((Number(legs[index].distance) / 1609.344) * 10) / 10; });
    host._optimizationSummary="";
    renderEditor(host, delivery, drops);
    toast("Route miles calculated. Review before saving.", "success");
  }

  async function load(host) {
    const id = host.dataset.mgRouteStops;
    const delivery = bridge()?.getDelivery(id);
    if (!delivery) return;
    try {
      const data = await api("GET", null, id);
      host._data = data;
      renderView(host, delivery, data);
    } catch (error) {
      host._data = null;
      if (error.code === "migration_required") {
        const readOnly = host.dataset.readonly === "1" || jobClosed(delivery);
        host.hidden = readOnly;
        host.innerHTML = readOnly ? "" : '<button type="button" class="mg-rs-link" disabled title="Apply the delivery_stops migration to enable">+ Add drops (multi-stop)</button><div class="mg-rs-note">Multi-stop routes turn on after the database update is applied.</div>';
        return;
      }
      host.hidden = false;
      host.innerHTML = `<div class="mg-rs-note">Route stops unavailable: ${esc(error.message)}</div>`;
    }
  }

  async function onClick(event) {
    const host = event.target.closest("[data-mg-route-stops]");
    if (!host) return;
    const id = host.dataset.mgRouteStops;
    const delivery = bridge()?.getDelivery(id);
    if (!delivery) return;
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const action = button.dataset.rs;
    const row = button.closest(".mg-rs-edit-row");

    try {
      if (row && (button.hasAttribute("data-move") || button.hasAttribute("data-remove"))) {
        host._optimizationSummary="";
        const drops = readDrops(host);
        const index = Number(row.dataset.index);
        if (button.hasAttribute("data-remove")) {drops.splice(index, 1);drops.forEach(drop=>{drop.leg_miles=null;});}
        else {
          const target = index + Number(button.dataset.move);
          [drops[index], drops[target]] = [drops[target], drops[index]];
          // Reordering invalidates leg distances.
          drops.forEach(drop => { drop.leg_miles = null; });
        }
        renderEditor(host, delivery, drops);
        return;
      }
      if (action === "mode") {
        const mode=host._data?.route_mode==="fixed"?"flexible":"fixed";
        if(!window.confirm(mode==="fixed"?"Require the driver to follow this stop order?":"Allow the driver to choose any unfinished stop?"))return;
        button.disabled=true;
        try{await api("POST",{action:"set_mode",quote_id:id,route_mode:mode},id);await bridge().refresh(id);}
        finally{button.disabled=false;}
        return;
      }
      if (action === "edit") {
        host._optimizationSummary="";
        const existing = (host._data?.stops || []).filter(stop => stop.stop_type === "drop");
        const drops = existing.length ? existing.map(stop => ({ ...stop })) : [
          { address: delivery.delivery_address || "", suite_floor: delivery.delivery_suite_floor || "", city: delivery.delivery_city || "", zip: delivery.delivery_zip || "", business_name: delivery.delivery_business_name || "", contact_name: delivery.delivery_contact_name || delivery.delivery_recipient_name || "", contact_phone: delivery.delivery_contact_phone || "", instructions: delivery.delivery_instructions || "", leg_miles: Number(delivery.estimated_miles) > 0 ? Number(delivery.estimated_miles) : null },
          { address: "", leg_miles: null }
        ];
        renderEditor(host, delivery, drops);
        return;
      }
      if (action === "add") {
        host._optimizationSummary="";
        const drops = readDrops(host);
        drops.push({ address: "", leg_miles: null });
        renderEditor(host, delivery, drops);
        host.querySelector(".mg-rs-edit-row:last-of-type [data-f=address]")?.focus();
        return;
      }
      if (action === "cancel") { await load(host); return; }
      if (action === "optimize") {
        button.disabled=true;button.textContent="Optimizing…";
        try{await optimizeRoute(host,delivery);}finally{button.disabled=false;button.textContent="Optimize Route";}
        return;
      }
      if (action === "miles") {
        button.disabled = true; button.textContent = "Calculating…";
        try { await calculateMiles(host, delivery); } finally { button.disabled = false; button.textContent = "Calculate miles"; }
        return;
      }
      if (action === "save") {
        const drops = readDrops(host);
        if (drops.some(d => !d.address)) throw new Error("Every drop needs an address.");
        if (drops.some(d => d.leg_miles !== null && !(Number.isFinite(d.leg_miles) && d.leg_miles >= 0))) throw new Error("Leg miles must be a positive number.");
        if (drops.some(d => d.leg_miles === null) && !window.confirm("Some leg miles are empty, so the total route mileage will not be updated. Save anyway?")) return;
        button.disabled = true; button.textContent = "Saving…";
        const data = await api("POST", { action: "save", quote_id: id, drops, revision:host._data?.revision }, id);
        toast("Route saved: " + data.drop_count + " drop" + (data.drop_count === 1 ? "" : "s") + (data.total_route_miles != null ? ", " + mi(data.total_route_miles) + " total." : "."), "success");
        (data.warnings || []).forEach(message => toast(message, "info"));
        await bridge().refresh(id);
        return;
      }
      if (action === "clear") {
        if (!window.confirm("Remove the extra drops and return this job to a single delivery (drop 1)?")) return;
        await api("POST", { action: "clear", quote_id: id }, id);
        toast("Returned to a single-stop delivery.", "success");
        await bridge().refresh(id);
      }
    } catch (error) {
      toast(error.message || "Unable to update the route.", "error");
      if (action === "save") { button.disabled = false; button.textContent = "Save route"; }
    }
  }

  function renderOverrides(host, data) {
    const drops = (data.stops || []).filter(stop => stop.stop_type === "drop");
    host._data = data;
    host.innerHTML = '<p class="mg-rs-override-note">Use only when dispatch needs to correct driver-reported progress.</p>' + drops.map(stop => `
      <div class="mg-rs-override-row">
        <label><span>Drop ${esc(stop.sequence)} · ${esc(line(stop))}</span>
          <select class="mg-rs-status" data-stop-id="${esc(stop.id)}" aria-label="Override drop ${esc(stop.sequence)} status">
            ${Object.entries(STATUS_LABELS).map(([key,label])=>`<option value="${key}" ${key===stop.status?"selected":""}>${label}</option>`).join("")}
          </select>
        </label>
      </div>`).join("");
  }

  async function mountOverrides(dialog, delivery) {
    if (jobClosed(delivery) || delivery.completed_at || !delivery.id) return;
    const options = dialog.querySelector(".mg-job-action-options");
    if (!options) return;
    try {
      const data = await api("GET", null, delivery.id);
      if (!dialog.isConnected || !options.isConnected || !(data.stops || []).some(s=>s.stop_type==="drop")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "action-btn secondary";
      button.textContent = "Update Stop Status";
      button.setAttribute("aria-expanded","false");
      const host = document.createElement("section");
      host.className = "mg-rs-override-panel";
      host.dataset.mgRouteStops = String(delivery.id);
      host.dataset.rsOverride = "1";
      host.hidden = true;
      host.addEventListener("change", onChange);
      options.prepend(button);
      options.after(host);
      button.addEventListener("click",async()=>{
        if(!host.hidden){host.hidden=true;button.setAttribute("aria-expanded","false");return;}
        button.disabled=true;
        try{
          const fresh=bridge()?.getDelivery(delivery.id)||delivery;
          if(jobClosed(fresh)||fresh.completed_at)throw Error("This job is closed.");
          const latest=await api("GET",null,delivery.id);
          if(!dialog.isConnected)return;
          renderOverrides(host,latest);
          host.hidden=false;
          button.setAttribute("aria-expanded","true");
        }catch(error){toast(error.message||"Unable to load stop statuses.","error");}
        finally{button.disabled=false;}
      });
    } catch(error) {
      if(dialog.isConnected && error.code!=="migration_required") {
        const note=document.createElement("p");note.className="mg-rs-override-note";note.textContent="Stop status controls could not load. Reopen Manage Job to retry.";options.after(note);
      }
    }
  }

  window.MGStopStatus = Object.freeze({ mountOverrides });

  async function onChange(event) {
    const select = event.target.closest(".mg-rs-status");
    if (!select) return;
    const host = select.closest("[data-mg-route-stops]");
    if (host?.dataset.rsOverride !== "1") return;
    const id = host.dataset.mgRouteStops;
    const status = select.value;
    const previous = (host._data?.stops || []).find(stop => stop.id === select.dataset.stopId)?.status || "pending";
    if (status === previous) return;
    if (!window.confirm("Change this stop from " + (STATUS_LABELS[previous] || previous) + " to " + (STATUS_LABELS[status] || status) + "?")) { select.value = previous; return; }
    let recipient = "";
    let note = "";
    let resolve = false;
    if (status === "completed") {
      recipient = (window.prompt("Name of the person who received this drop (required):", "") || "").trim();
      if (!recipient) { select.value = previous; toast("A recipient name is required to mark a drop delivered.", "error"); return; }
    }
    if (status === "skipped" || status === "failed") {
      note = (window.prompt(status === "skipped" ? "Why is this drop skipped? (required)" : "What happened at this drop?", "") || "").trim();
      if (status === "skipped" && !note) { select.value = previous; toast("A note is required to skip a drop.", "error"); return; }
      if (status === "failed" && note) resolve = window.confirm("Mark this failed drop as resolved by dispatch so the job can be closed?");
    }
    select.disabled = true;
    try {
      const data = await api("POST", { action: "progress", quote_id: id, stop_id: select.dataset.stopId, status, recipient_name: recipient, note, resolve }, id);
      host._data = data;
      renderOverrides(host, data);
      const body = document.getElementById("deliveryDetailsBody");
      body?.querySelectorAll("[data-mg-route-stops]").forEach(view => { if (view.dataset.mgRouteStops === id && view.dataset.rsOverride !== "1") { view._data = data; const delivery=bridge()?.getDelivery(id); if(delivery)renderView(view,delivery,data); } });
      toast("Drop progress updated.", "success");
    } catch (error) {
      select.value = previous;
      select.disabled = false;
      toast(error.message || "Unable to update stop progress.", "error");
    }
  }

  function scan(root) {
    root.querySelectorAll?.("[data-mg-route-stops]:not([data-rs-ready])").forEach(host => {
      host.setAttribute("data-rs-ready", "1");
      load(host);
    });
  }

  function start() {
    const body = document.getElementById("deliveryDetailsBody") || document.body;
    body.addEventListener("click", onClick);
    body.addEventListener("change", onChange);
    body.addEventListener("input", event=>{
      const field=event.target.closest("[data-f]"),host=field?.closest("[data-mg-route-stops]");
      if(!host)return;
      if(["address","city","state","zip"].includes(field.dataset.f)){
        host.querySelectorAll("[data-f=leg_miles]").forEach(input=>{input.value="";});
      }
      if(["address","city","state","zip","deliver_by","leg_miles"].includes(field.dataset.f)){
        host._optimizationSummary="";
        const summary=host.querySelector("[data-rs-opt-summary]");
        if(summary)summary.textContent="Route edited. Review mileage and deadlines before saving.";
      }
    });
    new MutationObserver(() => scan(body)).observe(body, { childList: true, subtree: true });
    scan(body);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

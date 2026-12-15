/* MG Express Create Job: additional delivery stops in Step 1 (Customer & Route).
 * The existing Delivery fields stay Delivery #1. Dispatch can add ordered drops
 * #2..#25 between the Delivery section and "Next: Package & Pricing".
 * With no added stops the form is unchanged except for the add button. */
(() => {
  "use strict";

  const core = window.mgRouteStopsCore;
  const form = document.getElementById("createJobForm");
  const panels = form ? Array.from(form.children).filter(item => item.matches("section.form-group")) : [];
  const deliveryPanel = panels[2];
  if (!core || !form || !deliveryPanel) return;

  const MAX_EXTRA = core.MAX_DROPS - 1;
  const FIELDS = [
    ["address", "Street Address", { full: true, required: true, max: 300, autocomplete: "off", placeholder: "Street address" }],
    ["suite_floor", "Suite / Floor", { max: 120 }],
    ["city", "City", { max: 120 }],
    ["state", "State", { max: 2, value: "CO" }],
    ["zip", "ZIP", { max: 10, inputmode: "numeric" }],
    ["contact_name", "Contact / Recipient", { max: 160 }],
    ["contact_phone", "Phone", { max: 40, type: "tel", inputmode: "tel" }],
    ["deliver_by", "Deliver By (optional)", { select: true }],
    ["instructions", "Instructions (optional)", { full: true, max: 1000, list: "deliveryInstructionOptions", placeholder: "Choose or type instructions" }]
  ];
  const ROUTE_FIELDS = new Set(["address", "city", "state", "zip"]);

  const heading = deliveryPanel.querySelector(":scope > h3");
  const headingText = heading ? heading.textContent : "Delivery";
  const host = document.createElement("div");
  host.className = "mg-cj-stops";
  host.id = "mgCreateJobStops";
  host.innerHTML =
    '<div class="mg-cj-stop-list" role="list" aria-label="Additional delivery stops"></div>' +
    '<button type="button" class="mg-cj-add-stop" id="mgAddDeliveryStop">+ Add Delivery Stop</button>' +
    '<div class="mg-cj-stops-msg" role="status" aria-live="polite"></div>';
  deliveryPanel.appendChild(host);
  const list = host.querySelector(".mg-cj-stop-list");
  const addButton = host.querySelector(".mg-cj-add-stop");
  const message = host.querySelector(".mg-cj-stops-msg");

  let serial = 0;
  let requestKey = "";
  let legs = null; // { key, miles: [...] } from the last full-route calculation
  let changeTimer = 0;

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const cards = () => Array.from(list.querySelectorAll(":scope > .mg-cj-stop"));

  function uuid() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function timeOptions() {
    const source = form.elements.namedItem("preferred_delivery_time");
    const options = source ? Array.from(source.options).filter(option => option.value) : [];
    return '<option value="">No specific time</option>' + options.map(option => `<option value="${esc(option.value)}">${esc(option.textContent)}</option>`).join("");
  }

  function fieldMarkup(id, [field, label, opts]) {
    const inputId = `${id}-${field}`;
    const attrs = [
      `id="${inputId}"`, `data-f="${field}"`,
      opts.max ? `maxlength="${opts.max}"` : "",
      opts.type ? `type="${opts.type}"` : 'type="text"',
      opts.inputmode ? `inputmode="${opts.inputmode}"` : "",
      opts.autocomplete ? `autocomplete="${opts.autocomplete}"` : "",
      opts.list ? `list="${opts.list}"` : "",
      opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : "",
      opts.value ? `value="${esc(opts.value)}"` : "",
      opts.required ? 'aria-required="true"' : ""
    ].filter(Boolean).join(" ");
    // No name attributes: these inputs never leak into the single-stop FormData payload.
    const control = opts.select ? `<select id="${inputId}" data-f="${field}">${timeOptions()}</select>` : `<input ${attrs}>`;
    return `<div class="field${opts.full ? " full" : ""}"><label for="${inputId}">${esc(label)}${opts.required ? " *" : ""}</label>${control}</div>`;
  }

  function createCard() {
    const id = `mgStop${++serial}`;
    const card = document.createElement("div");
    card.className = "mg-cj-stop";
    card.setAttribute("role", "listitem");
    card.dataset.stopId = id;
    card.innerHTML =
      '<div class="mg-cj-stop-head">' +
        `<button type="button" class="mg-cj-stop-toggle" aria-expanded="true" aria-controls="${id}-body">` +
          '<span class="mg-cj-stop-num"></span><span class="mg-cj-stop-text"><strong class="mg-cj-stop-title"></strong><span class="mg-cj-stop-summary"></span></span>' +
          '<span class="mg-cj-stop-chev" aria-hidden="true">⌄</span></button>' +
        '<span class="mg-cj-stop-tools">' +
          '<button type="button" data-move="-1">↑</button><button type="button" data-move="1">↓</button><button type="button" data-remove>✕</button>' +
        "</span>" +
      "</div>" +
      `<div class="mg-cj-stop-body form-grid two-up" id="${id}-body">${FIELDS.map(field => fieldMarkup(id, field)).join("")}</div>`;
    return card;
  }

  function values(card) {
    const out = {};
    card.querySelectorAll("[data-f]").forEach(input => { out[input.dataset.f] = input.value.trim(); });
    out.state = (out.state || "CO").toUpperCase();
    return out;
  }

  function summaryText(card) {
    const v = values(card);
    if (!v.address) return "Address needed";
    const place = [v.address, v.suite_floor, [v.city, v.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    return [place, v.contact_name, v.deliver_by ? "by " + core.timeLabel(v.deliver_by) : ""].filter(Boolean).join(" · ");
  }

  function setCollapsed(card, collapsed) {
    card.classList.toggle("mg-cj-collapsed", collapsed);
    card.querySelector(".mg-cj-stop-toggle").setAttribute("aria-expanded", String(!collapsed));
    card.querySelector(".mg-cj-stop-body").hidden = collapsed;
    card.querySelector(".mg-cj-stop-summary").textContent = collapsed ? summaryText(card) : "";
  }

  function renumber() {
    const all = cards();
    all.forEach((card, index) => {
      const number = index + 2;
      const label = `Delivery #${number}`;
      card.querySelector(".mg-cj-stop-num").textContent = String(number);
      card.querySelector(".mg-cj-stop-title").textContent = label;
      const [up, down, remove] = card.querySelectorAll(".mg-cj-stop-tools button");
      up.disabled = index === 0;
      down.disabled = index === all.length - 1;
      up.setAttribute("aria-label", `Move ${label} earlier`);
      down.setAttribute("aria-label", `Move ${label} later`);
      remove.setAttribute("aria-label", `Remove ${label}`);
      if (card.classList.contains("mg-cj-collapsed")) card.querySelector(".mg-cj-stop-summary").textContent = summaryText(card);
    });
    addButton.disabled = all.length >= MAX_EXTRA;
    addButton.textContent = all.length >= MAX_EXTRA ? `Maximum ${core.MAX_DROPS} deliveries` : "+ Add Delivery Stop";
    host.classList.toggle("mg-cj-has-stops", all.length > 0);
    if (heading) heading.textContent = all.length ? "Delivery #1" : headingText;
    const accordionLabel = deliveryPanel.querySelector(":scope > .mg-mobile-accordion-toggle .mg-mobile-accordion-label");
    if (accordionLabel) accordionLabel.textContent = all.length ? "Delivery #1" : headingText;
  }

  function emitChange(immediate) {
    window.clearTimeout(changeTimer);
    legs = null;
    const fire = () => form.dispatchEvent(new CustomEvent("mg-route-stops-changed", { detail: { count: cards().length } }));
    if (immediate) fire();
    else changeTimer = window.setTimeout(fire, 450);
  }

  function setMessage(text, type) {
    message.textContent = text || "";
    message.className = "mg-cj-stops-msg" + (type ? " " + type : "");
  }

  function addStop() {
    if (cards().length >= MAX_EXTRA) return;
    cards().forEach(card => { if (values(card).address) setCollapsed(card, true); });
    const card = createCard();
    list.appendChild(card);
    renumber();
    setMessage("");
    emitChange(true);
    card.querySelector('[data-f="address"]').focus({ preventScroll: true });
    card.scrollIntoView?.({ block: "nearest" });
  }

  function hasData(card) {
    const v = values(card);
    return Object.entries(v).some(([key, value]) => key !== "state" && value);
  }

  host.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button === addButton) { addStop(); return; }
    const card = button.closest(".mg-cj-stop");
    if (!card) return;
    if (button.classList.contains("mg-cj-stop-toggle")) { setCollapsed(card, !card.classList.contains("mg-cj-collapsed")); return; }
    if (button.hasAttribute("data-remove")) {
      const label = card.querySelector(".mg-cj-stop-title").textContent;
      if (hasData(card) && !window.confirm(`Remove ${label}?`)) return;
      const next = card.nextElementSibling || card.previousElementSibling;
      card.remove();
      renumber();
      emitChange(true);
      (next?.querySelector(".mg-cj-stop-toggle") || addButton).focus({ preventScroll: true });
      return;
    }
    if (button.hasAttribute("data-move")) {
      const direction = Number(button.dataset.move);
      const sibling = direction < 0 ? card.previousElementSibling : card.nextElementSibling;
      if (!sibling) return;
      if (direction < 0) sibling.before(card); else sibling.after(card);
      renumber();
      emitChange(true);
      button.focus({ preventScroll: true });
    }
  });

  host.addEventListener("input", event => {
    const input = event.target.closest("[data-f]");
    if (!input) return;
    input.setCustomValidity("");
    if (input.dataset.f === "state") input.value = input.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
    if (ROUTE_FIELDS.has(input.dataset.f)) emitChange(false);
  });
  host.addEventListener("change", event => {
    const input = event.target.closest("[data-f]");
    if (input && ROUTE_FIELDS.has(input.dataset.f)) emitChange(true);
  });
  // Enter inside a stop card must not submit the job or jump steps.
  host.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.matches("input")) { event.preventDefault(); event.stopPropagation(); }
  });

  function deliveryOneValues() {
    const get = name => String(form.elements.namedItem(name)?.value || "").trim();
    return {
      address: get("delivery_address"), suite_floor: get("delivery_suite_floor"), city: get("delivery_city"), state: "CO", zip: get("delivery_zip"),
      contact_name: get("delivery_contact_name"), contact_phone: get("delivery_contact_phone"), instructions: get("delivery_instructions"),
      deliver_by: get("preferred_delivery_time")
    };
  }

  const flagged = new Set();
  function flag(input, text) {
    input.setCustomValidity(text);
    flagged.add(input);
  }
  function clearFlags() {
    flagged.forEach(input => input.setCustomValidity(""));
    flagged.clear();
  }

  function focusError(error) {
    if (error.index === 0) {
      const name = { address: "delivery_address", city: "delivery_city", zip: "delivery_zip", contact_phone: "delivery_contact_phone", deliver_by: "preferred_delivery_time" }[error.field] || "delivery_address";
      const field = form.elements.namedItem(name);
      if (field) { flag(field, error.message); field.focus(); field.reportValidity(); field.addEventListener("input", () => field.setCustomValidity(""), { once: true }); }
      return;
    }
    const card = cards()[error.index - 1];
    if (!card) return;
    setCollapsed(card, false);
    const input = card.querySelector(`[data-f="${error.field}"]`) || card.querySelector('[data-f="address"]');
    flag(input, error.message);
    input.focus();
    input.reportValidity?.();
  }

  /** Validates Delivery #1 (multi-stop only) and every added stop. */
  function validate(options = {}) {
    clearFlags();
    if (!cards().length) return true;
    const drops = [deliveryOneValues(), ...cards().map(values)];
    const { errors } = core.normalizeDrops(drops, { min: 2, requireCityOrZip: true });
    const relabeled = errors.map(error => ({ ...error, message: error.message.replace(/^Drop (\d+)/, (_m, n) => `Delivery #${n}`) }));
    if (relabeled.length) {
      setMessage(relabeled[0].message, "error");
      if (options.focus !== false) focusError(relabeled[0]);
      return false;
    }
    setMessage("");
    return true;
  }

  /** Ordered drops for the API: Delivery #1 from the form, then #2..#n, with leg miles when they match the current route. */
  function buildDrops(currentRouteKey) {
    if (!cards().length) return null;
    const drops = [deliveryOneValues(), ...cards().map(values)];
    const miles = legs && currentRouteKey && legs.key === currentRouteKey && legs.miles.length === drops.length ? legs.miles : null;
    return drops.map((drop, index) => ({ ...drop, leg_miles: miles ? miles[index] : null }));
  }

  /** Typed addresses for drops #2..#n in order (null where not yet routable). */
  function routeStops() {
    return cards().map((card, index) => {
      const v = values(card);
      if (!/^\d+[a-z]?\s+\S/i.test(v.address) || (!v.city && !/^\d{5}(?:-\d{4})?$/.test(v.zip))) return null;
      return { key: `Delivery #${index + 2}`, street: v.address, city: v.city, zip: v.zip, state: v.state, signature: [v.address, v.city, v.state, v.zip].join("|").toLowerCase() };
    });
  }

  function reset() {
    clearFlags();
    window.clearTimeout(changeTimer);
    list.innerHTML = "";
    legs = null;
    requestKey = "";
    setMessage("");
    renumber();
  }

  form.addEventListener("reset", () => {
    const had = cards().length > 0;
    reset();
    if (had) window.setTimeout(() => emitChange(true), 0);
  });

  // Validate before the wizard moves to Package & Pricing or the job is submitted.
  document.addEventListener("click", event => {
    const target = event.target.closest(".mg-wizard-next, #createJobSubmitBtn");
    if (!target || !cards().length) return;
    if (target.classList.contains("mg-wizard-next") && !deliveryPanel.classList.contains("mg-wizard-active")) return;
    if (!validate()) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("submit", event => {
    if (event.target !== form || !cards().length) return;
    if (!validate()) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  // The internal test job is always single-stop.
  document.getElementById("createTestJobBtn")?.addEventListener("click", () => { if (cards().length) { reset(); emitChange(true); } }, true);

  window.mgCreateJobStops = {
    count: () => cards().length,
    routeStops,
    validate,
    buildDrops,
    setLegMiles(key, miles) { legs = Array.isArray(miles) ? { key, miles: miles.slice() } : null; },
    clearLegMiles() { legs = null; },
    requestKey() { if (!requestKey) requestKey = uuid(); return requestKey; },
    setMessage,
    reset
  };
  renumber();
})();

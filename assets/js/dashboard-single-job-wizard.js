/* MG Express dispatch job form.
   Mobile keeps the existing guided flow; desktop gets an in-place, no-scroll section layout. */
(() => {
  "use strict";

  const section = document.getElementById("createJobSection");
  const body = document.getElementById("createJobBody");
  const form = document.getElementById("createJobForm");
  const collapseButton = document.getElementById("toggleCreateJobBtn");
  const refreshButton = document.getElementById("refreshButton");
  const originalSubmit = document.getElementById("createJobSubmitBtn");
  const actions = form?.querySelector(":scope > .create-actions");
  const paymentPanel = document.getElementById("paymentPanel");
  const panels = form ? Array.from(form.children).filter(
    item => item.matches("section.form-group")
  ) : [];

  if (!section || !body || !form || !originalSubmit || !actions || panels.length !== 5) return;

  const servicePanel = panels[3];
  const serviceTitle = servicePanel.querySelector("h3");

  const steps = [[panels[0], panels[1], panels[2]], [panels[3], panels[4]]];

  const accordionIcons = {
    Customer: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="3"></circle><path d="M5 20c.5-3.6 2.9-5.5 7-5.5s6.5 1.9 7 5.5"></path></svg>',
    Pickup: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h11v10H3zM14 10h4l3 4v3h-4M6.5 17a1.5 1.5 0 1 0 3 0m6 0a1.5 1.5 0 1 0 3 0"></path><path d="M18 10v4h4"></path></svg>',
    Delivery: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7h11v10H3zM14 10h4l3 4v3h-4M6.5 17a1.5 1.5 0 1 0 3 0m6 0a1.5 1.5 0 1 0 3 0"></path><path d="M18 10v4h4"></path></svg>',
    Service: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m4 8 8-4 8 4-8 4-8-4Z"></path><path d="m4 12 8 4 8-4M4 16l8 4 8-4"></path></svg>',
    "AI Pricing Assistant": '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v18M17 7.5c-.8-1-2.1-1.5-4-1.5-2.2 0-3.5 1-3.5 2.5s1.2 2.2 3.5 2.7 4 1.2 4 3-1.4 2.8-4 2.8c-1.8 0-3.4-.6-4.3-1.7"></path></svg>'
  };

  const accordionGroupsByStep = steps;
  accordionGroupsByStep.forEach((group, stepIndex) => {
    group.forEach((panel, groupIndex) => {
      const heading = panel.querySelector("h3");
      const content = panel.querySelector(":scope > .form-grid, :scope > .pricing-assistant");
      if (!heading || !content) return;

      const label = heading.textContent.trim();
      const contentId = "mgMobileAccordionContent" + stepIndex + groupIndex;
      content.id = content.id || contentId;
      heading.classList.add("mg-mobile-accordion-desktop-title");
      panel.classList.add("mg-mobile-accordion");
      const startsOpen = groupIndex === 0;
      panel.classList.toggle("mg-mobile-accordion-open", startsOpen);

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mg-mobile-accordion-toggle";
      toggle.setAttribute("aria-expanded", String(startsOpen));
      toggle.setAttribute("aria-controls", content.id);
      toggle.innerHTML = (accordionIcons[label] || accordionIcons.Service) +
        '<span class="mg-mobile-accordion-label"></span>' +
        '<span class="mg-mobile-accordion-chevron" aria-hidden="true">⌄</span>';
      toggle.querySelector(".mg-mobile-accordion-label").textContent = label;
      panel.insertBefore(toggle, content);

      toggle.addEventListener("click", () => {
        const opening = !panel.classList.contains("mg-mobile-accordion-open");
        group.forEach(other => {
          const isOpen = other === panel && opening;
          other.classList.toggle("mg-mobile-accordion-open", isOpen);
          other.querySelector(".mg-mobile-accordion-toggle")?.setAttribute("aria-expanded", String(isOpen));
        });
      });
    });
  });

  const names = ["Customer & Route", "Package & Pricing"];
  const progress = document.createElement("div");
  progress.className = "mg-wizard-progress";
  progress.setAttribute("aria-live", "polite");
  progress.innerHTML =
    '<div class="mg-wizard-progress-header"><strong id="mgWizardStepName">Customer &amp; Route</strong>' +
    '<span id="mgWizardStepCount">Step 1 of 2</span></div>' +
    '<div class="mg-wizard-bars" aria-hidden="true">' + names.map(() => "<i></i>").join("") + "</div>" +
    '<nav class="mg-wizard-tabs" aria-label="Job form sections">' +
    names.map((name, index) =>
      '<button type="button" class="mg-wizard-tab" data-job-section="' + index +
      '" aria-pressed="' + (index === 0 ? "true" : "false") + '">' +
      '<span class="mg-wizard-tab-number">' + (index + 1) + '</span>' + name + '</button>'
    ).join("") + "</nav>";
  body.insertBefore(progress, form);

  const footer = document.createElement("nav");
  footer.className = "mg-wizard-footer";
  footer.setAttribute("aria-label", "Create job controls");
  footer.innerHTML =
    '<button type="button" class="mg-wizard-back" aria-label="Back to previous section">← Back</button>' +
    '<button type="button" class="mg-wizard-next">Next: Package &amp; Pricing</button>' +
    '<div class="mg-wizard-submit-slot" hidden></div>';
  body.appendChild(footer);

  const back = footer.querySelector(".mg-wizard-back");
  const next = footer.querySelector(".mg-wizard-next");
  const submitSlot = footer.querySelector(".mg-wizard-submit-slot");
  const nameNode = progress.querySelector("#mgWizardStepName");
  const countNode = progress.querySelector("#mgWizardStepCount");
  const bars = Array.from(progress.querySelectorAll(".mg-wizard-bars i"));
  const tabs = Array.from(progress.querySelectorAll("[data-job-section]"));
  const mobile = window.matchMedia("(max-width: 720px)");
  const desktopWorkstation = window.matchMedia("(min-width: 721px)");
  const tabIcons = [accordionIcons.Customer, accordionIcons.Pickup, accordionIcons.Service, accordionIcons["AI Pricing Assistant"]];
  tabs.forEach((tab,index) => {
    const icon = document.createElement("span");
    icon.className = "mg-desktop-tab-icon";
    icon.innerHTML = tabIcons[index];
    tab.prepend(icon);
  });
  const desktopHeaderButtons = [
    [collapseButton,"Home",'<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>'],
    [document.getElementById("createTestJobBtn"),"Create Test Job",'<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8"/>'],
    [refreshButton,"Refresh",'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>']
  ];
  function workstationMode() { return desktopWorkstation.matches && formExpanded(); }
  function syncHeaderIcons() {
    desktopHeaderButtons.forEach(([button,label,paths]) => {
      if (!button) return;
      if (workstationMode()) {
        button.setAttribute("aria-label",label);
        button.title = label;
        if (!button.querySelector(".mg-desktop-action-icon")) {
          const icon = document.createElement("span");
          icon.className = "mg-desktop-action-icon";
          icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + paths + '</svg>';
          button.prepend(icon);
        }
      } else {
        button.querySelector(".mg-desktop-action-icon")?.remove();
        if (button === collapseButton) { button.removeAttribute("aria-label"); button.removeAttribute("title"); }
      }
    });
  }
  const optionalGroups = [
    [panels[0], "Reference number (optional)", ["reference_number"]],
    [panels[1], "Pickup instructions (optional)", ["pickup_instructions"]],
    [panels[2], "Delivery instructions (optional)", ["delivery_instructions"]],
    [panels[3], "Additional handling instructions (optional)", ["special_instructions"]]
  ].map(([panel,label,ids]) => {
    const fields = ids.map(id => document.getElementById(id)?.closest(".field")).filter(Boolean);
    const parent = fields[0]?.parentElement;
    if (!parent || fields.some(field => field.parentElement !== parent)) return null;
    const details = document.createElement("details");
    details.className = "mg-single-optional field full";
    const summary = document.createElement("summary");
    summary.textContent = label;
    details.appendChild(summary);
    const anchors = fields.map(field => {
      const anchor = document.createComment("original optional field");
      field.before(anchor);
      return anchor;
    });
    return {fields,anchors,details,parent};
  }).filter(Boolean);
  // Move existing schedule controls into Route on mobile only; restore their exact
  // original positions on desktop. No duplicate fields or changes to form names.
  const routeGrid = panels[2].querySelector(":scope > .form-grid");
  const scheduleMoves = ["preferred_pickup_time","preferred_delivery_time","scheduled_date","scheduled_time"].map(id => {
    const field = document.getElementById(id)?.closest(".field");
    if (!field) return null;
    const anchor = document.createComment("original schedule field");
    field.before(anchor);
    return {field,anchor};
  }).filter(Boolean);
  const sourceField = document.getElementById("request_source")?.closest(".field");
  const sourceAnchor = document.createComment("original source field");
  if (sourceField) sourceField.before(sourceAnchor);
  const customerOptional = optionalGroups.find(group => group.fields.some(field => field.contains(document.getElementById("reference_number"))));
  let mobileFieldsActive = false;
  function syncMobileFields(active) {
    if (mobileFieldsActive === active) return;
    mobileFieldsActive = active;
    scheduleMoves.forEach(({field,anchor}) => {
      if (active && routeGrid) routeGrid.appendChild(field);
      else anchor.after(field);
    });
    if (sourceField && customerOptional) {
      if (active) customerOptional.details.prepend(sourceField);
      else sourceAnchor.after(sourceField);
      customerOptional.details.querySelector("summary").textContent = active ? "Additional information" : "Reference number (optional)";
      if (active) customerOptional.details.prepend(customerOptional.details.querySelector("summary"));
    }
  }
  let singlePageActive = false;
  function syncOptionalGroups(active) {
    if (singlePageActive === active) return;
    singlePageActive = active;
    optionalGroups.forEach(({fields,anchors,details,parent}) => {
      if (active) {
        parent.insertBefore(details, anchors[0]);
        fields.forEach(field => details.appendChild(field));
      } else {
        fields.forEach((field,i) => anchors[i].after(field));
        details.remove();
      }
    });
  }
  const totals = document.createElement("div");
  totals.className = "mg-single-job-totals";
  totals.hidden = true;
  totals.innerHTML = '<span>Customer price <strong data-single-price>—</strong></span><span>Driver pay <strong data-single-pay>—</strong></span>';
  footer.prepend(totals);
  function syncTotals() {
    if (!workstationMode()) return;
    const format = value => {
      if (!String(value || "").trim()) return "—";
      const amount = Number(String(value).replace(/[$,]/g,""));
      return Number.isFinite(amount) ? amount.toLocaleString("en-US",{style:"currency",currency:"USD"}) : "—";
    };
    totals.querySelector("[data-single-price]").textContent = format(form.elements.namedItem("approved_price")?.value);
    totals.querySelector("[data-single-pay]").textContent = format(form.elements.namedItem("driver_pay")?.value);
  }
  form.addEventListener("input",syncTotals);
  form.addEventListener("change",syncTotals);
  form.addEventListener("mg-job-pricing-updated",syncTotals);
  function revealInvalid(field) {
    for (let node = field.parentElement; node && node !== form; node = node.parentElement) {
      if (node.tagName === "DETAILS") node.open = true;
    }
  }
  if (paymentPanel) new MutationObserver(() => {
    if (workstationMode() && !paymentPanel.hidden) requestAnimationFrame(() => paymentPanel.scrollIntoView({block:"nearest"}));
  }).observe(paymentPanel,{attributes:true,attributeFilter:["hidden"]});
  const extraPricing = document.getElementById("pricingExtraOptions");
  if (!mobile.matches && extraPricing) extraPricing.removeAttribute("open");

  let stepIndex = 0;
  let invalidJumpScheduled = false;

  function formExpanded() {
    return document.body.classList.contains("mobile-create-expanded");
  }
  function mobileMode() { return mobile.matches && formExpanded(); }
  function desktopMode() { return !mobile.matches && formExpanded(); }

  function restoreSubmit() {
    if (actions.parentElement === submitSlot) {
      if (paymentPanel?.parentElement === form) form.insertBefore(actions, paymentPanel);
      else form.appendChild(actions);
    }
    originalSubmit.removeAttribute("form");
  }

  function moveSubmitToFooter() {
    if (actions.parentElement !== submitSlot) submitSlot.appendChild(actions);
    originalSubmit.setAttribute("form", form.id);
  }

  function render() {
    document.body.classList.toggle("desktop-create-expanded", desktopMode());
    document.body.classList.toggle("mg-desktop-workstation", workstationMode());
    const single = workstationMode();
    form.classList.toggle("mg-desktop-single-job", single);
    form.classList.remove("mg-desktop-address-step");
    if (!mobileMode()) syncMobileFields(false);
    syncOptionalGroups(single || mobileMode());
    if (mobileMode()) syncMobileFields(true);
    totals.hidden = !single;
    if (single) {
      panels.forEach(item => item.classList.add("mg-wizard-active"));
      if (serviceTitle) serviceTitle.textContent = "Service & Package";
      originalSubmit.hidden = false;
      next.hidden = true;
      back.hidden = true;
      submitSlot.hidden = false;
      moveSubmitToFooter();
      if (collapseButton) collapseButton.textContent = "Home";
      syncHeaderIcons();
      syncTotals();
      return;
    }
    if (workstationMode()) body.appendChild(progress);
    else if (progress.nextElementSibling !== form) body.insertBefore(progress,form);
    if (!formExpanded()) {
      originalSubmit.hidden = false;
      restoreSubmit();
      panels.forEach(item => item.classList.remove("mg-wizard-active"));
      if (serviceTitle) serviceTitle.textContent = "Service";
      syncHeaderIcons();
      return;
    }

    panels.forEach(item => item.classList.toggle("mg-wizard-active", steps[stepIndex].includes(item)));
    if (serviceTitle) serviceTitle.textContent = stepIndex === 1 ? "Service & Package" : "Service";
    if (mobileMode()) panels.forEach(panel => { panel.classList.add("mg-mobile-accordion-open"); panel.querySelector(".mg-mobile-accordion-toggle")?.setAttribute("aria-expanded","true"); });
    nameNode.textContent = names[stepIndex];
    countNode.textContent = mobileMode()
      ? "Step " + (stepIndex + 1) + " of " + steps.length
      : "Section " + (stepIndex + 1) + " of " + steps.length;
    tabs.forEach((tab, index) => tab.setAttribute("aria-pressed", String(index === stepIndex)));
    bars.forEach((bar, index) => bar.classList.toggle("active", index <= stepIndex));

    originalSubmit.hidden = workstationMode() && stepIndex < steps.length - 1;
    if (mobileMode() || workstationMode()) {
      next.hidden = stepIndex === steps.length - 1;
      submitSlot.hidden = workstationMode() ? false : !next.hidden;
      if (next.hidden || workstationMode()) moveSubmitToFooter();
      else restoreSubmit();
      back.hidden = stepIndex === 0;
      back.textContent = "← Back";
      next.textContent = stepIndex < steps.length - 1 ? "Next: " + names[stepIndex + 1] : "Create Job";
      if (collapseButton) collapseButton.textContent = "Home";
    } else {
      next.hidden = true;
      submitSlot.hidden = false;
      moveSubmitToFooter();
      back.hidden = true;
      if (collapseButton) collapseButton.textContent = "Home";
    }
    syncHeaderIcons();
  }

  function showStep(index, focusField = false) {
    stepIndex = Math.max(0, Math.min(steps.length - 1, index));
    render();
    form.scrollTop = 0;
    if (focusField) {
      const first = steps[stepIndex].flatMap(panel => Array.from(panel.querySelectorAll("input:not([type=hidden]),select,textarea")))[0];
      first?.focus({preventScroll:true});
    }
  }

  function isConditionallyAvailable(field, index) {
    if (!field.willValidate || field.disabled) return false;
    let parent = field.parentElement;
    while (parent && parent !== form) {
      if (parent.hidden || parent.classList.contains("hidden")) return false;
      parent = parent.parentElement;
    }
    return true;
  }

  function firstInvalidInStep(index) {
    return steps[index].flatMap(panel => Array.from(panel.querySelectorAll("input,select,textarea"))).find(
      field => isConditionallyAvailable(field, index) && !field.checkValidity()
    );
  }

  function goNext() {
    if (!mobileMode() || workstationMode()) return;
    const invalid = firstInvalidInStep(stepIndex);
    if (invalid) {
      revealInvalid(invalid);
      invalid.focus();
      invalid.reportValidity();
      return;
    }
    showStep(stepIndex + 1);
  }

  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      if (desktopMode()) showStep(Number(tab.dataset.jobSection));
    });
  });
  back.addEventListener("click", () => {
    if ((mobileMode() || workstationMode()) && stepIndex > 0) showStep(stepIndex - 1);
    else collapseButton?.click();
  });
  next.addEventListener("click", goNext);

  form.addEventListener("submit", event => {
    if (workstationMode()) return;
    if (mobileMode() && stepIndex < steps.length - 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      goNext();
    }
  }, true);
  form.addEventListener("keydown", event => {
    if (workstationMode()) return;
    if (!mobileMode() || stepIndex === steps.length - 1 || event.key !== "Enter"
      || event.defaultPrevented || !event.target.matches("input:not([type=button]):not([type=submit]):not([type=search])") || event.isComposing) return;
    event.preventDefault();
    goNext();
  });

  originalSubmit.addEventListener("click", event => {
    if (!formExpanded()) return;
    for (let i = 0; i < steps.length; i++) {
      const invalid = firstInvalidInStep(i);
      if (invalid) {
        event.preventDefault();
        if (!workstationMode()) showStep(i);
        revealInvalid(invalid);
        invalid.focus();
        invalid.reportValidity();
        return;
      }
    }
  }, true);

  form.addEventListener("invalid", event => {
    if (!formExpanded() || invalidJumpScheduled) return;
    if (workstationMode()) { revealInvalid(event.target); return; }
    let idx = steps.findIndex(group => group.some(item => item.contains(event.target)));
    if (idx < 0) return;
    revealInvalid(event.target);
    if (idx === stepIndex) return;
    event.preventDefault();
    invalidJumpScheduled = true;
    showStep(idx);
    requestAnimationFrame(() => {
      event.target.focus();
      event.target.reportValidity();
      invalidJumpScheduled = false;
    });
  }, true);

  function sync() {
    render();
    if (mobileMode()) form.scrollTop = 0;
  }

  const testButton = document.getElementById("createTestJobBtn");
  if (testButton) new MutationObserver(() => {
    if (workstationMode() && !testButton.querySelector(".mg-desktop-action-icon")) syncHeaderIcons();
  }).observe(testButton,{childList:true});
  window.addEventListener("mg-create-job-expanded", event => { if (event.detail?.expanded) stepIndex = 0; sync(); });
  mobile.addEventListener?.("change", sync);
  desktopWorkstation.addEventListener?.("change", sync);
  window.addEventListener("resize", sync);
  refreshButton?.addEventListener("click", () => showStep(0));
  sync();
})();

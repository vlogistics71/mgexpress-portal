/* MG Express: compact mobile job-detail steps (regular deliveries only).
   Read-only DOM navigation: existing workflow/document handlers remain untouched. */
(() => {
  "use strict";

  const modal = document.getElementById("deliveryDetailsModal");
  const panel = modal?.querySelector(".delivery-details-panel");
  const body = document.getElementById("deliveryDetailsBody");
  const title = document.getElementById("deliveryDetailsTitle");
  const closeButton = modal?.querySelector("[data-close-delivery-details]");
  if (!modal || !panel || !body || !title || !closeButton) return;

  // Keep essential details together on mobile; move tools to the next page.
  const pages = [
    {name: "Overview", find: () => [
      body.querySelector(":scope > .ios-order-hero"),
      body.querySelector(":scope > .ios-route-card"),
      body.querySelector(":scope > .ios-customer-card"),
      body.querySelector(":scope > .ios-order-card")
    ]},
    {name: "More Details", find: () => [
      body.querySelector(":scope > .ios-driver-card"),
      body.querySelector(":scope > .details-notes-card"),
      Array.from(body.querySelectorAll(":scope > section.details-card")).find(
        el => el.querySelector("h4")?.textContent.trim().toLowerCase() === "workflow actions"
      ),
      Array.from(body.querySelectorAll(":scope > section.details-card")).find(
        el => el.querySelector("h4")?.textContent.trim().toLowerCase() === "documents"
      )
    ]}
  ];

  const bar = document.createElement("div");
  bar.className = "mg-details-steps";
  bar.setAttribute("aria-label", "Job detail sections");

  const barHeading = document.createElement("div");
  barHeading.className = "mg-details-step-title";
  const heading = document.createElement("strong");
  const counter = document.createElement("span");
  barHeading.append(heading, counter);
  bar.appendChild(barHeading);

  const tabBar = document.createElement("nav");
  tabBar.className = "mg-details-nav";
  tabBar.setAttribute("aria-label", "Jump to a job detail section");
  const tabs = pages.map((page, index) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.textContent = page.name;
    tab.addEventListener("click", () => show(index));
    tabBar.appendChild(tab);
    return tab;
  });
  bar.appendChild(tabBar);
  panel.insertBefore(bar, body);

  const footer = document.createElement("div");
  footer.className = "mg-details-step-footer";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "mg-details-back";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "mg-details-next";
  footer.append(back, next);
  panel.appendChild(footer);

  let active = 0;
  let selectedJob = "";
  let sectionsByPage = null;
  const phone = window.matchMedia("(max-width: 720px)");
  let compact = null;
  const actionIcons = {
    edit:'<path d="m15 5 4 4M4 20l4-1 12-12-4-4L4 15z"/>',
    assign:'<circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M19 8v6M16 11h6"/>',
    "unassign-problem":'<path d="M10.3 4.6 2.8 18a1.5 1.5 0 0 0 1.3 2.2h15.8a1.5 1.5 0 0 0 1.3-2.2L13.7 4.6a2 2 0 0 0-3.4 0ZM12 9v4m0 3v.1"/>',
    ready:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    paid:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h4"/>',
    bol:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
    invoice:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8m-8 4h8m-8 4h5"/>',
    "email-documents":'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
  };
  const shortLabels = {"unassign-problem":"Problem Job",bol:"BOL",invoice:"Invoice","email-documents":"Email PDF"};
  const dangerActions = new Set(["cancel","refund","retry-cancellation-email"]);
  function svg(paths) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>';
  }
  function restoreCompact() {
    if (!compact) return;
    const old = compact;
    compact = null;
    for (const entry of old.entries) {
      entry.button.replaceChildren(...entry.children);
      if (entry.aria === null) entry.button.removeAttribute("aria-label");
      else entry.button.setAttribute("aria-label", entry.aria);
      entry.marker.replaceWith(entry.button);
    }
    old.extra.remove();
    old.workflow.classList.remove("mg-quick-source");
    old.documents.classList.remove("mg-quick-doc-source");
    old.workflow.querySelector("h4").textContent=old.originalHeading;
    old.driverHeading.textContent=old.originalDriverHeading;
    old.notesHeading.textContent=old.originalNotesHeading;
  }
  function compactActions(groups) {
    if (!phone.matches) return;
    const [driverCard,notesCard,workflow,documents] = groups[1];
    if (!driverCard || !notesCard || !workflow || !documents ||
        !driverCard.matches(".ios-driver-card") || !notesCard.matches(".details-notes-card") ||
        workflow.querySelector("h4")?.textContent.trim().toLowerCase() !== "workflow actions" ||
        documents.querySelector("h4")?.textContent.trim().toLowerCase() !== "documents") return;
    const driverHeading=driverCard.querySelector("h4");
    const notesHeading=notesCard.querySelector("h4");
    const workflowHeading=workflow.querySelector("h4");
    if(!driverHeading||!notesHeading||!workflowHeading)return;
    const entries=[];
    const extra=document.createElement("div");
    extra.className="mg-quick-actions";
    const grid=document.createElement("div");
    grid.className="mg-quick-grid";
    extra.append(grid);
    const danger=document.createElement("details");
    danger.className="mg-quick-danger";
    const summary=document.createElement("summary");
    summary.innerHTML=svg('<path d="M12 2 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6zM12 8v5m0 3v.1"/>')+'<span>Cancellation &amp; Refund</span>';
    danger.append(summary);
    const dangerGrid=document.createElement("div");
    dangerGrid.className="mg-quick-danger-grid";
    danger.append(dangerGrid);
    const buttons=[...workflow.querySelectorAll("button[data-details-action]"),...documents.querySelectorAll("button[data-details-action]")];
    if(!buttons.length)return;
    compact={entries,extra,workflow,documents,driverHeading,notesHeading,originalHeading:workflowHeading.textContent,originalDriverHeading:driverHeading.textContent,originalNotesHeading:notesHeading.textContent};
    if(driverHeading.textContent.trim()==="Driver")driverHeading.textContent="Driver Information";
    notesHeading.textContent="Package & Notes";
    workflowHeading.textContent="Quick Actions";
    workflow.classList.add("mg-quick-source");
    documents.classList.add("mg-quick-doc-source");
    for(const button of buttons){
      const key=button.dataset.detailsAction;
      const label=button.textContent.trim();
      const marker=document.createComment("original action");
      button.before(marker);
      entries.push({button,marker,children:[...button.childNodes],aria:button.getAttribute("aria-label")});
      if(dangerActions.has(key)){dangerGrid.append(button);continue;}
      const labelNode=document.createElement("span");
      labelNode.textContent=shortLabels[key]||label;
      const icon=document.createElement("span");
      icon.className="mg-quick-icon";
      icon.innerHTML=svg(actionIcons[key]||'<circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 3"/>');
      button.replaceChildren(icon,labelNode);
      button.setAttribute("aria-label",label);
      grid.append(button);
    }
    if(!grid.children.length)grid.hidden=true;
    if(dangerGrid.children.length)extra.append(danger);
    workflow.append(extra);
  }

  function show(pageIndex, options = {}) {
    if (!sectionsByPage) return;
    active = Math.min(Math.max(0, pageIndex), pages.length - 1);
    const showing = new Set(sectionsByPage[active]);
    Array.from(body.children).forEach(node => {
      if (node.matches?.("section.details-card")) {
        node.classList.toggle("mg-details-visible", showing.has(node));
      }
    });

    heading.textContent = pages[active].name;
    counter.textContent = "Page " + (active + 1) + " of " + pages.length;
    panel.classList.toggle("mg-details-page-overview", active === 0);
    panel.classList.toggle("mg-details-page-more", active === 1);
    tabs.forEach((tab, index) => {
      if (index === active) tab.setAttribute("aria-current", "step");
      else tab.removeAttribute("aria-current");
    });
    back.textContent = active === 0 ? "← Close" : "← Back";
    next.textContent = active === pages.length - 1 ? "Close Details" : "Next: " + pages[active + 1].name;

    if (!options.keepScroll) body.scrollTop = 0;
    if (window.matchMedia("(max-width: 720px)").matches) {
      const current = tabs[active];
      // Only scroll the horizontal tab row, never the delivery details page.
      const target = current.offsetLeft - tabBar.offsetLeft -
        (tabBar.clientWidth - current.offsetWidth) / 2;
      tabBar.scrollTo({left: Math.max(0, target), behavior: "smooth"});
    }
  }

  function sync() {
    if (compact && body.contains(compact.workflow)) restoreCompact();
    else compact = null;
    // Other delivery types have their own specialized actions/forms.
    // Avoid changing their structure, validation, or scroll behavior.
    const regular = body.querySelector(":scope > .ios-order-hero");
    if (!regular) {
      sectionsByPage = null;
      panel.classList.remove("mg-details-steps-active", "mg-details-page-overview", "mg-details-page-more");
      return;
    }

    const nextGroups = pages.map(page => page.find().filter(Boolean));
    if (nextGroups.some(group => group.length === 0)) {
      sectionsByPage = null;
      panel.classList.remove("mg-details-steps-active", "mg-details-page-overview", "mg-details-page-more");
      return;
    }
    const jobNumber = title.textContent.trim();
    if (selectedJob !== jobNumber) active = 0;
    selectedJob = jobNumber;
    sectionsByPage = nextGroups;
    compactActions(nextGroups);
    panel.classList.add("mg-details-steps-active");
    show(active);
  }

  back.addEventListener("click", () => {
    if (active === 0) closeButton.click();
    else show(active - 1);
  });
  next.addEventListener("click", () => {
    if (active === pages.length - 1) closeButton.click();
    else show(active + 1);
  });

  // The existing deliveries script reloads this body when jobs change or
  // workflow actions complete. Rebuild the section references after each load.
  const observer = new MutationObserver(sync);
  observer.observe(body, {childList: true});
  phone.addEventListener("change", sync);
  closeButton.addEventListener("click", () => { selectedJob = ""; active = 0; });
  modal.addEventListener("click", event => {
    if (event.target === modal) { selectedJob = ""; active = 0; }
  });

  sync();
})();

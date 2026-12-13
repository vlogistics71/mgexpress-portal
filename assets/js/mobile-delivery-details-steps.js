/* MG Express: compact mobile job-detail steps (regular deliveries only).
   Single-page mobile layout; existing workflow/document handlers remain untouched. */
(() => {
  "use strict";

  const modal = document.getElementById("deliveryDetailsModal");
  const panel = modal?.querySelector(".delivery-details-panel");
  const body = document.getElementById("deliveryDetailsBody");
  const title = document.getElementById("deliveryDetailsTitle");
  const subtitle = document.getElementById("deliveryDetailsSubtitle");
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
    const makeDisclosure=(label,icon,cls)=>{
      const drop=document.createElement("details");
      drop.className="mg-compact-disclosure "+cls;
      const summary=document.createElement("summary");
      summary.innerHTML=svg(icon)+"<span>"+label+"</span>";
      const content=document.createElement("div");
      content.className="mg-disclosure-actions";
      drop.append(summary,content);
      return {drop,content};
    };
    const docs=makeDisclosure("Documents &amp; Invoices",actionIcons.invoice,"mg-documents-drop");
    const problem=makeDisclosure("Problem Job",actionIcons["unassign-problem"],"mg-problem-drop");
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
      if(documents.contains(marker)) docs.content.append(button);
      else if(key==="unassign-problem") problem.content.append(button);
      else grid.append(button);
    }
    if(!grid.children.length)grid.hidden=true;
    if(docs.content.children.length)extra.append(docs.drop);
    if(problem.content.children.length)extra.append(problem.drop);
    if(dangerGrid.children.length)extra.append(danger);
    workflow.append(extra);
  }

  let single = null;
  function restoreSingle() {
    if(!single) return;
    const old=single;single=null;
    for(const entry of old.moves) entry.marker.replaceWith(entry.node);
    for(const node of old.added) node.remove();
    for(const node of old.hidden) node.classList.remove("mg-single-hidden");
    for(const [node,label] of old.labels) node.textContent=label;
  }
  function arrangeSingle(groups) {
    const [hero,route,customer,order]=groups[0];
    const [driver,notes,workflow]=groups[1];
    const mainGrid=order.querySelector(".compact-detail-grid");
    const more=order.querySelector(".ios-more-details");
    if(!mainGrid||!more||!compact)return;
    single={moves:[],added:[],hidden:[],labels:[],hero};
    const move=(node,target,before=null)=>{
      if(!node)return;
      const marker=document.createComment("single details original position");
      node.before(marker);
      single.moves.push({node,marker});
      target.insertBefore(node,before);
    };
    const hide=node=>{if(node){node.classList.add("mg-single-hidden");single.hidden.push(node);}};
    const label=(node,value)=>{if(node){single.labels.push([node,node.textContent]);node.textContent=value;}};
    const speed=[...more.querySelectorAll(".details-kv")].find(n=>n.querySelector("strong")?.textContent.trim().toLowerCase()==="delivery speed");
    move(speed,mainGrid);
    label(more.querySelector("summary"),"Additional Order Information");
    const extra=compact.extra;
    const danger=extra.querySelector(".mg-quick-danger");
    const tail=extra.querySelector(".mg-problem-drop")||danger;
    move(more,extra,tail);
    const rowKey=node=>node.querySelector("strong")?.textContent.trim().toLowerCase();
    const rowValue=node=>node?.querySelector("span")?.textContent.trim()||"";
    const row=(grid,key)=>[...grid.querySelectorAll(":scope > .details-kv")].find(node=>rowKey(node)===key);
    const moreGrid=more.querySelector(".compact-detail-grid");
    const customerName=customer.querySelector(".ios-customer-name")?.textContent.trim();
    const jobNumber=hero.querySelector(".ios-small-id")?.textContent.trim();
    const status=hero.querySelector(".ios-status-pill")?.textContent.trim();
    if(customerName&&jobNumber&&subtitle){label(title,customerName);label(subtitle,[jobNumber,status].filter(Boolean).join(" · "));hide(hero.querySelector(".ios-hero-top"));}
    const pricing=document.createElement("div");
    pricing.className="mg-compact-financials";
    const left=document.createElement("div");left.className="mg-compact-customer-price";
    const right=document.createElement("div");right.className="mg-compact-driver-price";
    pricing.append(left,right);hero.prepend(pricing);single.added.push(pricing);
    const priceLabel=hero.querySelector(".ios-price-label"),price=hero.querySelector(".ios-price");
    const payment=hero.querySelector(".ios-payment-line");
    const approved=priceLabel?.textContent.trim().toLowerCase()==="approved customer price";
    if(approved)label(priceLabel,"Customer price");
    move(priceLabel,left);move(price,left);move(payment,left);
    const badge=payment?.querySelector(".payment-badge"),copy=payment?.querySelector("span:not(.payment-badge)");
    if(badge&&copy&&["UNPAID","PAID","PENDING"].includes(badge.textContent.trim())&&approved){
      if(badge.textContent.trim()==="UNPAID")label(badge,"Waiting Payment");
      else if(badge.textContent.trim()==="PENDING")label(badge,"Payment pending");
      else label(badge,"Paid");
      hide(copy);
    }
    const driverGridSource=driver.querySelector(".compact-detail-grid");
    const driverPay=driverGridSource&&row(driverGridSource,"driver pay");
    const parseMoney=value=>/^\$-?\d[\d,]*\.\d{2}$/.test(value)?Number(value.replace(/[$,]/g,"")):null;
    const charge=parseMoney(price?.textContent.trim()||""),pay=parseMoney(rowValue(driverPay));
    if(driverPay){move(driverPay,right);}
    if(approved&&charge!==null&&pay!==null){
      const gross=document.createElement("div");gross.className="mg-compact-gross";
      const net=Math.round((charge-pay)*100)/100;
      gross.textContent="Gross: "+net.toLocaleString("en-US",{style:"currency",currency:"USD"});
      if(net<0)gross.classList.add("mg-gross-loss");right.append(gross);single.added.push(gross);
    }
    label(route.querySelector("h4"),"Delivery Route");
    label(customer.querySelector("h4"),"Customer contact");
    const routeBox=document.createElement("div");
    routeBox.className="mg-compact-route-box";
    route.append(routeBox);single.added.push(routeBox);
    for(const node of [...route.querySelectorAll(":scope > .ios-stop, :scope > .ios-route-connector, :scope > .ios-return-route")])move(node,routeBox);
    for(const stop of routeBox.querySelectorAll(".ios-stop")){
      const type=stop.querySelector(".ios-stop-label");
      if(type?.textContent.trim()==="DROP-OFF")label(type,"DELIVERY");
      const info=stop.querySelector(".ios-stop-info");
      const time=[...stop.querySelectorAll(".ios-stop-time")].find(node=>/^(Pickup|Deliver by) · /.test(node.textContent.trim()));
      if(info&&type){
        const top=document.createElement("div");top.className="mg-compact-stop-top";
        info.prepend(top);single.added.push(top);move(type,top);
        if(time){label(time,time.textContent.trim().replace(/^(Pickup|Deliver by) · /,""));move(time,top);}
      }
      const pin=document.createElement("span");pin.className="mg-compact-pin";
      pin.innerHTML=svg('<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>');
      stop.prepend(pin);single.added.push(pin);hide(stop.querySelector(".ios-stop-dot"));
    }
    const moreIcon=document.createElement("span");moreIcon.className="mg-compact-more-icon";moreIcon.innerHTML=svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>');
    more.querySelector("summary")?.prepend(moreIcon);single.added.push(moreIcon);
    const contactRows=[...customer.querySelectorAll(":scope > .ios-contact-row")];
    const contacts=document.createElement("details");
    contacts.className="mg-single-contact";
    const summary=document.createElement("summary");
    summary.textContent="Contact information";
    contacts.append(summary);
    const shortcuts=document.createElement("div");
    shortcuts.className="mg-single-contact-shortcuts";
    for(const row of contactRows){
      const link=row.querySelector("a[href]");
      if(link){
        const copy=link.cloneNode(false);
        const isPhone=link.getAttribute("href").startsWith("tel:");
        copy.setAttribute("aria-label",isPhone?"Call customer":"Email customer");
        copy.innerHTML=svg(isPhone?'<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3 5.2 2 2 0 0 1 5 3h3l2 5-2.4 2.4a16 16 0 0 0 6 6L16 14z"/>':'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>');
        shortcuts.append(copy);
      }
      move(row,contacts);
    }
    if(shortcuts.children.length){customer.append(shortcuts);single.added.push(shortcuts);}
    if(contactRows.length){customer.append(contacts);single.added.push(contacts);}
    const driverGrid=driver.querySelector(".compact-detail-grid");
    if(driverGrid){
      move(driverGrid,customer);hide(driver);
      for(const field of driverGrid.querySelectorAll(".details-kv")){
        if(["workflow","acceptance"].includes(rowKey(field))&&["","-","—"].includes(rowValue(field)))hide(field);
      }
    }
    const notesGrid=notes.querySelector(".compact-detail-grid");
    if(notesGrid){
      const notesDrop=document.createElement("details");
      notesDrop.className="mg-single-notes";
      const notesSummary=document.createElement("summary");
      notesSummary.textContent="Instructions & Job Notes";
      notesDrop.append(notesSummary);
      // Retain every note, omitting only exact duplicate weight/piece fields.
      for(const row of notesGrid.querySelectorAll(".details-kv")){
        const key=row.querySelector("strong")?.textContent.trim().toLowerCase();
        const mapped={"estimated weight":"weight","pieces / boxes":"pieces"}[key];
        const value=row.querySelector("span")?.textContent.trim();
        if(mapped&&[...mainGrid.querySelectorAll(".details-kv")].some(n=>n.querySelector("strong")?.textContent.trim().toLowerCase()===mapped&&n.querySelector("span")?.textContent.trim()===value))hide(row);
      }
      const visible=[...notesGrid.children].some(n=>!n.classList.contains("mg-single-hidden")&&!n.matches(".sheet-note"));
      if(visible){move(notesGrid,notesDrop);more.append(notesDrop);single.added.push(notesDrop);}
      hide(notes);
    }
    // Keep the four primary package fields visible; preserve all other fields in the disclosure.
    const primary=["vehicle","pieces","weight","delivery speed"];
    if(moreGrid){
      for(const field of [...mainGrid.querySelectorAll(":scope > .details-kv")])if(!primary.includes(rowKey(field)))move(field,moreGrid);
    }
    label(order.querySelector("h4"),"");
    const speedRow=row(mainGrid,"delivery speed");if(speedRow){
      label(speedRow.querySelector("strong"),"Speed");
      const value=speedRow.querySelector("span");
      if(value&&/^\d+(?:\.\d+)? Hours?$/i.test(value.textContent.trim()))label(value,value.textContent.trim().replace(/ Hours?$/i," hrs"));
    }
    const weight=row(mainGrid,"weight")?.querySelector("span");
    if(weight&&/^\d+ to \d+ lbs$/i.test(weight.textContent.trim()))label(weight,weight.textContent.trim().replace(" to ","–"));
  }
  function sync() {
    if(single && body.contains(single.hero))restoreSingle();else single=null;
    if(compact && body.contains(compact.workflow))restoreCompact();else compact=null;
    panel.classList.remove("mg-details-steps-active","mg-details-page-overview","mg-details-page-more","mg-details-single-active");
    if(!phone.matches || !body.querySelector(":scope > .ios-order-hero"))return;
    const groups=pages.map(page=>page.find());
    if(groups.some(group=>group.some(node=>!node)))return;
    compactActions(groups);
    arrangeSingle(groups);
    if(single)panel.classList.add("mg-details-single-active");
  }

  // The existing deliveries script reloads this body when jobs change or
  // workflow actions complete. Rebuild the section references after each load.
  const observer = new MutationObserver(sync);
  observer.observe(body, {childList: true});
  phone.addEventListener("change", sync);
  sync();
})();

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
    "contractor-offers":'<circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M19 8v6M16 11h6"/>',
    "unassign-problem":'<path d="M10.3 4.6 2.8 18a1.5 1.5 0 0 0 1.3 2.2h15.8a1.5 1.5 0 0 0 1.3-2.2L13.7 4.6a2 2 0 0 0-3.4 0ZM12 9v4m0 3v.1"/>',
    ready:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    paid:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h4"/>',
    bol:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
    invoice:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8m-8 4h8m-8 4h5"/>',
    "view-photos":'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
    "email-customer":'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    "email-documents":'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
  };
  const shortLabels = {"unassign-problem":"Manage Job",bol:"BOL",invoice:"Invoice","email-customer":"Email Customer","email-documents":"Email PDF","view-photos":"Photos"};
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
      else grid.append(button);
    }
    if(!grid.children.length)grid.hidden=true;
    if(docs.content.children.length)extra.append(docs.drop);
    if(dangerGrid.children.length)extra.append(danger);
    workflow.append(extra);
  }

  let single = null;
  function restoreSingle() {
    if(!single) return;
    const old=single;single=null;
    for(const entry of old.moves.reverse()) entry.marker.replaceWith(entry.node);
    for(const node of old.added) node.remove();
    for(const node of old.hidden) node.classList.remove("mg-single-hidden");
    for(const [node,label] of old.labels.reverse()) node.textContent=label;
    for(const [node,attr,value] of old.attrs.reverse()){if(value===null)node.removeAttribute(attr);else node.setAttribute(attr,value);}
  }
  // Drop nodes that live outside the details body (sticky bar, status pill) when the body is re-rendered.
  function discardSingle() {
    if(!single) return;
    for(const node of single.added) node.remove();
    single=null;
  }

  // Requested pickup date, only from a structured column or a recognised labelled note with a real calendar date.
  function requestedPickupDate(delivery) {
    if(!delivery) return "";
    const format=(y,m,d)=>{
      const date=new Date(Date.UTC(y,m-1,d));
      if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d) return "";
      const options={weekday:"long",month:"long",day:"numeric",timeZone:"UTC"};
      if(y!==new Date().getFullYear()) options.year="numeric";
      return new Intl.DateTimeFormat("en-US",options).format(date);
    };
    const parse=value=>{
      const text=String(value||"").trim();
      let m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
      if(m) return format(+m[1],+m[2],+m[3]);
      m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
      if(m) return format(+m[3],+m[1],+m[2]);
      return "";
    };
    const structured=parse(delivery.scheduled_date);
    if(structured) return structured;
    for(const line of String(delivery.special_instructions||"").split(/\r?\n/)){
      const m=/^\s*(?:requested pickup date|preferred pickup date|pickup date|preferred date)\s*:\s*(.+)$/i.exec(line);
      const value=m&&parse(m[1]);
      if(value) return value;
    }
    return "";
  }

  function arrangeSingle(groups) {
    const [hero,route,customer,order]=groups[0];
    const [driver,notes,workflow]=groups[1];
    const mainGrid=order.querySelector(".compact-detail-grid");
    const more=order.querySelector(".ios-more-details");
    if(!mainGrid||!more||!compact)return;
    single={moves:[],added:[],hidden:[],labels:[],attrs:[],hero};
    const move=(node,target,before=null)=>{
      if(!node||!target)return;
      const marker=document.createComment("single details original position");
      node.before(marker);
      single.moves.push({node,marker});
      target.insertBefore(node,before);
    };
    const add=node=>{single.added.push(node);return node;};
    const hide=node=>{if(node){node.classList.add("mg-single-hidden");single.hidden.push(node);}};
    const label=(node,value)=>{if(node){single.labels.push([node,node.textContent]);node.textContent=value;}};
    const attr=(node,name,value)=>{if(node){single.attrs.push([node,name,node.getAttribute(name)]);node.setAttribute(name,value);}};
    const rowKey=node=>node.querySelector("strong")?.textContent.trim().toLowerCase();
    const rowValue=node=>node?.querySelector("span")?.textContent.trim()||"";
    const row=(grid,key)=>grid?[...grid.querySelectorAll(":scope > .details-kv")].find(node=>rowKey(node)===key):null;
    const moreGrid=more.querySelector(".compact-detail-grid");
    const routeHost=route.querySelector("[data-mg-route-stops]");
    const deliveryId=routeHost?.dataset.mgRouteStops||workflow.querySelector("[data-delivery-id]")?.dataset.deliveryId||"";
    const bridge=window.mgDeliveryBridge;
    const delivery=deliveryId?(bridge?.getDetailsDelivery?.(deliveryId)||bridge?.getDelivery?.(deliveryId)||null):null;

    // ---- Header: Delivery Details · customer · job number · workflow status ----
    const customerName=customer.querySelector(".ios-customer-name")?.textContent.trim();
    const jobNumber=hero.querySelector(".ios-small-id")?.textContent.trim();
    const status=hero.querySelector(".ios-status-pill")?.textContent.trim();
    if(customerName&&jobNumber&&subtitle){
      label(title,customerName);
      label(subtitle,jobNumber);
      if(status){
        const pill=add(document.createElement("span"));
        pill.className="mg-dd-status";
        pill.dataset.status=status.toLowerCase().replace(/[^a-z]+/g,"-");
        pill.textContent=status;
        subtitle.append(pill);
      }
      hide(hero.querySelector(".ios-hero-top"));
    }

    // ---- Summary card: price, driver pay, payment state + four inline stats ----
    const pricing=add(document.createElement("div"));
    pricing.className="mg-compact-financials";
    const left=document.createElement("div");left.className="mg-compact-customer-price";
    const right=document.createElement("div");right.className="mg-compact-driver-price";
    pricing.append(left,right);hero.prepend(pricing);
    const priceLabel=hero.querySelector(".ios-price-label"),price=hero.querySelector(".ios-price");
    const payment=hero.querySelector(".ios-payment-line");
    const approved=priceLabel?.textContent.trim().toLowerCase()==="approved customer price";
    if(approved)label(priceLabel,"Customer price");
    else if(priceLabel?.textContent.trim().toLowerCase()==="estimated customer price")label(priceLabel,"Estimated price");
    move(priceLabel,left);move(price,left);move(payment,left);
    const badge=payment?.querySelector(".payment-badge"),copy=payment?.querySelector("span:not(.payment-badge)");
    if(badge&&copy&&["UNPAID","PAID","PENDING"].includes(badge.textContent.trim())){
      const state=badge.textContent.trim();
      if(approved){
        label(badge,state==="UNPAID"?"Waiting Payment":state==="PENDING"?"Payment pending":"Paid");
        hide(copy);
      } else {
        // The badge already states the payment state; keep only the distinct quote-approval note.
        label(badge,state==="UNPAID"?"Unpaid":state==="PENDING"?"Payment pending":"Paid");
        if(/quote not yet approved/i.test(copy.textContent))label(copy,"Quote not approved");
        else hide(copy);
      }
    }
    const driverGridSource=driver.querySelector(".compact-detail-grid");
    const driverPay=driverGridSource&&row(driverGridSource,"driver pay");
    const parseMoney=value=>/^\$-?\d[\d,]*\.\d{2}$/.test(value)?Number(value.replace(/[$,]/g,"")):null;
    const charge=parseMoney(price?.textContent.trim()||""),pay=parseMoney(rowValue(driverPay));
    if(driverPay)move(driverPay,right);
    if(approved&&charge!==null&&pay!==null){
      const gross=add(document.createElement("div"));gross.className="mg-compact-gross";
      const net=Math.round((charge-pay)*100)/100;
      gross.textContent="Gross: "+net.toLocaleString("en-US",{style:"currency",currency:"USD"});
      if(net<0)gross.classList.add("mg-gross-loss");right.append(gross);
    }
    const speed=[...more.querySelectorAll(".details-kv")].find(n=>rowKey(n)==="delivery speed");
    move(speed,mainGrid);
    // Keep the four primary package fields in the summary; every other field stays in Order Information.
    // Keep shipment description and operational instructions visible above the route.
    const shipment=add(document.createElement("section"));
    shipment.className="mg-mobile-shipment";
    const shipmentHeading=document.createElement("h4");
    shipmentHeading.textContent="Shipment details";
    shipment.append(shipmentHeading);
    move(row(mainGrid,"picking up"),shipment);
    const primaryNotes=notes.querySelector(".compact-detail-grid");
    for(const key of ["pickup instructions","delivery instructions","pickup contact"]){
      move(row(primaryNotes,key),shipment);
    }
    if(shipment.querySelector(".details-kv"))hero.insertBefore(shipment,pricing.nextSibling);
    const primary=["vehicle","pieces","weight","delivery speed"];
    if(moreGrid){
      for(const field of [...mainGrid.querySelectorAll(":scope > .details-kv")])if(!primary.includes(rowKey(field)))move(field,moreGrid,moreGrid.firstChild);
    }
    const speedRow=row(mainGrid,"delivery speed");if(speedRow){
      label(speedRow.querySelector("strong"),"Speed");
      const value=speedRow.querySelector("span");
      if(value&&/^\d+(?:\.\d+)? Hours?$/i.test(value.textContent.trim()))label(value,value.textContent.trim().replace(/ Hours?$/i," hrs"));
    }
    const weight=row(mainGrid,"weight")?.querySelector("span");
    if(weight&&/^\d+ to \d+ lbs$/i.test(weight.textContent.trim()))label(weight,weight.textContent.trim().replace(" to ","–"));
    if(mainGrid.querySelector(".details-kv"))move(mainGrid,hero,pricing.nextSibling);
    hide(order);

    // ---- Delivery Route: heading + add stop, every stop, inline Route Preview ----
    const routeHeading=route.querySelector(":scope > h4");
    label(routeHeading,"Delivery Route");
    const routeHead=add(document.createElement("div"));
    routeHead.className="mg-route-head";
    route.prepend(routeHead);
    move(routeHeading,routeHead);
    if(routeHost){
      const addStop=document.createElement("button");
      addStop.type="button";
      addStop.className="mg-route-add-stop";
      addStop.textContent="+ Add stop";
      addStop.setAttribute("aria-label","Add stop to this route");
      // Opens the existing multi-stop editor (same handler as its own route button).
      addStop.addEventListener("click",()=>{
        const edit=routeHost.querySelector('[data-rs="edit"]');
        if(!edit||edit.disabled)return;
        edit.click();
        const rows=routeHost.querySelectorAll(".mg-rs-edit-row");
        const last=rows[rows.length-1]?.querySelector("[data-f=address]");
        if(last&&!last.value){last.focus();return;}
        routeHost.querySelector('[data-rs="add"]')?.click();
        const added=routeHost.querySelectorAll(".mg-rs-edit-row");
        added[added.length-1]?.querySelector("[data-f=address]")?.focus();
      });
      routeHead.append(addStop);
    }
    const routeBox=add(document.createElement("div"));
    routeBox.className="mg-compact-route-box";
    routeHead.after(routeBox);
    for(const node of [...route.querySelectorAll(":scope > .ios-stop, :scope > .ios-route-connector")])move(node,routeBox);
    move(routeHost,routeBox);
    move(route.querySelector(":scope > .ios-return-route"),routeBox);
    for(const stop of routeBox.querySelectorAll(":scope > .ios-stop")){
      const type=stop.querySelector(".ios-stop-label");
      if(type?.textContent.trim()==="DROP-OFF")label(type,"DELIVERY");
      const info=stop.querySelector(".ios-stop-info");
      const time=[...stop.querySelectorAll(".ios-stop-time")].find(node=>/^(Pickup|Deliver by) · /.test(node.textContent.trim()));
      if(info&&type){
        const top=add(document.createElement("div"));top.className="mg-compact-stop-top";
        info.prepend(top);move(type,top);
        if(time){
          const text=time.textContent.trim();
          label(time,text.replace(/^Pickup · /,"").replace(/^Deliver by · /,"By "));
          move(time,top);
        }
      }
      const pin=add(document.createElement("span"));pin.className="mg-compact-pin";
      pin.innerHTML=svg('<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>');
      stop.prepend(pin);hide(stop.querySelector(".ios-stop-dot"));
    }
    const mapCard=deliveryId?[...body.querySelectorAll(":scope > .mg-route-map-card")].find(card=>card.dataset.routePreviewFor===deliveryId):null;
    if(mapCard)move(mapCard,route);

    // ---- Customer: name, call/email, expandable contact details, assigned driver ----
    label(customer.querySelector("h4"),"Customer");
    const contactRows=[...customer.querySelectorAll(":scope > .ios-contact-row")];
    const contacts=document.createElement("details");
    contacts.className="mg-single-contact";
    const summary=document.createElement("summary");
    summary.textContent="Contact details";
    contacts.append(summary);
    const shortcuts=document.createElement("div");
    shortcuts.className="mg-single-contact-shortcuts";
    for(const contactRow of contactRows){
      const link=contactRow.querySelector("a[href]");
      if(link){
        const copyLink=link.cloneNode(false);
        const isPhone=link.getAttribute("href").startsWith("tel:");
        copyLink.setAttribute("aria-label",isPhone?"Call customer":"Email customer");
        copyLink.innerHTML=svg(isPhone?'<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3 5.2 2 2 0 0 1 5 3h3l2 5-2.4 2.4a16 16 0 0 0 6 6L16 14z"/>':'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>');
        shortcuts.append(copyLink);
      }
      move(contactRow,contacts);
    }
    if(shortcuts.children.length)customer.append(add(shortcuts));
    if(contactRows.length)customer.append(add(contacts));
    const driverGrid=driver.querySelector(".compact-detail-grid");
    if(driverGrid){
      move(driverGrid,customer);hide(driver);
      for(const field of driverGrid.querySelectorAll(".details-kv")){
        if(["workflow","acceptance"].includes(rowKey(field))&&["","-","—"].includes(rowValue(field)))hide(field);
      }
    }

    // ---- Lower half: actions, documents, order information, instructions ----
    hide(workflow.querySelector(":scope > h4"));
    label(more.querySelector("summary"),"Order Information");
    const moreIcon=add(document.createElement("span"));moreIcon.className="mg-compact-more-icon";moreIcon.innerHTML=svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.1"/>');
    more.querySelector("summary")?.prepend(moreIcon);
    const extra=compact.extra;
    const danger=extra.querySelector(".mg-quick-danger");
    move(more,extra,extra.querySelector(".mg-problem-drop")||danger);
    if(more.open)attr(more,"open","");
    more.open=false;
    if(moreGrid){
      const discount=row(moreGrid,"discount")?.querySelector("span");
      if(discount&&discount.textContent.trim()==="14% introductory delivery discount")label(discount,"14% introductory discount");
    }

    const notesGrid=notes.querySelector(".compact-detail-grid");
    if(notesGrid){
      // Retain every note, omitting only exact duplicates of the weight/pieces shown in the summary.
      for(const noteRow of notesGrid.querySelectorAll(".details-kv")){
        const mapped={"estimated weight":"weight","pieces / boxes":"pieces"}[rowKey(noteRow)];
        const value=rowValue(noteRow);
        const shown=row(mainGrid,mapped)?.querySelector("span");
        const original=shown?single.labels.find(([node])=>node===shown)?.[1]||shown.textContent:"";
        if(mapped&&shown&&original.trim()===value)hide(noteRow);
      }
      const deliveryRow=row(notesGrid,"delivery instructions");
      if(deliveryRow&&deliveryRow!==notesGrid.firstElementChild)move(deliveryRow,notesGrid,notesGrid.firstElementChild);
      const pickupDate=requestedPickupDate(delivery);
      if(pickupDate){
        const dateRow=add(document.createElement("div"));
        dateRow.className="details-kv note-item mg-requested-date";
        const key=document.createElement("strong");key.textContent="Requested pickup";
        const val=document.createElement("span");val.textContent=pickupDate;
        dateRow.append(key,val);
        const after=row(notesGrid,"pickup instructions")||deliveryRow;
        notesGrid.insertBefore(dateRow,after?after.nextSibling:notesGrid.firstChild);
      }
      const visible=[...notesGrid.children].some(n=>!n.classList.contains("mg-single-hidden")&&!n.matches(".sheet-note"));
      if(visible){
        const notesDrop=add(document.createElement("details"));
        notesDrop.className="mg-single-notes";
        notesDrop.open=true;
        const notesSummary=document.createElement("summary");
        notesSummary.innerHTML=svg('<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7m-7 4h5"/>')+"<span>Instructions &amp; Notes</span>";
        notesDrop.append(notesSummary);
        move(notesGrid,notesDrop);
        extra.insertBefore(notesDrop,more.nextSibling);
      }
      hide(notes);
    }

    // Manage Job stays reachable in a bar pinned below the scrolling details.
    const manage=extra.querySelector('.mg-quick-grid [data-details-action="unassign-problem"]');
    if(manage){
      const bar=add(document.createElement("div"));
      bar.className="mg-details-sticky-actions";
      panel.append(bar);
      move(manage,bar);
      panel.classList.add("mg-has-sticky-actions");
    }
  }
  function sync() {
    if(single && body.contains(single.hero))restoreSingle();else discardSingle();
    if(compact && body.contains(compact.workflow))restoreCompact();else compact=null;
    panel.classList.remove("mg-details-steps-active","mg-details-page-overview","mg-details-page-more","mg-details-single-active","mg-has-sticky-actions");
    if(phone.matches && body.querySelector(":scope > .ios-order-hero")){
      const groups=pages.map(page=>page.find());
      if(!groups.some(group=>group.some(node=>!node))){
        compactActions(groups);
        arrangeSingle(groups);
        if(single)panel.classList.add("mg-details-single-active");
      }
    }
    // Ignore the body mutations made by this rearrangement itself.
    observer.takeRecords();
  }

  // The existing deliveries script reloads this body when jobs change or
  // workflow actions complete. Rebuild the section references after each load.
  const observer = new MutationObserver(sync);
  observer.observe(body, {childList: true});
  phone.addEventListener("change", sync);
  sync();
})();

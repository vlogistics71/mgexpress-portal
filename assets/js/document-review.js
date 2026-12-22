/* Read-only review before a document email is sent. */
(() => {
 "use strict";
 let active=false;
 async function request(endpoint,token,payload){
  const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(payload)});
  const data=await response.json();
  if(!response.ok||!data.ok)throw Error(data.error||"Unable to preview document.");
  return data;
 }
 function node(tag,text,className){const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;}
 async function review({quoteId,token,recipient,kind,initialPhotoIds,copyDispatch=false}){
  if(active)return false;
  active=true;
  const dialog=node("dialog","","mg-doc-review");
  const style=node("style");
  style.textContent=".mg-doc-review{width:min(92vw,600px);max-height:86vh;overflow:auto;box-sizing:border-box;border:1px solid #345b7b;border-radius:12px;background:#161b23!important;color:#f5faff!important;padding:20px;font:15px system-ui,sans-serif!important}.mg-doc-review::backdrop{background:rgba(0,0,0,.7)}.mg-doc-review h2{margin:0 0 12px;color:#f5faff!important;font:700 20px system-ui,sans-serif!important}.mg-doc-review p{font:14px/1.5 system-ui,sans-serif;color:#b8c7d8!important;overflow-wrap:anywhere}.mg-doc-review .mg-review-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.mg-doc-review button,.mg-doc-review a{display:inline-flex!important;align-items:center;justify-content:center;min-height:40px;padding:8px 12px!important;border:1px solid #345b7b!important;border-radius:8px!important;background:#142b39!important;background-image:none!important;box-shadow:none!important;color:#38bdf8!important;text-decoration:none!important;cursor:pointer;font:650 14px system-ui,sans-serif!important}.mg-doc-review button:disabled{opacity:.5!important;cursor:not-allowed}.mg-doc-review iframe{width:100%;height:340px;border:1px solid #345b7b;background:white;border-radius:6px}.mg-doc-review pre{white-space:pre-wrap;font:13px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}.mg-doc-review .mg-review-file{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;border:1px solid #34434c;border-radius:8px;padding:10px;margin:8px 0}.mg-doc-review .mg-review-file span{font:600 14px system-ui,sans-serif;color:#f5faff!important}";
  style.textContent += ".mg-doc-review.mg-review-expanded{width:min(96vw,1050px);max-height:94vh}.mg-doc-review .mg-review-preview[hidden]{display:none!important}.mg-doc-review .mg-review-preview{margin:14px 0 8px;padding:10px;border:1px solid #345b7b;border-radius:9px;background:#111720}.mg-doc-review .mg-review-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px}.mg-doc-review .mg-review-preview-tools{display:flex;gap:6px;flex-wrap:wrap}.mg-doc-review .mg-review-preview-title{font:650 15px system-ui,sans-serif;color:#f5faff!important}.mg-doc-review iframe.mg-review-pdf{box-sizing:border-box;display:block;width:100%;height:min(66vh,780px);min-height:240px;border:1px solid #345b7b;background:white;border-radius:5px}.mg-doc-review .mg-review-file button[aria-pressed=true]{border-color:#38bdf8!important;background:#17374a!important}.mg-doc-review .mg-review-preview p{margin:7px 0 0;font-size:12px}.mg-doc-review .mg-review-preview-tools a,.mg-doc-review .mg-review-preview-tools button{min-height:34px;font-size:12px!important;padding:6px 9px!important}@media(max-width:720px){.mg-doc-review.mg-review-expanded{width:96vw;padding:12px}.mg-doc-review iframe.mg-review-pdf{height:55vh}}";
  const title=node("h2","Preview & Send");
  const to=node("p","To: "+recipient);
  const cc=node("p","Checking automatic CC…");
  const notice=node("p",kind==="invoice"?"Nothing has been sent. Review the email before confirming.":"Nothing has been sent. Preview documents here before confirming.");
  const content=node("div");
  const message=node("p");message.setAttribute("role","status");
  const actions=node("div","","mg-review-actions");
  const cancel=node("button","Back");cancel.type="button";
  const send=node("button","Send Email");send.type="button";send.disabled=true;
  actions.append(cancel,send);dialog.append(style,title,to,cc,notice,content,message,actions);document.body.append(dialog);
  const urls=new Set();
  let settled=false,ready=false,loading=0,photoIds,customerItems=[];
  let releasePreview=()=>{};
  function finish(value){if(settled)return;settled=true;releasePreview();dialog.close();dialog.remove();active=false;for(const url of urls)setTimeout(()=>URL.revokeObjectURL(url),10000);urls.clear();return value;}
  const result=new Promise(resolve=>{
   cancel.onclick=()=>resolve(finish(false));
   dialog.addEventListener("cancel",e=>{e.preventDefault();resolve(finish(false));});
   send.onclick=()=>{if(ready&&loading===0)resolve(finish(kind==="invoice"?true:kind==="customer"?{items:[...customerItems],photoIds:[...(photoIds||[])]}:{photoIds:[...photoIds]}));};
  });
  dialog.showModal();
  if(kind==="invoice"){
   message.textContent="Preparing invoice email preview…";
   try{
    const data=await request("/api/send-invoice-email",token,{quote_id:quoteId,to_email:recipient,preview_email:true,copy_dispatch:copyDispatch});
    if(settled)return result;
    to.textContent="To: "+data.to.join(", ");cc.textContent="CC: "+(data.cc?.join(", ")||"None");
    content.append(node("p","Subject: "+data.subject));
    // Sandbox the exact email body; no script, network, forms or navigation.
    const frame=node("iframe");frame.setAttribute("sandbox","");frame.title="Outgoing invoice email preview";frame.tabIndex=0;frame.style.height="min(62vh,670px)";frame.style.minHeight="280px";frame.style.display="block";
    frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">'+data.html.replace(/\shref="[^"]*"/gi, ' aria-disabled="true"');
    content.append(frame);
    const details=node("details");details.append(node("summary","Plain-text email"),node("pre",data.text));content.append(details);
    if(!data.pdf_base64||!data.filename)throw Error("Invoice PDF is missing. No email was sent.");
    const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
    const pdfUrl=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));urls.add(pdfUrl);
    const file=node("div","","mg-review-file");file.append(node("span",data.filename));
    const toggle=node("button","Preview PDF");toggle.type="button";toggle.setAttribute("aria-expanded","false");
    const save=node("a","Download PDF");save.href=pdfUrl;save.download=data.filename;
    file.append(toggle,save);content.append(file);
    const pdfPanel=node("section","","mg-review-preview");pdfPanel.hidden=true;const host=node("div");pdfPanel.append(host);content.append(pdfPanel);
    releasePreview=()=>window.MGPdfPreview?.dispose(host);
    toggle.onclick=()=>{
      if(!pdfPanel.hidden){releasePreview();host.replaceChildren();pdfPanel.hidden=true;toggle.textContent="Preview PDF";toggle.setAttribute("aria-expanded","false");dialog.classList.remove("mg-review-expanded");return;}
      pdfPanel.hidden=false;dialog.classList.add("mg-review-expanded");toggle.textContent="Close PDF";toggle.setAttribute("aria-expanded","true");
      if(window.MGPdfPreview)window.MGPdfPreview.show(host,{url:pdfUrl,title:"Invoice PDF attachment"});
      else{const link=node("a","Open invoice PDF");link.href=pdfUrl;link.target="_blank";link.rel="noopener noreferrer";host.append(link);}
      pdfPanel.scrollIntoView({block:"nearest"});
    };
    message.textContent="Scroll the email above to review it. The official invoice PDF will be attached when you send.";
    ready=true;send.disabled=false;
   }catch(e){if(!settled)message.textContent=e.message;}
  }else if(kind==="customer"){
   const choices=[["invoice","Invoice PDF"],["pod","Proof of Delivery PDF"],["bol","Bill of Lading PDF"],["review","Google review link"]];
   const checks=new Map();
   const selection=node("div");
   selection.append(node("h3","Choose what to include"));
   const preview=node("section","","mg-review-preview");preview.hidden=true;
   const previewTitle=node("strong","","mg-review-preview-title");
   const closePdf=node("button","Close PDF");closePdf.type="button";
   const head=node("div","","mg-review-preview-head");head.append(previewTitle,closePdf);
   const host=node("div");preview.append(head,host);
   releasePreview=()=>window.MGPdfPreview?.dispose(host);
   function hidePdf(){releasePreview();host.replaceChildren();preview.hidden=true;dialog.classList.remove("mg-review-expanded");}
   closePdf.onclick=hidePdf;
   const evidence=node("details");evidence.append(node("summary","Choose proof photos / signatures"));
   const photoHost=node("div");evidence.append(photoHost);
   const summary=node("pre");
   const subject=node("p");
   const emailDetails=node("details");emailDetails.append(node("summary","Preview email text"),summary);emailDetails.open=true;
   let photosReady=false,revision=0,requestVersion=0;
   const pdfButtons=new Map();
   async function refreshEmail(){
    const version=++requestVersion;ready=false;send.disabled=true;
    customerItems=choices.map(x=>x[0]).filter(key=>checks.get(key).checked);
    const hasProof=customerItems.includes("pod")||customerItems.includes("bol");
    evidence.hidden=!hasProof;
    pdfButtons.forEach((btn,key)=>{btn.disabled=!customerItems.includes(key);});
    hidePdf();revision++;
    if(!customerItems.length){summary.textContent="Select at least one item.";message.textContent="No email will be sent.";return;}
    message.textContent="Checking selected items…";
    try{
     const data=await request("/api/send-document-package",token,{quote_id:quoteId,to_email:recipient,preview_email:true,copy_dispatch:copyDispatch,customer_items:customerItems});
     if(settled||version!==requestVersion)return;
     to.textContent="To: "+data.to.join(", ");cc.textContent="CC: "+(data.cc?.join(", ")||"None");
     subject.textContent="Subject: "+data.subject;summary.textContent=data.text;
     ready=!hasProof||photosReady;send.disabled=!ready||loading>0;
     message.textContent=ready?"Only selected items will be sent in one email.":"Proof photos are not ready. Deselect POD and BOL or reopen this review.";
    }catch(e){if(!settled&&version===requestVersion)message.textContent=e.message;}
   }
   for(const [key,label] of choices){
    const row=node("div","","mg-review-file");
    const lab=node("label");lab.style.cssText="display:flex;align-items:center;gap:8px;flex:1;cursor:pointer;";
    const check=node("input");check.type="checkbox";check.checked=true;check.style.cssText="width:20px;height:20px;flex:none;accent-color:#38bdf8;";
    lab.append(check,node("span",label));row.append(lab);checks.set(key,check);
    check.onchange=()=>{refreshEmail();};
    if(key!=="review"){
     const btn=node("button","Preview PDF");btn.type="button";pdfButtons.set(key,btn);row.append(btn);
     btn.onclick=async()=>{
      if(settled||loading||!check.checked)return;
      if((key==="bol"||key==="pod")&&!photosReady){message.textContent="Proof photos are not ready.";return;}
      const v=revision;loading++;send.disabled=true;btn.disabled=true;message.textContent="Preparing "+label+"…";
      try{
       const data=await request("/api/send-document-package",token,{quote_id:quoteId,preview_document:key,...(key==="invoice"?{}:{photo_ids:photoIds})});
       if(settled||revision!==v)return;
       hidePdf();const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
       const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));urls.add(url);
       previewTitle.textContent=label;preview.hidden=false;dialog.classList.add("mg-review-expanded");
       if(window.MGPdfPreview)window.MGPdfPreview.show(host,{url,title:label});else{const link=node("a","Open PDF");link.href=url;link.target="_blank";link.rel="noopener noreferrer";host.append(link);}
       preview.scrollIntoView({block:"nearest"});message.textContent="PDF preview ready. Only selected items will be sent.";
      }catch(e){if(!settled)message.textContent=e.message;}
      finally{loading--;btn.disabled=!check.checked;send.disabled=!ready||loading>0;}
     };
    }
    selection.append(row);
   }
   content.append(selection,evidence,subject,emailDetails,preview);
   message.textContent="Loading saved proof photos…";
   try{
    const all=await window.MGProofPhotos.list(quoteId,token);
    if(settled)return result;
    window.MGProofPhotos.mount(photoHost,all,{selectable:true,onChange:ids=>{photoIds=ids;revision++;hidePdf();},documentKind:"bol"});
    photosReady=true;
    evidence.append(node("p","Selected delivery photos and signatures are included in POD; selected pickup and delivery evidence is included in BOL."));
   }catch(e){if(settled)return result;photoHost.textContent="Unable to load proof photos. You can still send invoice or Google review only.";}
   await refreshEmail();
  }else{
   const invalidation=[];
   const types=kind==="pod"?[["pod","Proof of Delivery PDF"]]:kind==="bol"?[["bol","BOL + proof photos"]]:[["invoice","Invoice PDF"],["bol","BOL + proof photos"],["label","Delivery label PDF"]];
   message.textContent="Checking email recipients…";
   try {
    const envelope=await request("/api/send-document-package",token,{quote_id:quoteId,to_email:recipient,preview_email:true,bol_only:kind==="bol",pod_only:kind==="pod",copy_dispatch:copyDispatch});
    if(settled)return result;
    to.textContent="To: "+envelope.to.join(", ");cc.textContent="CC: "+(envelope.cc?.join(", ")||"None");
    content.append(node("p","Subject: "+envelope.subject));
    const allPhotos=await window.MGProofPhotos.list(quoteId,token);
    const photos=kind==="pod"?allPhotos.filter(p=>["delivery_photo","delivery_signature"].includes(p.type)):allPhotos;
    if(settled)return result;
    const photoPanel=node("div");photoPanel.append(node("h3",kind==="pod"?"POD evidence selection":"BOL photo selection"));
    const photoHost=node("div");photoPanel.append(photoHost);content.append(photoPanel);
    const invalidateBol=invalidation;
    window.MGProofPhotos.mount(photoHost,photos,{selectable:true,photoIds:initialPhotoIds,documentKind:kind,onChange:ids=>{photoIds=ids;invalidateBol.forEach(reset=>reset());}});
    ready=true;send.disabled=false;message.textContent="Select Preview to view a document without saving it."

   } catch(e){if(!settled)message.textContent=e.message;return result;}
   // Keep the generated PDF in memory for the lifetime of this review.
   // Display inline by default; saving a local file is a separate explicit action.
   const cache=new Map(),buttons=new Map();
   let selected=null;
   const preview=node("section","","mg-review-preview");preview.hidden=true;
   const head=node("div","","mg-review-preview-head");
   const previewTitle=node("strong","","mg-review-preview-title");
   const tools=node("div","","mg-review-preview-tools");
   const openTab=node("a","Open in tab");openTab.target="_blank";openTab.rel="noopener noreferrer";
   const download=node("a","Download PDF");
   const closePreview=node("button","Close Preview");closePreview.type="button";
   tools.append(openTab,download,closePreview);head.append(previewTitle,tools);
   const frameHost=node("div");
   releasePreview=()=>window.MGPdfPreview.dispose(frameHost);
   const hint=node("p","Scroll through the PDF here. On mobile, use + or − to zoom. Opening in a tab or downloading is optional.");
   preview.append(head,frameHost,hint);
   function hidePreview(){
    releasePreview();selected=null;preview.hidden=true;frameHost.replaceChildren();
    openTab.removeAttribute("href");download.removeAttribute("href");download.removeAttribute("download");
    dialog.classList.remove("mg-review-expanded");
    buttons.forEach(b=>b.setAttribute("aria-pressed","false"));
   }
   closePreview.onclick=()=>{const prior=selected;hidePreview();buttons.get(prior)?.focus();message.textContent="Select another document or send when ready.";};
   function showPreview(type,label,item){
    if(settled)return;
    selected=type;preview.hidden=false;dialog.classList.add("mg-review-expanded");
    previewTitle.textContent=label;
    window.MGPdfPreview.show(frameHost,{url:item.url,title:label+" inline preview"});
    openTab.href=item.url;download.href=item.url;download.download=item.filename;
    buttons.forEach((b,key)=>b.setAttribute("aria-pressed",String(key===type)));
    message.textContent=type==="pod"?"POD preview · "+item.photos+" proof items included.":type==="bol"?"BOL preview · "+item.photos+" photos included.":"Preview ready. No file needs to be saved.";
    preview.scrollIntoView({block:"nearest"});
   }
   function removeCached(type){
    const item=cache.get(type);
    if(selected===type)hidePreview();
    if(item){URL.revokeObjectURL(item.url);urls.delete(item.url);cache.delete(type);}
   }
   for(const [type,label] of types){
    const row=node("div","","mg-review-file");row.append(node("span",label));
    const btn=node("button","Preview");btn.type="button";btn.setAttribute("aria-pressed","false");row.append(btn);content.append(row);buttons.set(type,btn);
    let version=0;
    if(type==="bol"||type==="pod")invalidation.push(()=>{version++;removeCached(type);});
    btn.onclick=async()=>{
     if(loading||settled)return;
     const existing=cache.get(type);
     if(existing){showPreview(type,label,existing);return;}
     const requestVersion=version;loading++;send.disabled=true;btn.disabled=true;btn.textContent="Loading…";message.textContent="Preparing "+label+"…";
     try{
      const data=await request("/api/send-document-package",token,{quote_id:quoteId,preview_document:type,...((type==="bol"||type==="pod")?{photo_ids:photoIds}:{})});
      if(settled||requestVersion!==version)return;
      const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));urls.add(url);
      const item={url,filename:data.filename||"MG-Express-document.pdf",photos:data.photos||0};
      cache.set(type,item);showPreview(type,label,item);
     }catch(e){if(!settled)message.textContent=e.message;}
     finally{loading--;btn.disabled=false;btn.textContent="Preview";send.disabled=!ready||loading>0;}
    };
   }
   content.append(preview);
  }
  return result;
 }
 window.MGDocumentReview={review};
})();
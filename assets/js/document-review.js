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
 async function review({quoteId,token,recipient,kind,initialPhotoIds}){
  if(active)return false;
  active=true;
  const dialog=node("dialog","","mg-doc-review");
  const style=node("style");
  style.textContent=".mg-doc-review{width:min(92vw,600px);max-height:86vh;overflow:auto;box-sizing:border-box;border:1px solid #345b7b;border-radius:12px;background:#161b23!important;color:#f5faff!important;padding:20px;font:15px system-ui,sans-serif!important}.mg-doc-review::backdrop{background:rgba(0,0,0,.7)}.mg-doc-review h2{margin:0 0 12px;color:#f5faff!important;font:700 20px system-ui,sans-serif!important}.mg-doc-review p{font:14px/1.5 system-ui,sans-serif;color:#b8c7d8!important;overflow-wrap:anywhere}.mg-doc-review .mg-review-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.mg-doc-review button,.mg-doc-review a{display:inline-flex!important;align-items:center;justify-content:center;min-height:40px;padding:8px 12px!important;border:1px solid #345b7b!important;border-radius:8px!important;background:#142b39!important;background-image:none!important;box-shadow:none!important;color:#38bdf8!important;text-decoration:none!important;cursor:pointer;font:650 14px system-ui,sans-serif!important}.mg-doc-review button:disabled{opacity:.5!important;cursor:not-allowed}.mg-doc-review iframe{width:100%;height:340px;border:1px solid #345b7b;background:white;border-radius:6px}.mg-doc-review pre{white-space:pre-wrap;font:13px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}.mg-doc-review .mg-review-file{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;border:1px solid #34434c;border-radius:8px;padding:10px;margin:8px 0}.mg-doc-review .mg-review-file span{font:600 14px system-ui,sans-serif;color:#f5faff!important}";
  const title=node("h2","Preview & Send");
  const to=node("p","To: "+recipient);
  const cc=node("p","Checking automatic CC…");
  const notice=node("p","Nothing has been sent. Review the email or open each PDF before confirming.");
  const content=node("div");
  const message=node("p");message.setAttribute("role","status");
  const actions=node("div","","mg-review-actions");
  const cancel=node("button","Back");cancel.type="button";
  const send=node("button","Send Email");send.type="button";send.disabled=true;
  actions.append(cancel,send);dialog.append(style,title,to,cc,notice,content,message,actions);document.body.append(dialog);
  const urls=[];
  let settled=false,ready=false,loading=0,photoIds;
  function finish(value){if(settled)return;settled=true;dialog.close();dialog.remove();active=false;for(const url of urls)setTimeout(()=>URL.revokeObjectURL(url),60000);return value;}
  const result=new Promise(resolve=>{
   cancel.onclick=()=>resolve(finish(false));
   dialog.addEventListener("cancel",e=>{e.preventDefault();resolve(finish(false));});
   send.onclick=()=>{if(ready&&loading===0)resolve(finish(kind==="invoice"?true:{photoIds:[...photoIds]}));};
  });
  dialog.showModal();
  if(kind==="invoice"){
   message.textContent="Preparing invoice email preview…";
   try{
    const data=await request("/api/send-invoice-email",token,{quote_id:quoteId,to_email:recipient,preview_email:true});
    if(settled)return result;
    to.textContent="To: "+data.to.join(", ");cc.textContent="CC: "+(data.cc?.join(", ")||"Copy address already included");
    content.append(node("p","Subject: "+data.subject));
    // Sandbox the exact email body; no script, network, forms or navigation.
    const frame=node("iframe");frame.setAttribute("sandbox","");frame.title="Outgoing invoice email preview";frame.tabIndex=-1;frame.style.pointerEvents="none";
    frame.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">'+data.html;
    content.append(frame);
    const details=node("details");details.append(node("summary","Plain-text email"),node("pre",data.text));content.append(details);
    message.textContent="This standalone invoice email contains payment information; it does not attach a PDF.";
    ready=true;send.disabled=false;
   }catch(e){if(!settled)message.textContent=e.message;}
  }else{
   const invalidation=[];
   const types=kind==="bol"?[["bol","BOL + proof photos"]]:[["invoice","Invoice PDF"],["bol","BOL + proof photos"],["label","Delivery label PDF"]];
   message.textContent="Checking email recipients…";
   try {
    const envelope=await request("/api/send-document-package",token,{quote_id:quoteId,to_email:recipient,preview_email:true,bol_only:kind==="bol"});
    if(settled)return result;
    to.textContent="To: "+envelope.to.join(", ");cc.textContent="CC: "+(envelope.cc?.join(", ")||"Copy address already included");
    content.append(node("p","Subject: "+envelope.subject));
    const photos=await window.MGProofPhotos.list(quoteId,token);
    if(settled)return result;
    const photoPanel=node("div");photoPanel.append(node("h3","BOL photo selection"));
    const photoHost=node("div");photoPanel.append(photoHost);content.append(photoPanel);
    const invalidateBol=invalidation;
    window.MGProofPhotos.mount(photoHost,photos,{selectable:true,photoIds:initialPhotoIds,onChange:ids=>{photoIds=ids;invalidateBol.forEach(reset=>reset());}});
    ready=true;send.disabled=false;message.textContent="Open any PDF to review it before sending.";

   } catch(e){if(!settled)message.textContent=e.message;return result;}
   const opened=new Set();
   for(const [type,label] of types){
    const row=node("div","","mg-review-file");row.append(node("span",label));const btn=node("button","Open PDF");btn.type="button";row.append(btn);content.append(row);
    let link=null,photoInfo=null,version=0;
    if(type==="bol")invalidation.push(()=>{version++;if(link){link.remove();link=null;}if(photoInfo){photoInfo.remove();photoInfo=null;}if(!btn.isConnected)row.append(btn);opened.delete(type);});
    btn.onclick=async()=>{
     if(loading||settled)return;
     const requestVersion=version;loading++;send.disabled=true;btn.disabled=true;message.textContent="Preparing "+label+"…";
     try{
      const data=await request("/api/send-document-package",token,{quote_id:quoteId,preview_document:type,...(type==="bol"?{photo_ids:photoIds}:{})});
      if(settled||requestVersion!==version)return;
      const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));urls.push(url);
      link=node("a","View / save PDF");link.href=url;link.target="_blank";link.rel="noopener";link.download=data.filename;row.replaceChild(link,btn);
      link.onclick=()=>{opened.add(type);message.textContent=opened.size===types.length?"All PDF links opened. Confirm Send Email when ready.":"You can open any remaining documents before sending.";};
      if(type==="bol"){photoInfo=node("span",data.photos+" photos loaded");row.append(photoInfo);}
      message.textContent="Tap View / save PDF to inspect the generated document.";
     }catch(e){if(!settled)message.textContent=e.message;}
     finally{loading--;btn.disabled=false;send.disabled=!ready||loading>0;}
    };
   }
  }
  return result;
 }
 window.MGDocumentReview={review};
})();
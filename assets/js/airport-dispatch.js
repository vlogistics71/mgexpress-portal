(() => {
"use strict";
const endpoint="/.netlify/functions/airport-documents";
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const kinds={awb:"Air waybill / shipping document",release:"Cargo release / pickup authorization",customs:"Customs clearance confirmation",charges:"Proof applicable cargo charges are settled",other:"Additional document"};
const checks={facility:"Correct pickup facility confirmed",ready:"Shipment is available for collection",authorization:"Carrier confirms MG Express / assigned driver is authorized",driver_documents:"Driver document and identification requirements confirmed",awb:"Air waybill / shipping document verified",release:"Cargo release / delivery order verified",customs:"Customs release confirmed",charges:"Applicable airline / handling charges settled or not applicable"};
async function api(quoteId,action,extra={},download=false){
 const token=await window.mgDeliveryBridge.accessToken();
 const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({quote_id:quoteId,action,...extra}),cache:"no-store"});
 if(download&&r.ok)return r.blob();
 const data=await r.json();
 if(!r.ok||!data.ok)throw Error(data.error||"Airport document service unavailable.");
 return data;
}
async function open(job){
 if(document.getElementById("mg-airport-dialog"))return;
 const d=el("dialog");d.id="mg-airport-dialog";d.setAttribute("aria-label","Airport pickup documents");d.style.cssText="max-width:min(680px,94vw);width:100%;max-height:90vh;overflow:auto;padding:18px;border:1px solid #34536b;border-radius:14px;background:#151b25;color:#f5faff;font:15px/1.45 system-ui";
 const style=el("style");style.textContent="#mg-airport-dialog::backdrop{background:#0009}#mg-airport-dialog button{padding:9px 13px;margin:5px 0;border:1px solid #34536b;border-radius:8px;background:#23384a;color:#f5faff;font:600 14px system-ui;cursor:pointer}#mg-airport-dialog button:disabled{opacity:.5;cursor:not-allowed}#mg-airport-dialog label{display:flex;align-items:flex-start;gap:9px;margin:9px 0}#mg-airport-dialog input[type=checkbox]{flex:none;width:19px;height:19px;accent-color:#38bdf8}#mg-airport-dialog textarea{display:block;width:100%;box-sizing:border-box;border:1px solid #34536b;border-radius:8px;background:#0f1520;color:#f5faff;padding:9px;font:inherit}#mg-airport-dialog section{border-top:1px solid #34536b;padding:10px 0}#mg-airport-dialog h3{margin:6px 0}#mg-airport-dialog p{margin:7px 0;overflow-wrap:anywhere}";
 const heading=el("h2","Airport pickup");heading.style.margin="0";
 const close=el("button","Close");close.type="button";close.onclick=()=>d.close();d.addEventListener("close",()=>d.remove(),{once:true});
 const msg=el("p","Loading airport document status…");msg.setAttribute("role","status");
 const body=el("div");d.append(style,heading,close,msg,body);document.body.append(d);d.showModal();
 async function refresh(){
  const data=await api(job.id,"status");if(!d.isConnected)return;
  body.replaceChildren();msg.textContent=data.verified_at?"Release verified by dispatch":"Dispatch verification required";
  body.append(el("p","Shipment origin: "+data.origin));
  const docSection=el("section");docSection.append(el("h3","Received documents"));
  const closed=["cancelled","canceled","completed","delivered","closed"].includes(String(job.status||"").toLowerCase());
  const locked=Boolean(data.verified_at||job.assigned_driver_id||closed);
  const share=[];
  for(const doc of data.documents||[]){
   const row=el("div");row.append(el("p",kinds[doc.kind]+" — "+(doc.state==="ready"?"Received":"Pending upload")));
   if(doc.state==="ready"){
    const download=el("button","Download for review");download.type="button";
    download.onclick=async()=>{download.disabled=true;try{
      const blob=await api(job.id,"download",{document_id:doc.id},true);
      const url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download="MG-Express-"+doc.kind+({"application/pdf":".pdf","image/jpeg":".jpg","image/png":".png"}[doc.mime]||"");a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    }catch(e){msg.textContent=e.message;}finally{download.disabled=false;}};
    row.append(download);
    if(!locked&&doc.kind!=="charges"){
     const label=el("label"),input=el("input");input.type="checkbox";input.checked=doc.driver_visible===true;
     label.append(input,el("span","Allow assigned driver to download this document after verification"));row.append(label);share.push({id:doc.id,input});
    }else if(doc.driver_visible)row.append(el("p","Shared with assigned driver"));
   }
   docSection.append(row);
  }
  if(!data.documents?.length)docSection.append(el("p","No documents received yet."));
  body.append(docSection);
  if(locked){if(data.verified_at)body.append(el("p","Verification notes: "+String(data.verification?.note||"")));return;}
  const request=el("section");request.append(el("h3","Request customer documents"));
  const defaults=data.origin==="international"||data.origin==="unknown"?["awb","release","customs","charges"]:["awb","release"];
  const options=Object.entries(kinds).map(([key,label])=>{const line=el("label"),input=el("input");input.type="checkbox";input.checked=defaults.includes(key);line.append(input,el("span",label));request.append(line);return {key,input};});
  request.append(el("p","The email will go to the saved customer email. A new link replaces the previous link and expires in 72 hours."));
  const send=el("button","Email secure upload link");send.type="button";request.append(send);
  send.onclick=async()=>{const selected=options.filter(o=>o.input.checked).map(o=>o.key);if(!selected.length){msg.textContent="Select documents first.";return;}if(!confirm("Send an airport document request to "+String(job.customer_email||"the saved customer email")+"?"))return;send.disabled=true;try{const result=await api(job.id,"request",{kinds:selected});msg.textContent="Document request accepted for "+result.sent_to+".";}catch(e){msg.textContent=e.message;}finally{send.disabled=false;}};
  body.append(request);
  const review=el("section");review.append(el("h3","Dispatch release checklist"));
  const keys=["facility","ready","authorization","driver_documents",...(["international","unknown"].includes(data.origin)?["awb","release","customs","charges"]:[])];
  const inputs=keys.map(key=>{const label=el("label"),input=el("input");input.type="checkbox";label.append(input,el("span",checks[key]));review.append(label);return {key,input};});
  review.append(el("p","Confirm each item using the carrier, broker or reviewed documents. Record any not-applicable reasons; customer statements alone are not verification."));
  const notes=el("textarea");notes.rows=4;notes.maxLength=2000;notes.placeholder="Carrier contact, clearance confirmation and verification notes";notes.setAttribute("aria-label","Verification notes");review.append(notes);
  const verify=el("button","Verify release for dispatch");verify.type="button";verify.disabled=true;
  const sync=()=>verify.disabled=!inputs.every(x=>x.input.checked)||notes.value.trim().length<10;
  inputs.forEach(x=>x.input.onchange=sync);notes.oninput=sync;
  verify.onclick=async()=>{if(!confirm("Confirm shipment release for local pickup? Only selected documents will be shared with the assigned driver."))return;verify.disabled=true;send.disabled=true;try{
   await api(job.id,"verify",{checklist:Object.fromEntries(inputs.map(x=>[x.key,x.input.checked])),note:notes.value.trim(),share_ids:share.filter(x=>x.input.checked).map(x=>x.id)});
   await refresh();window.mgDeliveryBridge.refresh(job.id);
  }catch(e){msg.textContent=e.message;sync();send.disabled=false;}};
  review.append(verify);body.append(review);
 }
 try{await refresh();}catch(e){msg.textContent=e.message;}
}
window.MGAirportDocuments={open};
})();
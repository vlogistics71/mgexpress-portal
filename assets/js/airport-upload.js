(() => {
"use strict";
const token=location.hash.slice(1);
history.replaceState(null,"",location.pathname);
const root=document.getElementById("documents"),status=document.getElementById("status");
async function api(action,extra={}){
 const r=await fetch("/.netlify/functions/airport-documents",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,token,...extra}),cache:"no-store"});
 const data=await r.json();
 if(!r.ok||!data.ok)throw Error(data.error||"Unable to submit document.");
 return data;
}
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
function base64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.readAsDataURL(file);});}
async function refresh(){
 const data=await api("customer_status");
 root.replaceChildren();
 status.textContent=data.requested.every(x=>x.received)?"All requested files received. Dispatch will verify them before pickup.":"Select the requested documents below.";
 for(const item of data.requested){
  const box=el("section");box.append(el("h2",item.label));
  if(item.received||item.pending){box.append(el("p",item.received?"Received — awaiting dispatch review.":"Upload pending — contact dispatch if this persists."));root.append(box);continue;}
  const file=el("input");file.type="file";file.accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";file.setAttribute("aria-label",item.label);
  const button=el("button","Upload document");button.type="button";button.disabled=true;
  const msg=el("p");msg.setAttribute("role","status");
  file.onchange=()=>{button.disabled=!file.files?.length;};
  button.onclick=async()=>{
   const f=file.files?.[0];if(!f)return;
   if(f.size>2097152||!["application/pdf","image/jpeg","image/png"].includes(f.type)){msg.textContent="Choose a PDF, JPEG or PNG up to 2 MB.";return;}
   button.disabled=true;file.disabled=true;msg.textContent="Uploading…";
   try{await api("upload",{kind:item.kind,mime:f.type,content:await base64(f)});await refresh();}
   catch(e){msg.textContent=e.message;button.disabled=false;file.disabled=false;}
  };
  box.append(file,button,msg);root.append(box);
 }
}
if(!/^[a-f0-9]{64}$/.test(token)){status.textContent="Invalid upload link. Contact MG Express.";}
else refresh().catch(e=>status.textContent=e.message);
})();
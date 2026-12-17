/* Staff-only photo gallery. No storage writes or deletion. */
(() => {
 "use strict";
 function el(tag,text){const n=document.createElement(tag);if(text)n.textContent=text;return n;}
 async function list(quoteId,token){
  const response=await fetch("/api/send-document-package",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({quote_id:quoteId,preview_photos:true})});
  const data=await response.json();
  if(!response.ok||!data.ok||!Array.isArray(data.photos))throw Error(data.error||"Unable to load proof photos.");
  return data.photos;
 }
 function mount(host,photos,{selectable=false,photoIds,onChange,documentKind="bol"}={}){
  const documentLabel=documentKind==="pod"?"POD":"BOL";
  host.replaceChildren();
  const selected=new Set(Array.isArray(photoIds)?photoIds:photos.map(p=>p.id));
  const allowed=new Set(photos.map(p=>p.id));
  for(const id of selected)if(!allowed.has(id))selected.delete(id);
  const grid=el("div");grid.className="mg-proof-gallery";
  const summary=el("p");summary.className="mg-proof-caption mg-proof-screen";
  function report(){summary.textContent=selectable?selected.size+" of "+photos.length+" proof items included in this "+documentLabel+". Originals remain saved.":photos.length+" saved proof item"+(photos.length===1?"":"s")+".";
   host.classList.toggle("mg-proof-none-selected",selectable&&selected.size===0);onChange?.([...selected]);}
  if(!photos.length){host.append(el("p","No saved proof photos for this job."));report();return {ids:()=>[...selected]};}
  host.append(summary,grid);
  for(const photo of photos){
   const card=el("div");card.className="mg-proof-card";
   const title=el("strong",photo.type==="delivery_signature"?"Customer signature":photo.type==="pickup_photo"?"Pickup photo":"Delivery photo");card.append(title);
   const caption=el("p",photo.at?new Date(photo.at).toLocaleString("en-US",{timeZone:"America/Denver"})+" MT":"Upload time not recorded");caption.className="mg-proof-caption";
   const slot=el("div");slot.className="mg-proof-image-slot";
   if(photo.path){
    const img=el("img");img.alt=title.textContent;img.loading="lazy";
    const link=el("a");link.target="_blank";link.rel="noopener noreferrer";link.title="Open full-size photo";link.append(img);slot.append(link);
    const unavailable=()=>{slot.replaceChildren(el("p","Photo could not be loaded."));};
    img.onerror=unavailable;
    Promise.resolve(window.mgSupabase.storage.from(photo.bucket).createSignedUrl(photo.path,600)).then(({data,error})=>{if(error||!data?.signedUrl)unavailable();else{link.href=data.signedUrl;img.src=data.signedUrl;}}).catch(unavailable);
   }else slot.append(el("p",photo.note||"Photo unavailable."));
   card.append(slot,caption);
   if(selectable){
    const label=el("label");label.className="mg-proof-select mg-proof-screen";
    const check=el("input");check.type="checkbox";check.checked=selected.has(photo.id);check.setAttribute("aria-label","Include "+title.textContent+" in "+documentLabel);label.append(check,el("span","Include in "+documentLabel));
    card.classList.toggle("mg-proof-excluded",!check.checked);
    check.onchange=()=>{if(check.checked)selected.add(photo.id);else selected.delete(photo.id);card.classList.toggle("mg-proof-excluded",!check.checked);report();};
    card.append(label);
   }
   grid.append(card);
  }
  report();
  return {ids:()=>[...selected]};
 }
 window.MGProofPhotos={list,mount};
})();
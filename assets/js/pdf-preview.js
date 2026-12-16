/* Client-side PDF preview for browsers without a reliable embedded viewer.
 * The authenticated PDF remains local to the browser; no document is uploaded.
 * Only the pinned renderer and its static supporting assets are loaded from CDN.
 */
(() => {
  "use strict";
  const base="https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/";
  const sessions=new WeakMap();
  let library;
  function loadLibrary(){
    if(!library)library=import(base+"legacy/build/pdf.min.mjs").then(pdf=>{
      pdf.GlobalWorkerOptions.workerSrc=base+"legacy/build/pdf.worker.min.mjs";
      return pdf;
    }).catch(error=>{library=null;throw error;});
    return library;
  }
  function element(tag,cls,text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    return node;
  }
  function dispose(host){
    const session=sessions.get(host);
    if(!session)return;
    sessions.delete(host);
    session.closed=true;
    session.observer?.disconnect();
    session.tasks.forEach(task=>{try{task.cancel();}catch(_){}});
    if(session.loadingTask)Promise.resolve(session.loadingTask.destroy()).catch(()=>{});
    session.canvases.forEach(canvas=>{canvas.width=0;canvas.height=0;});
  }
  function prefersCanvas(){
    return navigator.pdfViewerEnabled===false ||
      window.matchMedia("(max-width: 800px), (pointer: coarse)").matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent||"");
  }
  function show(host,{url,title="PDF preview",forceCanvas=false}){
    dispose(host);
    if(!forceCanvas&&!prefersCanvas()){
      const frame=element("iframe","mg-review-pdf");
      frame.title=title;frame.src=url+"#toolbar=0&navpanes=0&view=FitH";
      host.replaceChildren(frame);
      return;
    }
    const session={closed:false,tasks:new Set(),canvases:new Set(),loadingTask:null,observer:null};
    sessions.set(host,session);
    const alive=()=>!session.closed&&sessions.get(host)===session&&host.isConnected;
    const view=element("section","mg-pdf-viewer");
    view.setAttribute("aria-label",title);
    const toolbar=element("div","mg-pdf-toolbar");
    const count=element("span","mg-pdf-count","Loading PDF…");
    count.setAttribute("role","status");
    const controls=element("div","mg-pdf-controls");
    function button(label,aria,action){
      const b=element("button","mg-pdf-button",label);b.type="button";
      b.setAttribute("aria-label",aria);b.onclick=action;return b;
    }
    let zoom=1;
    const minus=button("−","Zoom out",()=>setZoom(zoom-.25));
    const fit=button("Fit","Fit to width",()=>setZoom(1));
    const plus=button("+","Zoom in",()=>setZoom(zoom+.25));
    controls.append(minus,fit,plus);toolbar.append(count,controls);
    const scroller=element("div","mg-pdf-scroll");
    const pages=element("div","mg-pdf-pages");
    scroller.append(pages);view.append(toolbar,scroller);host.replaceChildren(view);
    function setZoom(value){
      zoom=Math.max(1,Math.min(2.5,value));
      pages.style.width=(zoom*100)+"%";
      minus.disabled=zoom<=1;plus.disabled=zoom>=2.5;
      fit.textContent=zoom===1?"Fit":Math.round(zoom*100)+"%";
    }
    setZoom(1);
    function failure(){
      if(!alive())return;
      dispose(host);
      const box=element("div","mg-pdf-error");
      box.append(element("p","","Could not display this PDF here. You can retry, open the original PDF or download it."));
      const retry=button("Retry Preview","Retry PDF preview",()=>show(host,{url,title,forceCanvas:true}));
      const open=element("a","mg-pdf-button","Open PDF");open.href=url;open.target="_blank";open.rel="noopener noreferrer";
      box.append(retry,open);host.replaceChildren(box);
    }
    async function initialize(){
      try{
        const pdfjs=await loadLibrary();
        if(!alive())return;
        // Reading the existing blob URL does not request another server-generated PDF.
        const response=await fetch(url);
        if(!response.ok)throw Error("PDF unavailable");
        const data=new Uint8Array(await response.arrayBuffer());
        if(!alive())return;
        session.loadingTask=pdfjs.getDocument({data,isEvalSupported:false,enableXfa:false,
          standardFontDataUrl:base+"standard_fonts/",cMapUrl:base+"cmaps/",cMapPacked:true,
          wasmUrl:base+"wasm/",useSystemFonts:true});
        const doc=await session.loadingTask.promise;
        if(!alive())return;
        count.textContent=doc.numPages+" page"+(doc.numPages===1?"":"s");
        const entries=[];
        // Create page placeholders; fetch/render only pages approaching the viewport.
        for(let n=1;n<=doc.numPages;n++){
          const page=await doc.getPage(n);
          if(!alive())return;
          const size=page.getViewport({scale:1});
          const slot=element("div","mg-pdf-page");
          slot.style.aspectRatio=size.width+" / "+size.height;
          slot.setAttribute("aria-label","Page "+n+" of "+doc.numPages);
          slot.append(element("span","mg-pdf-placeholder","Page "+n));
          pages.append(slot);entries.push({page,slot,size,rendered:false,busy:false});
        }
        let queue=Promise.resolve();
        function schedule(entry){
          if(entry.rendered||entry.busy||!alive())return;
          entry.busy=true;
          queue=queue.then(async()=>{
            if(!alive())return;
            const {page,slot,size}=entry;
            // Bound pixel allocation on phones while leaving enough detail for zoom.
            const width=Math.min(1800,Math.max(900,Math.round((host.clientWidth||360)*Math.min(window.devicePixelRatio||1,2)*1.35)));
            const scale=Math.min(width/size.width,Math.sqrt(3000000/(size.width*size.height)));
            const viewport=page.getViewport({scale});
            const canvas=element("canvas","mg-pdf-canvas");
            canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
            canvas.setAttribute("role","img");canvas.setAttribute("aria-label",slot.getAttribute("aria-label"));
            session.canvases.add(canvas);
            let task;
            try{
              const ctx=canvas.getContext("2d",{alpha:false});
              if(!ctx)throw Error("Canvas unavailable");
              task=page.render({canvas,canvasContext:ctx,viewport});
              session.tasks.add(task);await task.promise;
              if(!alive()){canvas.width=canvas.height=0;return;}
              slot.replaceChildren(canvas);entry.rendered=true;
            }catch(error){
              canvas.width=canvas.height=0;session.canvases.delete(canvas);
              if(alive()){
                const retry=button("Retry page","Retry "+slot.getAttribute("aria-label"),()=>schedule(entry));
                slot.replaceChildren(element("span","mg-pdf-placeholder","Page could not render."),retry);
              }
            }finally{
              if(task)session.tasks.delete(task);
              entry.busy=false;
              if(alive())try{page.cleanup();}catch(_){}
            }
          }).catch(()=>{entry.busy=false;if(alive())failure();});
        }
        if("IntersectionObserver" in window){
          const bySlot=new Map(entries.map(e=>[e.slot,e]));
          session.observer=new IntersectionObserver(items=>{
            for(const item of items)if(item.isIntersecting)schedule(bySlot.get(item.target));
          },{rootMargin:"450px 0px"});
          entries.forEach(e=>session.observer.observe(e.slot));
        }else entries.forEach(schedule);
        if(entries.length)schedule(entries[0]);
      }catch(error){failure();}
    }
    initialize();
  }
  const style=element("style");
  style.textContent=`
    .mg-pdf-viewer{min-width:0;width:100%;color:#dcebff;background:#111720;box-sizing:border-box}
    .mg-pdf-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:9px;background:#161b23;border-bottom:1px solid #345b7b}
    .mg-pdf-count{font:600 13px system-ui,sans-serif!important;color:#dcebff!important;-webkit-text-fill-color:#dcebff!important}
    .mg-pdf-controls{display:flex;gap:6px;align-items:center}
    .mg-pdf-viewer .mg-pdf-button,.mg-pdf-error .mg-pdf-button{box-sizing:border-box!important;display:inline-flex!important;align-items:center;justify-content:center;min-height:36px!important;min-width:38px!important;margin:0!important;padding:6px 9px!important;background:#142b39!important;background-image:none!important;color:#38bdf8!important;-webkit-text-fill-color:#38bdf8!important;border:1px solid #345b7b!important;border-radius:7px!important;box-shadow:none!important;text-decoration:none!important;font:650 13px system-ui,sans-serif!important;cursor:pointer}
    .mg-pdf-viewer button:disabled{opacity:.45!important;cursor:default}
    .mg-pdf-scroll{overflow-x:auto;max-width:100%;padding:6px;box-sizing:border-box;overscroll-behavior-x:contain}
    .mg-pdf-pages{display:flex;flex-direction:column;gap:8px;width:100%;max-width:none;min-width:0}
    .mg-pdf-page{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:auto;background:#fff;color:#334155;box-shadow:0 2px 8px #0004;overflow:hidden}
    .mg-pdf-page canvas{display:block!important;width:100%!important;height:auto!important;max-width:none!important;background:#fff}
    .mg-pdf-placeholder{font:14px system-ui,sans-serif!important;color:#334155!important;-webkit-text-fill-color:#334155!important}
    .mg-pdf-error{padding:12px}.mg-pdf-error .mg-pdf-button{margin-right:8px!important}
    @media print{.mg-pdf-toolbar{display:none!important}.mg-pdf-scroll{overflow:visible!important}.mg-pdf-pages{width:100%!important}}
  `;
  document.head.append(style);
  window.MGPdfPreview={show,dispose,prefersCanvas};
})();
(() => {
"use strict";
// Only the registered market screens use this bootstrap. Never bypass authentication.
const pages=Object.freeze({
 "/markets.html":"markets.js",
 "/market-directory.html":"market-directory.js",
 "/market-recruitment.html":"market-recruitment.js",
 "/market-pricing.html":"market-pricing.js",
 "/market-settings.html":"market-settings.js"
});
const page=pages[location.pathname];
if(!page)return;
const mobile=window.matchMedia("(max-width:720px), (hover:none) and (pointer:coarse)");
function enforce(){if(mobile.matches){location.replace("/dashboard.html");return false;}return true;}
mobile.addEventListener("change",enforce);
if(!enforce())return;
const preview=location.hostname.startsWith("deploy-preview-");
const status=document.getElementById("market-status")||document.getElementById("status");
const revision="20261227-market-settings-v1";
const sdk="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
function script(src){
 return new Promise((resolve,reject)=>{
  const tag=document.createElement("script");
  let settled=false;
  const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);tag.onload=null;tag.onerror=null;if(error){tag.remove();reject(error);}else resolve();};
  const timer=setTimeout(()=>finish(Error("Script load timed out.")),10000);
  tag.async=false;tag.src=src;tag.onload=()=>finish();tag.onerror=()=>finish(Error("Script could not be loaded."));
  document.head.appendChild(tag);
 });
}
async function initialize(){
 if(!preview){
  if(typeof window.supabase?.createClient!=="function"){
   try{await script(sdk);}catch{}
   if(typeof window.supabase?.createClient!=="function"){
    await script(sdk+"?mg-retry="+revision);
   }
  }
  if(typeof window.supabase?.createClient!=="function")throw Error("The Supabase library did not initialize.");
  if(!enforce())return;
  if(!window.mgSupabase){await script("/assets/js/config.js?v="+revision);}
  if(!window.mgSupabase){await script("/assets/js/config.js?v="+revision+"-retry");}
  if(!window.mgSupabase)throw Error("The dispatch configuration did not initialize.");
  if(!window.MG_AUTH?.requireDispatch)await script("/assets/js/auth.js?v="+revision);
  if(!window.MG_AUTH?.requireDispatch)throw Error("Dispatch sign-in did not initialize.");
 }
 if(!enforce())return;
 await script("/assets/js/"+page+"?v="+revision);
}
initialize().catch(error=>{
 if(!enforce())return;
 console.error("[Market bootstrap]",error);
 if(status){status.classList.add("error");status.textContent="Unable to initialize Market Management. Refresh the page or return to the dispatch dashboard.";const retry=document.createElement("button");retry.type="button";retry.textContent="Retry";retry.onclick=()=>location.reload();status.append(document.createTextNode(" "),retry);}
});
})();
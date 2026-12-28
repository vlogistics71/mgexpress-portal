"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("assets/js/market-bootstrap.js","utf8");
async function run({mobile=false,preview=false,failFirst=false,failAll=false,configFailure=false}={}){
 const loaded=[],redirects=[],status={classList:{add(){}},textContent:"",append(){}};
 const window={matchMedia:()=>({matches:mobile,addEventListener(){}})};
 const location={pathname:"/market-recruitment.html",hostname:preview?"deploy-preview-141--mgexportal.netlify.app":"portal.migenteexpress.com",replace:x=>redirects.push(x),reload(){}};
 const document={getElementById:()=>status,createTextNode:x=>x,createElement:()=>({remove(){}}),head:{appendChild(tag){
  loaded.push(tag.src);
  queueMicrotask(()=>{
   if(tag.src.includes("cdn.jsdelivr.net")){
    if(failAll||(failFirst&&loaded.length===1)){tag.onerror();return;}
    window.supabase={createClient(){}};
   }else if(tag.src.includes("/config.js")&&!configFailure)window.mgSupabase={};
   else if(tag.src.includes("/auth.js"))window.MG_AUTH={requireDispatch(){}};
   tag.onload();
  });
 }}};
 vm.runInNewContext(source,{window,document,location,setTimeout,clearTimeout,console:{error(){}}});
 await new Promise(resolve=>setImmediate(resolve));
 return {loaded,redirects,status:status.textContent};
}
test("loads SDK, config, auth, and page strictly in order",async()=>{const r=await run();assert.equal(r.loaded.length,4);assert.match(r.loaded[0],/supabase-js/);assert.match(r.loaded[1],/config\.js/);assert.match(r.loaded[2],/auth\.js/);assert.match(r.loaded[3],/market-recruitment\.js/);});
test("retries a failed SDK download",async()=>{const r=await run({failFirst:true});assert.equal(r.loaded.length,5);assert.match(r.loaded[1],/mg-retry/);assert.match(r.loaded[4],/market-recruitment\.js/);});
test("fails closed if the SDK never loads",async()=>{const r=await run({failAll:true});assert.equal(r.loaded.length,2);assert.match(r.status,/Unable to initialize/);});
test("does not start auth when config fails",async()=>{const r=await run({configFailure:true});assert.equal(r.loaded.length,3);assert.ok(r.loaded.every(s=>!s.includes("/auth.js")));assert.match(r.status,/Unable to initialize/);});
test("mobile redirects without loading any auth or page scripts",async()=>{const r=await run({mobile:true});assert.deepEqual(r.redirects,["/dashboard.html"]);assert.equal(r.loaded.length,0);});
test("preview only loads the isolated page script",async()=>{const r=await run({preview:true});assert.equal(r.loaded.length,1);assert.match(r.loaded[0],/market-recruitment\.js/);});
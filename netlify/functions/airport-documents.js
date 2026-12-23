"use strict";
const {randomBytes,randomUUID,createHash}=require("node:crypto");
const {requireDispatchAccess,loadQuoteById,supabaseRequest,sendResendEmail,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const BUCKET="airport-private-documents";
const KINDS={awb:"Air waybill / shipping document",release:"Cargo release / pickup authorization",customs:"Customs clearance confirmation",charges:"Proof applicable cargo charges are settled",other:"Additional document"};
const MAX=2097152;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN=/^[a-f0-9]{64}$/;
const hash=t=>createHash("sha256").update(t).digest("hex");
const fail=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const j=(status,body)=>toJsonResponse(status,body);
const patch=(path,value)=>supabaseRequest(path,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
const rpc=(name,value)=>supabaseRequest("rpc/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
const first=rows=>Array.isArray(rows)?rows[0]:null;
function parseFile(b){
 if(typeof b.content!=="string"||b.content.length>Math.ceil(MAX/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.content)||b.content.length%4!==0)throw fail("Invalid file or file exceeds 2 MB.");
 const bytes=Buffer.from(b.content,"base64");
 if(!bytes.length||bytes.length>MAX)throw fail("File must be 2 MB or smaller.");
 const mime=bytes.subarray(0,5).toString()==="%PDF-"?"application/pdf":bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?"image/png":bytes.subarray(0,3).equals(Buffer.from([255,216,255]))?"image/jpeg":null;
 if(!mime||mime!==b.mime)throw fail("Upload a PDF, JPEG or PNG with the correct file type.");
 return {bytes,mime};
}
function storage(path,method,bytes,mime){
 const url=String(process.env.SUPABASE_URL||"").replace(/\/$/,""),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw fail("Document storage unavailable.",503);
 if(!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(path))throw fail("Invalid storage path.");
 return fetch(url+"/storage/v1/object/"+(method==="GET"?"authenticated/":"")+BUCKET+"/"+path,{method,headers:{apikey:key,Authorization:"Bearer "+key,...(method==="POST"?{"Content-Type":mime,"x-upsert":"false"}:{})},...(method==="POST"?{body:bytes}:{})});
}
async function statusFor(id){
 const a=first(await supabaseRequest("airport_pickups?select=origin,verified_at,verification,token_expires_at,requested_kinds&quote_id=eq."+id));
 if(!a)throw fail("Airport pickup is not registered.",404);
 const docs=await supabaseRequest("airport_documents?select=id,kind,state,mime,size_bytes,created_at,driver_visible&quote_id=eq."+id+"&order=created_at.asc");
 return {...a,documents:docs||[]};
}
async function tokenRow(token){
 if(typeof token!=="string"||!TOKEN.test(token))throw fail("Invalid or expired upload link.",403);
 const a=first(await supabaseRequest("airport_pickups?select=quote_id,requested_kinds,token_expires_at,verified_at&token_hash=eq."+hash(token)));
 if(!a||a.verified_at||!a.token_expires_at||Date.parse(a.token_expires_at)<=Date.now())throw fail("Invalid or expired upload link. Contact MG Express for a new link.",403);
 const quote=await loadQuoteById(a.quote_id,"id,status");
 if(!quote||["cancelled","canceled","completed","delivered","closed"].includes(String(quote.status||"").toLowerCase()))throw fail("Upload link is no longer active.",403);
 return a;
}
const DRIVER_ORIGIN="https://drivers.migenteexpress.com";
async function driverAccess(event,quoteId){
 const auth=String(event.headers?.authorization||event.headers?.Authorization||"");
 if(!/^Bearer [^ ]+$/.test(auth)||!UUID.test(String(quoteId||"")))throw fail("Driver authentication required.",401);
 const url=String(process.env.SUPABASE_URL||"").replace(/\/$/,""),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw fail("Driver access unavailable.",503);
 const response=await fetch(url+"/auth/v1/user",{headers:{apikey:key,Authorization:auth}});
 if(!response.ok)throw fail("Invalid driver session.",401);
 const user=await response.json();
 if(!UUID.test(String(user.id||"")))throw fail("Invalid driver session.",401);
 const profile=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+user.id));
 const drivers=await supabaseRequest("drivers?select=id,active&auth_user_id=eq."+user.id+"&active=eq.true");
 const q=await loadQuoteById(quoteId,"id,assigned_driver_id,status");
 if(profile?.role!=="driver"||profile?.team_disabled_at||!q||!drivers?.some(d=>d.id===q.assigned_driver_id)||["cancelled","canceled","completed","delivered","closed"].includes(String(q.status||"").toLowerCase()))throw fail("Driver is not assigned to this active delivery.",403);
 const state=await statusFor(quoteId);
 if(!state.verified_at)throw fail("Airport release has not been verified.",409);
 return state.documents.filter(d=>d.state==="ready"&&d.driver_visible===true&&d.kind!=="charges");
}
async function downloadDocument(id,docId){
 if(!UUID.test(String(docId||"")))throw fail("Invalid document ID.");
 const doc=first(await supabaseRequest("airport_documents?select=kind,storage_path,mime,state&id=eq."+docId+"&quote_id=eq."+id));
 if(!doc||doc.state!=="ready")throw fail("Document not found.",404);
 const res=await storage(doc.storage_path,"GET");
 if(!res.ok)throw fail("Unable to retrieve document.",503);
 const bytes=Buffer.from(await res.arrayBuffer());
 if(bytes.length>MAX)throw fail("File too large.",413);
 const ext={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg"}[doc.mime];
 return {statusCode:200,headers:{"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=\"MG-Express-"+doc.kind+"."+ext+"\"","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"},isBase64Encoded:true,body:bytes.toString("base64")};
}
async function handle(event){
 try{
  if(event.httpMethod!=="POST")return j(405,{error:"Method not allowed."});
  if(process.env.AIRPORT_DOCUMENTS_ENABLED!=="true"||!isProductionRequest(event))return j(503,{error:"Airport document service is not enabled."});
  let b;try{b=JSON.parse(event.body||"{}");}catch{throw fail("Invalid request.");}
  if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.");
  if(b.action==="customer_status"||b.action==="upload"){
   const a=await tokenRow(b.token);
   if(b.action==="customer_status"){
    const docs=await supabaseRequest("airport_documents?select=kind,state&quote_id=eq."+a.quote_id);
    return j(200,{ok:true,requested:a.requested_kinds.map(k=>({kind:k,label:KINDS[k],received:docs.some(d=>d.kind===k&&d.state==="ready"),pending:docs.some(d=>d.kind===k&&d.state==="pending")}))});
   }
   if(!Object.hasOwn(KINDS,b.kind)||!a.requested_kinds.includes(b.kind))throw fail("Document type not requested.");
   const {bytes,mime}=parseFile(b),id=randomUUID();
   let reserved;
   try{reserved=first(await rpc("airport_reserve_document",{p_hash:hash(b.token),p_kind:b.kind,p_mime:mime,p_size:bytes.length,p_id:id}));}catch{throw fail("Upload link expired, or this document has already been submitted. Contact dispatch if replacement is needed.",409);}
   if(!reserved)throw fail("Upload could not be reserved.",409);
   try{
    const res=await storage(reserved.storage_path,"POST",bytes,mime);
    if(!res.ok)throw fail("Unable to save file.",503);
    const confirmed=await patch("airport_documents?id=eq."+id+"&state=eq.pending",{state:"ready"});
    if(!Array.isArray(confirmed)||confirmed.length!==1)throw fail("Upload could not be confirmed.",503);
   }catch(e){
    // Keep an uncertain reservation pending, never falsely confirm or allow verification.
    throw fail("Upload could not be confirmed. Contact dispatch; do not repeatedly submit.",503);
   }
   return j(200,{ok:true,kind:b.kind});
  }
  if(b.action==="driver_status"||b.action==="driver_download"){
   const docs=await driverAccess(event,b.quote_id);
   if(b.action==="driver_status")return j(200,{ok:true,documents:docs.map(({id,kind,mime})=>({id,kind,mime}))});
   if(!docs.some(d=>d.id===b.document_id))throw fail("Document not shared with this driver.",403);
   return await downloadDocument(b.quote_id,b.document_id);
  }
  const {user}=await requireDispatchAccess(event);
  const profile=first(await supabaseRequest("profiles?select=team_disabled_at&id=eq."+encodeURIComponent(user.id)));
  if(!profile||profile.team_disabled_at)throw fail("Dispatch access required.",403);
  if(typeof b.quote_id!=="string"||!UUID.test(b.quote_id))throw fail("Invalid job ID.");
  const id=b.quote_id,q=await loadQuoteById(id);
  if(!q)throw fail("Job not found.",404);
  const state=await statusFor(id);
  if(b.action==="status")return j(200,{ok:true,...state});
  if(b.action==="download")return await downloadDocument(id,b.document_id);
  if(["cancelled","canceled","completed","delivered","closed"].includes(String(q.status||"").toLowerCase()))throw fail("This job is closed.",409);
  if(b.action==="request"){
   if(state.verified_at||q.assigned_driver_id)throw fail("Airport pickup already verified or assigned.",409);
   const kinds=b.kinds;
   if(!Array.isArray(kinds)||!kinds.length||kinds.length>5||new Set(kinds).size!==kinds.length||kinds.some(k=>!Object.hasOwn(KINDS,k)))throw fail("Select valid document types.");
   const recipient=String(q.customer_email||"").trim();
   if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))throw fail("Save a valid customer email first.");
   const token=randomBytes(32).toString("hex"),expires=new Date(Date.now()+72*3600000).toISOString();
   const changed=await patch("airport_pickups?quote_id=eq."+id+"&verified_at=is.null",{token_hash:hash(token),token_expires_at:expires,requested_kinds:kinds});
   if(!Array.isArray(changed)||!changed.length)throw fail("Job was verified while requesting documents.",409);
   const link="https://portal.migenteexpress.com/airport-upload.html#"+token;
   const result=await sendResendEmail({from:"MG Express Documents <documents@notify.migenteexpress.com>",to:[recipient],subject:"MG Express – airport pickup documents required",text:"Hello,\n\nPlease submit the applicable airport pickup paperwork using this private upload link (expires in 72 hours):\n"+link+"\n\nRequested documents:\n"+kinds.map(k=>"- "+KINDS[k]).join("\n")+"\n\nMG Express must confirm the shipment is cleared, available and authorized for local pickup before dispatch. Do not email payment card details, passwords or identity documents.\n\nThank you,\nMG Express"});
   if(!result.configured||!result.data?.id)throw fail("Email service could not confirm the request.",503);
   return j(200,{ok:true,sent_to:recipient,expires_at:expires});
  }
  if(b.action==="verify"){
   if(q.assigned_driver_id)throw fail("Cannot change verification after assignment.",409);
   const note=typeof b.note==="string"?b.note.trim():"";
   if(note.length<10||note.length>2000||!b.checklist||typeof b.checklist!=="object")throw fail("Complete the checks and record verification details.");
   if(!Array.isArray(b.share_ids)||b.share_ids.length>5||new Set(b.share_ids).size!==b.share_ids.length||b.share_ids.some(x=>typeof x!=="string"||!UUID.test(x)))throw fail("Invalid driver document selection.");
   await rpc("airport_verify_pickup",{p_quote:id,p_actor:user.id,p_checklist:b.checklist,p_note:note,p_share:b.share_ids});
   return j(200,{ok:true,verified:true});
  }
  return j(400,{error:"Unknown action."});
 }catch(e){return j(e.statusCode>=400&&e.statusCode<500?e.statusCode:503,{error:e.statusCode>=400&&e.statusCode<500?e.message:"Airport document operation could not be completed. Contact dispatch."});}
}
exports.handler=async event=>{
 const origin=String(event.headers?.origin||event.headers?.Origin||"");
 const cors=origin===DRIVER_ORIGIN?{"Access-Control-Allow-Origin":DRIVER_ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization","Vary":"Origin"}:{};
 if(event.httpMethod==="OPTIONS")return {statusCode:origin===DRIVER_ORIGIN?204:403,headers:cors,body:""};
 const result=await handle(event);
 return {...result,headers:{...(result.headers||{}),...cors}};
};
exports._test={parseFile,hash};

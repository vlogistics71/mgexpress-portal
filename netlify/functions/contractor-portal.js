"use strict";
const {randomBytes,createHash}=require("node:crypto");
const {requireDispatchAccess,supabaseRequest,sendResendEmail,toJsonResponse}=require("./_shared");
const HOST="portal.migenteexpress.com", ORIGIN="https://"+HOST, COOKIE="__Secure-mg_contractor";
const PATH="/.netlify/functions/contractor-portal";
const HEX=/^[a-f0-9]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const newToken=()=>randomBytes(32).toString("hex"), hash=t=>createHash("sha256").update(t).digest("hex");
const fail=(m,s=400)=>Object.assign(Error(m),{statusCode:s});
const first=r=>Array.isArray(r)?r[0]:null;
const header=(e,k)=>Object.entries(e.headers||{}).find(([key])=>key.toLowerCase()===k)?.[1]||"";
const reply=(s,b,cookie)=>{const r=toJsonResponse(s,b);return {...r,headers:{...r.headers,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...(cookie?{"Set-Cookie":cookie}:{})}};};
const cookieFor=(token,max)=>COOKIE+"="+token+"; Path="+PATH+"; Max-Age="+max+"; Secure; HttpOnly; SameSite=Strict";
function sessionToken(event){const entries=String(header(event,"cookie")).split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));if(entries.length!==1)return "";const t=entries[0].slice(COOKIE.length+1);return HEX.test(t)?t:"";}
function rpc(name,args){return supabaseRequest("rpc/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});}
function patch(path,args){return supabaseRequest(path,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});}
function driverInput(b){const clean=(v,max)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>max)throw fail("Complete all driver fields.");return v.trim();};const name=clean(b.name,160),email=clean(b.email,200).toLowerCase(),vehicle=clean(b.vehicle,100);if(!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email))throw fail("Enter a valid driver email.");return {name,email,vehicle};}
async function admin(event){
 const {user}=await requireDispatchAccess(event);
 const p=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)));
 if(p?.role!=="admin"||p.team_disabled_at)throw fail("Administrator access required.",403);
 let claims;try{claims=JSON.parse(Buffer.from(String(header(event,"authorization")).split(" ")[1].split(".")[1],"base64url").toString());}catch{throw fail("Sign in again.",401);}
 if(claims.aal!=="aal2")throw fail("Complete dispatch two-factor authentication.",403);
 return user;
}
exports.handler=async event=>{
 try{
  if(event.httpMethod!=="POST")return reply(405,{error:"Method not allowed."});
  if(process.env.CONTRACTOR_PORTAL_ENABLED!=="true"||String(header(event,"host")).toLowerCase()!==HOST||header(event,"origin")!==ORIGIN)return reply(503,{error:"Contractor sign-in is not enabled here."});
  if(typeof event.body!=="string"||event.body.length>12000)throw fail("Invalid request.");
  let b;try{b=JSON.parse(event.body);}catch{throw fail("Invalid request.");}
  if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.");
  if(typeof b.action==="string"&&b.action.startsWith("admin_")){
   const user=await admin(event);
   if(!UUID.test(String(b.contractor_id||"")))throw fail("Invalid contractor ID.");
   const id=b.contractor_id;
   if(b.action==="admin_status"){
    const a=first(await supabaseRequest("master_contractor_access?select=enabled,invite_expires,session_expires,issued_at&contractor_id=eq."+id));
    const requests=await supabaseRequest("master_contractor_driver_requests?select=id,full_name,email,vehicle_type,status,created_at&contractor_id=eq."+id+"&order=created_at.desc&limit=100");
    return reply(200,{ok:true,access:a,requests:requests||[]});
   }
   if(b.action==="admin_invite"){
    const token=newToken();
    const email=await rpc("mc_issue_invite",{p_id:id,p_actor:user.id,p_hash:hash(token)});
    if(typeof email!=="string"||!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email))throw fail("Invalid registered business email.");
    const result=await sendResendEmail({from:"MG Express <quotes@notify.migenteexpress.com>",to:[email],subject:"MG Express — contractor portal sign-in",text:"Hello,\n\nYour MG Express contractor portal sign-in link is below. Open it and select Sign in. This single-use link expires in 30 minutes. Do not forward it.\n\n"+ORIGIN+"/contractor-portal.html#"+token+"\n\nIf you did not request access, contact MG Express.\n\nMG Express"});
    if(!result.configured||!result.data?.id)throw fail("Email delivery request could not be confirmed.",503);
    return reply(200,{ok:true,sent_to:email});
   }
   if(b.action==="admin_revoke"){
    await patch("master_contractor_access?contractor_id=eq."+id,{enabled:false,invite_hash:null,invite_expires:null,session_hash:null,session_expires:null});
    return reply(200,{ok:true});
   }
   if(b.action==="admin_review"){
    if(!UUID.test(String(b.request_id||"")))throw fail("Invalid request ID.");
    const rows=await patch("master_contractor_driver_requests?contractor_id=eq."+id+"&id=eq."+b.request_id+"&status=eq.pending",{status:"reviewed",reviewed_at:new Date().toISOString(),reviewed_by:user.id});
    if(!rows?.length)throw fail("Request already reviewed or unavailable.",409);
    return reply(200,{ok:true});
   }
   throw fail("Unknown action.");
  }
  if(b.action==="redeem"){
   if(typeof b.token!=="string"||!HEX.test(b.token))throw fail("Invalid or expired sign-in link.",401);
   const session=newToken(),ok=await rpc("mc_redeem_invite",{p_invite:hash(b.token),p_session:hash(session)});
   if(ok!==true)throw fail("Invalid or expired sign-in link. Request a new link from dispatch.",401);
   return reply(200,{ok:true},cookieFor(session,28800));
  }
  const session=sessionToken(event);
  if(b.action==="logout"){
   if(session)await patch("master_contractor_access?session_hash=eq."+hash(session),{session_hash:null,session_expires:null});
   return reply(200,{ok:true},cookieFor("",0));
  }
  if(!session)throw fail("Request a sign-in link from MG Express.",401);
  if(b.action==="snapshot"){
   const data=await rpc("mc_portal_snapshot",{p_session:hash(session)});
   if(!data?.contractor)throw fail("Session expired or contractor access is inactive.",401);
   return reply(200,{ok:true,...data});
  }
  if(b.action==="request_driver"){
   const d=driverInput(b),ok=await rpc("mc_request_driver",{p_session:hash(session),p_name:d.name,p_email:d.email,p_vehicle:d.vehicle});
   if(ok!==true)throw fail("Session expired or contractor access is inactive.",401);
   return reply(200,{ok:true});
  }
  throw fail("Unknown action.");
 }catch(e){
  const status=e.data?.code==="23505"?409:e.statusCode>=400&&e.statusCode<500?e.statusCode:503;
  const message=status===409?"An identical request is already pending.":status===503?"Contractor portal unavailable. Contact MG Express.":e.data?"Request could not be completed. Check eligibility or contact dispatch.":e.message;
  return reply(status,{error:message},status===401?cookieFor("",0):undefined);
 }
};
exports._test={hash,sessionToken,driverInput,cookieFor};

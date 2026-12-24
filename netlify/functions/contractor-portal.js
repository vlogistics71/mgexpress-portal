"use strict";
const {randomBytes,createHash,scrypt,timingSafeEqual}=require("node:crypto");
const {promisify}=require("node:util");
const derive=promisify(scrypt);
const {requireDispatchAccess,supabaseRequest,sendResendEmail,toJsonResponse}=require("./_shared");
const HOST="portal.migenteexpress.com", ORIGIN="https://"+HOST, COOKIE="__Secure-mg_contractor";
const PATH="/.netlify/functions/contractor-portal";
const HEX=/^[a-f0-9]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const newToken=()=>randomBytes(32).toString("hex"), hash=t=>createHash("sha256").update(t).digest("hex");
const passwordEnabled=()=>process.env.CONTRACTOR_PASSWORD_ENABLED==="true";
const validPassword=p=>typeof p==="string"&&[...p].length>=15&&Buffer.byteLength(p,"utf8")<=256;
const contractorNumber=n=>typeof n==="string"&&/^(?:MC-)?[1-9][0-9]{0,14}$/i.test(n.trim())?n.trim().replace(/^MC-/i,""):null;
const kdf=(p,salt)=>derive(p,Buffer.from(salt,"hex"),32,{N:131072,r:8,p:1,maxmem:160*1024*1024});
async function passwordHash(p){const salt=randomBytes(16).toString("hex");return "scrypt-v1:"+salt+":"+(await kdf(p,salt)).toString("hex");}
async function passwordMatches(p,credential){const m=/^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(credential||"");const actual=await kdf(p,m?m[1]:"0".repeat(32));return Boolean(m)&&timingSafeEqual(actual,Buffer.from(m[2],"hex"));}
async function emailPasswordLink(email,token){return sendResendEmail({from:"MG Express <quotes@notify.migenteexpress.com>",to:[email],subject:"MG Express — set or reset contractor password",text:"Open this private link to set or reset your contractor password. It expires in 30 minutes and can only be used once. Do not forward it.\n\n"+ORIGIN+"/contractor-portal.html#"+token+"\n\nIf you did not request this, you can ignore this email or contact dispatch.\n\nMG Express"});}
const fail=(m,s=400)=>Object.assign(Error(m),{statusCode:s});
const first=r=>Array.isArray(r)?r[0]:null;
const header=(e,k)=>Object.entries(e.headers||{}).find(([key])=>key.toLowerCase()===k)?.[1]||"";
const reply=(s,b,cookie)=>{const r=toJsonResponse(s,b);return {...r,headers:{...r.headers,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",...(cookie?{"Set-Cookie":cookie}:{})}};};
const cookieFor=(token,max)=>COOKIE+"="+token+"; Path="+PATH+"; Max-Age="+max+"; Secure; HttpOnly; SameSite=Strict";
function sessionToken(event){const entries=String(header(event,"cookie")).split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));if(entries.length!==1)return "";const t=entries[0].slice(COOKIE.length+1);return HEX.test(t)?t:"";}
function rpc(name,args){return supabaseRequest("rpc/"+name,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});}
function patch(path,args){return supabaseRequest(path,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});}
function driverInput(b){const clean=(v,max)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>max)throw fail("Complete all driver fields.");return v.trim();};const name=clean(b.name,160),email=clean(b.email,200).toLowerCase(),vehicle=clean(b.vehicle,100);if(!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email))throw fail("Enter a valid driver email.");return {name,email,vehicle};}
function validWeek(v){if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v&&d.getUTCDay()===1;}
async function admin(event){
 const {user}=await requireDispatchAccess(event);
 const p=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)));
 if(p?.role!=="admin"||p.team_disabled_at)throw fail("Administrator access required.",403);
 let claims;try{claims=JSON.parse(Buffer.from(String(header(event,"authorization")).split(" ")[1].split(".")[1],"base64url").toString());}catch{throw fail("Sign in again.",401);}
 if(claims.aal!=="aal2")throw fail("Complete dispatch two-factor authentication.",403);
 return user;
}
async function handle(event,authOnly=false,defer=null){
 try{
  if(event.httpMethod!=="POST")return reply(405,{error:"Method not allowed."});
  if(process.env.CONTRACTOR_PORTAL_ENABLED!=="true"||String(header(event,"host")).toLowerCase()!==HOST||header(event,"origin")!==ORIGIN)return reply(503,{error:"Contractor sign-in is not enabled here."});
  if(typeof event.body!=="string"||event.body.length>12000)throw fail("Invalid request.");
  let b;try{b=JSON.parse(event.body);}catch{throw fail("Invalid request.");}
  if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.");
  if(authOnly&&!["password_login","password_setup","password_recovery"].includes(b.action))throw fail("Unknown action.");
  if(typeof b.action==="string"&&b.action.startsWith("admin_")){
   const user=await admin(event);
   if(b.action.startsWith("admin_settlement_")||b.action==="admin_finance_costs"){
    if(process.env.CONTRACTOR_SETTLEMENTS_ENABLED!=="true")throw fail("Contractor settlements are not enabled.",503);
    if(b.action==="admin_finance_costs"){
     if(!Array.isArray(b.quote_ids)||b.quote_ids.length>200||!b.quote_ids.every(id=>typeof id==="string"&&UUID.test(id)))throw fail("Invalid quote selection.");
     return reply(200,{ok:true,rows:await rpc("mc_finance_costs",{p_ids:b.quote_ids})||[]});
    }
    if(b.action==="admin_settlement_list"){
     if(!validWeek(b.week)||!(b.contractor_id==null||UUID.test(String(b.contractor_id))))throw fail("Choose a valid Monday and contractor.");
     return reply(200,{ok:true,data:await rpc("mc_settlement_dashboard",{p_contractor:b.contractor_id||null,p_week:b.week})});
    }
    if(b.action==="admin_settlement_approve"){
     if(!validWeek(b.week)||!UUID.test(String(b.contractor_id||""))||!Array.isArray(b.payout_ids)||b.payout_ids.length<1||b.payout_ids.length>200||!b.payout_ids.every(id=>typeof id==="string"&&UUID.test(id))||new Set(b.payout_ids).size!==b.payout_ids.length||b.proof_reviewed!==true)throw fail("Select deliveries and confirm proof review.");
     const id=await rpc("mc_approve_settlement",{p_contractor:b.contractor_id,p_week:b.week,p_ids:b.payout_ids,p_actor:user.id});
     if(!UUID.test(String(id||"")))throw fail("Settlement approval could not be confirmed.",503);
     return reply(200,{ok:true,settlement_id:id});
    }
    if(b.action==="admin_settlement_paid"){
     if(!UUID.test(String(b.settlement_id||""))||!["ach","check","other"].includes(b.method)||typeof b.reference!=="string"||!b.reference.trim()||b.reference.trim().length>160||b.already_paid!==true)throw fail("Confirm an existing external payment and enter its reference.");
     if(await rpc("mc_record_settlement_paid",{p_settlement:b.settlement_id,p_actor:user.id,p_method:b.method,p_reference:b.reference.trim()})!==true)throw fail("Settlement is already recorded or requires review.",409);
     return reply(200,{ok:true});
    }
    throw fail("Unknown settlement action.");
   }
   if(b.action==="admin_payout_planning"){
    if(process.env.CONTRACTOR_JOB_OFFERS_ENABLED!=="true")throw fail("Contractor payout planning is not enabled.",503);
    if(!UUID.test(String(b.contractor_id||"")))throw fail("Invalid contractor ID.");
    const rows=await rpc("mc_planned_payout_rows",{p_contractor:b.contractor_id});
    return reply(200,{ok:true,rows:rows||[],payable:0});
   }
   if(b.action.startsWith("admin_offer_")){
    if(process.env.CONTRACTOR_JOB_OFFERS_ENABLED!=="true")throw fail("Contractor job offers are not enabled.",503);
    if(!UUID.test(String(b.quote_id||"")))throw fail("Invalid job ID.");
    const quoteId=b.quote_id;
    if(b.action==="admin_offer_confirm"||b.action==="admin_offer_release"){
     if(process.env.CONTRACTOR_HANDOFF_ENABLED!=="true")throw fail("Contractor driver handoff is not enabled.",503);
     if(!UUID.test(String(b.offer_id||"")))throw fail("Invalid offer ID.");
     const ok=await rpc(b.action==="admin_offer_confirm"?"mc_confirm_handoff":"mc_release_handoff",{p_quote:quoteId,p_offer:b.offer_id,p_actor:user.id});
     if(ok!==true)throw fail("The job, offer or driver is no longer eligible. Refresh and review.",409);
     return reply(200,{ok:true});
    }
    if(b.action==="admin_offer_resolve"){
     if(!UUID.test(String(b.offer_id||""))||!["cancel","replace"].includes(b.resolution)||b.driver_stopped!==true)throw fail("Confirm the existing driver has stopped and verify package custody.");
     if(typeof b.reason!=="string"||!b.reason.trim()||b.reason.trim().length>1000||typeof b.custody!=="string"||!b.custody.trim()||b.custody.trim().length>1000)throw fail("Enter a reason and custody confirmation (up to 1000 characters each).");
     if(b.resolution==="replace"&&!UUID.test(String(b.driver_id||"")))throw fail("Select an approved replacement driver.");
     const ok=await rpc("mc_resolve_assignment",{p_quote:quoteId,p_offer:b.offer_id,p_actor:user.id,p_action:b.resolution,p_driver:b.resolution==="replace"?b.driver_id:null,p_reason:b.reason.trim(),p_custody:b.custody.trim()});
     if(ok!==true)throw fail("The delivery or replacement is no longer eligible. Verify package custody and refresh.",409);
     return reply(200,{ok:true});
    }
    if(b.action==="admin_offer_status"){
     const [rows,partners]=await Promise.all([
      supabaseRequest("master_contractor_offers?select=id,contractor_id,status,selected_driver_id,proposed_pay,expires_at,created_at&quote_id=eq."+quoteId+"&order=created_at.desc&limit=30"),
      supabaseRequest("master_contractors?select=id,contractor_number,company_name,market,state,payout_percent,status,insurance_expires&status=eq.active&order=contractor_number.asc&limit=1000")
     ]);
     const driverIds=[...new Set((rows||[]).map(x=>x.selected_driver_id).filter(x=>UUID.test(String(x))))];
     const drivers=driverIds.length?await supabaseRequest("drivers?select=id,full_name&id=in.("+driverIds.join(",")+")"):[];
     const handoff=process.env.CONTRACTOR_HANDOFF_ENABLED==="true";
     const offerIds=(rows||[]).map(x=>x.id).filter(x=>UUID.test(String(x)));
     const issues=offerIds.length?await supabaseRequest("master_contractor_delivery_issues?select=offer_id,kind,note,created_at&offer_id=in.("+offerIds.join(",")+")&order=created_at.desc&limit=100"):[];
     const current=first(await supabaseRequest("quotes?select=id,status,driver_acceptance_status,driver_workflow_status,master_contractor_offer_id,picked_up_at,pickup_photo_uploaded_at,en_route_delivery_at,completed_at,payment_status&id=eq."+quoteId));
     const activeOffer=(rows||[]).find(x=>x.id===current?.master_contractor_offer_id);
     const events=activeOffer?await supabaseRequest("mc_assignment_events?select=kind,previous_driver_id,next_driver_id,reason,custody_resolution,created_at&offer_id=eq."+activeOffer.id+"&order=created_at.desc&limit=100"):[];
     const replacements=activeOffer?await rpc("mc_replacement_drivers",{p_quote:quoteId,p_offer:activeOffer.id}):[];
     return reply(200,{ok:true,offers:rows||[],partners:partners||[],drivers:drivers||[],handoff,issues:issues||[],current,events:events||[],replacements:replacements||[]});
    }
    if(b.action==="admin_offer_create"){
     if(!UUID.test(String(b.contractor_id||"")))throw fail("Invalid contractor ID.");
     const id=await rpc("mc_create_offer",{p_quote:quoteId,p_contractor:b.contractor_id,p_actor:user.id});
     if(!UUID.test(String(id||"")))throw fail("Offer could not be confirmed.",503);
     return reply(200,{ok:true,offer_id:id});
    }
    if(b.action==="admin_offer_withdraw"){
     if(!UUID.test(String(b.offer_id||"")))throw fail("Invalid offer ID.");
     const rows=await patch("master_contractor_offers?id=eq."+b.offer_id+"&quote_id=eq."+quoteId+"&status=in.(offered,accepted,driver_selected)",{status:"withdrawn",updated_at:new Date().toISOString()});
     if(!rows?.length)throw fail("Offer is no longer open.",409);
     return reply(200,{ok:true});
    }
    throw fail("Unknown action.");
   }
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
    const result=passwordEnabled()?await emailPasswordLink(email,token):await sendResendEmail({from:"MG Express <quotes@notify.migenteexpress.com>",to:[email],subject:"MG Express — contractor portal sign-in",text:"Hello,\n\nYour MG Express contractor portal sign-in link is below. Open it and select Sign in. This single-use link expires in 30 minutes. Do not forward it.\n\n"+ORIGIN+"/contractor-portal.html#"+token+"\n\nIf you did not request access, contact MG Express.\n\nMG Express"});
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
  if(b.action==="auth_mode")return reply(200,{ok:true,password_login:passwordEnabled()});
  if(["password_login","password_setup","password_recovery"].includes(b.action)){
   if(!passwordEnabled())throw fail("Password access is not enabled yet.",503);
   if(!authOnly||typeof defer!=="function")throw fail("Use the protected contractor sign-in endpoint.",403);
   const kind=b.action==="password_login"?"login":b.action==="password_setup"?"setup":"recovery";
   if(kind==="setup"){
    if(typeof b.token!=="string"||!HEX.test(b.token)||!validPassword(b.password))throw fail("Enter a valid invitation and a password of at least 15 characters.");
    if(await rpc("mc_auth_budget",{p_kind:kind})!==true)throw fail("Too many requests. Try again shortly.",429);
    const ok=await rpc("mc_set_password",{p_invite:hash(b.token),p_credential:await passwordHash(b.password)});
    if(ok!==true)throw fail("Invalid or expired invitation. Request a new password link.",400);
    return reply(200,{ok:true},cookieFor("",0));
   }
   const number=contractorNumber(b.number);
   if(kind==="recovery"){
    if(await rpc("mc_auth_budget",{p_kind:kind})!==true)return reply(200,{ok:true});
    // Return the same response before performing any account-specific lookup or mail request.
    defer(async()=>{try{if(!number)return;const token=newToken(),email=await rpc("mc_password_recovery",{p_number:number,p_hash:hash(token)});if(typeof email==="string")await emailPasswordLink(email,token);}catch{/* Do not log credentials or identify accounts. Dispatch can reissue. */}});
    return reply(200,{ok:true});
   }
   if(!number||typeof b.password!=="string"||Buffer.byteLength(b.password,"utf8")>256||!b.password)throw fail("Invalid contractor number or password.",401);
   if(await rpc("mc_auth_budget",{p_kind:kind})!==true)throw fail("Too many requests. Try again shortly.",429);
   const found=await rpc("mc_password_lookup",{p_number:number});
   const ok=await passwordMatches(b.password,found?.credential);
   if(!ok||!found?.id)throw fail("Invalid contractor number or password. Try again later or request a reset.",401);
   const session=newToken();
   if(await rpc("mc_password_session",{p_id:found.id,p_credential:found.credential,p_session:hash(session)})!==true)throw fail("Invalid contractor number or password.",401);
   return reply(200,{ok:true},cookieFor(session,28800));
  }
  if(b.action==="redeem"){
   if(passwordEnabled())throw fail("Use this invitation to set your password.",400);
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
  if(b.action==="active_deliveries"||b.action==="delivery_issue"){
   if(process.env.CONTRACTOR_HANDOFF_ENABLED!=="true")throw fail("Contractor driver handoff is not enabled.",503);
   const sessionHash=hash(session);
   if(!await rpc("mc_portal_snapshot",{p_session:sessionHash}))throw fail("Session expired or contractor access is inactive.",401);
   if(b.action==="active_deliveries")return reply(200,{ok:true,rows:await rpc("mc_active_deliveries",{p_session:sessionHash})||[]});
   if(!UUID.test(String(b.offer_id||""))||!["issue","replacement"].includes(b.kind)||typeof b.note!=="string"||!b.note.trim()||b.note.trim().length>500)throw fail("Enter a valid issue or replacement request (up to 500 characters).");
   if(await rpc("mc_delivery_issue",{p_session:sessionHash,p_offer:b.offer_id,p_kind:b.kind,p_note:b.note.trim()})!==true)throw fail("Delivery is no longer available or request limit reached.",409);
   return reply(200,{ok:true});
  }
  if(b.action==="settlements"){
   if(process.env.CONTRACTOR_SETTLEMENTS_ENABLED!=="true")throw fail("Contractor settlements are not enabled.",503);
   if(!validWeek(b.week))throw fail("Select a valid Monday.");
   const data=await rpc("mc_my_settlements",{p_session:hash(session),p_week:b.week});
   if(data===null)throw fail("Session expired or contractor access is inactive.",401);
   return reply(200,{ok:true,data});
  }
  if(b.action==="payout_planning"){
   if(process.env.CONTRACTOR_JOB_OFFERS_ENABLED!=="true")throw fail("Contractor payout planning is not enabled.",503);
   const rows=await rpc("mc_my_planned_payouts",{p_session:hash(session)});
   if(rows===null)throw fail("Session expired or contractor access is inactive.",401);
   return reply(200,{ok:true,rows:rows||[],payable:0});
  }
  if(b.action==="job_offers"||b.action==="respond_offer"){
   if(process.env.CONTRACTOR_JOB_OFFERS_ENABLED!=="true")throw fail("Contractor job offers are not enabled.",503);
   const sessionHash=hash(session);
   if(!await rpc("mc_portal_snapshot",{p_session:sessionHash}))throw fail("Session expired or contractor access is inactive.",401);
   if(b.action==="job_offers"){
    const [offers,drivers]=await Promise.all([rpc("mc_offer_list",{p_session:sessionHash}),rpc("mc_offer_drivers",{p_session:sessionHash})]);
    return reply(200,{ok:true,offers:offers||[],drivers:drivers||[]});
   }
   if(!UUID.test(String(b.offer_id||""))||!["accept","decline","select_driver"].includes(b.response))throw fail("Invalid offer response.");
   if(b.response==="select_driver"&&!UUID.test(String(b.driver_id||"")))throw fail("Select an approved driver.");
   const ok=await rpc("mc_respond_offer",{p_session:sessionHash,p_offer:b.offer_id,p_action:b.response,p_driver:b.response==="select_driver"?b.driver_id:null});
   if(ok!==true)throw fail("Offer is no longer available or this driver is not eligible.",409);
   return reply(200,{ok:true});
  }
  if(b.action==="request_driver"){
   const d=driverInput(b),ok=await rpc("mc_request_driver",{p_session:hash(session),p_name:d.name,p_email:d.email,p_vehicle:d.vehicle});
   if(ok!==true)throw fail("Session expired or contractor access is inactive.",401);
   return reply(200,{ok:true});
  }
  throw fail("Unknown action.");
 }catch(e){
  const status=e.data?.code==="23505"?409:e.statusCode>=400&&e.statusCode<500?e.statusCode:503;
  const message=status===409?"This request conflicts with an existing or changed record. Refresh and try again.":status===503?"Contractor portal unavailable. Contact MG Express.":e.data?"Request could not be completed. Check eligibility or contact dispatch.":e.message;
  return reply(status,{error:message},status===401?cookieFor("",0):undefined);
 }
}
exports.handler=event=>handle(event);
exports.passwordHandler=(event,defer)=>handle(event,true,defer);
exports._test={hash,sessionToken,driverInput,cookieFor,validPassword,contractorNumber,passwordHash,passwordMatches};

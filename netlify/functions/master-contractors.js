"use strict";
const {requireDispatchAccess,supabaseRequest,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATES=new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));
const first=r=>Array.isArray(r)?r[0]:null;
const error=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const str=(v,max,required=false)=>{if(v!=null&&typeof v!=="string")throw error("Invalid text field.");const s=String(v||"").trim();if(s.length>max||(required&&!s))throw error("Complete all required fields within their length limits.");return s;};
const flag=v=>v===true;
const date=v=>{if(!v)return null;if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw error("Invalid insurance expiration date.");return v;};
function validate(input){
 const state=str(input.state,2,true).toUpperCase(),email=str(input.email,200,true).toLowerCase();
 const payout=Number(input.payout_percent);
 if(!STATES.has(state)||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||/[<>,;]/.test(email))throw error("Enter a valid US state and contact email.");
 if(input.payout_percent===""||!Number.isFinite(payout)||payout<=0||payout>100||Math.abs(payout*100-Math.round(payout*100))>1e-7)throw error("Enter a negotiated payout greater than 0 and no more than 100%.");
 const status=input.status||"pending";if(!["pending","active","inactive"].includes(status))throw error("Invalid contractor status.");
 const row={company_name:str(input.company_name,160,true),owner_name:str(input.owner_name,160,true),email,phone:str(input.phone,40),market:str(input.market,100,true),state,service_area:str(input.service_area,500),payout_percent:payout,status,w9_verified:flag(input.w9_verified),insurance_verified:flag(input.insurance_verified),insurance_expires:date(input.insurance_expires),agreement_verified:flag(input.agreement_verified),notes:str(input.notes,2000)};
 if(status==="active"&&(!row.w9_verified||!row.insurance_verified||!row.agreement_verified||!row.insurance_expires||row.insurance_expires<new Date().toISOString().slice(0,10)))throw error("Activation requires verified W-9, agreement and current insurance.");
 return row;
}
function write(path,method,data){return supabaseRequest(path,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});}
exports.handler=async event=>{
 try{
  if(event.httpMethod!=="POST")return toJsonResponse(405,{error:"Method not allowed."});
  if(!isProductionRequest(event))return toJsonResponse(503,{error:"Preview is isolated from production contractor records."});
  const {user,profile}=await requireDispatchAccess(event);
  const p=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)));
  if(!p||p.team_disabled_at||!["admin","dispatcher","staff"].includes(p.role))throw error("Dispatch access required.",403);
  let b;try{b=JSON.parse(event.body||"{}");}catch{throw error("Invalid request.");}
  if(!b||typeof b!=="object"||Array.isArray(b))throw error("Invalid request.");
  if(b.action==="list"){
   const [contractors,roster,drivers]=await Promise.all([
    supabaseRequest("master_contractors?select=*&order=contractor_number.asc&limit=1000"),
    supabaseRequest("master_contractor_roster?select=id,contractor_id,driver_id,approved,active&limit=1000"),
    supabaseRequest("drivers?select=id,full_name,active,vehicle_type&order=full_name.asc&limit=1000")
   ]);
   return toJsonResponse(200,{ok:true,contractors,roster,drivers,can_edit:p.role==="admin"});
  }
  if(b.action==="active_jobs"){
   // Read-only dispatch summary, never expose customer identities, addresses, or payment details.
   const jobs=await supabaseRequest("quotes?select=id,job_number,status,driver_workflow_status,driver_acceptance_status,assigned_driver_id,pickup_city,pickup_state,offer:master_contractor_offers!quotes_master_contractor_offer_id_fkey!inner(contractor_id,status)&master_contractor_offer_id=not.is.null&test_archived_at=is.null&offer.status=eq.dispatched&status=not.in.(completed,delivered,closed,cancelled,canceled)&or=(driver_workflow_status.is.null,driver_workflow_status.neq.delivered)&order=id.asc&limit=1000");
   if(!Array.isArray(jobs))throw error("Unable to load active contractor jobs.",503);
   return toJsonResponse(200,{ok:true,jobs:jobs.map(({offer,...job})=>({...job,contractor_id:offer.contractor_id})),limited:jobs.length>=1000});
  }
  if(p.role!=="admin")throw error("Administrator access required to modify contractors.",403);
  // Existing auth provider validates the JWT; require MFA assurance for writes.
  let claims;try{claims=JSON.parse(Buffer.from(String(event.headers?.authorization||event.headers?.Authorization||"").split(" ")[1].split(".")[1],"base64url").toString());}catch{throw error("Sign in again.",401);}
  if(claims.aal!=="aal2")throw error("Complete dispatch two-factor authentication before making changes.",403);
  if(b.action==="create"){
   const row=validate({...b.record,status:b.record?.status==="active"?"active":"inactive"});
   const result=first(await write("master_contractors","POST",{...row,created_by:user.id,updated_by:user.id}));
   if(!result)throw error("Contractor could not be created.",503);
   return toJsonResponse(200,{ok:true,contractor:result});
  }
  if(!UUID.test(String(b.id||"")))throw error("Invalid contractor ID.");
  const existing=first(await supabaseRequest("master_contractors?select=*&id=eq."+b.id));
  if(!existing)throw error("Contractor not found.",404);
  if(b.action==="update"){
   const row=validate(b.record||{});
   if(typeof b.version!=="string"||b.version!==existing.updated_at)throw error("Record changed. Refresh and try again.",409);
   const result=first(await write("master_contractors?id=eq."+b.id+"&updated_at=eq."+encodeURIComponent(b.version),"PATCH",{...row,updated_by:user.id,updated_at:new Date().toISOString()}));
   if(!result)throw error("Record changed. Refresh and try again.",409);
   return toJsonResponse(200,{ok:true,contractor:result});
  }
  if(b.action==="roster_add"){
   if(!UUID.test(String(b.driver_id||""))||existing.status==="inactive")throw error("Select an existing driver and a non-inactive contractor.");
   const driver=first(await supabaseRequest("drivers?select=id,active&id=eq."+b.driver_id));
   if(!driver?.active)throw error("Only active driver records may be linked.");
   const old=first(await supabaseRequest("master_contractor_roster?select=id,active&contractor_id=eq."+b.id+"&driver_id=eq."+b.driver_id));
   if(old?.active)throw error("Driver already linked.",409);
   if(old)await write("master_contractor_roster?id=eq."+old.id,"PATCH",{active:true,approved:false});
   else await write("master_contractor_roster","POST",{contractor_id:b.id,driver_id:b.driver_id,created_by:user.id});
   return toJsonResponse(200,{ok:true});
  }
  if(b.action==="roster_update"){
   if(!UUID.test(String(b.roster_id||"")))throw error("Invalid roster ID.");
   const old=first(await supabaseRequest("master_contractor_roster?select=id,driver_id,active&contractor_id=eq."+b.id+"&id=eq."+b.roster_id));
   if(!old?.active)throw error("Roster link not found.",404);
   const active=b.active===true,approved=active&&b.approved===true;
   if(approved){const driver=first(await supabaseRequest("drivers?select=active&id=eq."+old.driver_id));if(!driver?.active||existing.status==="inactive")throw error("Only active drivers and non-inactive contractors can be approved.");}
   await write("master_contractor_roster?id=eq."+old.id+"&contractor_id=eq."+b.id,"PATCH",{active,approved});
   return toJsonResponse(200,{ok:true});
  }
  return toJsonResponse(400,{error:"Unknown action."});
 }catch(e){const status=e.statusCode===409||e.data?.code==="23505"?409:e.statusCode>=400&&e.statusCode<500?e.statusCode:503;return toJsonResponse(status,{error:status===409?"Record conflict. Refresh; a driver may already belong to another contractor.":status===503?"Contractor management unavailable. Contact dispatch administrator.":e.message});}
};
exports._test={validate};

"use strict";
const {requireDispatchAccess,supabaseRequest,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const fields="id,market_id,kind,contact_name,company_name,email,phone,vehicle_type,fleet_size,stage,created_at,updated_at";
const first=r=>Array.isArray(r)?r[0]:null;
const fail=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const stages=new Set(["new","contacted","reviewing","ready_for_review","not_proceeding"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function str(v,max,required=false){if(v!=null&&typeof v!=="string")throw fail("Invalid text field.");const s=(v||"").trim();if(s.length>max||(required&&!s))throw fail("Complete required fields within the length limits.");return s;}
function validate(b){
 const kind=b.kind;if(!["driver","contractor"].includes(kind))throw fail("Choose a recruitment type.");
 const market_id=str(b.market_id,40,true);
 const email=str(b.email,200,true).toLowerCase();
 if(!/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(email))throw fail("Enter a valid email.");
 const row={kind,market_id,contact_name:str(b.contact_name,160,true),email,phone:str(b.phone,40),company_name:null,fleet_size:null,vehicle_type:null};
 if(kind==="contractor"){row.company_name=str(b.company_name,160,true);if(!Number.isInteger(b.fleet_size)||b.fleet_size<2||b.fleet_size>5)throw fail("Master contractors must have 2–5 drivers.");row.fleet_size=b.fleet_size;}
 else{if(!["car","suv","cargo_van","other"].includes(b.vehicle_type))throw fail("Choose a vehicle type.");row.vehicle_type=b.vehicle_type;}
 return row;
}
exports.handler=async event=>{
 try{
  if(event.httpMethod!=="POST")throw fail("Method not allowed.",405);
  if(!isProductionRequest(event))throw fail("Preview is isolated from production recruitment records.",503);
  const {user}=await requireDispatchAccess(event);
  const profile=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1"));
  if(!profile||profile.team_disabled_at||!["admin","staff","dispatcher"].includes(profile.role))throw fail("Dispatch access required.",403);
  let b;try{b=JSON.parse(event.body||"{}");}catch{throw fail("Invalid request.");}if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.");
  let claims;try{claims=JSON.parse(Buffer.from(String(event.headers?.authorization||event.headers?.Authorization||"").split(" ")[1].split(".")[1],"base64url").toString());}catch{throw fail("Sign in again.",401);}
  if(claims.aal!=="aal2")throw fail("Complete dispatch two-factor authentication.",403);
  const markets=await supabaseRequest("mg_markets?select=id,name,state,status&order=id.asc&limit=100");
  if(!Array.isArray(markets)||!markets.length)throw fail("Markets unavailable.",503);
  if(b.action==="list"){
   const records=await supabaseRequest("mg_market_recruits?select="+fields+"&order=created_at.desc,id.asc&limit=1000");
   if(!Array.isArray(records))throw fail("Recruitment unavailable.",503);
   return toJsonResponse(200,{ok:true,markets,records,limited:records.length>=1000,can_edit:profile.role==="admin"});
  }
  if(profile.role!=="admin")throw fail("Administrator access required.",403);
  if(b.action==="create"){
   const row=validate(b.record||{});if(!markets.some(m=>m.id===row.market_id))throw fail("Select a registered market.");
   const record=first(await supabaseRequest("mg_market_recruits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...row,created_by:user.id})}));
   if(!record)throw fail("Unable to confirm saved record. Refresh before retrying.",503);
   return toJsonResponse(200,{ok:true,record});
  }
  if(b.action==="stage"){
   if(!uuid.test(String(b.id||""))||!stages.has(b.stage)||typeof b.version!=="string"||!Number.isFinite(Date.parse(b.version)))throw fail("Invalid recruitment update.");
   const record=first(await supabaseRequest("mg_market_recruits?id=eq."+b.id+"&updated_at=eq."+encodeURIComponent(b.version),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({stage:b.stage,updated_at:new Date().toISOString()})}));
   if(!record)throw fail("Record changed. Refresh before retrying.",409);return toJsonResponse(200,{ok:true,record});
  }
  throw fail("Unknown action.");
 }catch(e){const status=e.data?.code==="23505"?409:e.statusCode>=400&&e.statusCode<500?e.statusCode:503;return toJsonResponse(status,{error:status===503?"Recruitment unavailable. Refresh before retrying.":status===409?"Duplicate or changed record. Refresh the list.":e.message});}
};
exports._test={validate};

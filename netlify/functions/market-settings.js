"use strict";
const {requireDispatchAccess,supabaseRequest,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const cities=["Phoenix","Tempe","Scottsdale","Mesa","Chandler","Glendale"];
const first=r=>Array.isArray(r)?r[0]:null;
const fail=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
function validate(record){
 if(!record||record.market_id!=="phoenix-az")throw fail("Only Phoenix planning settings may be edited.");
 const time=s=>typeof s==="string"&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s);
 const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
 if(!time(record.opening_time)||!time(record.closing_time)||minutes(record.closing_time)-minutes(record.opening_time)<60)throw fail("Enter opening and closing times at least one hour apart.");
 if(!Array.isArray(record.service_cities)||!record.service_cities.length||record.service_cities.length>6||new Set(record.service_cities).size!==record.service_cities.length||record.service_cities.some(c=>!cities.includes(c)))throw fail("Choose at least one valid service city.");
 return {opening_time:record.opening_time,closing_time:record.closing_time,service_cities:cities.filter(c=>record.service_cities.includes(c))};
}
exports.handler=async event=>{
 try{
 if(event.httpMethod!=="POST")throw fail("Method not allowed.",405);
 if(!isProductionRequest(event))throw fail("Preview is isolated from production settings.",503);
 const {user}=await requireDispatchAccess(event);
 const profile=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1"));
 if(!profile||profile.team_disabled_at||!["admin","staff","dispatcher"].includes(profile.role))throw fail("Dispatch access required.",403);
 let claims;try{claims=JSON.parse(Buffer.from(String(event.headers?.authorization||event.headers?.Authorization||"").split(" ")[1].split(".")[1],"base64url").toString());}catch{throw fail("Sign in again.",401);}
 if(claims.aal!=="aal2")throw fail("Complete dispatch two-factor authentication.",403);
 let b;try{b=JSON.parse(event.body||"{}");}catch{throw fail("Invalid request.");}
 if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.");
 const markets=await supabaseRequest("mg_markets?select=id,name,state,status,time_zone,public_quotes_enabled,dispatch_enabled,contractor_assignment_enabled,payments_enabled&order=id.asc&limit=100");
 const phoenix=Array.isArray(markets)&&markets.find(m=>m.id==="phoenix-az");
 if(!phoenix)throw fail("Market unavailable.",503);
 const locked=phoenix.status==="planning"&&["public_quotes_enabled","dispatch_enabled","contractor_assignment_enabled","payments_enabled"].every(k=>phoenix[k]===false);
 if(b.action==="list"){
 const draft=first(await supabaseRequest("mg_market_settings?select=market_id,opening_time,closing_time,service_cities,updated_at&market_id=eq.phoenix-az"));
 if(!draft)throw fail("Planning settings unavailable.",503);
 return toJsonResponse(200,{ok:true,markets,draft,can_edit:profile.role==="admin"&&locked});
 }
 if(b.action!=="save")throw fail("Unknown action.");
 if(profile.role!=="admin"||!locked)throw fail("Phoenix planning edits are not available.",403);
 const row=validate(b.record);
 if(typeof b.version!=="string"||!Number.isFinite(Date.parse(b.version)))throw fail("Refresh settings before saving.");
 const saved=first(await supabaseRequest("mg_market_settings?market_id=eq.phoenix-az&updated_at=eq."+encodeURIComponent(b.version),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({...row,updated_by:user.id,updated_at:new Date().toISOString()})}));
 if(!saved)throw fail("Settings changed. Refresh before retrying.",409);
 return toJsonResponse(200,{ok:true});
 }catch(e){const code=e.statusCode>=400&&e.statusCode<500?e.statusCode:503;return toJsonResponse(code,{error:code===503?"Market settings unavailable. Refresh before retrying.":e.message});}
};
exports._test={validate};

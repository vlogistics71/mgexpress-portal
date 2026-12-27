"use strict";
const {requireDispatchAccess,supabaseRequest,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE=500, MAX=10000;
const first=rows=>Array.isArray(rows)?rows[0]:null;
const isApplication=row=>[row.service_area,row.vehicle_make_model].some(v=>String(v||"").includes("[DRIVER_APPLICATION]"))||/\|\|(D=(pending|denied|approved)|AU=[^|]+|H=[^|]+)(\|\||$)/i.test(String(row.service_area||""));
const fail=(message,statusCode)=>Object.assign(Error(message),{statusCode});
async function list(table,fields,order){
 const result=[];
 for(let offset=0;offset<MAX;offset+=PAGE){
  const rows=await supabaseRequest(table+"?select="+fields+"&order="+order+".asc&limit="+PAGE+"&offset="+offset);
  if(!Array.isArray(rows))throw fail("Directory unavailable.",503);
  result.push(...rows);
  if(rows.length<PAGE)return result;
 }
 throw fail("Directory exceeds the current reporting limit. Contact administrator.",503);
}
function summarize(markets,quotes,drivers,contractors,leads,quoteLinks,driverLinks,contractorLinks,leadLinks){
 const map=rows=>new Map(rows.map(r=>[r[0],r[1]]));
 const q=map(quoteLinks.map(r=>[r.quote_id,r.market_id]));
 const d=map(driverLinks.map(r=>[r.driver_id,r.market_id]));
 const c=map(contractorLinks.map(r=>[r.contractor_id,r.market_id]));
 const l=map(leadLinks.map(r=>[r.lead_id,r.market_id]));
 const count=(rows,links,market)=>rows.filter(r=>links.get(r.id)===market).length;
 return {markets:markets.map(m=>({...m,counts:{
   orders:count(quotes,q,m.id),drivers:count(drivers,d,m.id),
   contractors:count(contractors,c,m.id),sales_leads:count(leads,l,m.id)
 }})),unassigned:{orders:quotes.filter(r=>!q.has(r.id)).length,drivers:drivers.filter(r=>!d.has(r.id)).length,
 contractors:contractors.filter(r=>!c.has(r.id)).length,sales_leads:leads.filter(r=>!l.has(r.id)).length},
 people:[...drivers.map(r=>({id:r.id,type:"driver",name:r.full_name||"Unnamed driver",active:r.active===true,market_id:d.get(r.id)||null,can_confirm:!isApplication(r)})),
 ...contractors.map(r=>({id:r.id,type:"contractor",name:r.company_name||"Unnamed contractor",active:r.status==="active",market_id:c.get(r.id)||null}))]};
}
async function snapshot(){
 const results=await Promise.all([
 list("mg_markets","id,name,state,time_zone,status,proposed_service_cities,public_quotes_enabled,dispatch_enabled,contractor_assignment_enabled,payments_enabled","id"),
 list("quotes","id","id"),list("drivers","id,full_name,active,service_area,vehicle_make_model","id"),
 list("master_contractors","id,company_name,status","id"),list("sales_leads","id","id"),
 list("mg_quote_markets","quote_id,market_id","quote_id"),list("mg_driver_markets","driver_id,market_id","driver_id"),
 list("mg_contractor_markets","contractor_id,market_id","contractor_id"),list("mg_sales_lead_markets","lead_id,market_id","lead_id")]);
 return summarize(...results);
}
exports.handler=async event=>{
 try{
  if(event.httpMethod!=="POST")return toJsonResponse(405,{error:"Method not allowed."});
  if(!isProductionRequest(event))return toJsonResponse(503,{error:"Preview is isolated from production records."});
  const {user}=await requireDispatchAccess(event);
  const profile=first(await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1"));
  if(!profile||profile.team_disabled_at||!["admin","staff","dispatcher"].includes(profile.role))throw fail("Dispatch access required.",403);
  let b;try{b=JSON.parse(event.body||"{}");}catch{throw fail("Invalid request.",400);}
  if(!b||typeof b!=="object"||Array.isArray(b))throw fail("Invalid request.",400);
  if(b.action==="list")return toJsonResponse(200,{ok:true,...await snapshot(),can_edit:profile.role==="admin"});
  if(b.action!=="confirm_denver_driver")throw fail("Unknown action.",400);
  if(profile.role!=="admin")throw fail("Administrator access required.",403);
  let claims;try{claims=JSON.parse(Buffer.from(String(event.headers?.authorization||event.headers?.Authorization||"").split(" ")[1].split(".")[1],"base64url").toString());}catch{throw fail("Sign in again.",401);}
  if(claims.aal!=="aal2")throw fail("Complete dispatch two-factor authentication before making changes.",403);
  if(!UUID.test(String(b.id||""))||b.confirmed!==true)throw fail("Confirm the driver's Denver coverage first.",400);
  const driver=first(await supabaseRequest("drivers?select=id,service_area,vehicle_make_model,active&id=eq."+b.id+"&limit=1"));
  if(!driver)throw fail("Driver not found.",404);
  if(isApplication(driver))throw fail("Review this application in Driver Onboarding first.",409);
  const old=first(await supabaseRequest("mg_driver_markets?select=market_id&driver_id=eq."+b.id+"&limit=1"));
  if(old)throw fail("Driver already has a market. Refresh the directory.",409);
  await supabaseRequest("mg_driver_markets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({driver_id:b.id,market_id:"denver-co",source:"dispatch_verified"})});
  return toJsonResponse(200,{ok:true});
 }catch(e){const status=e.data?.code==="23505"?409:e.statusCode>=400&&e.statusCode<500?e.statusCode:503;return toJsonResponse(status,{error:status===503?"Market directory unavailable. Try again or contact the administrator.":status===409?"Record requires review or has changed. Refresh the directory.":e.message});}
};
exports._test={summarize};

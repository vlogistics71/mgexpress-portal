"use strict";
const {requireDispatchAccess,supabaseRequest,toJsonResponse}=require("./_shared");
const {isProductionRequest}=require("./_payment-environment");
const {reconcilePage}=require("./_stripe-financial-ledger");
exports.handler=async event=>{
 if(event.httpMethod!=="POST")return toJsonResponse(405,{error:"Method not allowed"});
 try{
  const {user}=await requireDispatchAccess(event);
  const profiles=await supabaseRequest("profiles?select=role,team_disabled_at&id=eq."+encodeURIComponent(user.id)+"&limit=1");
  if(!profiles?.length||profiles[0].team_disabled_at||!["admin","staff","dispatcher"].includes(String(profiles[0].role).toLowerCase()))return toJsonResponse(403,{error:"Dispatch access required."});
  const body=JSON.parse(event.body||"{}");
  if(body.cursor!==undefined&&body.cursor!==null&&typeof body.cursor!=="string")return toJsonResponse(400,{error:"Invalid cursor."});
  const write=body.write===true;
  if(write&&(!isProductionRequest(event)||(process.env.CONTEXT&&process.env.CONTEXT!=="production")))return toJsonResponse(409,{error:"Preview deploy cannot write financial records."});
  const result=await reconcilePage(body.cursor,{write});
  return toJsonResponse(200,{ok:true,dry_run:!write,...result});
 }catch(e){console.error("Stripe reconciliation failed",e?.statusCode||500);return toJsonResponse(e.statusCode||500,{error:e.statusCode===409?e.message:"Unable to reconcile Stripe. Previously saved transactions remain intact. Retry the same batch."});}
};

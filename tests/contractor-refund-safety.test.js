const test=require("node:test"),assert=require("node:assert/strict");
const sharedPath=require.resolve("../netlify/functions/_shared");
const ledgerPath=require.resolve("../netlify/functions/_stripe-financial-ledger");
const handlerPath=require.resolve("../netlify/functions/refund-payment");
const id="11111111-1111-4111-8111-111111111111",actor="22222222-2222-4222-8222-222222222222";
function harness({status="cancelled",reserve=true,refundStatus="succeeded",record=true}={}){
 const originalFetch=global.fetch,oldShared=require.cache[sharedPath],oldLedger=require.cache[ledgerPath],oldHandler=require.cache[handlerPath],oldContext=process.env.CONTEXT;
 let calls=[];
 const shared={getStripeSecretKey:()=>"sk_test_mock",loadQuoteById:async()=>({id,status,master_contractor_offer_id:"test",payment_status:"paid",job_number:"TEST",special_instructions:"route"}),parseAmountToCents:x=>Math.round(Number(x)*100),requireDispatchAccess:async()=>({user:{id:actor}}),sendResendEmail:async()=>({configured:false}),supabaseRequest:async(path,options)=>{calls.push(path);if(path==="rpc/mc_reserve_refund")return reserve;if(path==="rpc/mc_record_refund")return record;throw Error("Unexpected database request "+path);},toJsonResponse:(statusCode,body)=>({statusCode,body:JSON.stringify(body)})};
 require.cache[sharedPath]={id:sharedPath,filename:sharedPath,loaded:true,exports:shared};
 require.cache[ledgerPath]={id:ledgerPath,filename:ledgerPath,loaded:true,exports:{reconcileSession:async()=>{}}};
 delete require.cache[handlerPath];process.env.CONTEXT="production";
 global.fetch=async(url,options)=>{const path=new URL(url).pathname;calls.push(path);let data;if(path==="/v1/checkout/sessions")data={data:[{metadata:{quote_id:id},payment_status:"paid",payment_intent:"pi_mock"}]};else if(path==="/v1/payment_intents/pi_mock")data={latest_charge:"ch_mock"};else if(path==="/v1/charges/ch_mock")data={amount:15000,amount_refunded:0};else if(path==="/v1/refunds"){assert.equal(options.method,"POST");data={id:"re_mock",amount:15000,status:refundStatus};}else throw Error("Unexpected network path "+path);return {ok:true,json:async()=>data};};
 return {calls,handler:require(handlerPath).handler,restore(){global.fetch=originalFetch;for(const [p,v] of [[sharedPath,oldShared],[ledgerPath,oldLedger],[handlerPath,oldHandler]]){if(v)require.cache[p]=v;else delete require.cache[p];}if(oldContext===undefined)delete process.env.CONTEXT;else process.env.CONTEXT=oldContext;}};
}
const event=host=>({httpMethod:"POST",headers:{host},body:JSON.stringify({quote_id:id,refund_type:"full",request_id:"fixture",reason:"Synthetic refund"})});
test("preview blocks all refund actions",async()=>{const h=harness();try{const result=await h.handler(event("deploy-preview-115--mgexportal.netlify.app"));assert.equal(result.statusCode,403);assert.equal(h.calls.length,0);}finally{h.restore();}});
test("active contractor job cannot refund",async()=>{const h=harness({status:"picked_up"});try{const result=await h.handler(event("portal.migenteexpress.com"));assert.equal(result.statusCode,409);assert.equal(h.calls.length,0);}finally{h.restore();}});
test("reservation conflict prevents Stripe refund",async()=>{const h=harness({reserve:false});try{const result=await h.handler(event("portal.migenteexpress.com"));assert.equal(result.statusCode,409);assert.ok(h.calls.includes("rpc/mc_reserve_refund"));assert.ok(!h.calls.includes("/v1/refunds"));}finally{h.restore();}});
test("pending refund is not recorded as paid",async()=>{const h=harness({refundStatus:"pending"});try{const result=await h.handler(event("portal.migenteexpress.com"));assert.equal(result.statusCode,409);assert.ok(!h.calls.includes("rpc/mc_record_refund"));}finally{h.restore();}});
test("confirmed refund is reserved before Stripe and recorded once",async()=>{const h=harness();try{const result=await h.handler(event("portal.migenteexpress.com"));assert.equal(result.statusCode,200);assert.ok(h.calls.indexOf("rpc/mc_reserve_refund")<h.calls.indexOf("/v1/refunds"));assert.equal(h.calls.filter(x=>x==="rpc/mc_record_refund").length,1);}finally{h.restore();}});

"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {collectSession,reconcilePage,liveKey}=require("../netlify/functions/_stripe-financial-ledger");
const quote={id:"11111111-1111-4111-8111-111111111111",job_number:"MG-TEST"};
const session={id:"cs_live_example",livemode:true,mode:"payment",status:"complete",payment_status:"paid",metadata:{quote_id:quote.id,job_number:quote.job_number},payment_intent:"pi_example",currency:"usd",amount_total:15027};
const charge={id:"ch_example",livemode:true,paid:true,captured:true,status:"succeeded",payment_intent:"pi_example",currency:"usd",amount_captured:15027,amount_refunded:2000,created:1797271200,balance_transaction:{currency:"usd",fee:466}};
const pi={id:"pi_example",livemode:true,status:"succeeded",currency:"usd",amount_received:15027,latest_charge:charge,metadata:{quote_id:quote.id}};
const refund={id:"re_example",charge:charge.id,payment_intent:pi.id,currency:"usd",amount:2000,created:1797271300,status:"succeeded",balance_transaction:{currency:"usd",fee:0}};
const opts={get:async path=>path.startsWith("payment_intents/")?pi:{data:[refund],has_more:false},load:async()=>quote};
test("verified Stripe charge and refund preserve separate unique transaction IDs and fees",async()=>{
 const r=await collectSession(session,opts);
 assert.equal(r.rows.length,2);
 assert.deepEqual(r.rows.map(x=>[x.stripe_id,x.amount_cents,x.fee_cents]),[["ch_example",15027,466],["re_example",2000,0]]);
});
test("reject unverified, test-mode or incorrectly linked payments",async()=>{
 assert.equal(liveKey("sk_test_example"),false);
 for(const change of [{livemode:false},{payment_status:"unpaid"},{metadata:{quote_id:"invalid"}}])assert.equal((await collectSession({...session,...change},opts)).rows.length,0);
 for(const change of [{amount_total:1},{currency:"eur"},{metadata:{quote_id:quote.id,job_number:"wrong"}}])await assert.rejects(collectSession({...session,...change},opts));
});
test("pending refund is retained as pending and fee unknown is not set to zero",async()=>{
 const r=await collectSession(session,{...opts,get:async path=>path.startsWith("payment_intents/")?pi:{data:[{...refund,status:"pending",balance_transaction:null}],has_more:false}});
 assert.equal(r.rows[1].transaction_status,"pending");assert.equal(r.rows[1].fee_cents,null);
});
test("read-only scan never saves anything, returns exact continuation cursor",async()=>{
 let writes=0;
 const r=await reconcilePage(null,{write:false,get:async()=>({data:[session],has_more:true}),collect:async()=>({rows:[{stripe_id:"ch_example"}]}),save:async()=>writes++});
 assert.equal(writes,0);assert.equal(r.verified,1);assert.equal(r.next_cursor,session.id);
});

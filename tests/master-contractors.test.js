const test=require("node:test"),assert=require("node:assert/strict");
const {validate}=require("../netlify/functions/master-contractors")._test;
const record={company_name:"Example Fleet",owner_name:"Example Owner",email:"owner@example.com",market:"Denver",state:"CO",payout_percent:56,status:"pending"};
test("valid pending onboarding does not grant activation",()=>{assert.equal(validate(record).status,"pending");assert.equal(validate(record).w9_verified,false);});
test("reject invalid payout and state",()=>{for(const x of [0,101,"",null,"invalid"])assert.throws(()=>validate({...record,payout_percent:x}));assert.throws(()=>validate({...record,state:"ZZ"}));});
test("activation needs all verifications and current insurance",()=>{assert.throws(()=>validate({...record,status:"active"}));assert.throws(()=>validate({...record,status:"active",w9_verified:true,insurance_verified:true,agreement_verified:true,insurance_expires:"2000-01-01"}));assert.equal(validate({...record,status:"active",w9_verified:true,insurance_verified:true,agreement_verified:true,insurance_expires:"2099-01-01"}).status,"active");});
test("preview API denies access to production records",async()=>{const r=await require("../netlify/functions/master-contractors").handler({httpMethod:"POST",headers:{host:"deploy-preview-109--mgexportal.netlify.app"},body:'{"action":"list"}'});assert.equal(r.statusCode,503);});

test("inactive contractors can be saved without completed onboarding",()=>{const r=validate({...record,status:"inactive"});assert.equal(r.status,"inactive");assert.equal(r.w9_verified,false);});
test("active creation must satisfy the same verification validation",()=>{assert.throws(()=>validate({...record,status:"active",w9_verified:true,insurance_verified:true,agreement_verified:false,insurance_expires:"2099-01-01"}));});

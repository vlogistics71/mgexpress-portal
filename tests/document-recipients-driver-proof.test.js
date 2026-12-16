"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseRecipients, documentRecipients } = require("../netlify/functions/_document-recipients");
const { driverPhotoPath, loadEvidence } = require("../netlify/functions/_bol-evidence");
test("alternate recipient and copy do not change saved address", () => {
 const prev=process.env.MG_DOCUMENT_CC_EMAIL;
 try{
  delete process.env.MG_DOCUMENT_CC_EMAIL;
  assert.deepEqual(documentRecipients({to_email:"new@example.com",copy_dispatch:true},"old@example.com",{email:"staff@example.com"}),{to:["new@example.com"],cc:["staff@example.com"]});
  process.env.MG_DOCUMENT_CC_EMAIL="owner@example.com";
  assert.deepEqual(documentRecipients({to_email:"new@example.com, owner@example.com",copy_dispatch:true},"old@example.com",{email:"staff@example.com"}),{to:["new@example.com","owner@example.com"],cc:[]});
 }finally{if(prev===undefined)delete process.env.MG_DOCUMENT_CC_EMAIL;else process.env.MG_DOCUMENT_CC_EMAIL=prev;}
 assert.throws(()=>parseRecipients("bad"),/valid email/);
 assert.throws(()=>parseRecipients("x@example.com\nbcc: y@example.com"),/Invalid/);
});
test("driver evidence only uses matching private job paths", async()=>{
 const q={id:"job-id",assigned_driver_id:"driver-id",pickup_photo_url:"driver-id/job-id/pickup-1765800000000.jpg",delivery_photo_url:"driver-id/job-id/delivery-1765800001000.jpg"};
 assert.equal(driverPhotoPath(q.pickup_photo_url,q,"pickup"),q.pickup_photo_url);
 assert.equal(driverPhotoPath("other/job-id/pickup-1765800000000.jpg",q,"pickup"),"");
 assert.equal(driverPhotoPath("driver-id/job-id/../pickup-1765800000000.jpg",q,"pickup"),"");
 assert.equal(driverPhotoPath("https://evil.example/storage/v1/object/public/delivery-photos/"+q.pickup_photo_url,q,"pickup"),"");
 const calls=[];
 const result=await loadEvidence(q,{supabaseRequest:async()=>[],storageFetch:async(bucket,path)=>{calls.push([bucket,path]);return Buffer.from([255,216,255,0]);}});
 assert.deepEqual(calls,[["delivery-photos",q.pickup_photo_url],["delivery-photos",q.delivery_photo_url]]);
 assert.equal(result.length,2);
});


test("standalone BOL sends to recipient only by default; dispatch copy is opt-in and deduped",()=>{
 const prev=process.env.MG_DOCUMENT_CC_EMAIL;
 try{
  process.env.MG_DOCUMENT_CC_EMAIL="dispatch@example.com";
  const staff={email:"staff@example.com"};
  assert.deepEqual(documentRecipients({bol_only:true,to_email:"customer@example.com, CUSTOMER@example.com"},"old@example.com",staff),{to:["CUSTOMER@example.com"],cc:[]});
  assert.deepEqual(documentRecipients({bol_only:true,copy_dispatch:true,to_email:"customer@example.com"},"old@example.com",staff),{to:["customer@example.com"],cc:["dispatch@example.com"]});
  assert.deepEqual(documentRecipients({bol_only:true,copy_dispatch:true,to_email:"DISPATCH@example.com"},"old@example.com",staff),{to:["DISPATCH@example.com"],cc:[]});
  assert.deepEqual(documentRecipients({to_email:"customer@example.com"},"old@example.com",staff),{to:["customer@example.com"],cc:[]});
  assert.deepEqual(documentRecipients({to_email:"customer@example.com",copy_dispatch:true},"old@example.com",staff),{to:["customer@example.com"],cc:["dispatch@example.com"]});
 }finally{if(prev===undefined)delete process.env.MG_DOCUMENT_CC_EMAIL;else process.env.MG_DOCUMENT_CC_EMAIL=prev;}
});

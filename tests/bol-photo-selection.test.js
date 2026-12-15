"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {listEvidence,loadEvidence}=require("../netlify/functions/_bol-evidence");
test("BOL photo selection is scoped to job, can omit all, and never deletes originals",async()=>{
 const quote={id:"job",assigned_driver_id:"driver",pickup_photo_url:"driver/job/pickup-1765800000000.jpg",delivery_photo_url:"driver/job/delivery-1765800001000.jpg"};
 const calls=[],opts={supabaseRequest:async()=>[{job_id:"job",attachment_type:"delivery_photo",storage_path:"job/1765800002000-photo.jpg"},{job_id:"other",attachment_type:"delivery_photo",storage_path:"other/1765800002000-photo.jpg"}],storageFetch:async(bucket,path)=>{calls.push([bucket,path]);return Buffer.from([255,216,255,0]);}};
 const photos=await listEvidence(quote,opts);
 assert.equal(photos.length,3);
 assert.equal(calls.length,0);
 const selected=await loadEvidence(quote,{...opts,photoIds:[photos[1].id]});
 assert.equal(selected.length,1);
 assert.deepEqual(calls,[["delivery-photos",quote.delivery_photo_url]]);
 calls.length=0;
 assert.deepEqual(await loadEvidence(quote,{...opts,photoIds:[]}),[]);
 await assert.rejects(loadEvidence(quote,{...opts,photoIds:["foreign-job-photo"]}),/selection/);
 assert.equal(calls.length,0);
 assert.equal((await loadEvidence(quote,opts)).length,3);
});

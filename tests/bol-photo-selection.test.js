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

test("multi-stop folder photos are found without quote links, deduplicated and scoped",async()=>{
 const quote={id:"job",assigned_driver_id:"driver",delivery_photo_url:"driver/job/delivery-1797407393847.jpg"};
 const listCalls=[];
 const opts={supabaseRequest:async()=>[],storageList:async(bucket,prefix)=>{
  listCalls.push([bucket,prefix]);
  return [{id:"one",name:"delivery-1797407393847.jpg",created_at:"2026-12-16T07:49:55Z"},{id:"two",name:"delivery-1797407458969.jpg",created_at:"2026-12-16T07:51:00Z"},{id:"foreign",name:"../other/delivery-1797407458969.jpg"},{id:"bad",name:"not-a-photo.txt"},{name:"folder"}];
 }};
 const rows=await listEvidence(quote,opts);
 assert.equal(rows.length,2);
 assert.deepEqual(listCalls,[["delivery-photos","driver/job"]]);
 assert.equal(rows[1].path,"driver/job/delivery-1797407458969.jpg");
 const unlinked=await listEvidence({...quote,delivery_photo_url:null},opts);
 assert.equal(unlinked.length,2);
 assert.deepEqual(unlinked.map(r=>r.id),rows.map(r=>r.id));
 await assert.rejects(listEvidence(quote,{...opts,storageList:async()=>{throw Error("storage offline");}}),/offline/);
});

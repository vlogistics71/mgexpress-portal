"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validate}=require("../netlify/functions/market-settings")._test;
const sample={market_id:"phoenix-az",opening_time:"07:00",closing_time:"17:00",service_cities:["Mesa","Phoenix"]};
test("normalizes Phoenix cities and keeps activation fields out",()=>{assert.deepEqual(validate({...sample,dispatch_enabled:true}),{opening_time:"07:00",closing_time:"17:00",service_cities:["Phoenix","Mesa"]});});
test("rejects Denver edits",()=>assert.throws(()=>validate({...sample,market_id:"denver-co"})));
test("rejects invalid hours and less than an hour",()=>{for(const opening_time of ["7:00","24:00","16:30","17:00","18:00"])assert.throws(()=>validate({...sample,opening_time}));});
test("rejects invalid, empty or duplicate service cities",()=>{for(const service_cities of [[],["Denver"],["Mesa","Mesa"],null])assert.throws(()=>validate({...sample,service_cities}));});

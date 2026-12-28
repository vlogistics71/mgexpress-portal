"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {handler,_marketTest}=require("../netlify/functions/public-quote");
const {detectPublicMarket}= _marketTest;
test("Colorado and Arizona route classification",()=>{assert.equal(detectPublicMarket([{state:"CO"},{state:"co"}]),"denver-co");assert.equal(detectPublicMarket([{state:"CO"},{state:"AZ"}]),"phoenix-az");assert.equal(detectPublicMarket([{state:"Arizona"}]),"phoenix-az");assert.equal(detectPublicMarket([{state:"CO"},{state:"WY"}]),null);});
const base={request_source:"voice",customer_name:"Preview test",customer_phone:"5550101000",pickup_address:"123 Main St",pickup_city:"Denver",pickup_state:"CO",pickup_zip:"80202",delivery_address:"456 Oak Ave",delivery_city:"Denver",delivery_state:"CO",delivery_zip:"80203",piece_count:1,preferred_pickup_time:"08:00",preferred_delivery_time:"10:00",vehicle_type:"car"};
function event(body,host="portal.migenteexpress.com"){return {httpMethod:"POST",headers:{host},body:JSON.stringify(body)};}
test("Arizona delivery blocked before any network access",async()=>{const r=await handler(event({...base,delivery_city:"Phoenix",delivery_state:"AZ",delivery_zip:"85001"}));assert.equal(r.statusCode,422);assert.equal(JSON.parse(r.body).code,"MARKET_NOT_OPEN");});
test("Arizona additional stop blocked",async()=>{const r=await handler(event({...base,drops:[{address:base.delivery_address,city:base.delivery_city,state:"CO",zip:base.delivery_zip},{address:"789 Main St",city:"Mesa",state:"AZ",zip:"85201"}]}));assert.equal(r.statusCode,422);});
test("Arizona return ZIP blocked",async()=>{const r=await handler(event({...base,return_required:"true",return_location_type:"different_location",return_zip:"85001"}));assert.equal(r.statusCode,422);});
test("preview host cannot submit",async()=>{const r=await handler(event(base,"deploy-preview-1--mgexportal.netlify.app"));assert.equal(r.statusCode,503);});

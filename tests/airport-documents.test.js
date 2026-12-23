const test=require("node:test");
const assert=require("node:assert/strict");
const {parseFile,hash}=require("../netlify/functions/airport-documents")._test;
test("accept supported file signatures only within allowed size",()=>{
 const pdf=Buffer.from("%PDF-1.7\nexample").toString("base64");
 assert.equal(parseFile({content:pdf,mime:"application/pdf"}).mime,"application/pdf");
 assert.throws(()=>parseFile({content:pdf,mime:"image/png"}));
 assert.throws(()=>parseFile({content:Buffer.from("<script>alert(1)</script>").toString("base64"),mime:"application/pdf"}));
 assert.throws(()=>parseFile({content:Buffer.alloc(2097153).toString("base64"),mime:"application/pdf"}));
 assert.throws(()=>parseFile({content:"%%bad%%",mime:"application/pdf"}));
});
test("upload tokens are hashed before database lookup",()=>{
 const token="a".repeat(64);
 assert.match(hash(token),/^[a-f0-9]{64}$/);
 assert.notEqual(hash(token),token);
 assert.notEqual(hash(token),hash("b".repeat(64)));
});

test("preview requests never perform airport document operations",async()=>{
 const {handler}=require("../netlify/functions/airport-documents");
 const prior=process.env.AIRPORT_DOCUMENTS_ENABLED;
 process.env.AIRPORT_DOCUMENTS_ENABLED="true";
 try{
  const result=await handler({httpMethod:"POST",headers:{host:"deploy-preview-107--mgexportal.netlify.app"},body:JSON.stringify({action:"request"})});
  assert.equal(result.statusCode,503);
 }finally{if(prior===undefined)delete process.env.AIRPORT_DOCUMENTS_ENABLED;else process.env.AIRPORT_DOCUMENTS_ENABLED=prior;}
});
test("disabled feature rejects document operations on the live hostname",async()=>{
 const {handler}=require("../netlify/functions/airport-documents");
 const prior=process.env.AIRPORT_DOCUMENTS_ENABLED;
 delete process.env.AIRPORT_DOCUMENTS_ENABLED;
 try{
  const result=await handler({httpMethod:"POST",headers:{host:"portal.migenteexpress.com"},body:JSON.stringify({action:"upload"})});
  assert.equal(result.statusCode,503);
 }finally{if(prior!==undefined)process.env.AIRPORT_DOCUMENTS_ENABLED=prior;}
});

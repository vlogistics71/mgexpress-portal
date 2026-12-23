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

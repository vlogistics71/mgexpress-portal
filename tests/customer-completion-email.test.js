const test=require("node:test");
const assert=require("node:assert/strict");
const {customerEmailItems,customerEmailContent}=require("../netlify/functions/send-document-package")._test;
const q={id:"test-id",job_number:"Web-TEST-01",customer_name:"Test & Customer"};
test("select all four items or any individual item; invalid items fail closed",()=>{
 assert.deepEqual(customerEmailItems(["review","bol","invoice","pod"]),["invoice","pod","bol","review"]);
 for(const item of ["invoice","pod","bol","review"])assert.deepEqual(customerEmailItems([item]),[item]);
 for(const invalid of [[],null,"invoice",["label"],["invoice","invoice"],["review","unknown"]])assert.throws(()=>customerEmailItems(invalid),{statusCode:400});
});
test("combined email lists only chosen documents and optionally requests honest feedback",()=>{
 const all=customerEmailContent(q,["invoice","pod","bol","review"]);
 assert.match(all.text,/Invoice PDF/);
 assert.match(all.text,/Proof of Delivery PDF/);
 assert.match(all.text,/Bill of Lading PDF/);
 assert.match(all.html,/Leave a Google Review/);
 assert.match(all.html,/Test &amp; Customer/);
 const single=customerEmailContent(q,["invoice"]);
 assert.match(single.text,/Invoice PDF/);
 assert.doesNotMatch(single.text,/Proof of Delivery|Bill of Lading|g\.page/);
 const review=customerEmailContent(q,["review"]);
 assert.doesNotMatch(review.text,/Attached for your records/);
 assert.match(review.text,/honest Google review/);
});

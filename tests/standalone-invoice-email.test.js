const test = require("node:test");
const assert = require("node:assert/strict");
const { PDFDocument } = require("pdf-lib");
const { _test: email } = require("../netlify/functions/send-invoice-email");
const { buildInvoice } = require("../netlify/functions/send-document-package");

const quote = { id:"test-job",job_number:"Web-TEST-01",customer_name:"Test & Customer",pickup_address:"100 Test St",delivery_address:"200 Test St",customer_charge:52.27,payment_status:"paid",created_at:"2026-12-22T12:00:00Z" };
function render(status, actionUrl="https://example.com/pay"){
 return email.buildInvoiceEmail({quote,invoiceNumber:"INV-Web-TEST-01",serviceDate:"Dec 22, 2026",invoiceTotal:"$52.27",paymentStatusLabel:status,actionUrl,logoSrc:"cid:mg-express-logo"});
}
test("paid invoice clearly confirms zero balance and does not ask customer to pay",()=>{
 const e=render("PAID IN FULL");
 assert.match(e.html,/PAID IN FULL/);
 assert.match(e.text,/Amount Due: \$0\.00/);
 assert.match(e.html,/cid:mg-express-logo/);
 assert.match(e.html,/Test &amp; Customer/);
 assert.match(e.text,/PDF is attached/);
 assert.doesNotMatch(e.html,/example\.com\/pay/);
 assert.doesNotMatch(e.html,/portal\.migenteexpress\.com/);
});
test("unpaid invoice retains secure action; refunded and cancelled invoices do not",()=>{
 assert.match(render("UNPAID").html,/https:\/\/example\.com\/pay/);
 assert.doesNotMatch(render("UNPAID","javascript:alert(1)").html,/javascript:/);
 assert.doesNotMatch(render("REFUNDED").html,/example\.com\/pay/);
 assert.equal(email.normalizePaymentStatusLabel("paid",{status:"cancelled"}),"CANCELLED");
 assert.equal(email.normalizePaymentStatusLabel("refunded",{}),"REFUNDED");
 assert.equal(email.normalizePaymentStatusLabel("account",{}),"ACCOUNT BILLING");
 assert.equal(email.normalizePaymentStatusLabel("",{}),"REVIEW REQUIRED");
});
test("official generator returns a parseable PDF without external logo",async t=>{
 t.mock.method(globalThis,"fetch",async()=>({ok:false,status:503}));
 const pdf=await buildInvoice(quote,null);
 assert.equal(pdf.subarray(0,5).toString(),"%PDF-");
 const doc=await PDFDocument.load(pdf);
 assert.ok(doc.getPageCount()>=1);
 assert.equal(doc.getCreationDate().toISOString(),quote.created_at.replace("Z",".000Z"));
});

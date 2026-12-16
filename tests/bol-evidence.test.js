"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const { PDFDocument } = require("pdf-lib");
const { freshRequire, stubModule } = require("./_helpers");

const ID = "55555555-5555-4555-8555-555555555555";
// No network in tests (the PDF logo fetch is allowed to fail gracefully).
global.fetch = async () => { throw new Error("network disabled in tests"); };
const originalWarn = console.warn;
console.warn = () => {};
test.after(() => { console.warn = originalWarn; });

function tinyPng() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255, 255]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const ev = () => freshRequire("netlify/functions/_bol-evidence.js");

test("only job-owned, traversal-free storage paths are accepted", () => {
  const { validJobPath } = ev();
  assert.equal(validJobPath(`${ID}/1765800000000-pickup.jpg`, ID), true);
  for (const bad of [`other/${ID}/x.jpg`, `${ID}/../other/x.jpg`, `${ID}/sub/x.jpg`, `${ID}/`, `../${ID}/x.jpg`, `${ID}/.hidden`, "", `${ID}x/a.jpg`]) assert.equal(validJobPath(bad, ID), false, bad);
});

test("evidence rows are filtered to this job, photo types and newest two per type", () => {
  const { selectEvidenceRows } = ev();
  const rows = [
    { job_id: ID, attachment_type: "pickup_photo", storage_path: `${ID}/1765800000000-a.jpg` },
    { job_id: ID, attachment_type: "pickup_photo", storage_path: `${ID}/1765800001000-b.jpg` },
    { job_id: ID, attachment_type: "pickup_photo", storage_path: `${ID}/1765800002000-c.jpg` },
    { job_id: ID, attachment_type: "delivery_photo", storage_path: `${ID}/1765800003000-d.jpg`, created_at: "2026-12-15T18:00:00Z" },
    { job_id: "other", attachment_type: "delivery_photo", storage_path: `${ID}/1765800004000-e.jpg` },
    { job_id: ID, attachment_type: "delivery_photo", storage_path: `other/1765800005000-f.jpg` },
    { job_id: ID, attachment_type: "po_document", storage_path: `${ID}/1765800006000-g.pdf` }
  ];
  const picked = selectEvidenceRows(rows, ID).map(r => r.storage_path.split("-").pop());
  assert.deepEqual(picked, ["c.jpg", "b.jpg", "d.jpg"]);
});

test("timestamps prefer the recorded time, then the upload-time file prefix", () => {
  const { uploadedAt } = ev();
  assert.equal(uploadedAt({ created_at: "2026-12-15T18:00:00Z" }).source, "recorded");
  const fromPath = uploadedAt({ storage_path: `${ID}/1765800000000-a.jpg` });
  assert.equal(fromPath.source, "upload");
  assert.equal(fromPath.at.getTime(), 1765800000000);
  assert.equal(uploadedAt({ storage_path: `${ID}/photo.jpg` }).source, "unknown");
});

test("loadEvidence fetches only validated paths and rejects non-images", async () => {
  const { loadEvidence } = ev();
  const fetched = [];
  const evidence = await loadEvidence({ id: ID }, {
    supabaseRequest: async () => [
      { job_id: ID, attachment_type: "pickup_photo", storage_path: `${ID}/1765800000000-a.png` },
      { job_id: ID, attachment_type: "delivery_photo", storage_path: `${ID}/1765800001000-b.heic` },
      { job_id: ID, attachment_type: "delivery_photo", storage_path: `../secrets/x.png` }
    ],
    storageFetch: async (bucket, path) => { fetched.push(bucket + ":" + path); return path.endsWith(".png") ? tinyPng() : Buffer.from("not an image"); }
  });
  assert.deepEqual(fetched, [`auto-parts-files:${ID}/1765800000000-a.png`, `auto-parts-files:${ID}/1765800001000-b.heic`]);
  assert.equal(evidence[0].kind, "png");
  assert.equal(evidence[1].bytes, null);
  assert.match(evidence[1].note, /cannot be embedded/);
});

function loadPackage(dbRows = {}) {
  stubModule("netlify/functions/_shared.js", {
    loadQuoteById: async () => null, requireDispatchAccess: async () => ({}), sendResendEmail: async () => ({ configured: false }),
    supabaseRequest: async path => (path.startsWith("delivery_stops") ? dbRows.stops || [] : dbRows.attachments || []),
    toJsonResponse: (statusCode, body) => ({ statusCode, body: JSON.stringify(body) })
  });
  freshRequire("netlify/functions/_bol-evidence.js");
  return freshRequire("netlify/functions/send-document-package.js")._test;
}

const QUOTE = { id: ID, job_number: "DSP-300", customer_name: "Customer", pickup_address: "100 Main St", delivery_address: "200 Oak St", pod_recipient_name: "J. Smith", customer_charge: 50 };
const pages = async buffer => (await PDFDocument.load(buffer)).getPageCount();

test("single-stop BOL, invoice and label stay one page each (package preserved)", async () => {
  const { buildBol, buildInvoice, buildLabel } = loadPackage();
  assert.equal(await pages(await buildBol(QUOTE)), 1);
  assert.equal(await pages(await buildInvoice(QUOTE)), 1);
  assert.equal(await pages(await buildLabel(QUOTE)), 1);
});

test("BOL adds route stops and embedded proof photos with recipient", async () => {
  const { buildBol } = loadPackage();
  const stops = [
    { quote_id: ID, stop_type: "pickup", sequence: 0, address: "100 Main St", status: "completed" },
    { quote_id: ID, stop_type: "drop", sequence: 1, address: "200 Oak St", leg_miles: 3.2, status: "completed", recipient_name: "Ana", completed_at: "2026-12-15T18:00:00Z" },
    { quote_id: ID, stop_type: "drop", sequence: 2, address: "300 Pine Ave", leg_miles: 7.5, status: "pending" }
  ];
  const evidence = [
    { type: "pickup_photo", at: new Date("2026-12-15T17:00:00Z"), source: "recorded", bytes: tinyPng(), kind: "png" },
    { type: "delivery_photo", at: null, source: "unknown", bytes: null, kind: "", note: "Photo on file but could not be loaded" }
  ];
  const pdf = await buildBol(QUOTE, { stops, evidence });
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 2);
  assert.ok(pdf.length > 2000);
});


test("multi-stop BOL integrates ordered drops and keeps packed notes out of deadline", async()=>{
  const {buildBol}=loadPackage();
  const stops=Array.from({length:5},(_,i)=>({quote_id:ID,stop_type:"drop",sequence:i+1,address:(200+i)+" Oak St",city:"Denver",state:"CO",zip:"80202",leg_miles:10,status:"pending",contact_name:"Contact "+i}));
  const q={...QUOTE,scheduled_date:"2026-12-16",piece_count:1,package_weight:"2_to_20_lbs",special_instructions:"Preferred pickup time: 11:30 AM\nDeliver by time: 4:00 PM\nRequested pickup date: 2026-12-16\n[MULTI-STOP ROUTE]\n"+("Duplicate route text ".repeat(150))+"\n[/MULTI-STOP ROUTE]"};
  const count=await pages(await buildBol(q,{stops}));
  assert.ok(count<=2,"five stops and shipment record should fit within two pages, not three duplicated pages");
});

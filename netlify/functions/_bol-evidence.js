"use strict";
// Private pickup / delivery photo evidence for the BOL PDF.
// Photos are read with the service role from the private "auto-parts-files"
// bucket, and only when the attachment row belongs to the job AND its storage
// path sits inside that job's own folder. Nothing is ever exposed by URL.
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const BUCKET = "auto-parts-files";
const PHOTO_TYPES = ["pickup_photo", "delivery_photo"];
const MAX_PER_TYPE = 2;
const MAX_BYTES = 8 * 1024 * 1024;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;

function validJobPath(path, quoteId) {
  const value = String(path || "");
  const prefix = `${quoteId}/`;
  if (!quoteId || !value.startsWith(prefix)) return false;
  const name = value.slice(prefix.length);
  return SAFE_NAME.test(name) && !name.includes("..");
}

function uploadedAt(row) {
  const created = row?.created_at ? new Date(row.created_at) : null;
  if (created && !Number.isNaN(created.getTime())) return { at: created, source: "recorded" };
  // job.html names files "<jobId>/<Date.now()>-<name>" at upload time.
  const ms = Number(/^\d{13}(?=-)/.exec(String(row?.storage_path || "").split("/").pop() || "")?.[0]);
  if (Number.isFinite(ms) && ms > 1.5e12 && ms < Date.now() + 864e5) return { at: new Date(ms), source: "upload" };
  return { at: null, source: "unknown" };
}

function imageKind(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  return "";
}

/** Selects the newest valid rows per type. Pure, for tests. */
function selectEvidenceRows(rows, quoteId) {
  const result = [];
  for (const type of PHOTO_TYPES) {
    const matching = (Array.isArray(rows) ? rows : [])
      .filter(row => String(row?.job_id) === String(quoteId) && row.attachment_type === type && validJobPath(row.storage_path, quoteId))
      .sort((a, b) => (uploadedAt(b).at?.getTime() || 0) - (uploadedAt(a).at?.getTime() || 0))
      .slice(0, MAX_PER_TYPE);
    result.push(...matching);
  }
  return result;
}

// Job references are storage paths, never external URLs fetched by the server.
function driverPhotoPath(value, quote, type) {
  let path = String(value || "").trim();
  if (/^https?:\/\//i.test(path)) {
    try {
      const u = new URL(path);
      const base = new URL(process.env.SUPABASE_URL || "https://dczlucwfjayymlwbzzdi.supabase.co");
      if (u.origin !== base.origin) return "";
      const marker = "/storage/v1/object/public/delivery-photos/";
      if (!u.pathname.startsWith(marker)) return "";
      path = decodeURIComponent(u.pathname.slice(marker.length));
    } catch (_) { return ""; }
  }
  const parts = path.split("/");
  if (parts.length !== 3 || !quote.assigned_driver_id || parts[0] !== String(quote.assigned_driver_id) || parts[1] !== String(quote.id)) return "";
  if (!["pickup","delivery","signature"].includes(type) || !new RegExp("^"+type+"-\\d{13}\\.jpg$").test(parts[2])) return "";
  return path;
}
function driverEvidenceRows(quote) {
  const photos = ["pickup","delivery"].filter(stage=>quote[stage+"_photo_url"]).map(stage=>{
    const path=driverPhotoPath(quote[stage+"_photo_url"],quote,stage);
    const at=uploadedAt({created_at:quote[stage+"_photo_uploaded_at"],storage_path:path.split("/").pop().replace(/^(pickup|delivery)-(\d{13})\.jpg$/,"$2-photo.jpg")});
    return {id:"driver:"+stage+":"+path,type:stage+"_photo",bucket:"delivery-photos",path,...at,note:path?"":"Photo reference could not be verified for this job."};
  });
  if (quote.delivery_signature_url) {
    const path=driverPhotoPath(quote.delivery_signature_url,quote,"signature");
    photos.push({id:"driver:signature:"+path,type:"delivery_signature",bucket:"delivery-photos",path,
      ...uploadedAt({created_at:quote.delivery_signature_uploaded_at,storage_path:path.split("/").pop().replace(/^signature-(\d{13})\.jpg$/,"$1-photo.jpg")}),
      note:path?"":"Signature reference could not be verified for this job."});
  }
  return photos;
}
// Discover photos saved by the multi-stop driver workflow without a main-job reference.
async function listStoredDriverEvidence(quote,storageList) {
  if(!storageList||!quote.assigned_driver_id||!quote.id)return [];
  const prefix=String(quote.assigned_driver_id)+"/"+String(quote.id);
  // This prefix is derived only from the server-loaded job, never from the request.
  if(!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+$/.test(prefix))throw Error("Invalid job photo folder.");
  const rows=await storageList("delivery-photos",prefix);
  if(!Array.isArray(rows))throw Error("Invalid photo list response.");
  return rows.flatMap(row=>{
    const name=String(row?.name||"");
    const match=/^(pickup|delivery)-(\d{13})\.jpg$/.exec(name);
    if(!match||!row.id)return [];
    const stage=match[1],path=driverPhotoPath(prefix+"/"+name,quote,stage);
    if(!path)return [];
    return [{id:"driver:"+stage+":"+path,type:stage+"_photo",bucket:"delivery-photos",path,...uploadedAt({created_at:row.created_at,storage_path:match[2]+"-photo.jpg"}),note:""}];
  }).sort((a,b)=>(a.at?.getTime()||0)-(b.at?.getTime()||0));
}
async function listEvidence(quote,{supabaseRequest,storageList}) {
  let rows=[];
  try {
    rows=await supabaseRequest("auto_parts_attachments?select=*&job_id=eq."+encodeURIComponent(quote.id)+"&attachment_type=in.(pickup_photo,delivery_photo)");
  } catch(error) {console.warn("BOL attachment list unavailable",error.message);throw error;}
  const linked=driverEvidenceRows(quote);
  const discovered=await listStoredDriverEvidence(quote,storageList);
  const photos=new Map(linked.map(row=>[row.id,row]));
  for(const row of discovered)photos.set(row.id,row);
  return [...photos.values(),...selectEvidenceRows(rows,quote.id).map(row=>({
    id:"parts:"+row.attachment_type+":"+row.storage_path,type:row.attachment_type,bucket:BUCKET,path:row.storage_path,...uploadedAt(row),note:""
  }))];
}
function selectEvidence(rows,photoIds) {
  if(photoIds===undefined)return rows;
  const reject=()=>{const e=new Error("Photo selection has changed or is invalid. Reopen the document and select photos again.");e.statusCode=409;throw e;};
  if(!Array.isArray(photoIds)||photoIds.length>30||photoIds.some(id=>typeof id!=="string"||id.length>500))reject();
  const selected=new Set(photoIds);
  if([...selected].some(id=>!rows.some(row=>row.id===id)))reject();
  return rows.filter(row=>selected.has(row.id));
}
async function fetchEvidence(rows,storageFetch) {
  const evidence=[];
  for(const row of rows){
    const item={...row,bytes:null,kind:""};
    if(row.path){
      try{
        const bytes=await storageFetch(row.bucket,row.path,row.bucket==="delivery-photos"?10*1024*1024:MAX_BYTES);
        item.kind=imageKind(bytes);
        if(item.kind)item.bytes=bytes;
        else item.note="Photo format could not be embedded.";
      }catch(_){item.note="Photo on file but could not be loaded.";}
    }
    evidence.push(item);
  }
  return evidence;
}
async function loadDriverEvidence(quote,storageFetch) {
  return fetchEvidence(driverEvidenceRows(quote),storageFetch);
}
async function loadEvidence(quote,{supabaseRequest,storageFetch,storageList,photoIds}) {
  const rows=await listEvidence(quote,{supabaseRequest,storageList});
  return fetchEvidence(selectEvidence(rows,photoIds),storageFetch);
}

function makeStorageList(url, serviceRoleKey) {
  return async (bucket,prefix)=>{
    if(bucket!=="delivery-photos")throw Error("Unsupported photo bucket.");
    const all=[];
    const limit=100;
    for(let offset=0;offset<1000;offset+=limit){
      const response=await fetch(url.replace(/\/$/,"")+"/storage/v1/object/list/"+bucket,{
        method:"POST",headers:{apikey:serviceRoleKey,Authorization:"Bearer "+serviceRoleKey,"Content-Type":"application/json"},
        body:JSON.stringify({prefix,limit,offset,sortBy:{column:"name",order:"asc"}})
      });
      if(!response.ok)throw Error("Unable to list saved proof photos ("+response.status+").");
      const rows=await response.json();
      if(!Array.isArray(rows))throw Error("Invalid photo list.");
      all.push(...rows);
      if(rows.length<limit)return all;
    }
    throw Error("This job has too many photos to list at once. Contact dispatch support.");
  };
}

function makeStorageFetch(url, serviceRoleKey) {
  return async (bucket, path, maxBytes) => {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${url.replace(/\/$/, "")}/storage/v1/object/authenticated/${bucket}/${encoded}`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` }
    });
    if (!response.ok) throw new Error(`Storage returned ${response.status}`);
    const length = Number(response.headers.get("content-length") || 0);
    if (length > maxBytes) throw new Error("Photo too large");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error("Photo too large");
    return bytes;
  };
}

function fmt(date) {
  return date ? date.toLocaleString("en-US", { timeZone: "America/Denver", dateStyle: "medium", timeStyle: "short" }) + " MT" : "Time not recorded";
}

const ascii = value => String(value ?? "").replace(/[‐-―]/g, "-").replace(/[^\x20-\x7e]/g, "").trim();

/**
 * Appends "Route stops" and "Proof photos" pages to an existing BOL PDF.
 * Returns the original bytes untouched when there is nothing to add.
 */
async function appendEvidencePages(pdfBytes, { quote, stops = [], evidence = [] }) {
  const drops = stops.filter(stop => stop.stop_type === "drop");
  if (drops.length < 2 && !evidence.length) return pdfBytes;
  const pdf = await PDFDocument.load(pdfBytes);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = 34;
  const job = ascii(quote.job_number || quote.id);
  let page;
  let y;
  const newPage = title => {
    page = pdf.addPage([612, 792]);
    page.drawText(ascii(title), { x: margin, y: 750, size: 16, font: bold, color: rgb(0.05, 0.05, 0.05) });
    page.drawText(`Job ${job}`, { x: 612 - margin - regular.widthOfTextAtSize(`Job ${job}`, 9), y: 754, size: 9, font: regular });
    page.drawLine({ start: { x: margin, y: 740 }, end: { x: 612 - margin, y: 740 }, thickness: 1, color: rgb(0.12, 0.12, 0.12) });
    y = 722;
  };
  const textLine = (value, options = {}) => {
    const size = options.size || 9;
    const maxWidth = 612 - margin * 2 - (options.indent || 0);
    let text = ascii(value) || "-";
    while (regular.widthOfTextAtSize(text, size) > maxWidth && text.length > 4) text = text.slice(0, -4) + "...";
    page.drawText(text, { x: margin + (options.indent || 0), y, size, font: options.bold ? bold : regular, color: rgb(0.08, 0.08, 0.08) });
    y -= size + 5;
  };

  if (drops.length >= 2) {
    newPage("ROUTE STOPS");
    const total = drops.every(d => d.leg_miles != null) ? drops.reduce((s, d) => s + Number(d.leg_miles), 0) : null;
    textLine(`${drops.length} drops in delivery order${total != null ? ` - ${total.toFixed(1)} total route miles` : ""}`, { bold: true });
    y -= 4;
    for (const stop of drops) {
      if (y < 90) newPage("ROUTE STOPS (CONTINUED)");
      textLine(`Drop ${stop.sequence}: ${[stop.business_name, stop.address, stop.suite_floor, stop.city, stop.zip].filter(Boolean).join(", ")}`, { bold: true });
      textLine(`Recipient: ${stop.contact_name || "-"}${stop.contact_phone ? " - " + stop.contact_phone : ""}${stop.leg_miles != null ? ` | Leg: ${Number(stop.leg_miles).toFixed(1)} mi` : ""}`, { indent: 12 });
      textLine(`Status: ${stop.status}${stop.completed_at ? " at " + fmt(new Date(stop.completed_at)) : stop.failed_at ? " at " + fmt(new Date(stop.failed_at)) : ""}${stop.recipient_name ? " | Received by: " + stop.recipient_name : ""}${stop.dispatch_resolved_at ? " | Resolved by dispatch" : ""}`, { indent: 12 });
      if (stop.instructions) textLine(`Instructions: ${stop.instructions}`, { indent: 12 });
      y -= 6;
    }
  }

  if (evidence.length) {
    newPage("PROOF OF DELIVERY");
    textLine(`Received by: ${quote.pod_recipient_name || "Not recorded"}`, { bold: true });
    textLine("Completed: " + fmt(quote.completed_at ? new Date(quote.completed_at) : null));
    y -= 4;
    const slotHeight = 285;
    for (const item of evidence) {
      if (y - slotHeight < 40) newPage("PROOF PHOTOS (CONTINUED)");
      const label = item.type === "delivery_signature" ? "Customer signature" : item.type === "pickup_photo" ? "Pickup photo" : "Delivery photo";
      textLine(`${label} - ${fmt(item.at)}${item.source === "upload" ? " (device upload time)" : ""}`, { bold: true });
      if (item.bytes) {
        try {
          const image = item.kind === "png" ? await pdf.embedPng(item.bytes) : await pdf.embedJpg(item.bytes);
          const scaled = image.scaleToFit(612 - margin * 2, slotHeight - 30);
          page.drawImage(image, { x: margin, y: y - scaled.height, width: scaled.width, height: scaled.height });
          y -= scaled.height + 16;
          continue;
        } catch (_error) {
          item.note = "Photo on file (could not be embedded)";
        }
      }
      textLine(item.note || "Photo unavailable", { indent: 12 });
      y -= 8;
    }
  }

  return Buffer.from(await pdf.save());
}

module.exports = { listEvidence, selectEvidence, driverPhotoPath, loadDriverEvidence, appendEvidencePages, imageKind, loadEvidence, makeStorageFetch, makeStorageList, selectEvidenceRows, uploadedAt, validJobPath };

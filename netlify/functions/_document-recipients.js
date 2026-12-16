"use strict";
function invalid(message){const e=new Error(message);e.statusCode=400;return e;}
function parseRecipients(value){
 const raw=Array.isArray(value)?value.join(","):String(value??"");
 if(raw.length>1300||/[\r\n]/.test(raw))throw invalid("Invalid email address.");
 const addresses=[...new Map(raw.split(",").map(s=>s.trim()).filter(Boolean).map(s=>[s.toLowerCase(),s])).values()];
 if(!addresses.length||addresses.length>5||addresses.some(s=>s.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s)))throw invalid("Enter one to five valid email addresses separated by commas.");
 return addresses;
}
function documentRecipients(body,storedEmail,user){
 const to=parseRecipients(body.to_email===undefined?storedEmail:body.to_email);
 // A standalone BOL sends only to the specified recipients unless dispatch explicitly requests a copy.
 if(body.bol_only===true&&body.copy_dispatch!==true)return {to,cc:[]};
 const copy=String(process.env.MG_DOCUMENT_CC_EMAIL||user?.email||"").trim();
 if(!copy)throw invalid("No copy email is configured for this dispatcher.");
 const cc=parseRecipients(copy).filter(a=>!to.some(t=>t.toLowerCase()===a.toLowerCase()));
 return {to,cc};
}
module.exports={parseRecipients,documentRecipients};

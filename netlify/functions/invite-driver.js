const { supabaseRequest, sendResendEmail, toJsonResponse } = require("./_shared");

const ACTIVATION_URL = "https://portal.migenteexpress.com/driver-activate.html";
const DRIVER_PORTAL_URL = "https://drivers.migenteexpress.com";

function requireEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function response(statusCode, body) {
  return toJsonResponse(statusCode, body);
}

function text(value) {
  return String(value || "").trim();
}

function unpack(value, key) {
  const part = text(value).split("||").find(item => item.startsWith(`${key}=`));
  if (!part) return "";
  try { return decodeURIComponent(part.slice(key.length + 1)); }
  catch (_error) { return part.slice(key.length + 1); }
}

function setPacked(value, key, newValue) {
  const parts = text(value).split("||").filter(Boolean);
  const encoded = encodeURIComponent(String(newValue || ""));
  let found = false;
  const next = parts.map(part => {
    if (part.startsWith(`${key}=`)) {
      found = true;
      return `${key}=${encoded}`;
    }
    return part;
  });
  if (!found) next.push(`${key}=${encoded}`);
  return next.join("||");
}

function stripApplicationMarker(value) {
  return text(value).split("||")[0].replace("[DRIVER_APPLICATION]", "").trim();
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function authRequest(path, options = {}) {
  const url = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const result = await fetch(`${url}/auth/v1/${path.replace(/^\//, "")}`, {
    ...options,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const bodyText = await result.text();
  let data = null;
  if (bodyText) {
    try { data = JSON.parse(bodyText); }
    catch (_error) { data = bodyText; }
  }
  if (!result.ok) {
    const error = new Error(data?.msg || data?.message || bodyText || `Auth request failed (${result.status})`);
    error.statusCode = result.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function verifyDispatcher(accessToken) {
  if (!accessToken) return null;
  const url = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const result = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${accessToken}` }
  });
  if (!result.ok) return null;
  const user = await result.json();
  const profiles = await supabaseRequest(`profiles?select=id,role&id=eq.${encodeURIComponent(user.id)}`);
  const profile = Array.isArray(profiles) ? profiles[0] : null;
  if (!["admin", "staff", "dispatcher"].includes(text(profile?.role).toLowerCase())) return null;
  return user;
}

async function findAuthUserByEmail(email) {
  const data = await authRequest("admin/users?page=1&per_page=1000", { method: "GET" });
  const users = Array.isArray(data) ? data : (data?.users || []);
  return users.find(user => text(user.email).toLowerCase() === email.toLowerCase()) || null;
}

async function generateActionLink(email, type, fullName) {
  return authRequest("admin/generate_link", {
    method: "POST",
    body: JSON.stringify({
      type,
      email,
      data: { role: "driver", full_name: fullName },
      redirect_to: ACTIVATION_URL
    })
  });
}

// Opening the email URL must not consume the one-time credential.
function driverSetupLink(linkData, type) {
  if (!["invite","recovery"].includes(type)) throw new Error("Unexpected activation type.");
  let token = text(linkData?.hashed_token || linkData?.properties?.hashed_token);
  if (!token) {
    const raw = text(linkData?.action_link || linkData?.properties?.action_link);
    try {
      const url = new URL(raw);
      if (url.origin === new URL(requireEnv("SUPABASE_URL")).origin && url.pathname === "/auth/v1/verify") token = text(url.searchParams.get("token"));
    } catch (_) {}
  }
  if (!token) throw new Error("Supabase did not return a driver setup token.");
  return ACTIVATION_URL + "#token_hash=" + encodeURIComponent(token) + "&type=" + encodeURIComponent(type);
}

async function ensureDriverProfile(userId, fullName) {
  const existing = await supabaseRequest(`profiles?select=id,role&id=eq.${encodeURIComponent(userId)}`);
  const profile = Array.isArray(existing) ? existing[0] : null;
  if (profile && text(profile.role) && text(profile.role).toLowerCase() !== "driver") {
    throw new Error("This email already belongs to a non-driver MG Express account.");
  }
  await supabaseRequest("profiles?on_conflict=id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({ id: userId, role: "driver", full_name: fullName })
  });
}

function driverPortalRecord(application, userId) {
  const record = { id: userId, auth_user_id: userId };
  const copyFields = [
    "full_name", "display_name", "name", "email", "phone", "mobile_phone",
    "vehicle_type", "vehicle", "current_area", "area", "city"
  ];
  for (const field of copyFields) {
    if (Object.prototype.hasOwnProperty.call(application, field)) record[field] = application[field];
  }
  if (Object.prototype.hasOwnProperty.call(application, "vehicle_make_model")) {
    record.vehicle_make_model = stripApplicationMarker(application.vehicle_make_model);
  }
  if (Object.prototype.hasOwnProperty.call(application, "service_area")) {
    record.service_area = stripApplicationMarker(application.service_area);
  }
  if (Object.prototype.hasOwnProperty.call(application, "availability_status")) record.availability_status = "offline";
  if (Object.prototype.hasOwnProperty.call(application, "active")) record.active = true;
  if (Object.prototype.hasOwnProperty.call(application, "is_active")) record.is_active = true;
  if (Object.prototype.hasOwnProperty.call(application, "enabled")) record.enabled = true;
  return record;
}

async function ensurePortalDriver(application, userId) {
  await supabaseRequest("drivers?on_conflict=id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(driverPortalRecord(application, userId))
  });
  if (String(application.id) !== String(userId)) {
    await supabaseRequest(`quotes?assigned_driver_id=eq.${encodeURIComponent(application.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assigned_driver_id: userId })
    });
  }
}

async function updateApplication(application, serviceArea) {
  const payload = { service_area: serviceArea };
  if (Object.prototype.hasOwnProperty.call(application, "active")) payload.active = false;
  if (Object.prototype.hasOwnProperty.call(application, "is_active")) payload.is_active = false;
  if (Object.prototype.hasOwnProperty.call(application, "enabled")) payload.enabled = false;
  await supabaseRequest(`drivers?id=eq.${encodeURIComponent(application.id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function markApplicationLinked(application, userId) {
  let serviceArea = text(application.service_area);
  serviceArea = setPacked(serviceArea, "H", "hired");
  serviceArea = setPacked(serviceArea, "AU", userId);
  await updateApplication(application, serviceArea);
  application.service_area = serviceArea;
  return serviceArea;
}

async function markApplicationInviteSent(application) {
  const invitedAt = new Date().toISOString();
  const serviceArea = setPacked(application.service_area, "IV", invitedAt);
  await updateApplication(application, serviceArea);
  application.service_area = serviceArea;
  return { serviceArea, invitedAt };
}

// Directly added roster drivers already have a stable dispatch record. Link
// that record in place rather than duplicating it or transferring its jobs.
function isDirectRosterDriver(row) {
  return row.active === true &&
    ![row.service_area,row.vehicle_make_model,row.status].some(v=>text(v).includes("[DRIVER_APPLICATION]")) &&
    !["pending","approved","denied"].includes(unpack(row.service_area,"D").toLowerCase()) &&
    !unpack(row.service_area,"AU") && !unpack(row.service_area,"H");
}
async function inviteDirectRosterDriver(application, input, accessToken) {
  const existingEmail = text(application.email);
  const email = text(input.email || existingEmail).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response(400,{error:"Enter a valid driver email."});
  if (application.auth_user_id && email !== existingEmail.toLowerCase()) return response(409,{error:"This driver already has a linked account. Its email cannot be changed here."});
  const requested = text(input.driver_number);
  if (requested && !/^(?:[3-9][0-9])$/.test(requested)) return response(400,{error:"Driver number must be between 30 and 99."});
  let authUser = await findAuthUserByEmail(email);
  if (authUser) {
    const profiles = await supabaseRequest("profiles?select=id,role&id=eq."+encodeURIComponent(authUser.id));
    if (text(profiles?.[0]?.role).toLowerCase() !== "driver") return response(409,{error:"That email belongs to a non-driver account. Enter a different email for this driver."});
    if (application.auth_user_id && String(application.auth_user_id) !== String(authUser.id)) return response(409,{error:"This driver is linked to a different account."});
    const linked = await supabaseRequest("drivers?select=id&auth_user_id=eq."+encodeURIComponent(authUser.id));
    if (linked.some(row=>String(row.id)!==String(application.id))) return response(409,{error:"That email is already linked to another driver."});
  } else if (application.auth_user_id) {
    return response(409,{error:"The linked login could not be verified. Contact dispatch support."});
  }
  const numberRows = await supabaseRequest("driver_number_registry?select=driver_number,driver_id,state&driver_id=eq."+encodeURIComponent(application.id)+"&state=eq.assigned");
  const existingNumber = numberRows?.[0]?.driver_number;
  if (requested && existingNumber != null && Number(requested) !== Number(existingNumber)) return response(409,{error:"This driver already has an assigned number."});
  if (requested && existingNumber == null) {
    const claimed = await supabaseRequest("driver_number_registry?select=driver_id,state&driver_number=eq."+Number(requested));
    if (claimed?.length) return response(409,{error:"That number is already assigned, reserved or retired. Choose an unused number."});
  }
  const fullName = text(application.full_name || application.display_name || application.name || "MG Express Driver");
  const linkType = authUser ? "recovery" : "invite";
  const linkData = await generateActionLink(email,linkType,fullName);
  const userId = text(authUser?.id || linkData?.user?.id || linkData?.id);
  const actionLink = driverSetupLink(linkData, linkType);
  if (!userId || !actionLink) throw new Error("Driver activation link could not be generated.");
  await ensureDriverProfile(userId,fullName);
  // Use the existing staff-only number allocator with the caller's own JWT.
  const rpc = await fetch(requireEnv("SUPABASE_URL").replace(/\/$/,"")+"/rest/v1/rpc/staff_assign_driver_number",{
    method:"POST",headers:{apikey:requireEnv("SUPABASE_SERVICE_ROLE_KEY"),Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},
    body:JSON.stringify({p_driver_id:application.id,p_driver_number:requested?Number(requested):null})
  });
  const allocated = await rpc.json();
  if (!rpc.ok || !Number.isInteger(Number(allocated)) || Number(allocated) < 30 || Number(allocated) > 99) return response(409,{error:"Driver number unavailable or allocation failed. Choose an unused number."});
  const number = Number(allocated);
  await supabaseRequest("drivers?id=eq."+encodeURIComponent(application.id),{
    method:"PATCH",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email,auth_user_id:userId})
  });
  const result = await sendResendEmail({
      from: "MG Express Dispatch <quotes@notify.migenteexpress.com>",
    to:[email],subject:"Set up your MG Express Driver Portal",
    html:'<div style="font-family:Arial,sans-serif;line-height:1.55;color:#17221e"><h2>Welcome to MG Express</h2><p>Hi '+escapeHtml(fullName)+',</p><p>Your driver number is <strong>'+number+'</strong>.</p><p><a href="'+escapeHtml(actionLink)+'">Set up your driver password</a></p><p>Then <a href="'+DRIVER_PORTAL_URL+'">open the Driver Portal</a> at drivers.migenteexpress.com and sign in with your driver number and new password.</p></div>',
    text:"Hi "+fullName+",\nYour driver number is "+number+".\nSet up your driver password: "+actionLink+"\nThen sign in directly at "+DRIVER_PORTAL_URL+" with your driver number and new password."
  });
  if (!result.configured || !result.data?.id) throw new Error("Account linked, but email sending failed. Use Send Portal Invite again.");
  const invitedAt=new Date().toISOString();
  await supabaseRequest("drivers?id=eq."+encodeURIComponent(application.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({service_area:setPacked(application.service_area,"IV",invitedAt)})});
  return response(200,{ok:true,driver_number:number,invited_at:invitedAt,message:"Driver portal invitation sent."});
}

exports.handler = async function handler(event) {
  if (event.httpMethod !== "POST") return response(405, { error: "Method not allowed." });

  try {
    const authorization = String(event.headers?.authorization || event.headers?.Authorization || "");
    const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
    const dispatcher = await verifyDispatcher(accessToken);
    if (!dispatcher) return response(401, { error: "Dispatch sign-in required." });

    const input = JSON.parse(event.body || "{}");
    const driverId = text(input.driver_id);
    if (!driverId) return response(400, { error: "Driver application ID is required." });

    const rows = await supabaseRequest(`drivers?select=*&id=eq.${encodeURIComponent(driverId)}`);
    const application = Array.isArray(rows) ? rows[0] : null;
    if (!application) return response(404, { error: "Driver application was not found." });
    if (isDirectRosterDriver(application)) return await inviteDirectRosterDriver(application,input,accessToken);

    const email = text(application.email);
    const fullName = text(application.full_name || application.display_name || application.name || "MG Express Driver");
    if (!email) return response(400, { error: "This driver does not have an email address." });
    if (unpack(application.service_area, "H").toLowerCase() !== "hired") {
      return response(400, { error: "Only hired drivers can receive portal invites." });
    }

    let authUser = await findAuthUserByEmail(email);
    let linkType = "invite";
    let linkData;

    if (authUser) {
      const existingProfiles=await supabaseRequest(`profiles?select=id,role&id=eq.${encodeURIComponent(authUser.id)}`);
      if (text(existingProfiles?.[0]?.role).toLowerCase() !== "driver") return response(409,{error:"That email belongs to a non-driver account. Use a separate driver email."});
      const linkedDrivers = await supabaseRequest("drivers?select=id&auth_user_id=eq."+encodeURIComponent(authUser.id));
      if (linkedDrivers.some(row=>String(row.id)!==String(authUser.id) && String(row.id)!==String(application.id))) return response(409,{error:"That email is already linked to a different driver."});
      const applicationLink = unpack(application.service_area,"AU");
      if(applicationLink && applicationLink!==String(authUser.id)) return response(409,{error:"This application is linked to a different account."});
      linkType = "recovery";
      linkData = await generateActionLink(email, "recovery", fullName);
    } else {
      linkData = await generateActionLink(email, "invite", fullName);
      authUser = linkData?.user || null;
      if (!authUser?.id) authUser = await findAuthUserByEmail(email);
    }

    const userId = text(authUser?.id || linkData?.user?.id || linkData?.id);
    const actionLink = driverSetupLink(linkData, linkType);
    if (!userId || !actionLink) throw new Error("Supabase did not return a valid driver activation link.");

    await ensureDriverProfile(userId, fullName);
    await ensurePortalDriver(application, userId);
    await markApplicationLinked(application, userId);
    const numberResponse = await fetch(requireEnv("SUPABASE_URL").replace(/\/$/,"")+"/rest/v1/rpc/staff_assign_driver_number",{
      method:"POST",headers:{apikey:requireEnv("SUPABASE_SERVICE_ROLE_KEY"),Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},
      body:JSON.stringify({p_driver_id:userId,p_driver_number:null})
    });
    const number=Number(await numberResponse.json());
    if(!numberResponse.ok || !Number.isInteger(number) || number<30 || number>99) return response(409,{error:"Driver account linked, but a driver number could not be allocated. Contact dispatch support before sending a new invite."});

    const safeName = escapeHtml(fullName);
    const safeLink = escapeHtml(actionLink);
    const emailResult = await sendResendEmail({
      from: "MG Express Dispatch <quotes@notify.migenteexpress.com>",
      to: [email],
      subject: linkType === "invite" ? "Set up your MG Express Driver Portal" : "MG Express Driver Portal access",
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.55;color:#17221e;max-width:620px;margin:auto">
          <h2 style="color:#064f3b">Welcome to MG Express</h2>
          <p>Hi ${safeName},</p>
          <p>Your MG Express driver account is ready. Your driver number is <strong>${number}</strong>. Use the button below to create or update your password.</p>
          <p style="margin:26px 0"><a href="${safeLink}" style="display:inline-block;background:#087455;color:#fff;text-decoration:none;font-weight:700;padding:13px 18px;border-radius:10px">Set Up Driver Portal</a></p>
          <p>After your password is created, <a href="${DRIVER_PORTAL_URL}">open the Driver Portal at drivers.migenteexpress.com</a> to sign in.</p>
          <p>If you did not expect this message, contact MG Express Dispatch.</p>
        </div>
      `,
      text: `Hi ${fullName},\n\nYour MG Express driver account is ready. Your driver number is ${number}. Set up your password here:\n${actionLink}\n\nAfter setup, sign in directly at ${DRIVER_PORTAL_URL}.`
    });

    if (!emailResult.configured || !emailResult.data?.id) throw new Error("Driver email service could not send the invitation.");

    const marked = await markApplicationInviteSent(application);
    return response(200, {
      ok: true,
      message: linkType === "invite" ? "Driver portal invite sent." : "Driver portal access link resent.",
      invited_at: marked.invitedAt,
      service_area: marked.serviceArea,
      auth_user_id: userId,
      driver_number: number
    });
  } catch (error) {
    console.error("invite-driver error", error);
    return response(error.statusCode && error.statusCode < 500 ? error.statusCode : 500, {
      error: error.message || "Unable to send the driver portal invite."
    });
  }
};

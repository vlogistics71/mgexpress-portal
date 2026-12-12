const client = supabase.createClient(
  "https://dczlucwfjayymlwbzzdi.supabase.co",
  "sb_publishable_kcv_a78ZyUxMo2neKUANdw_XN7eAMpI"
);

window.mgDispatchClient = client;

const CLOSED_STATUSES = new Set(["completed", "delivered", "closed", "canceled", "cancelled"]);
const PICKUP_REMAINING_STATUSES = new Set(["assigned", "en_route_pickup", "arrived_pickup"]);
const DELIVERY_REMAINING_STATUSES = new Set(["picked_up", "en_route_delivery", "arrived_delivery"]);

const state = {
  drivers: [],
  driverNumbers: new Map(),
  driverNumberError: false,
  managementTab: 'overview',
  quotes: [],
  profiles: [],
  profilesById: new Map(),
  summaries: [],
  searchQuery: "",
  availabilityFilter: "all",
  selectedDriverId: "",
  routePreviewContext: null,
  isEditMode: false,
  savingDriver: false,
  savingNewDriver: false,
  isLoading: false,
  schema: {
    drivers: new Set(),
    quotes: new Set(),
    profiles: new Set(),
    quoteOrderColumn: "",
    driverOrderColumn: "",
    profileOrderColumn: ""
  }
};

const elements = {
  staffEmail: document.getElementById("staffEmail"),
  driverSearchInput: document.getElementById("driverSearchInput"),
  refreshDriversBtn: document.getElementById("refreshDriversBtn"),
  addDriverBtn: document.getElementById("addDriverBtn"),
  driversGrid: document.getElementById("driversGrid"),
  visibleDriversMeta: document.getElementById("visibleDriversMeta"),
  summaryTotal: document.getElementById("summaryTotal"),
  summaryAvailable: document.getElementById("summaryAvailable"),
  summaryBusy: document.getElementById("summaryBusy"),
  summaryOffline: document.getElementById("summaryOffline"),
  loadErrorBanner: document.getElementById("loadErrorBanner"),
  driverDetailsModal: document.getElementById("driverDetailsModal"),
  driverDetailsBody: document.getElementById("driverDetailsBody"),
  routePreviewModal: document.getElementById("routePreviewModal"),
  routePreviewSubtitle: document.getElementById("routePreviewSubtitle"),
  routePreviewBody: document.getElementById("routePreviewBody"),
  routePreviewNavigateBtn: document.getElementById("routePreviewNavigateBtn"),
  editDriverBtn: document.getElementById("editDriverBtn"),
  viewDriverRouteBtn: document.getElementById("viewDriverRouteBtn"),
  assignDeliveryBtn: document.getElementById("assignDeliveryBtn"),
  addDriverModal: document.getElementById("addDriverModal"),
  addDriverBody: document.getElementById("addDriverBody"),
  saveDriverBtn: document.getElementById("saveDriverBtn"),
  toastWrap: document.getElementById("toastWrap")
};

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value == null ? "" : String(value);
  return div.innerHTML;
}

function clean(value) {
  return String(value || "").trim().toLowerCase();
}

function missingColumnError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("column") && (message.includes("does not exist") || message.includes("not found"));
}

async function detectExistingColumns(tableName, candidateColumns) {
  // Validate groups of the same candidate columns instead of making one
  // network round trip per column. Split groups only for missing columns.
  // Never request unrelated fields, and preserve all non-schema errors.
  async function probe(columns) {
    const result = await client.from(tableName).select(columns.join(",")).limit(1);
    if (!result.error) return columns;
    if (!missingColumnError(result.error) && !["42703", "PGRST204"].includes(result.error.code)) throw result.error;
    if (columns.length === 1) return [];
    const mid = Math.ceil(columns.length / 2);
    const halves = await Promise.all([probe(columns.slice(0, mid)), probe(columns.slice(mid))]);
    return halves.flat();
  }
  const groups = [];
  for (let i = 0; i < candidateColumns.length; i += 8) groups.push(candidateColumns.slice(i, i + 8));
  return (await Promise.all(groups.map(probe))).flat();
}

function hasDriverColumn(columnName) {
  return state.schema.drivers.has(columnName);
}

function hasQuoteColumn(columnName) {
  return state.schema.quotes.has(columnName);
}

function hasProfileColumn(columnName) {
  return state.schema.profiles.has(columnName);
}

function firstAvailableDriverColumn(columnNames) {
  return columnNames.find(hasDriverColumn) || "";
}

function emailUsernameFallback(email) {
  const text = String(email || "").trim();
  if (!text.includes("@")) {
    return "Driver";
  }

  const localPart = text.split("@")[0].replace(/[._-]+/g, " ").trim();
  return localPart || "Driver";
}

function parseMetadataObject(value) {
  if (!value) {
    return null;
  }

  if (typeof value === "object") {
    return value;
  }

  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch (_error) {
      return null;
    }
  }

  return null;
}

function firstExistingQuoteValue(quote, keys) {
  for (const key of keys) {
    if (!hasQuoteColumn(key)) {
      continue;
    }

    const value = quote?.[key];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return value;
    }
  }

  return "";
}

async function inspectWorkspaceSchema() {
  const [driverColumns, quoteColumns, profileColumns] = await Promise.all([
    detectExistingColumns("drivers", [
    "id",
    "full_name",
    "display_name",
    "name",
    "email",
    "auth_user_id",
    "active",
    "is_active",
    "enabled",
    "status",
    "availability_status",
    "current_area",
    "area",
    "city",
    "vehicle_type",
    "vehicle",
    "vehicle_make_model",
    "vehicle_year",
    "vehicle_make",
    "vehicle_model",
    "plate",
    "license_plate",
    "service_area",
    "vehicle_color",
    "phone",
    "mobile_phone",
    "notes",
    "internal_notes",
    "dispatch_notes",
    "last_active_at",
    "last_seen_at",
    "created_at"
    ]),
    detectExistingColumns("quotes", [
    "id",
    "job_number",
    "assigned_driver_id",
    "status",
    "customer_name",
    "pickup_address",
    "delivery_address",
    "driver_pay",
    "driver_acceptance_status",
    "driver_workflow_status",
    "driver_accepted_at",
    "driver_rejected_at",
    "completed_at",
    "created_at",
    "scheduled_at",
    "pickup_time",
    "delivery_time"
    ]),
    detectExistingColumns("profiles", [
    "id",
    "full_name",
    "display_name",
    "name",
    "user_metadata",
    "raw_user_meta_data",
    "created_at"
    ])
  ]);

  state.schema.drivers = new Set(driverColumns);
  state.schema.quotes = new Set(quoteColumns);
  state.schema.profiles = new Set(profileColumns);

  state.schema.driverOrderColumn = ["full_name", "email", "created_at"].find(hasDriverColumn) || "";
  state.schema.profileOrderColumn = ["full_name", "display_name", "created_at"].find(hasProfileColumn) || "";
  state.schema.quoteOrderColumn = [
    "created_at",
    "scheduled_at",
    "pickup_time",
    "delivery_time",
    "completed_at",
    "driver_rejected_at",
    "driver_accepted_at"
  ].find(hasQuoteColumn) || "";
}

function driverAuthId(driver) {
  if (hasDriverColumn("auth_user_id") && driver.auth_user_id) {
    return String(driver.auth_user_id);
  }

  if (hasDriverColumn("user_id") && driver.user_id) {
    return String(driver.user_id);
  }

  return "";
}

function linkedProfileForDriver(driver) {
  const authId = driverAuthId(driver);
  if (!authId) {
    return null;
  }

  return state.profilesById.get(authId) || null;
}

function parseDate(value) {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) {
    return "-";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function money(value) {
  const amount = Number(value || 0);
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD"
  });
}

function showToast(message, type = "info") {
  if (!elements.toastWrap) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = "toast " + type;
  toast.textContent = message;
  elements.toastWrap.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3000);
}

function getDriverDisplayName(driver) {
  const preferred =
    (hasDriverColumn("full_name") ? driver.full_name : "") ||
    (hasDriverColumn("display_name") ? driver.display_name : "") ||
    (hasDriverColumn("name") ? driver.name : "");

  if (preferred) {
    return String(preferred);
  }

  const profile = linkedProfileForDriver(driver);
  if (profile) {
    const profileName =
      (hasProfileColumn("full_name") ? profile.full_name : "") ||
      (hasProfileColumn("display_name") ? profile.display_name : "") ||
      "";
    if (profileName) {
      return String(profileName);
    }

    const metadata =
      parseMetadataObject(hasProfileColumn("raw_user_meta_data") ? profile.raw_user_meta_data : null) ||
      parseMetadataObject(hasProfileColumn("user_metadata") ? profile.user_metadata : null);

    const metaName =
      String(metadata?.full_name || "").trim() ||
      String(metadata?.name || "").trim() ||
      String(metadata?.display_name || "").trim();

    if (metaName) {
      return metaName;
    }
  }

  const email = hasDriverColumn("email") ? String(driver.email || "") : "";
  return emailUsernameFallback(email);
}

function toCity(addressText) {
  const text = String(addressText || "").trim();
  if (!text) {
    return "";
  }

  const parts = text.split(",").map(part => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }

  return parts[0] || "";
}

function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfToday() {
  const date = startOfToday();
  date.setDate(date.getDate() + 1);
  return date;
}

function isQuoteClosed(quote) {
  return CLOSED_STATUSES.has(clean(quote.status));
}

function isRejectedAssignment(quote) {
  return clean(quote.driver_acceptance_status) === "rejected";
}

function pickQuoteTimestamp(quote) {
  return firstExistingQuoteValue(quote, [
    "driver_rejected_at",
    "driver_accepted_at",
    "created_at",
    "scheduled_at",
    "pickup_time",
    "delivery_time",
    "completed_at"
  ]);
}

function getDriverLastActiveValue(driver, relatedQuotes) {
  const candidateFields = [
    "last_active_at",
    "last_seen_at",
    "created_at"
  ];

  for (const field of candidateFields) {
    if (driver[field]) {
      return driver[field];
    }
  }

  const newestQuote = relatedQuotes
    .slice()
    .sort((a, b) => {
      const aDate = parseDate(pickQuoteTimestamp(a));
      const bDate = parseDate(pickQuoteTimestamp(b));
      return (bDate?.getTime() || 0) - (aDate?.getTime() || 0);
    })[0];

  return newestQuote ? pickQuoteTimestamp(newestQuote) : "";
}

function deriveVehicleText(driver) {
  const directType =
    (hasDriverColumn("vehicle_type") ? driver.vehicle_type : "") ||
    (hasDriverColumn("vehicle") ? driver.vehicle : "");

  const makeModel =
    (hasDriverColumn("vehicle_make_model") ? driver.vehicle_make_model : "") ||
    "";

  const parts = [
    hasDriverColumn("vehicle_year") ? driver.vehicle_year : "",
    String(makeModel).split("||")[0].replaceAll("[DRIVER_APPLICATION]", "").trim(),
    hasDriverColumn("vehicle_make") ? driver.vehicle_make : "",
    hasDriverColumn("vehicle_model") ? driver.vehicle_model : ""
  ].filter(Boolean);

  if (directType && parts.length) {
    return [directType, parts.join(" ")].join(" ").trim();
  }

  return directType || parts.join(" ") || "";
}

function deriveAreaWhenAvailable(driver, relatedQuotes) {
  const fromDriver =
    (hasDriverColumn("current_area") ? driver.current_area : "") ||
    (hasDriverColumn("area") ? driver.area : "") ||
    (hasDriverColumn("city") ? driver.city : "") ||
    "";
  if (fromDriver) {
    return String(fromDriver);
  }

  const latest = relatedQuotes
    .slice()
    .sort((a, b) => {
      const aDate = parseDate(pickQuoteTimestamp(a));
      const bDate = parseDate(pickQuoteTimestamp(b));
      return (bDate?.getTime() || 0) - (aDate?.getTime() || 0);
    })[0];

  if (!latest) {
    return "";
  }

  return toCity(latest.pickup_address) || toCity(latest.delivery_address) || "";
}

function quoteWorkflowStatus(quote) {
  return clean(quote.driver_workflow_status) || "assigned";
}

function isDeactivatedDriver(driver) {
  return driver.active === false || driver.is_active === false || driver.enabled === false ||
    ["inactive","disabled","deactivated"].includes(clean(driver.status)) ||
    ["inactive","disabled","deactivated"].includes(clean(driver.availability_status));
}

function isDriverInactive(driver) {
  const activeFlag =
    (hasDriverColumn("active") ? driver.active : undefined) ??
    (hasDriverColumn("is_active") ? driver.is_active : undefined) ??
    (hasDriverColumn("enabled") ? driver.enabled : undefined);

  if (activeFlag === false) {
    return true;
  }

  const statusText = clean(
    (hasDriverColumn("status") ? driver.status : "") ||
    (hasDriverColumn("availability_status") ? driver.availability_status : "")
  );
  return ["inactive", "offline", "off_duty", "disabled"].includes(statusText);
}

function calculateDriverWorkload(relatedQuotes) {
  const activeQuotes = relatedQuotes.filter(quote => {
    if (isRejectedAssignment(quote)) {
      return false;
    }
    return !isQuoteClosed(quote);
  });

  const pickupRemaining = activeQuotes.filter(quote => PICKUP_REMAINING_STATUSES.has(quoteWorkflowStatus(quote))).length;
  const deliveryRemaining = activeQuotes.filter(quote => DELIVERY_REMAINING_STATUSES.has(quoteWorkflowStatus(quote))).length;

  return {
    activeAssignedJobs: activeQuotes.length,
    pickupRemaining,
    deliveryRemaining
  };
}

function getAvailabilityState(driver, workload) {
  if (isDeactivatedDriver(driver)) return "inactive";
  if (isDriverInactive(driver)) {
    return "offline";
  }

  if (workload.activeAssignedJobs > 0) {
    return "busy";
  }

  return "available";
}

function getRejectedLastJobFlag(relatedQuotes) {
  if (!relatedQuotes.length) {
    return false;
  }

  const latestAssignment = relatedQuotes
    .slice()
    .sort((a, b) => {
      const aDate = parseDate(pickQuoteTimestamp(a));
      const bDate = parseDate(pickQuoteTimestamp(b));
      return (bDate?.getTime() || 0) - (aDate?.getTime() || 0);
    })[0];

  return clean(latestAssignment?.driver_acceptance_status) === "rejected";
}

function completedTodayCount(relatedQuotes) {
  const start = startOfToday();
  const end = endOfToday();

  return relatedQuotes.filter(quote => {
    const workflow = clean(quote.driver_workflow_status);
    const status = clean(quote.status);
    const isComplete =
      status === "completed" ||
      status === "delivered" ||
      status === "closed" ||
      workflow === "delivered";

    if (!isComplete) {
      return false;
    }

    const completedAt = parseDate(firstExistingQuoteValue(quote, [
      "completed_at",
      "delivery_time",
      "pickup_time",
      "scheduled_at",
      "created_at"
    ]));
    if (!completedAt) {
      return false;
    }

    return completedAt >= start && completedAt < end;
  }).length;
}

function weeklyEarnings(relatedQuotes) {
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);

  return relatedQuotes.reduce((sum, quote) => {
    const status = clean(quote.status);
    const workflow = clean(quote.driver_workflow_status);
    const isComplete =
      status === "completed" ||
      status === "delivered" ||
      status === "closed" ||
      workflow === "delivered";

    if (!isComplete) {
      return sum;
    }

    const when = parseDate(firstExistingQuoteValue(quote, [
      "completed_at",
      "delivery_time",
      "pickup_time",
      "scheduled_at",
      "created_at"
    ]));
    if (!when || when < weekStart) {
      return sum;
    }

    return sum + Number(quote.driver_pay || 0);
  }, 0);
}

function todayEarnings(relatedQuotes) {
  const start = startOfToday();
  const end = endOfToday();

  return relatedQuotes.reduce((sum, quote) => {
    const status = clean(quote.status);
    const workflow = clean(quote.driver_workflow_status);
    const isComplete =
      status === "completed" ||
      status === "delivered" ||
      status === "closed" ||
      workflow === "delivered";

    if (!isComplete) {
      return sum;
    }

    const when = parseDate(firstExistingQuoteValue(quote, [
      "completed_at",
      "delivery_time",
      "pickup_time",
      "scheduled_at",
      "created_at"
    ]));
    if (!when || when < start || when >= end) {
      return sum;
    }

    return sum + Number(quote.driver_pay || 0);
  }, 0);
}

// Applications and roster entries share the drivers table. Filter before rendering
// so status totals, search, and cards all use the same approved driver roster.
function driverApplicationField(value, key) {
  const part = String(value || "").trim().split("||").find(item => item.startsWith(key + "="));
  if (!part) return "";
  try { return decodeURIComponent(part.slice(key.length + 1)); }
  catch (_error) { return part.slice(key.length + 1); }
}

function isRosterDriver(driver) {
  const hired = clean(driverApplicationField(driver.service_area, "H")) === "hired";
  const linkedId = driverApplicationField(driver.service_area, "AU");
  // Inviting a hired applicant creates a separate portal driver record and
  // archives the application record. Never count both records.
  if (hired) return !linkedId || linkedId === String(driver.id || "");

  const marked = [
    driver.vehicle_make_model, driver.service_area, driver.notes,
    driver.internal_notes, driver.dispatch_notes, driver.status
  ].some(value => String(value || "").includes("[DRIVER_APPLICATION]")) ||
    clean(driver.status) === "applicant" ||
    ["pending", "approved", "denied"].includes(clean(driverApplicationField(driver.service_area, "D")));

  // Retain the legacy application's identification rule used by Driver Applications.
  const legacy = new Date(driver.created_at || 0).getTime() >= Date.parse("2026-08-21T18:00:00Z") &&
    (driver.active === false || driver.is_active === false || driver.enabled === false) &&
    String(driver.email || "").trim() &&
    String(driver.phone || driver.mobile_phone || "").trim() &&
    String(driver.vehicle_make_model || "").trim();

  return !marked && (!legacy || Boolean(driverAuthId(driver)) || driverApplicationField(driver.service_area,"ROSTER")==="1");
}

function buildDriverSummaries() {
  const summaries = state.drivers.filter(isRosterDriver).map(driver => {
    const driverId = String(driver.id || "");
    const relatedQuotes = state.quotes.filter(quote => String(quote.assigned_driver_id || "") === driverId);
    const workload = calculateDriverWorkload(relatedQuotes);
    const availability = getAvailabilityState(driver, workload);
    const completedToday = completedTodayCount(relatedQuotes);

    return {
      id: driverId,
      name: getDriverDisplayName(driver),
      availability,
      areaWhenAvailable: availability === "available" ? deriveAreaWhenAvailable(driver, relatedQuotes) : "",
      activeAssignedJobs: workload.activeAssignedJobs,
      pickupRemaining: workload.pickupRemaining,
      deliveryRemaining: workload.deliveryRemaining,
      completedToday,
      lastActiveAt: getDriverLastActiveValue(driver, relatedQuotes),
      vehicleTypeWhenAvailable: availability === "available" ? deriveVehicleText(driver) : "",
      rejectedLastJob: getRejectedLastJobFlag(relatedQuotes),
      driver,
      relatedQuotes,
      earningsToday: todayEarnings(relatedQuotes),
      earningsWeek: weeklyEarnings(relatedQuotes)
    };
  });

  const availabilityOrder = {
    available: 0,
    busy: 1,
    offline: 2,
    inactive: 3
  };

  summaries.sort((a, b) => {
    const groupDelta = (availabilityOrder[a.availability] ?? 99) - (availabilityOrder[b.availability] ?? 99);
    if (groupDelta !== 0) {
      return groupDelta;
    }

    if (a.availability === "busy" && b.availability === "busy") {
      if (a.activeAssignedJobs !== b.activeAssignedJobs) {
        return a.activeAssignedJobs - b.activeAssignedJobs;
      }
      const aRemaining = a.pickupRemaining + a.deliveryRemaining;
      const bRemaining = b.pickupRemaining + b.deliveryRemaining;
      if (aRemaining !== bRemaining) {
        return aRemaining - bRemaining;
      }
    }

    return a.name.localeCompare(b.name);
  });

  state.summaries = summaries;
}

function availabilityLabel(status) {
  if (status === "inactive") return "Inactive";
  if (status === "available") {
    return "Available";
  }
  if (status === "busy") {
    return "Busy";
  }
  return "Offline";
}

function filteredSummaries() {
  const query = clean(state.searchQuery);
  const filter = state.availabilityFilter;

  return state.summaries.filter(summary => {
    if (filter === "inactive" ? summary.availability !== "inactive" : summary.availability === "inactive" || (filter !== "all" && summary.availability !== filter)) {
      return false;
    }

    if (!query) {
      return true;
    }

    const text = [
      summary.name,
      state.driverNumbers.get(summary.id)?.driver_number,
      summary.areaWhenAvailable,
      deriveVehicleText(summary.driver),
      availabilityLabel(summary.availability)
    ].join(" ").toLowerCase();

    return text.includes(query);
  });
}

function renderSummaryCounts() {
  elements.summaryTotal.textContent = String(state.summaries.filter(item => item.availability !== "inactive").length);
  elements.summaryAvailable.textContent = String(state.summaries.filter(item => item.availability === "available").length);
  elements.summaryBusy.textContent = String(state.summaries.filter(item => item.availability === "busy").length);
  elements.summaryOffline.textContent = String(state.summaries.filter(item => item.availability === "offline").length);
}

function renderDriversGrid() {
  const list = filteredSummaries();
  elements.visibleDriversMeta.textContent = list.length + (list.length === 1 ? " driver" : " drivers");

  if (!list.length) {
    elements.driversGrid.innerHTML = '<div class="empty">No drivers match the selected filters.</div>';
    return;
  }

  elements.driversGrid.innerHTML = list.map(summary => {
    const vehicleText = deriveVehicleText(summary.driver) || "-";

    const rejectedWarning = summary.rejectedLastJob
      ? '<span class="warning-badge">Rejected last job</span>'
      : "";

    return `
      <button class="driver-card" type="button" data-driver-open="${escapeHtml(summary.id)}">
        <div class="card-top">
          <h3 class="driver-name">${escapeHtml(summary.name)}</h3>
          <span class="status-badge ${escapeHtml(summary.availability)}">${escapeHtml(availabilityLabel(summary.availability))}</span>
        </div>
        ${rejectedWarning}
        <div class="mobile-driver-overview">
          <div class="mg-mobile-driver-vehicle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5h13v13H2zM15 9h4l3 4v5h-7"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg><span>${escapeHtml(vehicleText)}</span></div>
          <div class="mg-mobile-driver-workload">
            <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/></svg>${escapeHtml(String(summary.activeAssignedJobs))} Open</span>
            <span class="mg-mobile-driver-completed"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>${escapeHtml(String(summary.completedToday))} Closed</span>
            <span class="mg-mobile-driver-chevron" aria-hidden="true">›</span>
          </div>
        </div>
        <div class="mg-management-row" hidden>
          <div class="mg-management-person"><span class="mg-management-number">${state.driverNumbers.get(summary.id)?.driver_number ? "#" + escapeHtml(state.driverNumbers.get(summary.id).driver_number) : "—"}</span><div><strong>${escapeHtml(summary.name)}</strong><small>${escapeHtml(vehicleText)}</small>${summary.rejectedLastJob ? '<small class="mg-management-warning">Rejected last job</small>' : ''}</div></div>
          <span class="status-badge ${escapeHtml(summary.availability)}">${escapeHtml(availabilityLabel(summary.availability))}</span>
          <strong class="mg-management-open">${escapeHtml(summary.activeAssignedJobs)}</strong>
          <strong class="mg-management-done">${escapeHtml(summary.completedToday)}</strong>
          <span class="mg-management-chevron" aria-hidden="true">›</span>
        </div>
        <div class="card-grid">
          <div class="metric"><div class="metric-label" title="Active Assigned"><span class="mg-driver-full-label">Active Assigned</span><span class="mg-driver-short-label">Assigned</span></div><div class="metric-value">${escapeHtml(String(summary.activeAssignedJobs))}</div></div>
          <div class="metric"><div class="metric-label" title="Pickups Remaining"><span class="mg-driver-full-label">Pickups Remaining</span><span class="mg-driver-short-label">Pickups</span></div><div class="metric-value">${escapeHtml(String(summary.pickupRemaining))}</div></div>
          <div class="metric"><div class="metric-label" title="Deliveries Remaining"><span class="mg-driver-full-label">Deliveries Remaining</span><span class="mg-driver-short-label">Deliveries</span></div><div class="metric-value">${escapeHtml(String(summary.deliveryRemaining))}</div></div>
          <div class="metric"><div class="metric-label" title="Completed Today"><span class="mg-driver-full-label">Completed Today</span><span class="mg-driver-short-label">Done today</span></div><div class="metric-value">${escapeHtml(String(summary.completedToday))}</div></div>
          <div class="metric"><div class="metric-label">Last Active</div><div class="metric-value">${escapeHtml(formatDateTime(summary.lastActiveAt))}</div></div>
          <div class="metric"><div class="metric-label">Vehicle</div><div class="metric-value">${escapeHtml(vehicleText)}</div></div>
        </div>
        <div class="card-foot">
          <span>View ></span>
        </div>
      </button>
    `;
  }).join("");
}

function nonEmptyRows(pairs) {
  return pairs
    .filter(pair => pair.value !== null && pair.value !== undefined && String(pair.value).trim() !== "")
    .map(pair => `
      <div class="kv-row">
        <span class="kv-key">${escapeHtml(pair.key)}</span>
        <span class="kv-value">${escapeHtml(String(pair.value))}</span>
      </div>
    `)
    .join("");
}

function jobStatusText(quote) {
  const workflow = clean(quote.driver_workflow_status);
  if (workflow) {
    return workflow.replaceAll("_", " ");
  }
  return clean(quote.status).replaceAll("_", " ") || "assigned";
}

function renderCurrentAssignments(summary) {
  const activeJobs = summary.relatedQuotes.filter(quote => {
    if (isRejectedAssignment(quote)) {
      return false;
    }
    return !isQuoteClosed(quote);
  });

  if (!activeJobs.length) {
    return '<div class="empty">No current assignments.</div>';
  }

  return `
    <div class="assignment-list">
      ${activeJobs.map(job => `
        <button class="assignment-row" type="button" data-driver-job-open="${escapeHtml(String(job.id))}">
          <div class="assignment-title">
            <span>${escapeHtml(job.job_number || "Job")}</span>
            <span>${escapeHtml(jobStatusText(job))}</span>
          </div>
          <div class="assignment-meta">Customer: ${escapeHtml(job.customer_name || "-")}</div>
          <div class="assignment-meta">Pickup: ${escapeHtml(job.pickup_address || "-")}</div>
          <div class="assignment-meta">Delivery: ${escapeHtml(job.delivery_address || "-")}</div>
        </button>
      `).join("")}
    </div>
  `;
}

function renderCurrentJobsSection(summary) {
  const activeJobs = summary.relatedQuotes.filter(quote => {
    if (isRejectedAssignment(quote)) {
      return false;
    }
    return !isQuoteClosed(quote);
  });

  if (!activeJobs.length) {
    return '<div class="empty">No active jobs.</div>';
  }

  return activeJobs.map(job => {
    const route = [toCity(job.pickup_address) || "Pickup", toCity(job.delivery_address) || "Delivery"].join(" to ");
    return `
      <div class="job-row">
        <div class="job-title">
          <span>${escapeHtml(job.job_number || "Job")}</span>
          <span>${escapeHtml(jobStatusText(job))}</span>
        </div>
        <div class="job-meta">${escapeHtml(route)}</div>
        <div class="job-meta">Customer: ${escapeHtml(job.customer_name || "-")}</div>
        <div class="job-meta">Driver Pay: ${escapeHtml(money(job.driver_pay || 0))}</div>
        <div class="job-actions">
          <a class="job-link" href="/assigned.html?job=${encodeURIComponent(String(job.id))}">View Delivery</a>
        </div>
      </div>
    `;
  }).join("");
}

function renderCompletedTodaySection(summary) {
  const completed = summary.relatedQuotes.filter(quote => {
    const status = clean(quote.status);
    const workflow = clean(quote.driver_workflow_status);
    const isComplete = status === "completed" || status === "delivered" || status === "closed" || workflow === "delivered";
    if (!isComplete) {
      return false;
    }

    const when = parseDate(firstExistingQuoteValue(quote, [
      "completed_at",
      "delivery_time",
      "pickup_time",
      "scheduled_at",
      "created_at"
    ]));
    if (!when) {
      return false;
    }

    const start = startOfToday();
    const end = endOfToday();
    return when >= start && when < end;
  });

  if (!completed.length) {
    return '<div class="empty">No completed jobs today.</div>';
  }

  return completed.map(job => `
    <div class="job-row">
      <div class="job-title">
        <span>${escapeHtml(job.job_number || "Job")}</span>
        <span>${escapeHtml(formatDateTime(firstExistingQuoteValue(job, [
          "completed_at",
          "delivery_time",
          "pickup_time",
          "scheduled_at",
          "created_at"
        ])))}</span>
      </div>
      <div class="job-meta">${escapeHtml((toCity(job.pickup_address) || "Pickup") + " to " + (toCity(job.delivery_address) || "Delivery"))}</div>
      <div class="job-meta">Driver Pay: ${escapeHtml(money(job.driver_pay || 0))}</div>
    </div>
  `).join("");
}

function renderDriverDetails(summary) {
  state.isEditMode = false;
  updateDriverModalActions();

  const driver = summary.driver;
  const vehicleText = deriveVehicleText(driver) || "-";
  const plateText =
    (hasDriverColumn("license_plate") ? driver.license_plate : "") ||
    (hasDriverColumn("plate") ? driver.plate : "") ||
    "-";
  const serviceAreaText = driverAreaValue(driver) || "-";
  const overviewRows = [
    { key: "Current Status", value: availabilityLabel(summary.availability) },
    { key: "Vehicle", value: vehicleText },
    { key: "License Plate", value: plateText },
    { key: "Service Area", value: serviceAreaText },
    { key: "Last Active", value: formatDateTime(summary.lastActiveAt) },
    { key: "Active Assigned Jobs", value: String(summary.activeAssignedJobs) },
    { key: "Pickups Remaining", value: String(summary.pickupRemaining) },
    { key: "Deliveries Remaining", value: String(summary.deliveryRemaining) },
    { key: "Completed Today", value: String(summary.completedToday) }
  ];

  elements.driverDetailsBody.innerHTML = `
    <div class="mg-mobile-driver-details" hidden>
      <div class="mg-driver-profile">
        <span class="mg-driver-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg></span>
        <div><h4>${escapeHtml(summary.name)}</h4><span class="mg-driver-status ${escapeHtml(summary.availability)}">${escapeHtml(availabilityLabel(summary.availability))}</span></div>
      </div>
      <div class="mg-driver-vehicle">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h13v13H2zM15 9h4l3 4v5h-7"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>
        <div><span>Vehicle</span><strong>${escapeHtml(vehicleText)}</strong></div>
      </div>
      <div class="mg-driver-job-cards">
        <button type="button" class="mg-driver-job-card" data-mobile-driver-jobs="open" aria-expanded="false" aria-controls="mgMobileOpenJobs">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/></svg>
          <strong>${escapeHtml(String(summary.activeAssignedJobs))}</strong><span>Open Jobs</span>
        </button>
        <button type="button" class="mg-driver-job-card mg-driver-closed" data-mobile-driver-jobs="closed" aria-expanded="false" aria-controls="mgMobileClosedJobs">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>
          <strong>${escapeHtml(String(summary.completedToday))}</strong><span>Closed Jobs</span><small>Today</small>
        </button>
      </div>
      <div class="mg-driver-job-panel" id="mgMobileOpenJobs" hidden>${renderCurrentAssignments(summary)}</div>
      <div class="mg-driver-job-panel" id="mgMobileClosedJobs" hidden>${renderCompletedTodaySection(summary)}</div>
    </div>
    <div class="mg-desktop-driver-details">
      <div class="mg-management-profile"><div><h4>${escapeHtml(summary.name)}</h4><span class="mg-management-number">${state.driverNumbers.get(summary.id)?.driver_number ? "Driver #" + escapeHtml(state.driverNumbers.get(summary.id).driver_number) : "Driver number not assigned"}</span></div><span class="status-badge ${escapeHtml(summary.availability)}">${escapeHtml(availabilityLabel(summary.availability))}</span></div>
      <div class="mg-management-tabs" role="group" aria-label="Driver detail sections">
        <button type="button" data-management-tab="overview" aria-pressed="true">Overview</button>
        <button type="button" data-management-tab="jobs" aria-pressed="false">Jobs</button>
        <button type="button" data-management-tab="portal" aria-pressed="false">Portal Setup</button>
      </div>
      <section data-management-panel="overview" class="detail-section mg-management-section">
        <div class="mg-management-overview">${nonEmptyRows([{key:"Vehicle",value:vehicleText},{key:"License plate",value:plateText},{key:"Service area",value:String(serviceAreaText).split("||")[0].replaceAll("[DRIVER_APPLICATION]","").trim()||"-"},{key:"Last active",value:formatDateTime(summary.lastActiveAt)}])}</div>
        <div class="mg-management-job-counts"><button type="button" data-management-tab="jobs"><strong>${escapeHtml(summary.activeAssignedJobs)}</strong><span>Open Jobs</span></button><button type="button" data-management-tab="jobs"><strong>${escapeHtml(summary.completedToday)}</strong><span>Completed Today</span></button></div>
      </section>
      <section data-management-panel="jobs" class="detail-section mg-management-section" hidden>
        <h4>Open Jobs · ${escapeHtml(summary.activeAssignedJobs)}</h4>${renderCurrentAssignments(summary)}
        <h4 class="mg-management-completed-heading">Completed Today · ${escapeHtml(summary.completedToday)}</h4>${renderCompletedTodaySection(summary)}
      </section>
      <section data-management-panel="portal" class="detail-section mg-management-section" hidden></section>
    </div>
  `;

  state.managementTab = "overview";
  elements.driverDetailsBody.querySelectorAll("[data-mobile-driver-jobs]").forEach(button => {
    button.addEventListener("click", () => {
      const expand = button.getAttribute("aria-expanded") !== "true";
      elements.driverDetailsBody.querySelectorAll("[data-mobile-driver-jobs]").forEach(card => {
        const selected = expand && card === button;
        card.setAttribute("aria-expanded", String(selected));
        document.getElementById(card.getAttribute("aria-controls")).hidden = !selected;
      });
    });
  });
}

function addDriverSchemaMapping() {
  return {
    fullName: firstAvailableDriverColumn(["full_name", "display_name", "name"]),
    email: firstAvailableDriverColumn(["email"]),
    phone: firstAvailableDriverColumn(["phone", "mobile_phone"]),
    vehicleType: firstAvailableDriverColumn(["vehicle_type", "vehicle"]),
    vehicleMakeModel: firstAvailableDriverColumn(["vehicle_make_model"]),
    vehicleYear: firstAvailableDriverColumn(["vehicle_year"]),
    licensePlate: firstAvailableDriverColumn(["license_plate"]),
    serviceArea: firstAvailableDriverColumn(["service_area"]),
    statusText: firstAvailableDriverColumn(["availability_status", "status"]),
    activeBool: firstAvailableDriverColumn(["active", "is_active", "enabled"])
  };
}

function renderAddDriverForm() {
  elements.addDriverBody.innerHTML = `
    <form id="addDriverForm" class="add-driver-form">
      <div class="add-driver-field">
        <label for="addDriverFirstName">First Name</label>
        <input id="addDriverFirstName" name="first_name" autocomplete="given-name">
      </div>
      <div class="add-driver-field">
        <label for="addDriverLastName">Last Name</label>
        <input id="addDriverLastName" name="last_name" autocomplete="family-name">
      </div>
      <div class="add-driver-field">
        <label for="addDriverPhone">Phone</label>
        <input id="addDriverPhone" name="phone" autocomplete="tel">
      </div>
      <div class="add-driver-field">
        <label for="addDriverEmail">Email</label>
        <input id="addDriverEmail" name="email" type="email" autocomplete="email">
      </div>
      <div class="add-driver-field">
        <label for="addDriverVehicleType">Vehicle Type</label>
        <input id="addDriverVehicleType" name="vehicle_type">
      </div>
      <div class="add-driver-field">
        <label for="addDriverVehicleMakeModel">Vehicle Make / Model</label>
        <input id="addDriverVehicleMakeModel" name="vehicle_make_model">
      </div>
      <div class="add-driver-field">
        <label for="addDriverVehicleYear">Vehicle Year</label>
        <input id="addDriverVehicleYear" name="vehicle_year" type="number" inputmode="numeric" min="1900" max="2099" step="1" placeholder="YYYY">
      </div>
      <div class="add-driver-field">
        <label for="addDriverLicensePlate">License Plate</label>
        <input id="addDriverLicensePlate" name="license_plate" autocapitalize="characters" spellcheck="false">
      </div>
      <div class="add-driver-field full">
        <label for="addDriverServiceArea">Service Area</label>
        <select id="addDriverServiceArea" name="service_area_select">
          <option value="Denver Metro">Denver Metro</option>
          <option value="Colorado Springs">Colorado Springs</option>
          <option value="Fort Collins">Fort Collins</option>
          <option value="Sterling">Sterling</option>
          <option value="Other">Other</option>
        </select>
      </div>
      <div class="add-driver-field full hidden" id="addDriverServiceAreaOtherWrap">
        <label for="addDriverServiceAreaOther">Custom Service Area</label>
        <input id="addDriverServiceAreaOther" name="service_area_other" placeholder="Enter service area">
      </div>
      <div class="add-driver-field full">
        <label for="addDriverStatus">Driver Status</label>
        <select id="addDriverStatus" name="driver_status">
          <option value="available">Available</option>
          <option value="busy">Busy</option>
          <option value="offline">Offline</option>
        </select>
      </div>
    </form>
  `;

  const serviceAreaSelect = document.getElementById("addDriverServiceArea");
  const serviceAreaOtherWrap = document.getElementById("addDriverServiceAreaOtherWrap");
  const serviceAreaOtherInput = document.getElementById("addDriverServiceAreaOther");
  const licensePlateInput = document.getElementById("addDriverLicensePlate");

  if (serviceAreaSelect && serviceAreaOtherWrap) {
    const syncServiceAreaOtherVisibility = () => {
      const isOther = serviceAreaSelect.value === "Other";
      serviceAreaOtherWrap.classList.toggle("hidden", !isOther);
      if (!isOther && serviceAreaOtherInput) {
        serviceAreaOtherInput.value = "";
      }
    };

    serviceAreaSelect.addEventListener("change", syncServiceAreaOtherVisibility);
    syncServiceAreaOtherVisibility();
  }

  if (licensePlateInput) {
    licensePlateInput.addEventListener("input", () => {
      const start = licensePlateInput.selectionStart;
      const end = licensePlateInput.selectionEnd;
      licensePlateInput.value = String(licensePlateInput.value || "").toUpperCase();
      if (start !== null && end !== null) {
        licensePlateInput.setSelectionRange(start, end);
      }
    });
  }
}

function openAddDriverModal() {
  renderAddDriverForm();
  state.savingNewDriver = false;
  elements.saveDriverBtn.disabled = false;
  elements.saveDriverBtn.textContent = "Save Driver";
  elements.addDriverModal.classList.add("open");
  elements.addDriverModal.setAttribute("aria-hidden", "false");
}

function closeAddDriverModal() {
  state.savingNewDriver = false;
  elements.addDriverModal.classList.remove("open");
  elements.addDriverModal.setAttribute("aria-hidden", "true");
  if (new URLSearchParams(window.location.search).get("add") === "onboarding" && window.matchMedia("(max-width:720px)").matches) {
    window.location.assign("/driver-onboarding.html");
  }
}

async function saveNewDriver() {
  const form = document.getElementById("addDriverForm");
  if (!form) {
    return;
  }

  const data = new FormData(form);
  const mapping = addDriverSchemaMapping();
  const payload = {};

  const firstName = String(data.get("first_name") || "").trim();
  const lastName = String(data.get("last_name") || "").trim();
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();

  if (!fullName) {
    showToast("First Name and Last Name are required.", "error");
    return;
  }

  if (mapping.fullName) {
    payload[mapping.fullName] = fullName;
  }

  if (mapping.phone) {
    payload[mapping.phone] = String(data.get("phone") || "").trim() || null;
  }

  if (mapping.email) {
    payload[mapping.email] = String(data.get("email") || "").trim() || null;
  }

  if (mapping.vehicleType) {
    payload[mapping.vehicleType] = String(data.get("vehicle_type") || "").trim() || null;
  }

  const makeModel = String(data.get("vehicle_make_model") || "").trim();
  if (mapping.vehicleMakeModel) {
    payload[mapping.vehicleMakeModel] = makeModel || null;
  }

  if (mapping.vehicleYear) {
    const yearValue = String(data.get("vehicle_year") || "").trim();
    if (!yearValue) {
      payload[mapping.vehicleYear] = null;
    } else {
      const parsedYear = Number(yearValue);
      if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2099) {
        showToast("Vehicle Year must be a valid 4-digit year.", "error");
        return;
      }

      payload[mapping.vehicleYear] = parsedYear;
    }
  }

  if (mapping.licensePlate) {
    payload[mapping.licensePlate] = String(data.get("license_plate") || "").trim().toUpperCase() || null;
  }

  if (mapping.serviceArea) {
    const areaChoice = String(data.get("service_area_select") || "").trim();
    const areaOther = String(data.get("service_area_other") || "").trim();
    const areaValue = areaChoice === "Other" ? areaOther : areaChoice;
    payload[mapping.serviceArea] = areaValue || null;
  }

  const statusChoice = clean(data.get("driver_status") || "available");
  if (mapping.statusText) {
    payload[mapping.statusText] = statusChoice;
  }
  if (mapping.activeBool) {
    payload[mapping.activeBool] = statusChoice !== "offline";
  }

  if (!Object.keys(payload).length) {
    showToast("No compatible drivers table columns are available for saving.", "error");
    return;
  }

  state.savingNewDriver = true;
  elements.saveDriverBtn.disabled = true;
  elements.saveDriverBtn.textContent = "Saving...";

  try {
    const result = await client
      .from("drivers")
      .insert(payload)
      .select("id")
      .maybeSingle();

    if (result.error) {
      throw result.error;
    }

    // The driver is already saved. Continue into onboarding rather than
    // silently treating a saved roster record as an activated login.
    if (result.data?.id) {
      if (window.matchMedia("(min-width:721px)").matches) {
        closeAddDriverModal();
        await loadAvailabilityWorkspace();
        openDriverDetails(result.data.id);
        await selectManagementTab("portal");
      } else {
        window.location.assign("/driver-onboarding.html?driver=" + encodeURIComponent(result.data.id));
      }
      return;
    }
    closeAddDriverModal();
    showToast("Driver added. Open Driver Onboarding to send the portal invite.", "success");
    await loadAvailabilityWorkspace();
  } catch (error) {
    showToast(error.message || "Unable to save driver.", "error");
  } finally {
    state.savingNewDriver = false;
    elements.saveDriverBtn.disabled = false;
    elements.saveDriverBtn.textContent = "Save Driver";
  }
}

function availabilityEditorFieldDescriptor(driver) {
  if (hasDriverColumn("active") || hasDriverColumn("is_active") || hasDriverColumn("enabled")) {
    const value =
      (hasDriverColumn("active") ? driver.active : undefined) ??
      (hasDriverColumn("is_active") ? driver.is_active : undefined) ??
      (hasDriverColumn("enabled") ? driver.enabled : undefined);

    return {
      editable: true,
      value: value === false ? "inactive" : "active"
    };
  }

  if (hasDriverColumn("status") || hasDriverColumn("availability_status")) {
    const text = clean(
      (hasDriverColumn("status") ? driver.status : "") ||
      (hasDriverColumn("availability_status") ? driver.availability_status : "")
    );

    return {
      editable: true,
      value: ["inactive", "offline", "off_duty", "disabled"].includes(text) ? "inactive" : "active"
    };
  }

  return {
    editable: false,
    value: ""
  };
}

function driverAreaValue(driver) {
  const rawArea =
    (hasDriverColumn("service_area") ? driver.service_area : "") ||
    (hasDriverColumn("current_area") ? driver.current_area : "") ||
    (hasDriverColumn("area") ? driver.area : "") ||
    (hasDriverColumn("city") ? driver.city : "") ||
    "";
  return String(rawArea)
    .split("||")[0]
    .replace("[DRIVER_APPLICATION]", "")
    .replace(/[A-Z]{1,2}=$/i, "")
    .trim();
}

function driverNotesValue(driver) {
  return (
    (hasDriverColumn("notes") ? driver.notes : "") ||
    (hasDriverColumn("internal_notes") ? driver.internal_notes : "") ||
    (hasDriverColumn("dispatch_notes") ? driver.dispatch_notes : "") ||
    ""
  );
}

function renderDriverEditMode(summary) {
  const driver = summary.driver;
  state.isEditMode = true;
  updateDriverModalActions();

  const statusEditor = availabilityEditorFieldDescriptor(driver);

  const fullNameField = hasDriverColumn("full_name") ? `
    <div class="kv-row">
      <span class="kv-key">Full Name</span>
      <span class="kv-value"><input name="full_name" value="${escapeHtml(String(driver.full_name || ""))}" /></span>
    </div>
  ` : "";

  const displayNameField = hasDriverColumn("display_name") ? `
    <div class="kv-row">
      <span class="kv-key">Display Name</span>
      <span class="kv-value"><input name="display_name" value="${escapeHtml(String(driver.display_name || ""))}" /></span>
    </div>
  ` : "";

  const phoneFieldName = hasDriverColumn("phone") ? "phone" : hasDriverColumn("mobile_phone") ? "mobile_phone" : "";
  const phoneField = phoneFieldName ? `
    <div class="kv-row">
      <span class="kv-key">Phone</span>
      <span class="kv-value"><input name="${phoneFieldName}" value="${escapeHtml(String(driver[phoneFieldName] || ""))}" /></span>
    </div>
  ` : "";

  const emailDisplay = hasDriverColumn("email") ? `
    <div class="kv-row">
      <span class="kv-key">Email (Display)</span>
      <span class="kv-value"><input value="${escapeHtml(String(driver.email || ""))}" disabled /></span>
    </div>
    <div style="font-size:12px;color:#6b7872;margin-top:6px;">Login email changes require a separate account update.</div>
  ` : "";

  const vehicleTypeField = hasDriverColumn("vehicle_type") ? `
    <div class="kv-row">
      <span class="kv-key">Vehicle Type</span>
      <span class="kv-value"><input name="vehicle_type" value="${escapeHtml(String(driver.vehicle_type || ""))}" /></span>
    </div>
  ` : "";

  const vehicleMakeField = hasDriverColumn("vehicle_make") ? `
    <div class="kv-row">
      <span class="kv-key">Vehicle Make</span>
      <span class="kv-value"><input name="vehicle_make" value="${escapeHtml(String(driver.vehicle_make || ""))}" /></span>
    </div>
  ` : "";

  const vehicleModelField = hasDriverColumn("vehicle_model") ? `
    <div class="kv-row">
      <span class="kv-key">Vehicle Model</span>
      <span class="kv-value"><input name="vehicle_model" value="${escapeHtml(String(driver.vehicle_model || ""))}" /></span>
    </div>
  ` : "";

  const plateFieldName = hasDriverColumn("license_plate") ? "license_plate" : hasDriverColumn("plate") ? "plate" : "";
  const plateField = plateFieldName ? `
    <div class="kv-row">
      <span class="kv-key">License Plate</span>
      <span class="kv-value"><input name="${plateFieldName}" value="${escapeHtml(String(driver[plateFieldName] || ""))}" /></span>
    </div>
  ` : "";

  const areaFieldName = hasDriverColumn("current_area") ? "current_area" : hasDriverColumn("area") ? "area" : hasDriverColumn("city") ? "city" : "";
  const areaField = areaFieldName ? `
    <div class="kv-row">
      <span class="kv-key">Home / Service Area</span>
      <span class="kv-value"><input name="${areaFieldName}" value="${escapeHtml(String(driverAreaValue(driver) || ""))}" /></span>
    </div>
  ` : "";

  const notesFieldName = hasDriverColumn("notes") ? "notes" : hasDriverColumn("internal_notes") ? "internal_notes" : hasDriverColumn("dispatch_notes") ? "dispatch_notes" : "";
  const notesField = notesFieldName ? `
    <div class="kv-row" style="display:block;">
      <div class="kv-key" style="margin-bottom:6px;">Notes</div>
      <textarea name="${notesFieldName}" style="width:100%;min-height:84px;border:1px solid #dbe5e0;border-radius:10px;padding:8px;">${escapeHtml(String(driverNotesValue(driver) || ""))}</textarea>
    </div>
  ` : "";

  const statusField = statusEditor.editable ? `
    <div class="kv-row">
      <span class="kv-key">Status</span>
      <span class="kv-value">
        <select name="active_state" style="min-height:36px;border:1px solid #dbe5e0;border-radius:10px;padding:6px 8px;">
          <option value="active" ${statusEditor.value === "active" ? "selected" : ""}>Active</option>
          <option value="inactive" ${statusEditor.value === "inactive" ? "selected" : ""}>Inactive</option>
        </select>
      </span>
    </div>
  ` : "";

  const fieldsMarkup = [
    fullNameField,
    displayNameField,
    phoneField,
    emailDisplay,
    vehicleTypeField,
    vehicleMakeField,
    vehicleModelField,
    plateField,
    statusField,
    areaField,
    notesField
  ].filter(Boolean).join("");

  elements.driverDetailsBody.innerHTML = `
    <details class="detail-section" open>
      <summary>Edit Driver</summary>
      <div class="detail-body">
        <form id="driverEditForm">
          ${fieldsMarkup || '<div class="empty">No editable driver columns exist in the current drivers table.</div>'}
        </form>
      </div>
    </details>
  `;
}

function updateDriverModalActions() {
  if (!elements.editDriverBtn || !elements.assignDeliveryBtn) {
    return;
  }

  if (state.isEditMode) {
    elements.editDriverBtn.textContent = state.savingDriver ? "Saving..." : "Save Driver";
    elements.assignDeliveryBtn.classList.add("hidden");
    elements.editDriverBtn.disabled = state.savingDriver;
  } else {
    elements.editDriverBtn.textContent = "Edit Driver";
    const selected=state.summaries.find(item=>item.id===String(state.selectedDriverId));
    elements.assignDeliveryBtn.classList.toggle("hidden",selected?.availability==="inactive");
    elements.editDriverBtn.disabled = false;
  }
}

async function saveDriverEdits() {
  const summary = state.summaries.find(item => item.id === String(state.selectedDriverId));
  if (!summary) {
    showToast("Driver details were not found.", "error");
    return;
  }

  const form = document.getElementById("driverEditForm");
  if (!form) {
    showToast("No editable driver fields are available.", "info");
    return;
  }

  const data = new FormData(form);
  const payload = {};

  const editableTextColumns = [
    "full_name",
    "display_name",
    "phone",
    "mobile_phone",
    "vehicle_type",
    "vehicle_make",
    "vehicle_model",
    "license_plate",
    "plate",
    "current_area",
    "area",
    "city",
    "notes",
    "internal_notes",
    "dispatch_notes"
  ];

  editableTextColumns.forEach(column => {
    if (!hasDriverColumn(column) || !data.has(column)) {
      return;
    }

    payload[column] = String(data.get(column) || "").trim() || null;
  });

  if (data.has("active_state")) {
    const active = String(data.get("active_state") || "active") !== "inactive";
    if (!active && summary.activeAssignedJobs > 0) {showToast("Reassign open jobs before deactivating this driver.","error");return;}
    if (!active && hasDriverColumn("service_area") && !driverApplicationField(summary.driver.service_area,"ROSTER") && !driverAuthId(summary.driver) && !driverApplicationField(summary.driver.service_area,"H")) {
      payload.service_area = String(payload.service_area ?? summary.driver.service_area ?? "") + "||ROSTER=1";
    }
    if (hasDriverColumn("active")) {
      payload.active = active;
    }
    if (hasDriverColumn("is_active")) {
      payload.is_active = active;
    }
    if (hasDriverColumn("enabled")) {
      payload.enabled = active;
    }
    if (hasDriverColumn("status")) {
      payload.status = active ? "active" : "inactive";
    }
    if (hasDriverColumn("availability_status")) {
      payload.availability_status = active ? "active" : "inactive";
    }
  }

  if (!Object.keys(payload).length) {
    showToast("No changes to save.", "info");
    return;
  }

  state.savingDriver = true;
  updateDriverModalActions();

  try {
    const result = await client
      .from("drivers")
      .update(payload)
      .eq("id", summary.id)
      .select("id")
      .maybeSingle();

    if (result.error) {
      throw result.error;
    }

    if (!result.data?.id) throw new Error("Driver update was not saved.");
    await loadAvailabilityWorkspace();
    const refreshed = state.summaries.find(item => item.id === String(summary.id));
    if (refreshed && refreshed.availability !== summary.availability && (refreshed.availability==="inactive" || summary.availability==="inactive")) {
      state.availabilityFilter="all"; updateActiveChip(); renderDriversGrid(); closeDriverDetails();
    } else if (refreshed) {
      renderDriverDetails(refreshed);
    }

    try {
      localStorage.setItem("mg_driver_profile_refresh", new Date().toISOString());
    } catch (_error) {
      // Ignore storage write issues.
    }

    showToast("Driver information updated", "success");
  } catch (error) {
    showToast(error.message || "Unable to update driver information", "error");
  } finally {
    state.savingDriver = false;
    updateDriverModalActions();
  }
}

async function loadManagementNumbers() {
  if (!window.matchMedia("(min-width:721px)").matches) return;
  try {
    const result = await client.rpc("staff_driver_numbers");
    if (result.error) throw result.error;
    state.driverNumbers = new Map((result.data || []).filter(row=>row.driver_id).map(row=>[String(row.driver_id),row]));
    state.driverNumberError = false;
  } catch (_) { state.driverNumbers = new Map(); state.driverNumberError = true; }
}

function managementLegacyApplication(summary) {
  return state.drivers.find(row=>clean(driverApplicationField(row.service_area,"H"))==="hired" &&
    (String(row.id)===summary.id || driverApplicationField(row.service_area,"AU")===summary.id)) || null;
}

async function managementHeaders() {
  const result=await client.auth.getSession();
  if (!result.data.session) throw new Error("Sign in to dispatch again.");
  return {"Content-Type":"application/json",Authorization:"Bearer "+result.data.session.access_token};
}

async function selectManagementTab(tab) {
  if (!["overview","jobs","portal"].includes(tab) || state.isEditMode) return;
  const root=elements.driverDetailsBody.querySelector(".mg-desktop-driver-details");
  if (!root) return;
  state.managementTab=tab;
  root.querySelectorAll(".mg-management-tabs button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.managementTab===tab)));
  root.querySelectorAll("[data-management-panel]").forEach(p=>p.hidden=p.dataset.managementPanel!==tab);
  if(tab==="portal") await renderManagementPortal();
}

async function renderManagementPortal() {
  const summary=state.summaries.find(row=>row.id===state.selectedDriverId);
  const panel=elements.driverDetailsBody.querySelector('[data-management-panel="portal"]');
  if (!summary || !panel) return;
  const row=summary.driver, legacy=managementLegacyApplication(summary);
  const linked=Boolean(driverAuthId(row));
  const legacyId=legacy ? String(legacy.id) : "";
  const useLegacy=Boolean(legacy && !linked);
  const number=state.driverNumbers.get(summary.id)?.driver_number;
  const inviteAt=driverApplicationField(row.service_area,"IV") || driverApplicationField(legacy?.service_area,"IV");
  const canInvite=!isDeactivatedDriver(row) && (row.active===true || useLegacy);
  const email=String(row.email || legacy?.email || "");
  panel.innerHTML='<div class="mg-management-portal-status"><div><small>Driver number</small><strong>'+escapeHtml(number||"Not assigned")+'</strong></div><div><small>Portal account</small><strong>'+ (linked?"Linked": "Not linked") +'</strong></div><div><small>Invitation</small><strong>'+escapeHtml(inviteAt?"Sent "+formatDateTime(inviteAt):"Not sent")+'</strong></div></div>'+
    '<div class="mg-management-portal-fields"><label>Email<input id="mgManagementEmail" type="email" value="'+escapeHtml(email).replaceAll('"','&quot;')+'" '+(linked||useLegacy?"disabled":"")+'></label><label>Driver number<input id="mgManagementNumber" type="number" min="30" max="99" step="1" placeholder="Auto assign" value="'+escapeHtml(number||"")+'" '+(number||useLegacy||state.driverNumberError?"disabled":"")+'></label></div>'+
    (state.driverNumberError?'<p class="mg-management-warning">Driver numbers could not be loaded. Refresh before sending an invite.</p>':'')+
    (useLegacy?'<p class="mg-management-warning">Hired application: use the existing onboarding invitation flow. Driver number is assigned during account setup.</p>':'')+
    (!canInvite?'<p>Enable this driver in Edit Driver before sending an invitation.</p>':'')+
    '<div class="mg-management-portal-actions"><button type="button" data-management-invite="invite" '+(!canInvite||state.driverNumberError?"disabled":"")+'>'+(inviteAt?"Resend Portal Invite":"Send Portal Invite")+'</button>'+
    (linked?'<button type="button" data-management-invite="reset" '+(!canInvite||state.driverNumberError?"disabled":"")+'>Send Password Reset</button>':'')+'</div><div class="mg-management-message" role="status"></div>'+
    (legacyId?'<div class="mg-management-legacy">Loading onboarding details…</div>':'');
  if (!legacyId) return;
  const detail=panel.querySelector(".mg-management-legacy");
  try {
    const response=await fetch("/api/driver-onboarding?application_id="+encodeURIComponent(legacyId),{headers:await managementHeaders()});
    const data=await response.json();
    if (!response.ok) throw new Error(data.error||"Unable to load onboarding details.");
    if (!panel.isConnected || state.selectedDriverId!==summary.id) return;
    const attr=v=>escapeHtml(v||"").replaceAll('"','&quot;');
    detail.innerHTML='<details><summary>Onboarding information</summary><div class="mg-management-portal-fields">'+
      '<label>Start date<input id="mgLegacyStart" type="date" value="'+attr(data.start_date)+'"></label>'+
      '<label>Driver ID (legacy)<input id="mgLegacyCode" value="'+attr(data.driver_code)+'"></label>'+
      '<label>Service area<input id="mgLegacyArea" value="'+attr(data.service_area)+'"></label>'+
      '<label>Vehicle type<input id="mgLegacyType" value="'+attr(data.vehicle_type)+'"></label>'+
      '<label>Vehicle details<input id="mgLegacyVehicle" value="'+attr(data.vehicle_details)+'"></label>'+
      '<label>Driver status<select id="mgLegacyActive"><option value="true" '+(data.active?"selected":"")+'>Active</option><option value="false" '+(!data.active?"selected":"")+'>Inactive</option></select></label>'+
      '<label class="mg-management-wide">Internal notes<textarea id="mgLegacyNotes">'+escapeHtml(data.internal_notes||"")+'</textarea></label></div><button type="button" data-management-save>Save onboarding information</button></details>';
  } catch (error) { detail.textContent=error.message; }
}

async function sendManagementInvite(button) {
  const summary=state.summaries.find(row=>row.id===state.selectedDriverId);
  const panel=button.closest('[data-management-panel="portal"]');
  if(!summary||!panel||button.disabled) return;
  const row=summary.driver, legacy=managementLegacyApplication(summary);
  const linked=Boolean(driverAuthId(row));
  const useLegacy=Boolean(legacy&&!linked);
  const email=panel.querySelector("#mgManagementEmail").value.trim();
  const number=panel.querySelector("#mgManagementNumber").value.trim();
  const msg=panel.querySelector(".mg-management-message");
  if (!email || !panel.querySelector("#mgManagementEmail").checkValidity()) {msg.textContent="Enter a valid driver email.";return}
  if (number && !/^[3-9][0-9]$/.test(number)) {msg.textContent="Driver number must be 30–99.";return}
  if (!window.confirm((button.dataset.managementInvite==="reset"?"Send a password reset to ":"Send a driver portal setup email to ")+email+"?")) return;
  panel.querySelectorAll("[data-management-invite]").forEach(b=>b.disabled=true);
  msg.textContent="Sending…";
  let outcome="";
  try {
    const response=await fetch("/.netlify/functions/invite-driver",{method:"POST",headers:await managementHeaders(),body:JSON.stringify({driver_id:useLegacy?legacy.id:summary.id,email,driver_number:useLegacy?undefined:number})});
    const data=await response.json();
    if (!response.ok||!data.ok) throw new Error(data.error||"Unable to send email.");
    outcome="Email sent"+(data.driver_number?" for driver #"+data.driver_number:"")+".";
  } catch(error) { outcome=error.message||"Unable to send email."; }
  await loadAvailabilityWorkspace();
  if (!elements.driverDetailsModal.classList.contains("open") || state.selectedDriverId!==summary.id) return;
  const refreshed=state.summaries.find(x=>x.id===summary.id)||state.summaries.find(x=>x.id===driverApplicationField(state.drivers.find(d=>String(d.id)===summary.id)?.service_area,"AU"));
  if(refreshed){openDriverDetails(refreshed.id);await selectManagementTab("portal");const target=elements.driverDetailsBody.querySelector(".mg-management-message");if(target)target.textContent=outcome;}
  else {msg.textContent=outcome;panel.querySelectorAll("[data-management-invite]").forEach(b=>b.disabled=false);}
}

async function saveLegacyManagement(button) {
  const summary=state.summaries.find(row=>row.id===state.selectedDriverId);
  const legacy=summary&&managementLegacyApplication(summary);
  const panel=button.closest('[data-management-panel="portal"]');
  if(!legacy||!panel||button.disabled)return;
  const value=id=>panel.querySelector("#"+id).value;
  const msg=panel.querySelector(".mg-management-message");
  button.disabled=true;
  try{
    const payload={application_id:legacy.id,driver_code:value("mgLegacyCode"),start_date:value("mgLegacyStart"),service_area:value("mgLegacyArea"),vehicle_type:value("mgLegacyType"),vehicle_details:value("mgLegacyVehicle"),active:value("mgLegacyActive")==="true",internal_notes:value("mgLegacyNotes")};
    const response=await fetch("/api/driver-onboarding",{method:"POST",headers:await managementHeaders(),body:JSON.stringify(payload)});
    const data=await response.json();if(!response.ok)throw new Error(data.error||"Unable to save.");
    await loadAvailabilityWorkspace();
    if(state.selectedDriverId===summary.id&&elements.driverDetailsModal.classList.contains("open")){openDriverDetails(summary.id);await selectManagementTab("portal");const target=elements.driverDetailsBody.querySelector(".mg-management-message");if(target)target.textContent="Onboarding information saved.";}
  }catch(error){msg.textContent=error.message;}finally{button.disabled=false;}
}

function openDriverDetails(driverId) {
  const summary = state.summaries.find(item => item.id === String(driverId));
  if (!summary) {
    showToast("Driver details were not found.", "error");
    return;
  }

  state.selectedDriverId = summary.id;
  renderDriverDetails(summary);
  updateDriverModalActions();
  elements.driverDetailsModal.classList.add("open");
  elements.driverDetailsModal.setAttribute("aria-hidden", "false");
}

function closeDriverDetails() {
  state.isEditMode = false;
  state.savingDriver = false;
  updateDriverModalActions();
  elements.driverDetailsModal.classList.remove("open");
  elements.driverDetailsModal.setAttribute("aria-hidden", "true");
}

function openAssignDeliveryForSelectedDriver() {
  if (!state.selectedDriverId) {
    showToast("Select a driver first.", "error");
    return;
  }

  const summary = state.summaries.find(item => item.id === state.selectedDriverId);
  if (!summary || summary.availability==="inactive") {showToast("Reactivate this driver before assigning a delivery.","error");return;}
  const driverName = summary.name;
  const url =
    "/ready-to-dispatch.html?assignDriverId=" +
    encodeURIComponent(state.selectedDriverId) +
    "&assignDriverName=" +
    encodeURIComponent(driverName);

  window.location.href = url;
}

function availabilityCssClass(label) {
  const token = clean(label);
  if (token === "available") {
    return "available";
  }
  if (token === "busy") {
    return "busy";
  }
  return "offline";
}

function routePreviewContextFromSummary(summary) {
  const jobs = summary.relatedQuotes.filter(quote => {
    if (isRejectedAssignment(quote)) {
      return false;
    }
    if (isQuoteClosed(quote)) {
      return false;
    }
    return true;
  });

  return window.MG_ROUTE_PREVIEW.buildRoutePreviewData({
    driverName: summary.name,
    availabilityLabel: availabilityLabel(summary.availability),
    jobs
  });
}

function renderRoutePreviewModal(summary, context) {
  state.routePreviewContext = context;

  if (elements.routePreviewSubtitle) {
    elements.routePreviewSubtitle.textContent = `${context.activeJobsCount} active job${context.activeJobsCount === 1 ? "" : "s"}`;
  }

  elements.routePreviewBody.innerHTML = `
    <div class="route-preview-note">Read-only preview using assigned jobs currently linked to this driver. No workflow updates are written from this view.</div>

    <div class="route-preview-summary">
      <div class="kv-row"><span class="kv-key">Driver</span><span class="kv-value">${escapeHtml(summary.name)}</span></div>
      <div class="kv-row"><span class="kv-key">Availability</span><span class="kv-value"><span class="status-badge ${availabilityCssClass(context.availabilityLabel)}">${escapeHtml(context.availabilityLabel || "Offline")}</span></span></div>
      <div class="kv-row"><span class="kv-key">Active Jobs</span><span class="kv-value">${escapeHtml(String(context.activeJobsCount))}</span></div>
      <div class="kv-row"><span class="kv-key">Pickups Remaining</span><span class="kv-value">${escapeHtml(String(context.pickupRemaining))}</span></div>
      <div class="kv-row"><span class="kv-key">Deliveries Remaining</span><span class="kv-value">${escapeHtml(String(context.deliveryRemaining))}</span></div>
      <div class="kv-row"><span class="kv-key">Return Stops</span><span class="kv-value">${escapeHtml(String(context.returnStopsRemaining))}</span></div>
      <div class="kv-row"><span class="kv-key">Total Driver Pay</span><span class="kv-value">${escapeHtml(money(context.totalDriverPay))}</span></div>
    </div>

    ${context.nextStop ? `<div class="route-preview-note"><strong>Next Stop:</strong> ${escapeHtml(context.nextStop.jobNumber)} • ${escapeHtml(context.nextStop.stopLabel)} • ${escapeHtml(context.nextStop.address)}</div>` : ""}

    ${context.routeStops.length ? `
      <div class="route-preview-stops">
        ${context.routeStops.map(stop => `
          <article class="route-preview-stop">
            <div class="route-preview-stop-head">
              <div class="route-preview-stop-title">${escapeHtml(stop.stopLabel)} • ${escapeHtml(stop.jobNumber)}</div>
              <span class="status-badge ${stop.stopType === "pickup" ? "available" : stop.stopType === "delivery" ? "busy" : "offline"}">${escapeHtml(stop.stopType)}</span>
            </div>
            <div class="route-preview-stop-meta">${escapeHtml(stop.customerName)}</div>
            <div class="route-preview-stop-meta">${escapeHtml(stop.address)}</div>
            ${stop.detail ? `<div class="route-preview-stop-meta">${escapeHtml(stop.detail)}</div>` : ""}
            <div class="route-preview-stop-actions">
              <button class="btn primary" type="button" data-route-open-job="${escapeHtml(stop.jobId)}">Open Delivery</button>
            </div>
          </article>
        `).join("")}
      </div>
    ` : '<div class="empty">No active route stops found for this driver.</div>'}
  `;

  elements.routePreviewNavigateBtn.disabled = !context.mapsUrl;
  elements.routePreviewNavigateBtn.textContent = context.mapsUrl ? "Navigate Route" : "No Route Available";
}

function openRoutePreviewForSelectedDriver() {
  if (!state.selectedDriverId) {
    showToast("Select a driver first.", "error");
    return;
  }

  const summary = state.summaries.find(item => item.id === state.selectedDriverId);
  if (!summary) {
    showToast("Driver details were not found.", "error");
    return;
  }

  const context = routePreviewContextFromSummary(summary);
  if (!context.activeJobsCount) {
    showToast("No active route is available for this driver.", "info");
    return;
  }

  renderRoutePreviewModal(summary, context);
  elements.routePreviewModal.classList.add("open");
  elements.routePreviewModal.setAttribute("aria-hidden", "false");
}

function closeRoutePreview() {
  elements.routePreviewModal.classList.remove("open");
  elements.routePreviewModal.setAttribute("aria-hidden", "true");
}

function openRouteDirections() {
  if (!state.routePreviewContext || !state.routePreviewContext.mapsUrl) {
    showToast("No map route is available.", "info");
    return;
  }

  const newTab = window.open(state.routePreviewContext.mapsUrl, "_blank", "noopener,noreferrer");
  if (!newTab) {
    showToast("Pop-up blocked while opening route directions.", "error");
  }
}

async function requireDispatchAccess() {
  const sessionResult = await client.auth.getSession();
  const session = sessionResult.data.session;

  if (!session) {
    window.location.replace("/index.html");
    return null;
  }

  elements.staffEmail.textContent = session.user.email || "";

  const profileResult = await client
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .maybeSingle();

  if (profileResult.error || !profileResult.data) {
    throw new Error(profileResult.error?.message || "No profile was found for this account.");
  }

  const role = clean(profileResult.data.role);
  if (!["admin", "staff", "dispatcher"].includes(role)) {
    if (role === "customer") {
      window.location.replace("/customer.html");
      return null;
    }

    throw new Error("This account does not have dispatch access.");
  }

  return session;
}

async function loadDrivers() {
  try {
    const selectColumns = Array.from(state.schema.drivers);
    if (!selectColumns.includes("id")) {
      selectColumns.unshift("id");
    }

    let query = client
      .from("drivers")
      .select(selectColumns.join(","));

    if (state.schema.driverOrderColumn) {
      query = query.order(state.schema.driverOrderColumn, { ascending: true });
    }

    const result = await query;

    if (result.error) {
      throw result.error;
    }

    return result.data || [];
  } catch (error) {
    throw new Error(error.message || "Unable to load drivers.");
  }
}

async function loadProfiles() {
  if (!state.schema.profiles.has("id")) {
    state.profiles = [];
    state.profilesById = new Map();
    return [];
  }

  const selectColumns = Array.from(state.schema.profiles);
  if (!selectColumns.includes("id")) {
    selectColumns.unshift("id");
  }

  let query = client
    .from("profiles")
    .select(selectColumns.join(","));

  if (state.schema.profileOrderColumn) {
    query = query.order(state.schema.profileOrderColumn, { ascending: true });
  }

  const result = await query;
  if (result.error) {
    throw result.error;
  }

  const rows = result.data || [];
  state.profiles = rows;
  state.profilesById = new Map(rows.map(row => [String(row.id), row]));
  return rows;
}

async function loadQuotes() {
  try {
    const requiredColumns = [
      "id",
      "assigned_driver_id",
      "job_number",
      "status",
      "customer_name",
      "pickup_address",
      "delivery_address",
      "driver_pay",
      "driver_acceptance_status",
      "driver_workflow_status",
      "driver_accepted_at",
      "driver_rejected_at",
      "completed_at",
      "created_at",
      "scheduled_at",
      "pickup_time",
      "delivery_time"
    ];

    const selectColumns = requiredColumns.filter(hasQuoteColumn);
    if (!selectColumns.includes("id")) {
      throw new Error("quotes.id is required for Driver Availability.");
    }

    let query = client
      .from("quotes")
      .select(selectColumns.join(","));

    if (hasQuoteColumn("assigned_driver_id")) {
      query = query.not("assigned_driver_id", "is", null);
    }

    if (state.schema.quoteOrderColumn) {
      query = query.order(state.schema.quoteOrderColumn, { ascending: false });
    }

    const result = await query;

    if (result.error) {
      throw result.error;
    }

    return result.data || [];
  } catch (error) {
    throw new Error(error.message || "Unable to load quotes.");
  }
}

function setRefreshLoading(loading) {
  state.isLoading = loading;
  elements.refreshDriversBtn.disabled = loading;
  elements.refreshDriversBtn.textContent = loading ? "Refreshing..." : "↻ Refresh";
}

function renderWorkspace() {
  renderSummaryCounts();
  renderDriversGrid();
}

function setLoadError(message) {
  if (!message) {
    elements.loadErrorBanner.classList.add("hidden");
    elements.loadErrorBanner.textContent = "";
    return;
  }

  elements.loadErrorBanner.classList.remove("hidden");
  elements.loadErrorBanner.textContent = message;
}

async function loadAvailabilityWorkspace() {
  setRefreshLoading(true);
  setLoadError("");
  elements.driversGrid.innerHTML = '<div class="empty">Loading drivers...</div>';

  try {
    const [drivers, quotes] = await Promise.all([
      loadDrivers(),
      loadQuotes(),
      loadProfiles(),
      loadManagementNumbers()
    ]);

    state.drivers = drivers;
    state.quotes = quotes;
    buildDriverSummaries();
    renderWorkspace();
  } catch (error) {
    const message = error.message || "Unable to load driver availability.";
    state.drivers = [];
    state.quotes = [];
    state.summaries = [];
    renderWorkspace();
    setLoadError(message);
    showToast(message, "error");
  } finally {
    setRefreshLoading(false);
  }
}

function updateActiveChip() {
  const desktopStatus = document.getElementById("desktopDriverStatus");
  if (desktopStatus) desktopStatus.value = state.availabilityFilter;
  document.querySelectorAll("[data-filter]").forEach(chip => {
    const selected = chip.getAttribute("data-filter") === state.availabilityFilter;
    chip.classList.toggle("active", selected);
    if (chip.hasAttribute("aria-pressed")) chip.setAttribute("aria-pressed", String(selected));
  });
}

function bindEvents() {
  const mobileDriverLayout = window.matchMedia("(max-width:720px)");
  const syncMobileDriverControls = () => {
    elements.driverSearchInput.placeholder = mobileDriverLayout.matches ? "Search drivers..." : "Search name or driver number...";
    if (mobileDriverLayout.matches && !["all", "available"].includes(state.availabilityFilter)) {
      state.availabilityFilter = "all";
      updateActiveChip();
      renderDriversGrid();
    }
  };
  mobileDriverLayout.addEventListener("change", syncMobileDriverControls);
  syncMobileDriverControls();
  elements.driverSearchInput.addEventListener("input", () => {
    state.searchQuery = elements.driverSearchInput.value || "";
    renderDriversGrid();
  });

  document.querySelectorAll("[data-filter]").forEach(chip => {
    chip.addEventListener("click", () => {
      state.availabilityFilter = chip.getAttribute("data-filter") || "all";
      updateActiveChip();
      renderDriversGrid();
    });
  });

  const desktopStatus = document.getElementById("desktopDriverStatus");
  desktopStatus?.addEventListener("change", () => {
    state.availabilityFilter = desktopStatus.value;
    updateActiveChip();
    renderDriversGrid();
  });
  elements.refreshDriversBtn.addEventListener("click", loadAvailabilityWorkspace);
  elements.addDriverBtn.addEventListener("click", openAddDriverModal);
  elements.saveDriverBtn.addEventListener("click", saveNewDriver);

  document.addEventListener("click", event => {
    const managementTab = event.target.closest("[data-management-tab]");
    if (managementTab) { selectManagementTab(managementTab.dataset.managementTab); return; }
    const managementInvite = event.target.closest("[data-management-invite]");
    if (managementInvite) { sendManagementInvite(managementInvite); return; }
    const managementSave = event.target.closest("[data-management-save]");
    if (managementSave) { saveLegacyManagement(managementSave); return; }
    const openDriver = event.target.closest("[data-driver-open]");
    if (openDriver) {
      openDriverDetails(openDriver.getAttribute("data-driver-open"));
      return;
    }

    if (event.target.matches("[data-close-driver-modal]")) {
      closeDriverDetails();
      return;
    }

    if (event.target.matches("[data-close-route-preview-modal]")) {
      closeRoutePreview();
      return;
    }

    if (event.target.matches("[data-close-add-driver-modal]")) {
      closeAddDriverModal();
      return;
    }

    const routeOpenJob = event.target.closest("[data-route-open-job]");
    if (routeOpenJob) {
      const jobId = routeOpenJob.getAttribute("data-route-open-job");
      window.location.href = "/dashboard.html?job=" + encodeURIComponent(String(jobId));
      return;
    }

    const driverOpenJob = event.target.closest("[data-driver-job-open]");
    if (driverOpenJob) {
      const jobId = driverOpenJob.getAttribute("data-driver-job-open");
      window.location.href = "/dashboard.html?job=" + encodeURIComponent(String(jobId));
      return;
    }

    if (event.target === elements.driverDetailsModal) {
      closeDriverDetails();
      return;
    }

    if (event.target === elements.routePreviewModal) {
      closeRoutePreview();
      return;
    }

    if (event.target === elements.addDriverModal) {
      closeAddDriverModal();
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && elements.addDriverModal.classList.contains("open")) {
      closeAddDriverModal();
      return;
    }

    if (event.key === "Escape" && elements.routePreviewModal.classList.contains("open")) {
      closeRoutePreview();
      return;
    }

    if (event.key === "Escape" && elements.driverDetailsModal.classList.contains("open")) {
      closeDriverDetails();
    }
  });

  window.addEventListener("storage", event => {
    if (event.key === "mg_driver_profile_refresh" && event.newValue) {
      loadAvailabilityWorkspace().catch(error => {
        showToast(error.message || "Unable to refresh driver availability", "error");
      });
    }
  });

  elements.editDriverBtn.addEventListener("click", () => {
    if (!state.selectedDriverId) {
      showToast("Select a driver first.", "error");
      return;
    }

    if (state.isEditMode) {
      saveDriverEdits();
      return;
    }

    const summary = state.summaries.find(item => item.id === String(state.selectedDriverId));
    if (!summary) {
      showToast("Driver details were not found.", "error");
      return;
    }

    renderDriverEditMode(summary);
  });

  elements.viewDriverRouteBtn.addEventListener("click", openRoutePreviewForSelectedDriver);
  elements.routePreviewNavigateBtn.addEventListener("click", openRouteDirections);
  elements.assignDeliveryBtn.addEventListener("click", openAssignDeliveryForSelectedDriver);
}

function openDriverFromQueryIfPresent() {
  const params = new URLSearchParams(window.location.search || "");
  const driverId = String(params.get("driver") || params.get("driverId") || "").trim();
  if (!driverId) {
    return;
  }

  const original=state.drivers.find(row=>String(row.id)===driverId);
  const found = state.summaries.find(item => item.id === driverId) ||
    state.summaries.find(item=>item.id===driverApplicationField(original?.service_area,"AU"));
  if (!found) return;
  openDriverDetails(found.id);
  if (params.get("tab") === "portal" && window.matchMedia("(min-width:721px)").matches) selectManagementTab("portal");
}

(async function startPage() {
  try {
    const session = await requireDispatchAccess();
    if (!session) {
      return;
    }

    await inspectWorkspaceSchema();
    bindEvents();
    updateActiveChip();
    await loadAvailabilityWorkspace();
    openDriverFromQueryIfPresent();
    if (new URLSearchParams(window.location.search).get("add") === "onboarding") {
      openAddDriverModal();
    }
  } catch (error) {
    const message = error.message || "Unable to open Driver Availability workspace.";
    setLoadError(message);
    elements.driversGrid.innerHTML = '<div class="empty">' + escapeHtml(message) + "</div>";
    showToast(message, "error");
  }
})();

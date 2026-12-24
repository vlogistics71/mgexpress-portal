 (function () {
  "use strict";

  const client = window.mgSupabase || window.supabase.createClient(
    "https://dczlucwfjayymlwbzzdi.supabase.co",
    "sb_publishable_kcv_a78ZyUxMo2neKUANdw_XN7eAMpI"
  );

  window.mgDispatchClient = client;

  const state = {
    session: null,
    profile: null,
    deliveries: [],
    drivers: [],
    deepLinkDeliveryId: "",
    readOnlyDetails: false,
    activeCategory: "all",
    search: "",
    sort: "newest",
    selectedDelivery: null,
    deliveryDetailsRequestToken: 0,
    assignDriverId: "",
    assignDriverPay: "",
    assignSearch: "",
    assignFilter: "all",
    loadError: "",
    isAssigning: false
  };

  const elements = {
    staffEmail: document.getElementById("staffEmail"),
    newDeliveryButton: document.getElementById("newDeliveryButton"),
    statusFilter: document.getElementById("statusFilter"),
    tabs: document.getElementById("tabs"),
    categoryFilters: document.getElementById("categoryFilters"),
    searchInput: document.getElementById("searchInput"),
    sortSelect: document.getElementById("sortSelect"),
    refreshButton: document.getElementById("refreshButton"),
    statusSummary: document.getElementById("statusSummary"),
    summaryTotalOpen: document.getElementById("summaryTotalOpen"),
    summaryUnassigned: document.getElementById("summaryUnassigned"),
    summaryInTransit: document.getElementById("summaryInTransit"),
    summaryWaitingPayment: document.getElementById("summaryWaitingPayment"),
    workspaceLabel: document.getElementById("workspaceLabel"),
    visibleCount: document.getElementById("visibleCount"),
    deliveryList: document.getElementById("deliveryList"),
    toastWrap: document.getElementById("toastWrap"),
    deliveryDetailsModal: document.getElementById("deliveryDetailsModal"),
    deliveryDetailsBody: document.getElementById("deliveryDetailsBody"),
    deliveryDetailsSubtitle: document.getElementById("deliveryDetailsSubtitle"),
    deliveryDetailsTitle: document.getElementById("deliveryDetailsTitle"),
    editJobModal: document.getElementById("editJobModal"),
    editJobForm: document.getElementById("editJobForm"),
    editJobId: document.getElementById("editJobId"),
    editCustomerName: document.getElementById("editCustomerName"),
    editCompanyName: document.getElementById("editCompanyName"),
    editCustomerEmail: document.getElementById("editCustomerEmail"),
    editCustomerPhone: document.getElementById("editCustomerPhone"),
    editPickupAddress: document.getElementById("editPickupAddress"),
    editPickupBusinessName: document.getElementById("editPickupBusinessName"),
    editPickupSuiteFloor: document.getElementById("editPickupSuiteFloor"),
    editPickupZip: document.getElementById("editPickupZip"),
    editPickupCity: document.getElementById("editPickupCity"),
    editPickupState: document.getElementById("editPickupState"),
    editPickupContactName: document.getElementById("editPickupContactName"),
    editPickupContactPhone: document.getElementById("editPickupContactPhone"),
    editPickupInstructions: document.getElementById("editPickupInstructions"),
    editDeliveryAddress: document.getElementById("editDeliveryAddress"),
    editDeliveryBusinessName: document.getElementById("editDeliveryBusinessName"),
    editDeliverySuiteFloor: document.getElementById("editDeliverySuiteFloor"),
    editDeliveryZip: document.getElementById("editDeliveryZip"),
    editDeliveryCity: document.getElementById("editDeliveryCity"),
    editDeliveryState: document.getElementById("editDeliveryState"),
    editDeliveryContactName: document.getElementById("editDeliveryContactName"),
    editDeliveryContactPhone: document.getElementById("editDeliveryContactPhone"),
    editDeliveryInstructions: document.getElementById("editDeliveryInstructions"),
    editJobCategory: document.getElementById("editJobCategory"),
    editVehicleType: document.getElementById("editVehicleType"),
    editDeliverySpeed: document.getElementById("editDeliverySpeed"),
    editPreferredPickupTime: document.getElementById("editPreferredPickupTime"),
    editPreferredDeliveryTime: document.getElementById("editPreferredDeliveryTime"),
    editDeliveryType: document.getElementById("editDeliveryType"),
    editServiceLevel: document.getElementById("editServiceLevel"),
    editPackageType: document.getElementById("editPackageType"),
    editPackageWeight: document.getElementById("editPackageWeight"),
    editPieceCount: document.getElementById("editPieceCount"),
    editSpecialInstructions: document.getElementById("editSpecialInstructions"),
    editPriceMiles: document.getElementById("editPriceMiles"),
    editPriceAdditionalStops: document.getElementById("editPriceAdditionalStops"),
    editPriceWaitBlocks: document.getElementById("editPriceWaitBlocks"),
    editPriceHandlingFee: document.getElementById("editPriceHandlingFee"),
    editPriceTolls: document.getElementById("editPriceTolls"),
    editPriceAfterHours: document.getElementById("editPriceAfterHours"),
    editPriceWeekend: document.getElementById("editPriceWeekend"),
    editCalculatePriceBtn: document.getElementById("editCalculatePriceBtn"),
    editPriceResult: document.getElementById("editPriceResult"),
    editReturnRequired: document.getElementById("editReturnRequired"),
    editReturnLocationType: document.getElementById("editReturnLocationType"),
    editReturnTiming: document.getElementById("editReturnTiming"),
    editReturnAddressWrap: document.getElementById("editReturnAddressWrap"),
    editReturnSuiteWrap: document.getElementById("editReturnSuiteWrap"),
    editReturnZipWrap: document.getElementById("editReturnZipWrap"),
    editReturnAddress: document.getElementById("editReturnAddress"),
    editReturnSuiteFloor: document.getElementById("editReturnSuiteFloor"),
    editReturnZip: document.getElementById("editReturnZip"),
    editApprovedPrice: document.getElementById("editApprovedPrice"),
    newDeliveryModal: document.getElementById("newDeliveryModal"),
    assignModal: document.getElementById("assignModal"),
    assignJobSummary: document.getElementById("assignJobSummary"),
    assignRecommendedCard: document.getElementById("assignRecommendedCard"),
    assignDriverSearch: document.getElementById("assignDriverSearch"),
    assignDriverFilter: document.getElementById("assignDriverFilter"),
    assignDriverCards: document.getElementById("assignDriverCards"),
    assignForm: document.getElementById("assignForm"),
    assignJobId: document.getElementById("assignJobId"),
    assignDriverSelect: document.getElementById("assignDriverSelect"),
    assignDriverPay: document.getElementById("assignDriverPay"),
    assignNote: document.getElementById("assignNote"),
    assignSubmitBtn: document.getElementById("assignSubmitBtn"),
    assignConfirmModal: document.getElementById("assignConfirmModal"),
    assignConfirmText: document.getElementById("assignConfirmText"),
    assignConfirmBtn: document.getElementById("assignConfirmBtn"),
    rejectedReturnConfirmModal: document.getElementById("rejectedReturnConfirmModal"),
    rejectedReturnConfirmText: document.getElementById("rejectedReturnConfirmText"),
    rejectedReturnConfirmBtn: document.getElementById("rejectedReturnConfirmBtn")
  };

  function clean(value) {
    return String(value || "").trim().toLowerCase();
  }

  const INTRODUCTORY_DISCOUNT = 0.14;

  const EDIT_PRICE_CHART = Object.freeze({
    car: { base: 25, mileage: 1.45, minimum: 35 },
    suv: { base: 25, mileage: 1.45, minimum: 35 },
    cargo_van: { base: 35, mileage: 1.90, minimum: 50 },
    sprinter_van: { base: 50, mileage: 2.50, minimum: 75 },
    box_truck: { base: 75, mileage: 3.25, minimum: 110 }
  });

  const EDIT_SPEED_MULTIPLIERS = Object.freeze({
    next_day: 0.90,
    "6_hr": 0.95,
    "5_hr": 1,
    "4_hr": 1,
    "3_hr": 1.15,
    "2_hr": 1.30
  });

  function normalizePriceToken(value) {
    return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  }

  function instructionValue(text, label) {
    const match = String(text || "").match(new RegExp("^" + label + "\\s*:\\s*(.+)$", "im"));
    return match ? match[1].trim() : "";
  }

  function clockMinutes(value) {
    const match = String(value || "").trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (!match) return null;
    let hour = Number(match[1]) % 12;
    if (match[3].toUpperCase() === "PM") hour += 12;
    return hour * 60 + Number(match[2] || 0);
  }

  function timeValueFromLabel(value) {
    const minutes = clockMinutes(value);
    if (minutes == null) return "";
    return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
  }

  function editTimeLabel(value) {
    const [hourText, minute] = String(value || "").split(":");
    const hour = Number(hourText);
    if (!Number.isFinite(hour)) return "";
    return String(hour % 12 || 12) + ":" + minute + " " + (hour >= 12 ? "PM" : "AM");
  }

  function populateEditTimeOptions() {
    [elements.editPreferredPickupTime, elements.editPreferredDeliveryTime].forEach(select => {
      if (!select || select.options.length > 1) return;
      for (let minutes = 7 * 60; minutes <= 21 * 60; minutes += 15) {
        const hour = Math.floor(minutes / 60);
        const minute = minutes % 60;
        const value = String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
        select.add(new Option(editTimeLabel(value), value));
      }
      select.addEventListener("change", syncEditRequestedWindow);
    });
  }

  function inferEditSpeed(instructions) {
    const startValue = elements.editPreferredPickupTime?.value || timeValueFromLabel(instructionValue(instructions, "Preferred pickup time"));
    const finishValue = elements.editPreferredDeliveryTime?.value || timeValueFromLabel(instructionValue(instructions, "Deliver by time"));
    if (!startValue || !finishValue) return "";
    const [sh, sm] = startValue.split(":").map(Number);
    const [eh, em] = finishValue.split(":").map(Number);
    let minutes = eh * 60 + em - (sh * 60 + sm);
    if (minutes <= 0) minutes += 1440;
    
    return String(Math.max(2, Math.min(6, Math.ceil(minutes / 60)))) + "_hr";
  }

  function syncEditRequestedWindow() {
    if (elements.editDeliverySpeed) {
      elements.editDeliverySpeed.value = inferEditSpeed(elements.editSpecialInstructions?.value);
    }
  }

  function replaceInstructionLine(text, label, value) {
    const lines = String(text || "").split("\n").filter(line => !line.toLowerCase().startsWith(label.toLowerCase() + ":"));
    if (value) lines.unshift(label + ": " + value);
    return lines.filter(Boolean).join("\n");
  }

  function normalizeEditWeight(value) {
    const token = normalizePriceToken(value);
    if (!token) return "";
    if (token === "custom" || token.includes("needs_review")) return "custom";
    if (token.includes("over_75") || token.includes("75_100") || token.includes("over_100")) return "over_75_lbs";
    if (token.includes("55_to_75") || token.includes("50_to_75") || token === "50_75_lbs") return "55_to_75_lbs";
    if (token.includes("25_to_50") || token.includes("21_to_50") || token.includes("under_50")) return "25_to_50_lbs";
    if (token.includes("2_to_20") || token.includes("under_20") || token.includes("0_to_20")) return "2_to_20_lbs";
    return "custom";
  }

  function firstInstructionValue(sources, labels) {
    for (const source of sources) {
      for (const label of labels) {
        const value = instructionValue(source, label);
        if (value) return value;
      }
    }
    return "";
  }

  // Public quotes can include machine-generated pricing, address verification, and
  // logistics metadata in special_instructions. None of these are customer notes.
  function isGeneratedJobMetadataNote(line) {
    const normalized = String(line || "").trim().toLowerCase();
    const labels = [
      "company", "pickup business", "delivery business", "reference number",
      "package description", "shipment description", "what are you shipping",
      "preferred pickup time", "pickup time", "deliver by time", "deliver by",
      "pieces / boxes", "pieces/boxes", "pieces", "estimated total weight", "estimated weight",
      "weight", "additional-piece fee", "additional piece fee", "over-75-lb fee",
      "pickup contact", "pickup contact phone", "pickup instructions",
      "delivery contact", "delivery contact phone", "delivery instructions",
      "estimated miles", "calculated route miles", "pickup-to-delivery driving miles",
      "website delivery type", "preferred date", "service area", "address check",
      "preliminary estimate after 14% delivery discount", "address verification required",
      "custom quote required"
    ];
    return labels.some(label => normalized.startsWith(label + ":")) ||
      normalized.startsWith("tentative pickup-to-delivery driving miles");
  }

  function stripEditMetadata(text) {
    return String(text || "").split(/\r?\n/)
      .filter(line => !isGeneratedJobMetadataNote(line))
      .join("\n").trim();
  }

  function calculateEditRecommendedPrice() {
    const vehicle = normalizePriceToken(elements.editVehicleType?.value);
    const rate = EDIT_PRICE_CHART[vehicle];
    syncEditRequestedWindow();
    const speed = elements.editDeliverySpeed?.value || inferEditSpeed(elements.editSpecialInstructions?.value);
    const speedMultiplier = EDIT_SPEED_MULTIPLIERS[speed];
    const miles = Number(elements.editPriceMiles?.value);
    const pieces = Math.max(1, Math.min(100, Number.parseInt(elements.editPieceCount?.value || "1", 10) || 1));

    if (!rate) {
      elements.editPriceResult.textContent = "Choose a vehicle type first.";
      return;
    }
    if (!speedMultiplier) {
      elements.editPriceResult.textContent = "Choose pickup and delivery times first.";
      return;
    }
    if (!Number.isFinite(miles) || miles <= 0) {
      elements.editPriceResult.textContent = "Enter the route miles first.";
      return;
    }

    if (elements.editDeliverySpeed && !elements.editDeliverySpeed.value) elements.editDeliverySpeed.value = speed;
    const serviceLevel = normalizePriceToken(elements.editServiceLevel?.value);
    let multiplier = serviceLevel === "stat" ? Math.max(speedMultiplier, 1.50) : speedMultiplier;
    if (elements.editPriceAfterHours?.value === "true") multiplier += 0.20;
    if (elements.editPriceWeekend?.value === "true") multiplier += 0.15;
    multiplier = Math.min(multiplier, 1.60);

    const stops = Math.max(0, Number(elements.editPriceAdditionalStops?.value) || 0) * 12;
    const wait = Math.max(0, Number(elements.editPriceWaitBlocks?.value) || 0) * 15;
    const handling = Math.max(0, Number(elements.editPriceHandlingFee?.value) || 0);
    const tolls = Math.max(0, Number(elements.editPriceTolls?.value) || 0);
    const pieceFee = Math.max(0, pieces - 2) * 4;
    const weightFee = normalizeEditWeight(elements.editPackageWeight?.value) === "over_75_lbs" ? 8 : 0;

    let deliverySubtotal = Math.max(rate.minimum, (rate.base + miles * rate.mileage) * multiplier);
    if (elements.editReturnRequired?.value === "true") {
      deliverySubtotal += Math.max(rate.minimum, rate.base + miles * rate.mileage);
    }
    const discountedDeliverySubtotal = deliverySubtotal * (1 - INTRODUCTORY_DISCOUNT);
    const recommended = Math.round((discountedDeliverySubtotal + stops + wait + handling + tolls + pieceFee + weightFee) * 100) / 100;
    elements.editApprovedPrice.value = recommended.toFixed(2);
    elements.editPriceResult.textContent = "Recommended customer price: $" + recommended.toFixed(2) + " (14% introductory discount; $" + stops.toFixed(2) + " additional stops, $" + pieceFee.toFixed(2) + " piece fee, $" + weightFee.toFixed(2) + " weight fee).";
  }

  function readInitialTabFromUrl() {
    const params = new URLSearchParams(window.location.search || "");
    const requested = clean(params.get("tab"));
    const allowed = new Set(["all_open", "waiting_payment", "ready", "assigned", "in_transit", "rejected", "completed", "search", "pending"]);
    if (requested === "pending") {
      return "all_open";
    }
    return allowed.has(requested) ? requested : "all_open";
  }

  function readInitialDeliveryIdFromUrl() {
    const params = new URLSearchParams(window.location.search || "");
    return String(params.get("id") || "").trim();
  }

  function readReadOnlyDetailsFromUrl() {
    const params = new URLSearchParams(window.location.search || "");
    const value = clean(params.get("readonly"));
    return value === "1" || value === "true" || value === "yes";
  }

  // A job link is a one-time opening instruction, not persistent modal state.
  function consumeInitialDeliveryLink() {
    const id = readInitialDeliveryIdFromUrl();
    const readOnly = readReadOnlyDetailsFromUrl();
    if (!id) return { id: "", readOnly };
    let reloading = false;
    try {
      const navigation = window.performance?.getEntriesByType?.("navigation")?.[0];
      reloading = navigation ? navigation.type === "reload" : window.performance?.navigation?.type === 1;
    } catch (_) { /* The one-time URL cleanup still works. */ }
    const url = new URL(window.location.href);
    url.searchParams.delete("id");
    url.searchParams.delete("readonly");
    // Preserve the selected deliveries tab, other query parameters, hash and history entry.
    try { window.history.replaceState(window.history.state, "", url.href); } catch (_) {}
    return reloading ? { id: "", readOnly: false } : { id, readOnly };
  }

  function selectedStatusFilter() {
    return clean(elements.statusFilter?.value || "all_open");
  }

  function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = value == null ? "" : String(value);
    return div.innerHTML;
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

  function formatDateOnly(value) {
    const date = parseDate(value);
    if (!date) {
      return "-";
    }

    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric"
    }).format(date);
  }

  function formatTimeOnly(value) {
    const date = parseDate(value);
    if (!date) {
      return "-";
    }

    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit"
    }).format(date);
  }

  function scheduledDeliveryDateTime(delivery) {
    return delivery?.estimated_delivery_start || delivery?.scheduled_at || delivery?.pickup_time || delivery?.delivery_time || null;
  }

  function formatMoney(value) {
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

    window.setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  function openModal(modal) {
    if (!modal) {
      return;
    }

    modal.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeModal(modal) {
    if (!modal) {
      return;
    }

    modal.classList.remove("open");
    if (!document.querySelector(".modal-backdrop.open")) {
      document.body.style.overflow = "";
    }
  }

  function isComplete(delivery) {
    const status = clean(delivery?.status);
    const workflow = clean(delivery?.driver_workflow_status);
    return ["completed", "delivered", "closed"].includes(status) || workflow === "delivered";
  }

  function isCancelled(delivery) {
    return ["cancelled", "canceled"].includes(clean(delivery?.status));
  }

  function isActiveJob(delivery) {
    return !isCancelled(delivery) && !isComplete(delivery);
  }

  function isRejected(delivery) {
    return clean(delivery?.driver_acceptance_status) === "rejected";
  }

  function isAssigned(delivery) {
    return Boolean(String(delivery?.assigned_driver_id || "").trim()) && !isComplete(delivery) && !isCancelled(delivery);
  }

  function isAccepted(delivery) {
    if (!isAssigned(delivery) || isRejected(delivery) || isInTransit(delivery)) {
      return false;
    }

    return clean(delivery?.driver_acceptance_status) === "accepted";
  }

  function isReady(delivery) {
    const status = clean(delivery?.status);
    return status === "ready" || status === "ready_to_dispatch";
  }

  function isInTransit(delivery) {
    const status = clean(delivery?.status);
    const workflow = clean(delivery?.driver_workflow_status);
    return ["in_progress", "en_route", "en_route_pickup", "arrived_pickup", "picked_up", "en_route_delivery", "arrived_delivery"].includes(status)
      || ["in_progress", "en_route", "en_route_pickup", "arrived_pickup", "picked_up", "en_route_delivery", "arrived_delivery"].includes(workflow);
  }

  function getCategoryClass(category) {
    const value = clean(category);
    if (value === "auto_parts") {
      return "category-auto-parts";
    }
    if (value === "medical") {
      return "category-medical";
    }
    if (value === "legal") {
      return "category-legal";
    }
    if (value === "pallet") {
      return "category-pallet";
    }
    if (value === "special") {
      return "category-special";
    }
    return "category-general";
  }

  function getCategoryLabel(category) {
    const value = clean(category);
    if (value === "auto_parts") {
      return "Auto Parts";
    }
    if (value === "medical") {
      return "Medical";
    }
    if (value === "legal") {
      return "Legal";
    }
    if (value === "pallet") {
      return "Pallet";
    }
    if (value === "special") {
      return "Special";
    }
    return "General";
  }

  function getStatusLabel(delivery) {
    if(clean(delivery.status)==="awaiting_reschedule")return "Awaiting Customer Approval";
    if (isComplete(delivery)) {
      return "Completed";
    }
    if (isCancelled(delivery)) {
      return "Cancelled";
    }
    if (isRejected(delivery)) {
      return "Rejected";
    }
    if (isInTransit(delivery)) {
      return "In Transit";
    }
    if (isAccepted(delivery)) {
      return "Accepted";
    }
    if (isAssigned(delivery)) {
      return "Assigned";
    }
    if (isReady(delivery)) {
      return "Ready";
    }
    return "Pending";
  }

  // Visual stage only. Preserve workflow state and existing filtering.
  function deliveryOutlineStage(delivery) {
    const label = getStatusLabel(delivery);
    if (label !== "Pending") return label.toLowerCase().replace(/\s+/g, "-");
    const status = clean(delivery?.status);
    const payment = clean(delivery?.payment_status);
    const settled = ["paid","refunded","partially_refunded","test","test_job"].includes(payment);
    const awaiting = ["waiting_payment","awaiting_payment"].includes(status) ||
      ["waiting_payment","payment_sent","sent"].includes(payment) ||
      (payment === "pending" && Number(delivery?.approved_price) > 0);
    return !settled && awaiting ? "waiting-payment" : "pending";
  }

  function getDriverDisplayName(driver) {
    return String(
      driver?.full_name ||
      driver?.display_name ||
      driver?.name ||
      driver?.email ||
      "Driver"
    ).trim() || "Driver";
  }

  function driverNameById(driverId) {
    const id = String(driverId || "").trim();
    if (!id) {
      return "";
    }

    const match = state.drivers.find(driver => String(driver.id || "") === id);
    return match ? getDriverDisplayName(match) : "";
  }

  function getDriverAvailability(driver) {
    const status = clean(driver?.availability_status || driver?.status);
    if (["off_duty", "inactive", "offline"].includes(status)) {
      return "off_duty";
    }
    if (["busy", "assigned", "working", "en_route"].includes(status)) {
      return "busy";
    }
    if (["available", "active", "ready"].includes(status)) {
      return "available";
    }

    const activeFlag = driver?.active ?? driver?.is_active ?? driver?.enabled;
    if (activeFlag === false) {
      return "off_duty";
    }

    return "available";
  }

  function deliverySearchText(delivery) {
    return [
      delivery.job_number,
      orderSourceLabel(delivery),
      delivery.request_source,
      delivery.internal_dispatch_notes,
      delivery.customer_name,
      delivery.company_name,
      delivery.email,
      delivery.phone,
      delivery.pickup_address,
      delivery.delivery_address,
      delivery.reference_number,
      delivery.package_type,
      delivery.vehicle_type,
      delivery.delivery_speed,
      delivery.status,
      delivery.driver_workflow_status,
      delivery.driver_acceptance_status,
      delivery.job_category
    ].filter(Boolean).join(" ").toLowerCase();
  }

  function matchesCategory(delivery) {
    if (state.activeCategory === "all") {
      return true;
    }

    if (state.activeCategory === "return_jobs") {
      return clean(delivery.return_required) === "true" || delivery.return_required === true;
    }

    if (state.activeCategory === "stat") {
      return clean(delivery.service_level) === "stat" || clean(delivery.delivery_speed) === "2_hr" || clean(delivery.delivery_speed) === "stat";
    }

    return clean(delivery.job_category) === state.activeCategory;
  }

  function matchesSearch(delivery) {
    const query = state.search.trim().toLowerCase();
    if (!query) {
      return true;
    }

    return deliverySearchText(delivery).includes(query);
  }

  // Mobile Home cards relocated to Orders; preserve dashboard counting rules.
  function mobilePending(delivery) {
    return !isComplete(delivery) && !isCancelled(delivery) && !isRejected(delivery)
      && !isAssigned(delivery) && !isReady(delivery)
      && ["new","pending","waiting_payment","pending_approval","pending approval","awaiting_reschedule"].includes(clean(delivery?.status));
  }
  function mobileLive(delivery) {
    return (isAssigned(delivery) || isInTransit(delivery) || clean(delivery?.status) === "assigned")
      && !isRejected(delivery) && !isComplete(delivery) && !isCancelled(delivery);
  }
  function mobileCompletedToday(delivery) {
    if (!isComplete(delivery)) return false;
    const date = parseDate(delivery.completed_at || delivery.updated_at || delivery.created_at);
    const start = new Date(); start.setHours(0,0,0,0);
    const end = new Date(start); end.setDate(end.getDate()+1);
    return Boolean(date && date >= start && date < end);
  }

  function matchesStatusFilter(delivery) {
    const filter = selectedStatusFilter();
    if (filter === "mobile_pending") return mobilePending(delivery);
    if (filter === "mobile_live") return mobileLive(delivery);
    if (filter === "mobile_completed_today") return mobileCompletedToday(delivery);

    if (filter === "completed") {
      return isComplete(delivery);
    }

    if (filter === "waiting_payment") {
      return isActiveJob(delivery) && clean(delivery.payment_status) !== "paid";
    }

    if (filter === "ready") {
      return isActiveJob(delivery) && isReady(delivery);
    }

    if (filter === "assigned") {
      return isActiveJob(delivery) && isAssigned(delivery);
    }

    if (filter === "in_transit") {
      return isActiveJob(delivery) && isInTransit(delivery);
    }

    if (filter === "rejected") {
      return isActiveJob(delivery) && isRejected(delivery);
    }

    return isActiveJob(delivery);
  }

  function visibleDeliveries() {
    const rows = state.deliveries.filter(delivery => matchesStatusFilter(delivery) && matchesCategory(delivery) && matchesSearch(delivery));

    const sorted = rows.slice();
    sorted.sort((left, right) => {
      if (state.sort === "customer") {
        return String(left.customer_name || "").localeCompare(String(right.customer_name || ""));
      }
      if (state.sort === "pickup_time") {
        return (parseDate(left.pickup_time)?.getTime() || 0) - (parseDate(right.pickup_time)?.getTime() || 0);
      }
      if (state.sort === "delivery_time") {
        return (parseDate(left.delivery_time)?.getTime() || 0) - (parseDate(right.delivery_time)?.getTime() || 0);
      }
      if (state.sort === "oldest") {
        return (parseDate(left.created_at)?.getTime() || 0) - (parseDate(right.created_at)?.getTime() || 0);
      }

      return (parseDate(right.created_at)?.getTime() || 0) - (parseDate(left.created_at)?.getTime() || 0);
    });

    return sorted;
  }

  function countsForCategory(category) {
    const previousCategory = state.activeCategory;
    state.activeCategory = category;
    const result = state.deliveries.filter(delivery => matchesStatusFilter(delivery) && matchesCategory(delivery)).length;
    state.activeCategory = previousCategory;
    return result;
  }

  function renderCategories() {
    const categories = [
      ["all", "All"],
      ["medical", "Medical"],
      ["legal", "Legal"],
      ["general", "General"],
      ["pallet", "Pallet"],
      ["special", "Special"]
    ];

    if (!elements.categoryFilters) {
      return;
    }

    elements.categoryFilters.innerHTML = categories.map(([value, label]) => {
      const count = countsForCategory(value);
      const active = value === state.activeCategory ? "active" : "";
      return `<button class="chip ${active}" type="button" data-category="${value}">${escapeHtml(label)} (${count})</button>`;
    }).join("");
  }

  function renderWorkspaceSummary() {
    const visible = visibleDeliveries();
    const activeRows = state.deliveries.filter(isActiveJob);
    const total = activeRows.length;
    const assigned = activeRows.filter(isAssigned).length;
    const ready = activeRows.filter(isReady).length;
    const openRows = activeRows.filter(delivery => !isComplete(delivery) && !isCancelled(delivery));
    const unassigned = openRows.filter(delivery => !isAssigned(delivery)).length;
    const inTransit = activeRows.filter(isInTransit).length;
    const waitingPayment = openRows.filter(delivery => clean(delivery.payment_status) !== "paid").length;
    for (const [id, predicate] of [
      ["mgOrdersPendingCount", mobilePending],
      ["mgOrdersLiveCount", mobileLive],
      ["mgOrdersCompletedCount", mobileCompletedToday]
    ]) {
      const node = document.getElementById(id);
      if (node) node.textContent = String(state.deliveries.filter(predicate).length);
    }

    if (elements.summaryTotalOpen) {
      elements.summaryTotalOpen.textContent = String(openRows.length);
    }
    if (elements.summaryUnassigned) {
      elements.summaryUnassigned.textContent = String(unassigned);
    }
    if (elements.summaryInTransit) {
      elements.summaryInTransit.textContent = String(inTransit);
    }
    if (elements.summaryWaitingPayment) {
      elements.summaryWaitingPayment.textContent = String(waitingPayment);
    }

    if (elements.workspaceLabel) {
      elements.workspaceLabel.textContent = "Active Jobs";
    }
    if (elements.visibleCount) {
      elements.visibleCount.textContent = `${visible.length} visible of ${total}`;
    }
    if (elements.statusSummary) {
      elements.statusSummary.textContent = `Open ${openRows.length} • Ready ${ready} • Assigned ${assigned}`;
    }
  }

  function canAssignDriver(delivery) {
    if(delivery?.master_contractor_offer_id)return false;
    if(clean(delivery.status)==="awaiting_reschedule")return false;
    return !isComplete(delivery) && !isCancelled(delivery) && (isReady(delivery) || isAssigned(delivery) || isRejected(delivery));
  }

  function requiresUnpricedCustomReview(delivery) {
    // All public quotes need an explicit approved price; preliminary estimates
    // are informational and cannot unlock payment or driver dispatch.
    const publicSource = ["website","web","online","instant","voice","call","phone","customer_portal"]
      .includes(String(delivery?.request_source || "").trim().toLowerCase());
    const notes = String(delivery?.internal_dispatch_notes || "");
    const flagged = notes.includes("CUSTOM QUOTE REQUIRED") ||
      notes.includes("ADDRESS VERIFICATION REQUIRED");
    return (publicSource || flagged) && !(Number(delivery?.approved_price) > 0);
  }

  function quotePaymentAction(delivery) {
    if(clean(delivery.status)==="awaiting_reschedule")return "";
    if (isComplete(delivery) || isCancelled(delivery) || isRejected(delivery) || isAssigned(delivery) || isReady(delivery)) return "";
    const source = clean(delivery.request_source);
    const status = clean(delivery.status);
    const payment = clean(delivery.payment_status);
    const dispatchCreated = ["dispatch","dsp","manual","dispatcher"].includes(source);
    if (!dispatchCreated && !["website","web","online","instant","voice","call","phone","retell","telephone","customer_portal"].includes(source)) return "";
    if (String(delivery.internal_dispatch_notes || "").includes("[TEST JOB]") || String(delivery.reference_number || "").startsWith("TEST-") || String(delivery.customer_name || "").startsWith("TEST JOB")) return "";
    if (!["new","pending","pending_approval","pending approval","quoted","quote","approved","waiting_payment","awaiting_payment","unpaid","review"].includes(status)) return "";
    if (["paid","refunded","partially_refunded","test","test_job"].includes(payment)) return "";
    const approved = Number(delivery.approved_price);
    if (approved > 0 && (dispatchCreated || ["waiting_payment","payment_sent","sent","pending"].includes(payment))) {
      return ["waiting_payment","payment_sent","sent","pending"].includes(payment) || (Number(delivery.customer_charge)>0 && Number(delivery.customer_charge)!==approved) ? "resend" : "send";
    }
    return "approve";
  }

  function canMarkReady(delivery) {
    if(clean(delivery.status)==="awaiting_reschedule")return false;
    return !requiresUnpricedCustomReview(delivery) && !isReady(delivery) && !isAssigned(delivery) && !isComplete(delivery) && !isCancelled(delivery) && !isRejected(delivery);
  }

  function canMarkPaid(delivery) {
    if(clean(delivery.status)==="awaiting_reschedule")return false;
    return !requiresUnpricedCustomReview(delivery) && clean(delivery.payment_status) !== "paid" && !isComplete(delivery) && !isCancelled(delivery);
  }

  function canCancelDelivery(delivery) {
    if(clean(delivery.status)==="awaiting_reschedule")return false;
    return !isCancelled(delivery) && !isComplete(delivery);
  }

  function canReconcileRefund(delivery) {
    return ["paid","partially_refunded","refunded"].includes(clean(delivery.payment_status));
  }

  function canRefundPayment(delivery) {
    return ["paid", "partially_refunded"].includes(clean(delivery.payment_status));
  }

  function canRetryCancellationEmail(delivery) {
    return isCancelled(delivery) && delivery.exception_type === "service_cancellation" &&
        String(delivery.exception_notes || "").includes("Email pending retry");
  }

  function hasJobManagementOptions(delivery) {
    return Boolean(String(delivery.assigned_driver_id || "").trim()) || isActiveJob(delivery) || isComplete(delivery);
  }

  function workflowActionButtons(delivery) {
    const id = escapeHtml(String(delivery.id || ""));
    const buttons = [];
    if (clean(delivery.status)!=="awaiting_reschedule" && (isActiveJob(delivery) || isComplete(delivery))) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="edit" data-delivery-id="${id}">Edit Job</button>`);
    }
    if (canAssignDriver(delivery)) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="assign" data-delivery-id="${id}">${delivery.assigned_driver_id ? "Reassign Driver" : "Assign Driver"}</button>`);
    } else if (delivery.master_contractor_offer_id && !isComplete(delivery) && !isCancelled(delivery)) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="contractor-offers" data-delivery-id="${id}">Manage Contractor</button>`);
    }
    if (canMarkReady(delivery)) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="ready" data-delivery-id="${id}">Mark Ready</button>`);
    }
    if (canMarkPaid(delivery)) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="paid" data-delivery-id="${id}">Mark Paid</button>`);
    }
    if (hasJobManagementOptions(delivery) || canRetryCancellationEmail(delivery) || canReconcileRefund(delivery)) {
      buttons.push(`<button class="action-btn secondary" type="button" data-details-action="unassign-problem" data-delivery-id="${id}">Manage Job</button>`);
    }
    return buttons.join("");
  }

  function documentActionButtons(delivery) {
    const id = escapeHtml(String(delivery.id || ""));
    const bolDisabled = delivery?.id ? "" : " disabled";
    const invoiceDisabled = delivery?.id ? "" : " disabled";

    return `
      <button class="action-btn secondary${bolDisabled}" type="button" data-details-action="bol" data-delivery-id="${id}">View BOL</button>
      <button class="action-btn secondary${invoiceDisabled}" type="button" data-details-action="invoice" data-delivery-id="${id}">View Invoice</button>
      ${isComplete(delivery) && !isCancelled(delivery) && delivery.id ? `<button class="action-btn secondary" type="button" data-details-action="email-customer" data-delivery-id="${id}">Email Customer</button>` : `<button class="action-btn secondary${invoiceDisabled}" type="button" data-details-action="email-documents" data-delivery-id="${id}">Email PDF Package</button>`}
      <button class="action-btn secondary${bolDisabled}" type="button" data-details-action="view-photos" data-delivery-id="${id}">View Photos</button>
      ${isComplete(delivery) && !isCancelled(delivery) && delivery.id ? `<button class="action-btn secondary" type="button" data-details-action="view-pod" data-delivery-id="${id}">View POD</button>` : ""}
    `;
  }

  function orderSourceLabel(delivery) {
    const source = String(delivery?.request_source || "").trim().toLowerCase();
    if (["voice", "call", "phone", "retell", "telephone"].includes(source)) return "Phone Call";
    if (source === "customer_portal") return "Customer Portal";
    if (["website", "web", "online", "instant"].includes(source)) return "Website Quote";
    if (["dispatch", "staff", "manual"].includes(source)) return "Dispatch Created";
    // Older saved jobs may have a source code in their reference.
    const code = String(delivery?.job_number || "").match(/-((?:WEB)|(?:CALL)|(?:DSP))-[0-9]+$/i)?.[1]?.toUpperCase();
    if (code === "WEB") return "Website Quote";
    if (code === "CALL") return "Phone Call";
    if (code === "DSP") return "Dispatch Created";
    return "Not recorded";
  }

  function renderDeliveries() {
    const list = visibleDeliveries();
    if (!list.length) {
      elements.deliveryList.innerHTML = `
        <div class="empty">
          <div>
            <div class="empty-title">No deliveries match your filters.</div>
            <div class="empty-copy">Try another tab, category, or search term.</div>
          </div>
        </div>
      `;
      renderWorkspaceSummary();
      return;
    }

    elements.deliveryList.innerHTML = list.map(delivery => {
      const categoryClass = getCategoryClass(delivery.job_category);
      const categoryLabel = getCategoryLabel(delivery.job_category);
      const statusLabel = getStatusLabel(delivery);
      const outlineStage = deliveryOutlineStage(delivery);
      const pickupAddress = escapeHtml((delivery.pickup_business_name ? delivery.pickup_business_name+" • " : "")+displayFullAddress(delivery,"pickup"));
      const deliveryAddress = escapeHtml((delivery.delivery_business_name ? delivery.delivery_business_name+" • " : "")+displayFullAddress(delivery,"delivery"));
      const driverName = driverNameById(delivery.assigned_driver_id);
      const assignedTo = delivery.assigned_driver_id ? `Driver: ${escapeHtml(driverName || "Driver Assigned")}` : "";
      const mobileLocation = type => {
        const city = String(delivery?.[type + "_city"] || "").trim();
        const zip = String(delivery?.[type + "_zip"] || "").trim();
        return escapeHtml([city, zip].filter(Boolean).join(" ") || "Verify location");
      };
      const createdAt = formatDateTime(delivery.created_at);
      const pay = delivery.driver_pay != null && delivery.driver_pay !== "" ? formatMoney(delivery.driver_pay) : "-";
      const statusClass = isComplete(delivery) ? "stat" : isRejected(delivery) ? "return" : "";
      const serviceLabel = [delivery.delivery_speed, delivery.service_level].filter(Boolean).join(" • ");
      return `
        <div class="card ${categoryClass}" data-job-stage="${escapeHtml(statusLabel.toLowerCase().replace(/\s+/g, "-"))}" data-outline-stage="${escapeHtml(outlineStage)}" data-delivery-id="${escapeHtml(String(delivery.id || ""))}" role="button" tabindex="0" aria-label="Open ${escapeHtml(delivery.job_number || "delivery")} details">
          <div class="card-main">
            <div class="job-identity">
              <div class="job-heading">
                <span class="job-number">${escapeHtml(delivery.job_number || "Delivery")}</span>
                <span class="badge ${statusClass}">${outlineStage === "waiting-payment" ? '<span class="mg-queue-original-status">Pending</span><span class="mg-queue-payment-status" hidden>Waiting Payment</span>' : escapeHtml(statusLabel)}</span>
              </div>
              <div class="card-topline">
                <span class="badge order-extra-tag">${escapeHtml(categoryLabel)}</span>
                <span class="badge order-extra-tag" title="Order source">${escapeHtml(orderSourceLabel(delivery))}</span>
                ${String(delivery.internal_dispatch_notes || "").includes("CUSTOM QUOTE REQUIRED") ? '<span class="badge return">Outside Area · Custom Quote</span>' : String(delivery.internal_dispatch_notes || "").includes("ADDRESS VERIFICATION REQUIRED") ? '<span class="badge return">Verify Address · Dispatch Review</span>' : ""}
                ${String(delivery.internal_dispatch_notes || "").includes("[DISPATCH PROBLEM]") ? '<span class="badge return">Dispatch Problem</span>' : ""}
                ${String(delivery.internal_dispatch_notes || "").includes("[TEST JOB]") || String(delivery.reference_number || "").startsWith("TEST-") ? '<span class="badge">TEST JOB</span>' : ""}
                ${clean(delivery.return_required) === "true" || delivery.return_required === true ? '<span class="badge return">Return</span>' : ""}
              </div>
              <div class="customer">${escapeHtml(delivery.customer_name || delivery.company_name || "Customer")}</div>
            </div>
            <div class="route">
              <div class="route-line"><span class="route-tag pickup-tag">PU</span><span class="route-address"><span class="order-full-address">${pickupAddress}</span><span class="order-mobile-address">${mobileLocation("pickup")}</span></span></div>
              <div class="route-line"><span class="route-tag delivery-tag">DEL</span><span class="route-address"><span class="order-full-address">${deliveryAddress}</span><span class="order-mobile-address">${mobileLocation("delivery")}</span></span></div>
            </div>
            <div class="card-facts">
              <div class="meta">
                <span class="order-created">Created ${escapeHtml(createdAt)}</span>
                ${serviceLabel ? `<span class="order-extra-fact">${escapeHtml(serviceLabel)}</span>` : ""}
                <span class="order-extra-fact">Quote: ${escapeHtml(quotedPriceLabel(delivery))}</span>
              </div>
              <div class="meta">
                ${assignedTo ? `<span class="order-driver">${assignedTo}</span>` : '<span class="order-mobile-driver">No driver assigned</span>'}
                ${pay !== "-" ? `<span class="order-extra-fact">Pay: ${escapeHtml(pay)}</span>` : ""}
              </div>
            </div>
          </div>
          <div class="card-chevron" aria-hidden="true">&gt;</div>
        </div>
      `;    }).join("");

    renderWorkspaceSummary();
  }

  function hasDetailValue(value) {
    return value !== null && value !== undefined && String(value).trim() !== "";
  }

  function detailsRow(label, value, className = "") {
    const classes = ["details-kv", className].filter(Boolean).join(" ");
    return `<div class="${classes}"><strong>${escapeHtml(label)}</strong><span>${hasDetailValue(value) ? escapeHtml(value) : "-"}</span></div>`;
  }

  function detailsBlock(label, value, className = "") {
    return detailsRow(label, value, className);
  }

  function optionalDetailsBlock(label, value, className = "") {
    return hasDetailValue(value) ? detailsBlock(label, value, className) : "";
  }

  function detailsBlockMarkup(label, markup, className = "") {
    const classes = ["details-kv", className].filter(Boolean).join(" ");
    return `<div class="${classes}"><strong>${escapeHtml(label)}</strong><span>${markup || "-"}</span></div>`;
  }

  function formatDeliverySpeed(value) {
    const raw = String(value || "").trim();
    if (!raw) return "-";

    const normalized = raw.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    const hourMatch = normalized.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)$/);
    if (hourMatch) {
      const amount = hourMatch[1];
      return `${amount} ${Number(amount) === 1 ? "Hour" : "Hours"}`;
    }

    return normalized.replace(/\b\w/g, character => character.toUpperCase());
  }

  // Display only: route summaries are retained in stored notes for legacy driver views.
  // Strip complete generated blocks before parsing individual labels. Keep actual notes outside them.
  function displayNoteText(value) {
    return String(value || "")
      .replace(/\[MULTI-STOP ROUTE\][\s\S]*?\[\/MULTI-STOP ROUTE\]/gi, "\n")
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !/^requested pickup date:\s*\d{4}-\d{2}-\d{2}\s*$/i.test(line))
      .join("\n");
  }

  function parseLabeledNotes(value) {
    const result = {
      description: "",
      reference: "",
      deliveryInstructions: "",
      pickupInstructions: "",
      pickupContact: "",
      weight: "",
      pieces: "",
      pickupTime: "",
      deliverBy: "",
      company: "",
      other: []
    };

    const keyMap = new Map([
      ["package description", "description"],
      ["shipment description", "description"],
      ["what are you shipping", "description"],
      ["reference number", "reference"],
      ["reference", "reference"],
      ["po number", "reference"],
      ["delivery instructions", "deliveryInstructions"],
      ["pickup instructions", "pickupInstructions"],
      ["pickup contact", "pickupContact"],
      ["estimated total weight", "weight"],
      ["estimated weight", "weight"],
      ["weight", "weight"],
      ["pieces / boxes", "pieces"],
      ["pieces/boxes", "pieces"],
      ["pieces", "pieces"],
      ["preferred pickup time", "pickupTime"],
      ["pickup time", "pickupTime"],
      ["deliver by time", "deliverBy"],
      ["deliver by", "deliverBy"],
      ["company", "company"]
    ]);

    displayNoteText(value)
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .forEach(line => {
        const colonIndex = line.indexOf(":");
        if (colonIndex < 0) {
          if (!isGeneratedJobMetadataNote(line)) result.other.push(line);
          return;
        }

        const label = line.slice(0, colonIndex).trim().toLowerCase();
        const detailValue = line.slice(colonIndex + 1).trim();
        const key = keyMap.get(label);

        if (key && detailValue) {
          if (!result[key]) result[key] = detailValue;
        } else if (!isGeneratedJobMetadataNote(line)) {
          result.other.push(line);
        }
      });

    return result;
  }

  function structuredNotesForDelivery(delivery) {
    const primary = parseLabeledNotes(delivery.special_instructions);
    const billing = parseLabeledNotes(delivery.billing_notes);
    const visible = parseLabeledNotes(delivery.customer_visible_notes);
    const driver = parseLabeledNotes(delivery.dispatch_notes);
    const firstValue = (...values) => values.find(hasDetailValue) ?? "";
    const description = firstValue(driver.description, primary.description, visible.description, delivery.package_description, delivery.package_type, billing.description);
    const weight = String(firstValue(primary.weight, visible.weight, driver.weight, billing.weight, delivery.weight, delivery.package_weight, delivery.estimated_weight))
      .replace(/^(\d+)[_ ]to[_ ](\d+)[_ ]lbs$/i, "$1–$2 lbs")
      .replace(/^over[_ ](\d+)[_ ]lbs$/i, "Over $1 lbs");
    return {
      description: /^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(String(description)) ? String(description).replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase()) : description,
      reference: firstValue(primary.reference, visible.reference, driver.reference, delivery.reference_number, delivery.po_number),
      deliveryInstructions: firstValue(delivery.delivery_instructions, primary.deliveryInstructions, visible.deliveryInstructions, driver.deliveryInstructions, delivery.delivery_notes, billing.deliveryInstructions),
      pickupInstructions: firstValue(delivery.pickup_instructions, primary.pickupInstructions, visible.pickupInstructions, driver.pickupInstructions, delivery.pickup_notes, billing.pickupInstructions),
      pickupContact: firstValue(delivery.pickup_contact_name, primary.pickupContact, visible.pickupContact, driver.pickupContact, billing.pickupContact),
      weight,
      pieces: firstValue(primary.pieces, visible.pieces, driver.pieces, billing.pieces, delivery.piece_count, delivery.pieces, delivery.pieces_count, delivery.number_of_pieces, delivery.boxes, delivery.package_quantity, delivery.quantity),
      pickupTime: firstValue(primary.pickupTime),
      deliverBy: firstValue(primary.deliverBy),
      company: firstValue(delivery.company, primary.company),
      // Internal dispatch flags belong in Dispatch Review, never in Additional Notes.
      // Older web orders may contain system text in customer/dispatch note columns.
      other: [...new Set([
        ...primary.other,
        ...visible.other,
        ...driver.other,
        ...[delivery.notes, delivery.customer_notes, delivery.driver_notes]
          .filter(hasDetailValue)
          .flatMap(value => displayNoteText(value).split(/\r?\n/))
          .map(line => line.trim())
          .filter(line => line && !isGeneratedJobMetadataNote(line))
      ])]
    };
  }

  function paymentBadgeMarkup(value) {
    const normalized = clean(value);

    if (normalized === "paid") {
      return '<span class="payment-badge payment-badge-paid">PAID</span>';
    }

    if (["pending", "payment_sent", "sent"].includes(normalized)) {
      return '<span class="payment-badge payment-badge-pending">PENDING</span>';
    }

    return '<span class="payment-badge payment-badge-unpaid">UNPAID</span>';
  }


  // Google Maps universal links open the installed app when supported, otherwise the browser.
  function mapsAddressLink(label, destination) {
    const text=String(label||"").trim();
    const address=String(destination||"").trim();
    if(!address)return escapeHtml(text);
    const href="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(address);
    return '<a class="mg-map-address-link" href="'+href+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" title="Open address in Google Maps">'+escapeHtml(text)+'</a>';
  }
  function routeAddressLink(delivery,type) {
    const get=field=>String(delivery?.[type+"_"+field]||"").trim();
    const street=get("address"),city=get("city"),state=get("state"),zip=get("zip");
    const query=street&&(city||zip)?[street,city,[state,zip].filter(Boolean).join(" ")].filter(Boolean).join(", "):"";
    return mapsAddressLink(displayFullAddress(delivery,type),query);
  }

  function displayFullAddress(delivery, type) {
    const line = String(delivery?.[type + "_address"] || "").trim();
    const suite = String(delivery?.[type + "_suite_floor"] || "").trim();
    const city = String(delivery?.[type + "_city"] || "").trim();
    const state = String(delivery?.[type + "_state"] || "").trim();
    const zip = String(delivery?.[type + "_zip"] || "").trim();
    if (!line) return "Address missing — verify with customer";
    const location = [city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const incomplete = [];
    if (!city) incomplete.push("city");
    if (!state) incomplete.push("state");
    if (!zip) incomplete.push("ZIP");
    const complete = [[line, suite].filter(Boolean).join(", "), location].filter(Boolean).join(", ");
    return complete + (incomplete.length ? " — Verify missing " + incomplete.join(", ") : "");
  }

  function quotedPriceLabel(delivery) {
    const final = Number(delivery?.approved_price);
    if (delivery?.approved_price != null && Number.isFinite(final) && final > 0) {
      return formatMoney(final) + " (dispatch approved)";
    }
    const preliminary = Number(delivery?.preliminary_quote_amount);
    if (delivery?.preliminary_quote_amount != null && Number.isFinite(preliminary) && preliminary > 0) {
      return formatMoney(preliminary) + " (preliminary, not approved)";
    }
    const priorCharge = Number(delivery?.customer_charge);
    return Number.isFinite(priorCharge) && priorCharge > 0 ? formatMoney(priorCharge) : "Custom quote / dispatch review";
  }

  function quoteTypeLabel(delivery) {
    return ["website", "voice", "web", "online", "customer_portal"].includes(
      String(delivery?.request_source || "").trim().toLowerCase())
      ? "Preliminary Customer Quote"
      : "Customer Quote / Price";
  }

  function getCustomerCharge(delivery) {
    const amount = Number(delivery?.approved_price ?? delivery?.preliminary_quote_amount ?? delivery?.customer_charge ?? 0);
    return Number.isFinite(amount) ? amount : 0;
  }

  function roundMoney(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  function formatPercent(value) {
    if (!Number.isFinite(value)) {
      return "-";
    }

    const rounded = Math.round(value * 10) / 10;
    return `${rounded % 1 === 0 ? String(Math.round(rounded)) : String(rounded)}%`;
  }

  const DEFAULT_DRIVER_PAY_PERCENT = 46;
  const DRIVER_PAY_PRESETS = [46, 50, 55];
  function getSuggestedDriverPay(customerCharge, percentage = DEFAULT_DRIVER_PAY_PERCENT, vehicle = state.selectedDelivery?.vehicle_type) {
    return window.MGDriverPayPolicy.suggested(customerCharge, vehicle, percentage);
  }

  function parseCurrencyAmount(value) {
    const raw = String(value ?? "").trim();
    if (!raw) {
      return null;
    }

    const normalized = raw.replace(/[^0-9.-]/g, "");
    if (!normalized || normalized === "-" || normalized === "." || normalized === "-.") {
      return null;
    }

    const amount = Number(normalized);
    return Number.isFinite(amount) ? roundMoney(amount) : null;
  }

  function toCurrencyEditValue(input) {
    if (!input) {
      return null;
    }

    const amount = parseCurrencyAmount(input.value);
    input.value = amount == null ? "" : amount.toFixed(2);
    return amount;
  }

  function toCurrencyDisplayValue(input) {
    if (!input) {
      return null;
    }

    const amount = parseCurrencyAmount(input.value);
    input.value = amount == null ? "" : formatMoney(amount);
    return amount;
  }

  function hasReturnService(delivery) {
    return clean(delivery?.return_required) === "true" || delivery?.return_required === true;
  }

  function syncEditReturnFields() {
    if (!elements.editReturnRequired || !elements.editReturnLocationType) {
      return;
    }

    const returnRequired = clean(elements.editReturnRequired.value) === "true";
    const differentLocation = clean(elements.editReturnLocationType.value) === "different_location";
    const locationField = elements.editReturnLocationType.closest(".edit-field");
    const timingField = elements.editReturnTiming?.closest(".edit-field");
    const addressField = elements.editReturnAddressWrap;
    const suiteField = elements.editReturnSuiteWrap;
    const zipField = elements.editReturnZipWrap;

    if (elements.editReturnLocationType) {
      elements.editReturnLocationType.disabled = !returnRequired;
    }
    if (elements.editReturnTiming) {
      elements.editReturnTiming.disabled = !returnRequired;
    }

    if (locationField) {
      locationField.style.display = returnRequired ? "" : "none";
    }
    if (timingField) {
      timingField.style.display = returnRequired ? "" : "none";
    }
    if (addressField) {
      addressField.style.display = returnRequired && differentLocation ? "" : "none";
    }
    if (suiteField) {
      suiteField.style.display = returnRequired && differentLocation ? "" : "none";
    }
    if (zipField) {
      zipField.style.display = returnRequired && differentLocation ? "" : "none";
    }
  }

  function populateEditJobForm(delivery) {
    if (!elements.editJobForm || !delivery) {
      return;
    }

    const specialInstructions = String(delivery.special_instructions || "");
    const billingNotes = String(delivery.billing_notes || "");
    const sources = [specialInstructions, billingNotes];
    const instruction = (...labels) => firstInstructionValue(sources, labels);

    elements.editJobId.value = String(delivery.id || "");
    elements.editCustomerName.value = delivery.customer_name || "";
    elements.editCompanyName.value = delivery.company_name || delivery.company || delivery.customer_company || delivery.customer_business || instruction("Company") || "";
    elements.editCustomerEmail.value = delivery.customer_email || "";
    elements.editCustomerPhone.value = delivery.customer_phone || "";
    elements.editPickupAddress.value = delivery.pickup_address || "";
    elements.editPickupBusinessName.value = delivery.pickup_business_name || "";
    elements.editPickupSuiteFloor.value = delivery.pickup_suite_floor || "";
    elements.editPickupZip.value = delivery.pickup_zip || "";
    elements.editPickupCity.value = delivery.pickup_city || "";
    elements.editPickupState.value = String(delivery.pickup_state || "").trim().toUpperCase() || "CO";
    elements.editPickupContactName.value = delivery.pickup_contact_name || instruction("Pickup contact", "Pickup Contact") || "";
    elements.editPickupContactPhone.value = delivery.pickup_contact_phone || instruction("Pickup contact phone", "Pickup Contact Phone") || "";
    elements.editPickupInstructions.value = structuredNotesForDelivery(delivery).pickupInstructions || "";
    elements.editDeliveryAddress.value = delivery.delivery_address || "";
    elements.editDeliveryBusinessName.value = delivery.delivery_business_name || "";
    elements.editDeliverySuiteFloor.value = delivery.delivery_suite_floor || "";
    elements.editDeliveryZip.value = delivery.delivery_zip || "";
    elements.editDeliveryCity.value = delivery.delivery_city || "";
    elements.editDeliveryState.value = String(delivery.delivery_state || "").trim().toUpperCase() || "CO";
    elements.editDeliveryContactName.value = delivery.delivery_contact_name || delivery.delivery_recipient_name || delivery.pod_recipient_name || instruction("Delivery contact", "Delivery Contact") || "";
    elements.editDeliveryContactPhone.value = delivery.delivery_contact_phone || instruction("Delivery contact phone", "Delivery Contact Phone") || "";
    elements.editDeliveryInstructions.value = structuredNotesForDelivery(delivery).deliveryInstructions || "";
    elements.editJobCategory.value = clean(delivery.job_category) || "general";
    elements.editVehicleType.value = delivery.vehicle_type || "";
    elements.editDeliverySpeed.value = "";
    elements.editDeliveryType.value = delivery.delivery_type || "";
    elements.editServiceLevel.value = delivery.service_level || "";
    elements.editPackageType.value = structuredNotesForDelivery(delivery).description || "";
    const normalizedWeight = normalizeEditWeight(delivery.package_weight || delivery.weight || instruction("Estimated total weight", "Weight"));
    elements.editPackageWeight.value = normalizedWeight;
    elements.editPieceCount.value = String(Math.max(1, Number.parseInt(delivery.piece_count || delivery.package_quantity || delivery.quantity || instruction("Pieces / boxes", "Pieces / Boxes") || "1", 10) || 1));
    elements.editSpecialInstructions.value = stripEditMetadata(specialInstructions);
    elements.editPreferredPickupTime.value = timeValueFromLabel(delivery.preferred_pickup_time || instruction("Preferred pickup time"));
    elements.editPreferredDeliveryTime.value = timeValueFromLabel(delivery.preferred_delivery_time || instruction("Deliver by time"));
    syncEditRequestedWindow();
    elements.editPriceMiles.value = delivery.estimated_miles || delivery.quoted_route_miles || delivery.route_miles || delivery.calculated_route_miles || instruction("Calculated route miles", "Estimated miles") || "";
    elements.editPriceAdditionalStops.value = "0";
    elements.editPriceWaitBlocks.value = "0";
    elements.editPriceHandlingFee.value = "0";
    elements.editPriceTolls.value = "0";
    elements.editPriceAfterHours.value = "false";
    elements.editPriceWeekend.value = "false";
    elements.editPriceResult.textContent = "Enter or confirm the route details, then calculate.";

    elements.editReturnRequired.value = clean(delivery.return_required) === "true" || delivery.return_required === true ? "true" : "false";
    elements.editReturnLocationType.value = delivery.return_location_type || "same_as_pickup";
    elements.editReturnTiming.value = delivery.return_timing || "immediate";
    elements.editReturnAddress.value = delivery.return_address || "";
    elements.editReturnSuiteFloor.value = delivery.return_suite_floor || "";
    elements.editReturnZip.value = delivery.return_zip || "";
    elements.editApprovedPrice.value = delivery.approved_price ?? "";
    const preview = Number(delivery.preliminary_quote_amount);
    const isPreliminary = delivery.preliminary_quote_amount != null &&
      Number.isFinite(preview) && preview > 0 && !Number(delivery.approved_price);
    if (isPreliminary) {
      elements.editPriceResult.textContent = "Preliminary estimate: " + formatMoney(preview) +
        " (14% introductory delivery discount included). Verify route and availability before entering an approved final price.";
    }
    toCurrencyDisplayValue(elements.editApprovedPrice);
    syncEditReturnFields();
  }

  function updateAssignBillingPreview() {
    const payInput = document.getElementById("assignDriverPayInput");
    const customerChargeEl = document.getElementById("assignCustomerCharge");
    const marginEl = document.getElementById("assignEstimatedMargin");
    const driverPercentEl = document.getElementById("assignDriverPercent");
    const marginPercentEl = document.getElementById("assignMarginPercent");
    const delivery = state.selectedDelivery;
    if (!delivery) {
      return;
    }

    const hasCustomerCharge = delivery?.approved_price != null || delivery?.customer_charge != null;
    const customerCharge = getCustomerCharge(delivery);
    const payText = String(payInput?.value ?? state.assignDriverPay ?? delivery.driver_pay ?? "").trim();
    const validPay = parseCurrencyAmount(payText);
    const margin = hasCustomerCharge && validPay !== null ? roundMoney(customerCharge - validPay) : null;
    const driverPercent = hasCustomerCharge && validPay !== null && customerCharge > 0 ? (validPay / customerCharge) * 100 : null;
    const marginPercent = hasCustomerCharge && margin !== null && customerCharge > 0 ? (margin / customerCharge) * 100 : null;

    if (customerChargeEl) {
      customerChargeEl.textContent = hasCustomerCharge ? formatMoney(customerCharge) : "-";
    }
    if (marginEl) {
      marginEl.textContent = margin === null ? "-" : formatMoney(margin);
      marginEl.classList.toggle("mg-negative-margin", margin !== null && margin < 0);
    }
    if (driverPercentEl) {
      driverPercentEl.textContent = formatPercent(driverPercent);
    }
    if (marginPercentEl) {
      marginPercentEl.textContent = formatPercent(marginPercent);
      marginPercentEl.classList.toggle("mg-negative-margin", marginPercent !== null && marginPercent < 0);
    }
    const warning = document.getElementById("mgAssignPayWarning");
    if (warning) {
      const saved = Number(delivery.driver_pay);
      const corrected = !delivery.assigned_driver_id && saved > customerCharge && validPay !== null && validPay <= customerCharge;
      warning.textContent = margin !== null && margin < 0 ? "Driver pay exceeds customer charge. Confirm the loss before assigning." : corrected ? `Previously saved pay ${formatMoney(saved)} exceeds the customer charge. Review the suggested amount before assigning.` : "";
      warning.hidden = !warning.textContent;
    }
    elements.assignJobSummary.querySelectorAll("[data-assign-pay-percent]").forEach(button => {
      const percent = Number(button.dataset.assignPayPercent);
      button.setAttribute("aria-pressed", String(customerCharge > 0 && validPay !== null && validPay === getSuggestedDriverPay(customerCharge, percent, delivery.vehicle_type)));
      button.disabled = !hasCustomerCharge || customerCharge <= 0;
    });
  }

  function openEditJobModal(delivery) {
    if (!delivery || !elements.editJobModal) {
      return;
    }

    state.selectedDelivery = delivery;
    populateEditJobForm(delivery);
    elements.deliveryDetailsModal?.classList.remove("open");
    openModal(elements.editJobModal);
    if(window.MGCompactEdit)window.MGCompactEdit.open(delivery, fresh=>{
      state.selectedDelivery=fresh;
      populateEditJobForm(fresh);
    });
    else {document.getElementById("saveEditJobButton").disabled=true;showToast("Edit form could not load. Refresh the page.","error");}
  }

  async function saveEditedJob(event) {
    event.preventDefault();

    const deliveryId = String(elements.editJobId?.value || state.selectedDelivery?.id || "").trim();
    if (!deliveryId) {
      showToast("Unable to save job changes.", "error");
      return;
    }

    const approvedPriceRaw = String(elements.editApprovedPrice?.value || "").trim();
    const approvedPrice = parseCurrencyAmount(approvedPriceRaw);
    if (approvedPriceRaw !== "" && approvedPrice === null) {
      showToast("Enter a valid customer charge.", "error");
      return;
    }
    if (approvedPrice !== null && approvedPrice < 0) {
      showToast("Enter a valid customer charge.", "error");
      return;
    }

    const customerName = String(elements.editCustomerName?.value || "").trim();
    const pickupAddress = String(elements.editPickupAddress?.value || "").trim();
    const deliveryAddress = String(elements.editDeliveryAddress?.value || "").trim();

    if (!customerName) {
      showToast("Customer name is required.", "error");
      return;
    }
    if (!pickupAddress || !deliveryAddress) {
      showToast("Pickup and delivery addresses are required.", "error");
      return;
    }
    const streetPattern = /^\d{1,6}[a-z]?(?:-\d{1,6}[a-z]?)?\s+.+\b(?:st(?:reet)?|rd|road|ave(?:nue)?|blvd|boulevard|ct|court|pl|place|dr|drive|ln|lane|way|cir(?:cle)?|ter(?:race)?|trl|trail|pkwy|parkway|hwy|highway|loop|pass|pike|plaza|sq|square|pt|point|run|path|aly|alley)\.?\b/i;
    for (const [type, street, cityElement, stateElement, zipElement] of [
      ["Pickup", pickupAddress, elements.editPickupCity, elements.editPickupState, elements.editPickupZip],
      ["Delivery", deliveryAddress, elements.editDeliveryCity, elements.editDeliveryState, elements.editDeliveryZip]
    ]) {
      if (!streetPattern.test(street) || !cityElement.value.trim() ||
          !/^[a-z]{2}$/i.test(stateElement.value.trim()) ||
          !/^\d{5}(?:-\d{4})?$/.test(zipElement.value.trim())) {
        showToast(type + " requires a full street number and type, city, two-letter state and ZIP.", "error");
        return;
      }
    }

    const returnRequired = clean(elements.editReturnRequired?.value || "false") === "true";
    const returnLocationType = String(elements.editReturnLocationType?.value || "same_as_pickup").trim() || "same_as_pickup";

    syncEditRequestedWindow();
    let updatedInstructions = String(elements.editSpecialInstructions?.value || "").trim();
    const companyName = String(elements.editCompanyName?.value || "").trim();
    const pickupContactName = String(elements.editPickupContactName?.value || "").trim();
    const pickupContactPhone = String(elements.editPickupContactPhone?.value || "").trim();
    const pickupInstructions = String(elements.editPickupInstructions?.value || "").trim();
    const deliveryContactName = String(elements.editDeliveryContactName?.value || "").trim();
    const deliveryContactPhone = String(elements.editDeliveryContactPhone?.value || "").trim();
    const deliveryInstructions = String(elements.editDeliveryInstructions?.value || "").trim();
    const packageWeight = String(elements.editPackageWeight?.value || "").trim();
    const pieceCount = Math.max(1, Number.parseInt(elements.editPieceCount?.value || "1", 10) || 1);
    const routeMiles = String(elements.editPriceMiles?.value || "").trim();
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Company", companyName);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Deliver by time", elements.editPreferredDeliveryTime?.value ? editTimeLabel(elements.editPreferredDeliveryTime.value) : "");
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Preferred pickup time", elements.editPreferredPickupTime?.value ? editTimeLabel(elements.editPreferredPickupTime.value) : "");
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Package description", String(elements.editPackageType?.value || "").trim());
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Pieces / boxes", String(pieceCount));
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Estimated total weight", packageWeight ? packageWeight.replaceAll("_", " ") : "");
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Pickup contact", pickupContactName);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Pickup contact phone", pickupContactPhone);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Pickup instructions", pickupInstructions);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Delivery contact", deliveryContactName);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Delivery contact phone", deliveryContactPhone);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Delivery instructions", deliveryInstructions);
    updatedInstructions = replaceInstructionLine(updatedInstructions, "Calculated route miles", routeMiles);

    const payload = {
      customer_name: customerName,
      customer_email: String(elements.editCustomerEmail?.value || "").trim() || null,
      customer_phone: String(elements.editCustomerPhone?.value || "").trim() || null,
      pickup_address: pickupAddress,
      pickup_business_name: String(elements.editPickupBusinessName?.value || "").trim() || null,
      pickup_suite_floor: String(elements.editPickupSuiteFloor?.value || "").trim() || null,
      pickup_zip: String(elements.editPickupZip?.value || "").trim() || null,
      pickup_city: String(elements.editPickupCity?.value || "").trim() || null,
      pickup_state: String(elements.editPickupState?.value || "").trim().toUpperCase() || null,
      delivery_address: deliveryAddress,
      delivery_business_name: String(elements.editDeliveryBusinessName?.value || "").trim() || null,
      delivery_suite_floor: String(elements.editDeliverySuiteFloor?.value || "").trim() || null,
      delivery_zip: String(elements.editDeliveryZip?.value || "").trim() || null,
      delivery_city: String(elements.editDeliveryCity?.value || "").trim() || null,
      delivery_state: String(elements.editDeliveryState?.value || "").trim().toUpperCase() || null,
      delivery_recipient_name: String(elements.editDeliveryContactName?.value || "").trim() || null,
      job_category: String(elements.editJobCategory?.value || "general").trim() || "general",
      vehicle_type: String(elements.editVehicleType?.value || "").trim() || null,
      delivery_speed: String(elements.editDeliverySpeed?.value || "").trim() || null,
      delivery_type: String(elements.editDeliveryType?.value || "").trim() || null,
      service_level: String(elements.editServiceLevel?.value || "").trim() || null,
      package_type: String(elements.editPackageType?.value || "").trim() || null,
      special_instructions: updatedInstructions || null,
      return_required: returnRequired,
      return_location_type: returnRequired ? returnLocationType : null,
      return_timing: returnRequired ? String(elements.editReturnTiming?.value || "immediate").trim() || "immediate" : null,
      return_address: returnRequired && returnLocationType === "different_location" ? String(elements.editReturnAddress?.value || "").trim() || null : null,
      return_suite_floor: returnRequired && returnLocationType === "different_location" ? String(elements.editReturnSuiteFloor?.value || "").trim() || null : null,
      return_zip: returnRequired && returnLocationType === "different_location" ? String(elements.editReturnZip?.value || "").trim() || null : null,
      approved_price: approvedPrice
    };

    const existing = state.selectedDelivery || {};
    const supportedValues = {
      company_name: companyName || null,
      company: companyName || null,
      pickup_contact_name: pickupContactName || null,
      pickup_contact_phone: pickupContactPhone || null,
      pickup_instructions: pickupInstructions || null,
      delivery_contact_name: deliveryContactName || null,
      delivery_contact_phone: deliveryContactPhone || null,
      delivery_instructions: deliveryInstructions || null,
      package_weight: packageWeight || null,
      piece_count: pieceCount,
      estimated_miles: routeMiles ? Number(routeMiles) : null,
      preferred_pickup_time: elements.editPreferredPickupTime?.value || null,
      preferred_delivery_time: elements.editPreferredDeliveryTime?.value || null
    };
    Object.entries(supportedValues).forEach(([key, value]) => {
      if (Object.prototype.hasOwnProperty.call(existing, key)) payload[key] = value;
    });

    try {
      if(!window.MGCompactEdit)throw Error("Refresh the page before saving.");
      await window.MGCompactEdit.saveJob(deliveryId,payload);

      closeModal(elements.editJobModal);
      showToast("Job updated successfully.", "success");
      await refreshDeliveries({ keepSelection: deliveryId });
      await openDeliveryDetails(deliveryId);
    } catch (error) {
      showToast(error.message || "Unable to save job changes.", "error");
    }
  }

  async function loadProcessServeDocuments(serve, delivery) {
    const box = document.getElementById("processServeDocuments");
    if (!box) return;
    const result = await client.from("process_serve_documents").select("*").eq("process_serve_id", serve.id).order("created_at", {ascending:true});
    if (result.error) { box.innerHTML = '<div class="sheet-note">'+escapeHtml(result.error.message)+'</div>'; return; }
    const docs = result.data || [];
    box.innerHTML = docs.length ? docs.map(doc =>
      '<div style="padding:10px 0;border-bottom:1px solid #e3ebe7"><strong>📄 '+escapeHtml(doc.file_name)+'</strong><div class="details-inline-actions" style="margin-top:8px"><button class="action-btn" type="button" data-open-serve-doc="'+escapeHtml(doc.id)+'">Open PDF</button><button class="action-btn" type="button" data-remove-serve-doc="'+escapeHtml(doc.id)+'">Remove</button></div></div>'
    ).join("") : '<div class="sheet-note">No PDF documents uploaded yet.</div>';
    box.querySelectorAll("[data-open-serve-doc]").forEach(btn => btn.addEventListener("click", () => openProcessServeDocument(docs.find(d=>d.id===btn.dataset.openServeDoc))));
    box.querySelectorAll("[data-remove-serve-doc]").forEach(btn => btn.addEventListener("click", () => removeProcessServeDocument(docs.find(d=>d.id===btn.dataset.removeServeDoc),serve,delivery)));
  }

  async function openProcessServeDocument(doc) {
    if (!doc?.storage_path) return;
    const result = await client.storage.from("process-serve-documents").createSignedUrl(doc.storage_path, 300);
    if (result.error) { showToast(result.error.message || "Unable to open PDF.","error"); return; }
    window.open(result.data.signedUrl,"_blank");
  }

  async function uploadProcessServeDocument(serve, delivery) {
    const input = document.getElementById("processServeDocumentInput");
    const file = input?.files?.[0];
    if (!file) { showToast("Choose a PDF first.","error"); return; }
    if (file.type !== "application/pdf" || file.size > 26214400) { showToast("File must be a PDF and 25 MB or less.","error"); return; }
    const safeName = String(file.name || "serve-document.pdf").replace(/[^a-zA-Z0-9._-]+/g,"-");
    const path = serve.id+"/"+Date.now()+"-"+safeName;
    const upload = await client.storage.from("process-serve-documents").upload(path,file,{contentType:"application/pdf",cacheControl:"3600",upsert:false});
    if (upload.error) { showToast(upload.error.message,"error"); return; }
    const row = await client.from("process_serve_documents").insert({process_serve_id:serve.id,job_id:delivery.id,file_name:file.name,storage_path:path,mime_type:"application/pdf",file_size_bytes:file.size,uploaded_by:state.session?.user?.id}).select("id").single();
    if (row.error) { await client.storage.from("process-serve-documents").remove([path]); showToast(row.error.message,"error"); return; }
    input.value=""; showToast("Serve PDF uploaded.","success"); await loadProcessServeDocuments(serve,delivery);
  }

  async function removeProcessServeDocument(doc, serve, delivery) {
    if (!doc?.id) return;
    if (!window.confirm("Remove "+doc.file_name+" from this Process Serve?")) return;
    const removed = await client.storage.from("process-serve-documents").remove([doc.storage_path]);
    if (removed.error) { showToast(removed.error.message,"error"); return; }
    const row = await client.from("process_serve_documents").delete().eq("id",doc.id);
    if (row.error) { showToast(row.error.message,"error"); return; }
    showToast("Serve PDF removed.","success"); await loadProcessServeDocuments(serve,delivery);
  }

  function mountClosedProof(delivery) {
    const photoHost=elements.deliveryDetailsBody.querySelector("[data-closed-proof]");
    if(photoHost){
      dispatchAccessToken().then(token=>window.MGProofPhotos.list(delivery.id,token)).then(photos=>{
        if(photoHost.isConnected)window.MGProofPhotos.mount(photoHost,photos);
      }).catch(error=>{if(photoHost.isConnected)photoHost.textContent=error.message||"Unable to load proof photos.";});
    }
  }

  function deliveryTypeLabel(delivery) {
    if (!delivery) return "";
    const type = String(delivery.delivery_type || "").trim().toLowerCase();
    if (type === "airport_pickup" || String(delivery.special_instructions || "").includes("AIRPORT PICKUP — DISPATCH VERIFICATION REQUIRED")) return "Airport Pickup";
    return ({business_to_business:"B2B",business_to_residential:"B2R",residential_to_business:"R2B",residential_to_residential:"R2R"})[type] || "Not specified";
  }

  function renderDeliveryDetailsModal(delivery, message = "") {
    const typeField = document.getElementById("mgDetailsDeliveryType");
    if (typeField) {
      typeField.hidden = !delivery;
      typeField.textContent = delivery ? "Delivery type · " + deliveryTypeLabel(delivery) : "";
    }
    if (!elements.deliveryDetailsBody) {
      return;
    }

    if (!delivery) {
      elements.deliveryDetailsTitle.textContent = "Delivery Details";
      elements.deliveryDetailsSubtitle.textContent = message || "";
      elements.deliveryDetailsBody.innerHTML = `
        <section class="details-card">
          <h4>Delivery</h4>
          <div class="details-card-body">
            <div class="empty" style="min-height:120px;padding:0;place-items:start;text-align:left;">
              <div>
                <div class="empty-title">Delivery not found.</div>
                <div class="empty-copy">${escapeHtml(message || "The selected delivery could not be loaded.")}</div>
              </div>
            </div>
          </div>
        </section>
      `;
      return;
    }

    const isAutoParts = clean(delivery.job_category) === "auto_parts";
    if (isAutoParts) {
      elements.deliveryDetailsTitle.textContent = "Auto Parts Delivery";
      elements.deliveryDetailsSubtitle.textContent = "Auto Parts • " + getStatusLabel(delivery);
      elements.deliveryDetailsBody.innerHTML = '<section class="details-card"><h4>Parts Pickup</h4><div class="details-card-body">'+detailsBlock("Job Number",delivery.job_number)+detailsBlock("Order Source",orderSourceLabel(delivery))+detailsBlock("Pickup",delivery.pickup_address || "-")+detailsBlock("Delivery",delivery.delivery_address || "-")+'<div class="sheet-note">PO / RO and part details: '+escapeHtml(delivery.billing_notes || delivery.special_instructions || 'Not provided')+'</div><div style="margin-top:12px"><input id="autoPartsFileInput" type="file" accept="application/pdf,image/*,.pdf"><select id="autoPartsAttachmentType"><option value="document">PO / RO Document</option><option value="pickup_photo">Pickup Photo</option><option value="delivery_photo">Delivery Photo</option></select><button class="action-btn" id="autoPartsUploadBtn" type="button">Upload File</button><div id="autoPartsFiles" class="sheet-note" style="margin-top:8px">Loading attachments...</div></div><div class="sheet-note">Driver proof is stored separately for this job.</div><label style="display:block;margin-top:12px"><input id="autoPartsPickupConfirmed" type="checkbox"> Parts verified at pickup</label><input id="autoPartsDeliveredTo" placeholder="Delivered to / recipient name" style="width:100%;margin-top:12px;padding:10px"><textarea id="autoPartsProofNotes" placeholder="Pickup or delivery notes" style="width:100%;margin-top:12px;padding:10px"></textarea><div id="autoPartsProofSummary" class="sheet-note" style="margin-top:12px">Loading proof status...</div><div class="details-inline-actions" style="margin-top:12px"><button class="action-btn" id="autoPartsSaveProofBtn" type="button">Save Parts Proof</button></div></div></section>';
      client.from("auto_parts_delivery_proof").select("*").eq("job_id",delivery.id).maybeSingle().then(({data}) => {
        const check=document.getElementById("autoPartsPickupConfirmed"); const recipient=document.getElementById("autoPartsDeliveredTo"); const notes=document.getElementById("autoPartsProofNotes");
        if(check) check.checked=Boolean(data?.pickup_confirmed); if(recipient) recipient.value=data?.delivered_to||""; if(notes) notes.value=data?.notes||"";
        const summary=document.getElementById("autoPartsProofSummary");
        if(summary) summary.innerHTML='<strong>Proof Status</strong><br>Parts verified: '+(data?.pickup_confirmed?"Yes":"No")+'<br>Pickup verified: '+escapeHtml(data?.pickup_confirmed_at?formatDateTime(data.pickup_confirmed_at):"Pending")+'<br>Delivered to: '+escapeHtml(data?.delivered_to||"Pending")+'<br>Delivery confirmed: '+escapeHtml(data?.delivery_confirmed_at?formatDateTime(data.delivery_confirmed_at):"Pending");
      });
      async function loadAutoPartsAttachments() {
        const box=document.getElementById("autoPartsFiles"); if(!box)return;
        const res=await client.from("auto_parts_attachments").select("*").eq("job_id",delivery.id).order("created_at",{ascending:true});
        if(res.error){box.textContent=res.error.message;return;} const rows=res.data||[];
        box.innerHTML=rows.length?rows.map(x=>'<button class="action-btn" type="button" data-ap-file="'+escapeHtml(x.id)+'">'+escapeHtml(x.file_name)+'</button>').join(" "):"No files uploaded.";
        box.querySelectorAll("[data-ap-file]").forEach(btn=>btn.addEventListener("click",async()=>{const row=rows.find(x=>x.id===btn.dataset.apFile);const signed=await client.storage.from("auto-parts-files").createSignedUrl(row.storage_path,300);if(signed.error){showToast(signed.error.message,"error");return;}window.open(signed.data.signedUrl,"_blank");}));
      }
      document.getElementById("autoPartsUploadBtn")?.addEventListener("click",async()=>{const input=document.getElementById("autoPartsFileInput");const file=input?.files?.[0];if(!file){showToast("Choose a PDF or photo first.","error");return;}if(file.size>26214400){showToast("File must be 25 MB or less.","error");return;}const type=document.getElementById("autoPartsAttachmentType")?.value||"document";const safe=String(file.name||"file").replace(/[^a-zA-Z0-9._-]+/g,"-");const path=delivery.id+"/"+Date.now()+"-"+safe;const up=await client.storage.from("auto-parts-files").upload(path,file,{contentType:file.type||"application/octet-stream",upsert:false});if(up.error){showToast(up.error.message,"error");return;}const row=await client.from("auto_parts_attachments").insert({job_id:delivery.id,file_name:file.name,storage_path:path,mime_type:file.type,attachment_type:type,uploaded_by:state.session?.user?.id});if(row.error){await client.storage.from("auto-parts-files").remove([path]);showToast(row.error.message,"error");return;}input.value="";showToast("File uploaded.","success");await loadAutoPartsAttachments();});
      loadAutoPartsAttachments();
      if(isComplete(delivery)||isCancelled(delivery)){
        elements.deliveryDetailsBody.insertAdjacentHTML("beforeend",'<section class="details-card mg-closed-proof"><h4>Proof of delivery photos</h4><div class="details-card-body" data-closed-proof>Loading photos...</div></section>');
        mountClosedProof(delivery);
      }
      document.getElementById("autoPartsSaveProofBtn")?.addEventListener("click", async () => {
        const pickupConfirmed=Boolean(document.getElementById("autoPartsPickupConfirmed")?.checked);
        const deliveredTo=String(document.getElementById("autoPartsDeliveredTo")?.value||"").trim()||null;
        const notes=String(document.getElementById("autoPartsProofNotes")?.value||"").trim()||null;
        const now=new Date().toISOString();
        const result=await client.from("auto_parts_delivery_proof").upsert({job_id:delivery.id,pickup_confirmed:pickupConfirmed,pickup_confirmed_at:pickupConfirmed?now:null,delivered_to:deliveredTo,delivery_confirmed_at:deliveredTo?now:null,notes,updated_at:now},{onConflict:"job_id"});
        if(result.error){showToast(result.error.message||"Unable to save parts proof.","error");return;} showToast("Auto parts proof saved.","success");
      });
      return;
    }

    const isProcessServe = clean(delivery.job_category) === "legal" && String(delivery.job_number || "").startsWith("PS-");
    if (isProcessServe) {
      elements.deliveryDetailsTitle.textContent = "Process Serve Details";
      elements.deliveryDetailsSubtitle.textContent = "Process Serve • Loading legal details...";
      elements.deliveryDetailsBody.innerHTML = '<section class="details-card"><h4>Process Serve</h4><div class="details-card-body"><div class="empty" style="min-height:100px;padding:0;place-items:start;text-align:left;"><div><div class="empty-title">Loading case information...</div></div></div></div></section>';
      client.from("process_serves").select("*").eq("job_id", delivery.id).maybeSingle().then(({data:serve,error}) => {
        if (error || !serve) {
          elements.deliveryDetailsSubtitle.textContent = "Process Serve • " + getStatusLabel(delivery);
          elements.deliveryDetailsBody.innerHTML = '<section class="details-card"><h4>Process Serve</h4><div class="details-card-body">'+detailsBlock("Job Number",delivery.job_number)+detailsBlock("Status",getStatusLabel(delivery))+detailsBlock("Service Address",delivery.delivery_address || delivery.pickup_address || "-")+'<div class="sheet-note">Legal case details could not be loaded.</div></div></section>';
          return;
        }
        const assignedDriverName = driverNameById(delivery.assigned_driver_id);
        const assignedServer = delivery.assigned_driver_id ? (assignedDriverName || "Server Assigned") : "Unassigned";
        const deadline = serve.service_deadline ? formatDateTime(serve.service_deadline) : "-";
        const serveStatus = String(serve.serve_status || "new").replaceAll("_"," ").replace(/\\b\\w/g,m=>m.toUpperCase());
        elements.deliveryDetailsSubtitle.textContent = "Process Serve • " + serveStatus;
        elements.deliveryDetailsBody.innerHTML =
          '<section class="details-card"><h4>Case & Service</h4><div class="details-card-body">'+
          detailsBlock("Job Number",delivery.job_number)+detailsBlock("Order Source",orderSourceLabel(delivery))+detailsBlock("Serve Status",serveStatus)+detailsBlock("Case Number",serve.case_number || "-")+
          detailsBlock("Court",serve.court_name || "-")+detailsBlock("Plaintiff / Petitioner",serve.plaintiff_petitioner || "-")+
          detailsBlock("Defendant / Respondent",serve.defendant_respondent || "-")+detailsBlock("Person to Serve",serve.person_to_serve || "-")+
          detailsBlock("Service Address",serve.service_address || "-")+detailsBlock("Serve By / Deadline",deadline)+
          detailsBlock("Documents to Serve",serve.documents_to_serve || "-")+detailsBlock("Special Instructions",serve.special_instructions || "-")+
          '</div></section>'+
          '<section class="details-card"><h4>Serve Documents</h4><div class="details-card-body"><div class="sheet-note">Upload the PDF papers the assigned server needs for this serve. PDFs are private to staff and the assigned server.</div><input id="processServeDocumentInput" type="file" accept="application/pdf,.pdf" style="margin-top:12px"><div class="details-inline-actions" style="margin-top:10px"><button class="action-btn" type="button" id="processServeUploadDocumentBtn">Upload PDF</button></div><div id="processServeDocuments" style="margin-top:12px">Loading documents...</div></div></section>'+
          '<section class="details-card"><h4>Server Assignment</h4><div class="details-card-body">'+detailsBlock("Assigned Server",assignedServer)+
          '<div class="details-inline-actions"><button class="action-btn" type="button" id="processServeAssignBtn">'+(delivery.assigned_driver_id ? "Change Server" : "Assign Server")+'</button></div></div></section>'+
          '<section class="details-card"><h4>Attempt History</h4><div class="details-card-body"><div id="processServeAttemptHistory" class="sheet-note">Loading attempts...</div><div class="details-inline-actions" style="margin-top:14px"><button class="action-btn" type="button" id="processServeLogAttemptBtn">Log Attempt</button></div></div></section>'+
          '<section class="details-card"><h4>Return / Proof of Service</h4><div class="details-card-body"><div class="sheet-note">Generate a reviewable draft from the successful service attempt. After reviewing the ROS, mark the serve complete when your filing/review work is finished.</div><div class="details-inline-actions" style="margin-top:14px"><button class="action-btn" type="button" id="processServeRosBtn">Generate ROS Draft</button>'+(serve.serve_status==="ros_pending"?'<button class="action-btn" type="button" id="processServeCompleteBtn">Mark Complete</button>':'')+'</div></div></section>';
        document.getElementById("processServeUploadDocumentBtn")?.addEventListener("click",()=>uploadProcessServeDocument(serve,delivery));
                document.getElementById("processServeAssignBtn")?.addEventListener("click",()=>openAssignModal(delivery));
        loadProcessServeDocuments(serve,delivery);
        document.getElementById("processServeLogAttemptBtn")?.addEventListener("click",()=>logProcessServeAttempt(serve,delivery));
        document.getElementById("processServeRosBtn")?.addEventListener("click",()=>generateProcessServeRosDraft(serve,delivery));
        document.getElementById("processServeCompleteBtn")?.addEventListener("click",()=>completeProcessServe(serve,delivery));
        loadProcessServeAttempts(serve.id);
      });
      return;
    }

    const assignedDriverName = driverNameById(delivery.assigned_driver_id);
    const assignedDriver = delivery.assigned_driver_id ? (assignedDriverName || "Driver Assigned") : "Unassigned";
    const structuredNotes = structuredNotesForDelivery(delivery);
    const scheduledValue = scheduledDeliveryDateTime(delivery);
    const showReturnService = hasReturnService(delivery);
    const scheduledBlocks = clean(delivery.service_level) === "scheduled" && scheduledValue ? `
          ${detailsBlock("Scheduled Date", formatDateOnly(scheduledValue))}
          ${detailsBlock("Scheduled Time", formatTimeOnly(scheduledValue))}
    ` : "";
    const readOnlyMode = state.readOnlyDetails || isComplete(delivery);
    const workflowButtons = readOnlyMode ? "" : workflowActionButtons(delivery);
    const documentButtons = documentActionButtons(delivery);
    const completeMode = isComplete(delivery);

    // Keep operational notes on the order, but don't repeat pickup/delivery times from the route card.
    const notesMarkup = [
      optionalDetailsBlock("Pickup Instructions", structuredNotes.pickupInstructions, "detail-wide note-item"),
      optionalDetailsBlock("Delivery Instructions", structuredNotes.deliveryInstructions, "detail-wide note-item"),
      optionalDetailsBlock("Pickup Contact", structuredNotes.pickupContact, "note-item"),
      structuredNotes.other.length ? detailsBlockMarkup("Additional Notes", structuredNotes.other.map(line => escapeHtml(line)).join("<br>"), "detail-wide note-item") : ""
    ].join("");

    const verifiedTotal = Number(delivery.approved_price);
    const preliminaryTotal = Number(delivery.preliminary_quote_amount);
    const fallbackTotal = Number(delivery.customer_charge);
    const hasApprovedPrice = delivery.approved_price != null && Number.isFinite(verifiedTotal) && verifiedTotal > 0;
    const hasEstimate = delivery.preliminary_quote_amount != null && Number.isFinite(preliminaryTotal) && preliminaryTotal > 0;
    const hasFallbackPrice = Number.isFinite(fallbackTotal) && fallbackTotal > 0;
    const visibleTotal = hasApprovedPrice ? verifiedTotal : hasEstimate ? preliminaryTotal : hasFallbackPrice ? fallbackTotal : null;
    const priceLabel = hasApprovedPrice ? "Approved customer price" : "Estimated customer price";
    const reviewFlag = String(delivery.internal_dispatch_notes || "");
    const needsReview = reviewFlag.includes("CUSTOM QUOTE REQUIRED") || reviewFlag.includes("ADDRESS VERIFICATION REQUIRED") || requiresUnpricedCustomReview(delivery);
    const reviewCopy = reviewFlag.includes("CUSTOM QUOTE REQUIRED") ? "Outside service area · Custom review needed"
      : reviewFlag.includes("ADDRESS VERIFICATION REQUIRED") ? "Address verification needed"
      : requiresUnpricedCustomReview(delivery) ? "Dispatch review required before payment" : "";
    const paymentState = clean(delivery.payment_status);
    const paymentCopy = paymentState === "paid" ? "Paid" : ["pending", "payment_sent", "sent"].includes(paymentState) ? "Payment pending" : "No payment received";
    const routePickupTime = structuredNotes.pickupTime || (scheduledValue ? formatTimeOnly(scheduledValue) : "");
    const routeDeliveryTime = structuredNotes.deliverBy || "";
    const customerPhone = String(delivery.customer_phone || "").trim();
    const customerEmail = String(delivery.customer_email || "").trim();
    const customerPhoneLink = customerPhone
      ? `<a class="details-contact-link" href="tel:${escapeHtml(customerPhone.replace(/[^+0-9]/g,""))}">${escapeHtml(customerPhone)}</a>`
      : '<span class="details-muted">Not provided</span>';
    const customerEmailLink = customerEmail
      ? `<a class="details-contact-link" href="mailto:${encodeURIComponent(customerEmail).replace("%40","@")}">${escapeHtml(customerEmail)}</a>`
      : '<span class="details-muted">Not provided</span>';

    elements.deliveryDetailsTitle.textContent = delivery.job_number || "Delivery Details";
    elements.deliveryDetailsSubtitle.textContent = `${delivery.customer_name || delivery.company_name || "Customer"} • ${getStatusLabel(delivery)}`;
    elements.deliveryDetailsBody.innerHTML = `
      <section class="details-card ios-order-hero">
        <div class="ios-hero-top">
          <div>
            <div class="ios-eyebrow">MG EXPRESS · ORDER</div>
            <div class="ios-small-id">${escapeHtml(delivery.job_number || "New Delivery")}</div>
          </div>
          <span class="ios-status-pill">${escapeHtml(getStatusLabel(delivery))}</span>
        </div>
        <div class="ios-price-label">${priceLabel}</div>
        <div class="ios-price">${visibleTotal != null ? formatMoney(visibleTotal) : "Pricing pending"}</div>
        <div class="ios-payment-line">${paymentBadgeMarkup(delivery.payment_status)} <span>${paymentCopy}${!hasApprovedPrice ? " · Quote not yet approved" : ""}</span></div>
        ${needsReview && reviewCopy ? `<div class="ios-review-alert">${escapeHtml(reviewCopy)}</div>` : ""}
        ${delivery.master_contractor_offer_id ? `<div class="ios-review-alert"><strong>Contractor-funded delivery</strong> · No direct-driver payroll. Use Manage Contractor for cancellation or driver replacement; notify the customer separately.</div>` : ""}
        ${String(delivery.special_instructions||"").includes("AIRPORT PICKUP — DISPATCH VERIFICATION REQUIRED") ? `<div class="ios-review-alert"><strong>Airport pickup — manual release review required</strong><br>Before approving payment or assigning a driver, confirm the exact facility, shipment availability, carrier authorization and any applicable customs release and cargo charges. Contact the customer for missing paperwork. Do not dispatch until verified. Secure document upload is not yet enabled.</div>` : ""}
        ${!readOnlyMode && clean(delivery.status)==="awaiting_reschedule" ? `<div class="ios-review-alert">Revised schedule awaiting confirmation · Withdraw the offer before editing or sending a regular payment link.</div>
        <div class="mg-held-offer-actions"><button type="button" class="action-btn secondary" data-details-action="edit-held-offer" data-delivery-id="${escapeHtml(String(delivery.id))}">Edit Job</button><button type="button" class="action-btn secondary" data-details-action="manage-held-offer" data-delivery-id="${escapeHtml(String(delivery.id))}">Manage Offer</button></div>` : ""}
        ${!readOnlyMode && quotePaymentAction(delivery) ? `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;">
          <button class="action-btn secondary mg-pay-toggle" type="button" style="flex:1;min-height:42px;" data-details-action="approve-send-payment" data-delivery-id="${escapeHtml(String(delivery.id))}" aria-expanded="false" aria-controls="mgPayOptionsPanel"><span>${quotePaymentAction(delivery)==="approve" ? "Approve &amp; Send Payment Link" : "Payment Options"}</span><span class="mg-pay-chevron" aria-hidden="true">⌄</span></button>
        </div>
        <div id="mgPayOptionsPanel" class="mg-pay-resend" data-pay-panel="${escapeHtml(String(delivery.id))}" hidden></div>` : ""}
      </section>

      <section class="details-card ios-route-card">
        <h4>Route</h4>
        <div class="ios-stop ios-stop-pickup">
          <span class="ios-stop-dot"></span>
          <div class="ios-stop-info">
            <span class="ios-stop-label">PICKUP</span>
            ${delivery.pickup_business_name ? `<div class="ios-stop-business">${escapeHtml(delivery.pickup_business_name)}</div>` : ""}
            <div class="ios-stop-address">${routeAddressLink(delivery, "pickup")}</div>
            ${routePickupTime ? `<div class="ios-stop-time">Pickup · ${escapeHtml(routePickupTime)}</div>` : ""}
            ${[delivery.pickup_contact_name,delivery.pickup_contact_phone].filter(Boolean).length ? `<div class="ios-stop-time">Contact · ${escapeHtml([delivery.pickup_contact_name,delivery.pickup_contact_phone].filter(Boolean).join(" · "))}</div>` : ""}
          </div>
        </div>
        <div class="ios-route-connector"></div>
        <div class="ios-stop ios-stop-delivery">
          <span class="ios-stop-dot"></span>
          <div class="ios-stop-info">
            <span class="ios-stop-label">DROP-OFF</span>
            ${delivery.delivery_business_name ? `<div class="ios-stop-business">${escapeHtml(delivery.delivery_business_name)}</div>` : ""}
            <div class="ios-stop-address">${routeAddressLink(delivery, "delivery")}</div>
            ${routeDeliveryTime ? `<div class="ios-stop-time">Deliver by · ${escapeHtml(routeDeliveryTime)}</div>` : ""}
            ${[delivery.delivery_contact_name,delivery.delivery_contact_phone].filter(Boolean).length ? `<div class="ios-stop-time">Contact · ${escapeHtml([delivery.delivery_contact_name,delivery.delivery_contact_phone].filter(Boolean).join(" · "))}</div>` : ""}
          </div>
        </div>
        ${showReturnService ? `<div class="ios-return-route"><strong>Return service requested</strong><div>${mapsAddressLink(delivery.return_address || "Return address not provided",delivery.return_address)}</div></div>` : ""}
        <div class="mg-route-stops" data-mg-route-stops="${escapeHtml(String(delivery.id))}" data-readonly="${readOnlyMode ? "1" : "0"}" hidden></div>
      </section>

      <section class="details-card ios-customer-card">
        <h4>Customer</h4>
        <div class="ios-customer-name">${escapeHtml(delivery.customer_name || delivery.company_name || "Customer")}</div>
        ${structuredNotes.company ? `<div class="ios-secondary-line">${escapeHtml(structuredNotes.company)}</div>` : ""}
        <div class="ios-contact-row"><span>Phone</span>${customerPhoneLink}</div>
        <div class="ios-contact-row"><span>Email</span>${customerEmailLink}</div>
        <div class="mg-desktop-contact-shortcuts" hidden>
          ${customerPhone ? `<a href="tel:${escapeHtml(customerPhone.replace(/[^+0-9]/g,""))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3 5.2 2 2 0 0 1 5 3h3l2 5-2.4 2.4a16 16 0 0 0 6 6L16 14z"/></svg>Call</a>` : ""}
          ${customerEmail ? `<a href="mailto:${encodeURIComponent(customerEmail).replace("%40","@")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>Email</a>` : ""}
        </div>
      </section>

      <section class="details-card ios-order-card">
        <h4>Shipment details</h4>
        <div class="details-card-body compact-detail-grid">
          ${detailsBlock("Picking up", structuredNotes.description || "Not specified — confirm with customer", "detail-wide mg-shipment-description")}
          ${detailsBlock("Category", getCategoryLabel(delivery.job_category))}
          ${detailsBlock("Vehicle", delivery.vehicle_type || "-")}
          ${optionalDetailsBlock("Pieces", structuredNotes.pieces)}
          ${optionalDetailsBlock("Weight", structuredNotes.weight)}
          ${optionalDetailsBlock("Reference", structuredNotes.reference)}
          ${optionalDetailsBlock("Driving miles", delivery.quoted_route_miles != null ? Number(delivery.quoted_route_miles).toFixed(1) + " mi" : "")}
          ${scheduledBlocks}
        </div>
        <details class="ios-more-details">
          <summary>More order information</summary>
          <div class="details-card-body compact-detail-grid">
            ${detailsBlock("Order source", orderSourceLabel(delivery))}
            ${detailsBlock("Delivery speed", formatDeliverySpeed(delivery.delivery_speed || delivery.service_level))}
            ${optionalDetailsBlock("Discount", delivery.preliminary_quote_amount != null ? "14% introductory delivery discount" : "")}
            ${optionalDetailsBlock("Created by", delivery.created_by || delivery.created_by_email)}
            ${detailsBlock("Created", formatDateTime(delivery.created_at))}
            ${detailsBlock("Updated", formatDateTime(delivery.updated_at || delivery.modified_at || delivery.created_at))}
          </div>
        </details>
      </section>

      <section class="details-card ios-driver-card">
        <h4>${completeMode ? "Completion & driver" : "Driver"}</h4>
        <div class="details-card-body compact-detail-grid">
          ${detailsBlock("Assigned driver", assignedDriver)}
          ${detailsBlock("Driver pay", delivery.driver_pay != null && delivery.driver_pay !== "" ? formatMoney(delivery.driver_pay) : "-")}
          ${detailsBlock("Workflow", delivery.driver_workflow_status || "-")}
          ${detailsBlock("Acceptance", delivery.driver_acceptance_status || "-")}
          ${completeMode ? optionalDetailsBlock("Completed", formatDateTime(delivery.completed_at || delivery.delivery_photo_uploaded_at)) : ""}
          ${completeMode ? optionalDetailsBlock("POD recipient", delivery.pod_recipient_name) : ""}
        </div>
      </section>

      <section class="details-card details-notes-card">
        <h4>Instructions & job notes</h4>
        <div class="details-card-body compact-detail-grid">
          ${notesMarkup || '<div class="sheet-note">No additional instructions.</div>'}
        </div>
      </section>

      <section class="details-card mg-desktop-workflow-card">
        <h4>Workflow actions</h4>
        <div class="details-actions-section">
          ${workflowButtons ? `<div class="details-action-grid">${workflowButtons}</div>` : `<div class="sheet-note">${readOnlyMode ? "Read-only completed record." : "No workflow actions available for this delivery."}</div>`}
        </div>
      </section>

      ${(completeMode || isCancelled(delivery)) ? `<section class="details-card mg-closed-proof"><h4>Proof of delivery photos</h4><div class="details-card-body" data-closed-proof>Loading photos...</div></section>` : ""}

      <section class="details-card mg-desktop-documents-card">
        <h4>Documents</h4>
        <div class="details-actions-section">
          <div class="details-action-grid">${documentButtons}</div>
        </div>
      </section>
    `;
    mountClosedProof(delivery);
  }


  async function completeProcessServe(serve, delivery) {
    if (!window.confirm("Mark this Process Serve complete? Do this after the ROS has been reviewed and any required filing steps are finished.")) return;
    const servedAttempt = await client.from("process_serve_attempts").select("id").eq("process_serve_id",serve.id).in("outcome",["served_personal","served_substitute"]).limit(1);
    if (servedAttempt.error || !servedAttempt.data?.length) { showToast("A successful service attempt is required before completion.","error"); return; }
    const result = await client.from("process_serves").update({serve_status:"complete",updated_at:new Date().toISOString()}).eq("id",serve.id);
    if (result.error) { showToast(result.error.message || "Unable to complete Process Serve.","error"); return; }
    const jobResult = await client.from("quotes").update({status:"completed",completed_at:new Date().toISOString()}).eq("id",delivery.id);
    if (jobResult.error) { showToast("Serve was completed, but the linked job status could not be updated.","error"); return; }
    showToast("Process Serve marked complete.","success");
    await refreshDeliveries({keepSelection:delivery.id});
    await openDeliveryDetails(delivery.id);
  }

  async function generateProcessServeRosDraft(serve, delivery) {
    const { data: attempts, error } = await client.from("process_serve_attempts").select("*").eq("process_serve_id", serve.id).order("attempted_at", { ascending: false });
    if (error) { showToast("Unable to load service attempts.", "error"); return; }
    const successful = (attempts || []).find(a => ["served_personal","served_substitute"].includes(a.outcome));
    if (!successful) {
      showToast("A successful service attempt is required before generating an ROS draft.", "error");
      return;
    }
    const serverName = driverNameById(delivery.assigned_driver_id) || "Server name required";
    const servedAt = successful.attempted_at ? new Date(successful.attempted_at) : null;
    const date = servedAt && !Number.isNaN(servedAt.getTime()) ? servedAt.toLocaleDateString() : "-";
    const time = servedAt && !Number.isNaN(servedAt.getTime()) ? servedAt.toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}) : "-";
    const method = successful.outcome === "served_personal" ? "Personal Service" : "Substitute Service";
    const w = window.open("", "_blank");
    if (!w) { showToast("Please allow pop-ups to open the ROS draft.", "error"); return; }
    const esc = escapeHtml;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>ROS Draft - ${esc(delivery.job_number||"Process Serve")}</title>
    <style>body{font-family:Arial,sans-serif;color:#17211d;max-width:820px;margin:36px auto;padding:0 24px;line-height:1.45}h1{margin-bottom:4px}.draft{border:2px solid #b42318;background:#fff4f2;padding:10px 14px;font-weight:700;margin:18px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 24px}.field{border-bottom:1px solid #bcc8c3;padding:8px 0}.label{font-size:11px;text-transform:uppercase;color:#65736d;font-weight:700}.value{font-size:15px;margin-top:3px}.full{grid-column:1/-1}.declaration{margin-top:28px;border-top:2px solid #17211d;padding-top:18px}.sig{margin-top:50px;display:grid;grid-template-columns:1fr 180px;gap:30px}.line{border-top:1px solid #17211d;padding-top:5px}.actions{margin:20px 0}@media print{.actions{display:none}body{margin:0}}</style></head><body>
    <div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div>
    <h1>Return / Proof of Service</h1><div>MG Express • Process Serve ${esc(delivery.job_number||"")}</div>
    <div class="draft">DRAFT — REVIEW BEFORE SIGNING OR FILING</div>
    <div class="grid">
      <div class="field"><div class="label">Court</div><div class="value">${esc(serve.court_name||"-")}</div></div>
      <div class="field"><div class="label">Case Number</div><div class="value">${esc(serve.case_number||"-")}</div></div>
      <div class="field"><div class="label">Plaintiff / Petitioner</div><div class="value">${esc(serve.plaintiff_petitioner||"-")}</div></div>
      <div class="field"><div class="label">Defendant / Respondent</div><div class="value">${esc(serve.defendant_respondent||"-")}</div></div>
      <div class="field full"><div class="label">Documents Served</div><div class="value">${esc(serve.documents_to_serve||"Review and identify documents actually served")}</div></div>
      <div class="field"><div class="label">Person Served</div><div class="value">${esc(serve.person_to_serve||"-")}</div></div>
      <div class="field"><div class="label">Method</div><div class="value">${esc(method)}</div></div>
      <div class="field full"><div class="label">Service Location</div><div class="value">${esc(serve.service_address||"-")}</div></div>
      <div class="field"><div class="label">Date Served</div><div class="value">${esc(date)}</div></div>
      <div class="field"><div class="label">Time Served</div><div class="value">${esc(time)}</div></div>
      <div class="field"><div class="label">Server</div><div class="value">${esc(serverName)}</div></div>
      <div class="field"><div class="label">GPS</div><div class="value">${successful.latitude!=null ? esc(Number(successful.latitude).toFixed(6)+", "+Number(successful.longitude).toFixed(6)) : "Not captured"}</div></div>
      <div class="field full"><div class="label">Attempt Notes</div><div class="value">${esc(successful.notes||"None")}</div></div>
    </div>
    <div class="declaration"><strong>Server declaration — review before signature</strong><p>I declare that the information above accurately reflects the service I performed. Complete any court-required affidavit or declaration language and confirm all required fields before filing.</p></div>
    <div class="sig"><div class="line">Server Signature</div><div class="line">Date</div></div>
    </body></html>`);
    w.document.close();
  }

  function attemptOutcomeLabel(value) {
    return String(value || "").replaceAll("_", " ").replace(/\\b\\w/g, m => m.toUpperCase());
  }

  async function loadProcessServeAttempts(processServeId) {
    const box = document.getElementById("processServeAttemptHistory");
    if (!box) return;
    const { data, error } = await client.from("process_serve_attempts").select("*").eq("process_serve_id", processServeId).order("attempted_at", { ascending: false });
    if (error) { box.textContent = "Unable to load attempts."; return; }
    if (!data?.length) { box.textContent = "No service attempts logged yet."; return; }
    box.className = "";
    box.innerHTML = data.map(a => '<div style="padding:12px 0;border-bottom:1px solid #dfe8e4"><strong>'+escapeHtml(attemptOutcomeLabel(a.outcome))+'</strong><div style="margin-top:5px">'+escapeHtml(formatDateTime(a.attempted_at))+'</div>'+(a.notes?'<div style="margin-top:5px">'+escapeHtml(a.notes)+'</div>':'')+(a.latitude!=null?'<div style="margin-top:5px;color:#68756f;font-size:12px">GPS captured • accuracy '+escapeHtml(Math.round(a.gps_accuracy_meters||0))+' m</div>':'')+(a.photo_path?'<button type="button" data-evidence-path="'+escapeHtml(a.photo_path)+'" style="margin-top:8px;border:1px solid #087455;background:#fff;color:#087455;border-radius:10px;padding:8px 11px;font-weight:800">View Photo Evidence</button>':'')+'</div>').join("");
    box.querySelectorAll("[data-evidence-path]").forEach(btn=>btn.addEventListener("click",async()=>{
      const {data,error}=await client.storage.from("process-serve-evidence").createSignedUrl(btn.dataset.evidencePath,300);
      if(error||!data?.signedUrl){showToast("Unable to open photo evidence.","error");return}
      window.open(data.signedUrl,"_blank");
    }));
  }

  async function logProcessServeAttempt(serve, delivery) {
    const existing = document.getElementById("processServeAttemptSheet");
    if (existing) existing.remove();
    const wrap = document.createElement("div");
    wrap.id = "processServeAttemptSheet";
    wrap.style.cssText = "position:fixed;inset:0;z-index:2000;background:rgba(10,20,16,.62);display:flex;align-items:flex-end;justify-content:center;padding:0";
    wrap.innerHTML = '<div style="background:#fff;width:min(720px,100%);max-height:92vh;overflow:auto;border-radius:24px 24px 0 0;padding:22px 18px 28px">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><div><div style="font-size:13px;font-weight:900;color:#087455;text-transform:uppercase">Process Serve</div><h3 style="font-size:28px;margin:4px 0">Log Attempt</h3></div><button id="psAttemptClose" type="button" style="border:0;background:#eef4f1;border-radius:12px;width:44px;height:44px;font-size:24px">×</button></div>'+
      '<div style="margin-top:18px;font-weight:900">Attempt Outcome</div>'+
      '<div id="psOutcomes" style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:10px">'+
      [["served_personal","Personal Service"],["served_substitute","Substitute Service"],["posted","Posted"],["refused","Refused"],["no_answer","No Answer"],["bad_address","Bad Address"],["unable_to_serve","Unable to Serve"],["other","Other"]].map(([v,l])=>'<button type="button" data-outcome="'+v+'" style="min-height:52px;border:1px solid #cad8d2;background:#fff;border-radius:13px;font-weight:900;padding:10px">'+l+'</button>').join("")+
      '</div><label style="display:grid;gap:7px;margin-top:18px;font-weight:900">Attempt Notes<textarea id="psAttemptNotes" placeholder="What happened at the address?" style="min-height:100px;border:1px solid #cad8d2;border-radius:13px;padding:12px;font:inherit;resize:vertical"></textarea></label>'+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px"><div style="background:#f4f7f6;border-radius:13px;padding:12px"><strong>Date & Time</strong><div id="psAttemptTime" style="margin-top:5px"></div></div><div style="background:#f4f7f6;border-radius:13px;padding:12px"><strong>GPS</strong><div id="psGpsStatus" style="margin-top:5px">Not captured</div></div></div>'+
      '<button id="psCaptureGps" type="button" style="width:100%;margin-top:12px;min-height:50px;border:1px solid #087455;background:#fff;color:#087455;border-radius:13px;font-weight:900">📍 Capture GPS</button>'+
      '<label style="display:block;margin-top:12px"><span style="display:block;font-weight:900;margin-bottom:7px">Photo Evidence <span style="font-weight:400;color:#68756f">(optional)</span></span><input id="psAttemptPhoto" type="file" accept="image/*" capture="environment" style="width:100%;border:1px solid #cad8d2;border-radius:13px;padding:12px"></label>'+
      '<div id="psAttemptMessage" style="margin-top:10px;font-weight:800"></div><button id="psSaveAttempt" type="button" style="width:100%;margin-top:16px;min-height:56px;border:0;background:#087455;color:#fff;border-radius:14px;font-size:17px;font-weight:900">Save Attempt</button></div>';
    document.body.appendChild(wrap);
    let outcome="", coords=null;
    document.getElementById("psAttemptTime").textContent = new Date().toLocaleString();
    const close=()=>wrap.remove();
    document.getElementById("psAttemptClose").onclick=close;
    wrap.addEventListener("click",e=>{if(e.target===wrap)close()});
    document.getElementById("psOutcomes").addEventListener("click",e=>{
      const b=e.target.closest("[data-outcome]"); if(!b)return; outcome=b.dataset.outcome;
      document.querySelectorAll("#psOutcomes [data-outcome]").forEach(x=>{x.style.background="#fff";x.style.color="#17221e"});
      b.style.background="#064f3b";b.style.color="#fff";
    });
    async function showLocationPermissionHelp(message) {
      return new Promise(resolve=>{
        const old=document.getElementById("psLocationHelp");if(old)old.remove();
        const box=document.createElement("div");box.id="psLocationHelp";box.style.cssText="position:fixed;inset:0;z-index:2200;background:rgba(10,20,16,.68);display:flex;align-items:center;justify-content:center;padding:22px";
        box.innerHTML='<div style="background:#fff;width:min(440px,100%);border-radius:20px;padding:24px"><div style="font-size:38px">📍</div><h3 style="font-size:25px;margin:8px 0">Allow Location</h3><p style="line-height:1.5;margin:0 0 18px">'+escapeHtml(message)+'</p><button id="psAllowLocation" style="width:100%;min-height:54px;border:0;border-radius:13px;background:#087455;color:#fff;font-size:16px;font-weight:900">Allow Location</button><button id="psLocationCancel" style="width:100%;min-height:48px;border:0;background:#fff;font-weight:800;margin-top:6px">Not Now</button></div>';
        document.body.appendChild(box);
        document.getElementById("psAllowLocation").onclick=()=>{box.remove();resolve(true)};
        document.getElementById("psLocationCancel").onclick=()=>{box.remove();resolve(false)};
      });
    }
    document.getElementById("psCaptureGps").onclick=async()=>{
      const status=document.getElementById("psGpsStatus");
      if(!navigator.geolocation){status.textContent="GPS unavailable on this device";return}
      // Let the browser geolocation API make the authoritative permission request.
      // Some Android Chrome versions can report a stale Permissions API state.
      status.textContent="Capturing...";
      try{
        coords=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),reject,{enableHighAccuracy:true,timeout:20000,maximumAge:0}));
        status.textContent="Captured • ±"+Math.round(coords.accuracy||0)+" m";
      } catch(firstError) {
        try {
          coords=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),reject,{enableHighAccuracy:false,timeout:15000,maximumAge:60000}));
          status.textContent="Captured • ±"+Math.round(coords.accuracy||0)+" m";
        } catch(error) {
          const messages={1:"Location permission was denied for this site.",2:"Your phone could not determine a location. Turn on Location/GPS and try again.",3:"GPS timed out. Move near a window or outdoors and try again."};
          status.textContent=messages[error?.code]||"Could not capture GPS. Check Chrome location permission and phone Location settings.";
          if(error?.code===1){
            await showLocationPermissionHelp("Chrome denied location access for this site. Check the site controls beside the address and allow Location, then tap Capture GPS again.");
          }
          console.warn("[Process Serve GPS]",{code:error?.code,message:error?.message,secure:window.isSecureContext,origin:window.location.origin});
        }
      }
    };
    document.getElementById("psSaveAttempt").onclick=async()=>{
      const message=document.getElementById("psAttemptMessage"),btn=document.getElementById("psSaveAttempt");
      if(!outcome){message.textContent="Select an attempt outcome.";return}
      if(!coords){message.textContent="GPS is required. Tap Capture GPS before saving this attempt.";return}
      btn.disabled=true;btn.textContent="Saving...";
      try{
        const session=(await client.auth.getSession()).data?.session;if(!session?.user)throw new Error("Your session expired. Please sign in again.");
        const photo=document.getElementById("psAttemptPhoto")?.files?.[0]||null;
        let photoPath=null;
        if(photo){
          if(!["image/jpeg","image/png","image/webp"].includes(photo.type))throw new Error("Photo must be JPG, PNG, or WebP.");
          if(photo.size>10485760)throw new Error("Photo must be smaller than 10 MB.");
          const ext=(photo.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");
          photoPath=serve.id+"/"+Date.now()+"-"+session.user.id+"."+ext;
          const upload=await client.storage.from("process-serve-evidence").upload(photoPath,photo,{cacheControl:"3600",upsert:false,contentType:photo.type});
          if(upload.error)throw upload.error;
        }
        const payload={process_serve_id:serve.id,job_id:delivery.id,attempted_by:session.user.id,outcome,notes:document.getElementById("psAttemptNotes").value.trim()||null,latitude:coords?.latitude??null,longitude:coords?.longitude??null,gps_accuracy_meters:coords?.accuracy??null,photo_path:photoPath};
        const {error}=await client.from("process_serve_attempts").insert(payload);
        if(error){
          if(photoPath)await client.storage.from("process-serve-evidence").remove([photoPath]);
          throw error;
        }
        const served=["served_personal","served_substitute"].includes(outcome);
        await client.from("process_serves").update({serve_status:served?"ros_pending":"attempted",updated_at:new Date().toISOString()}).eq("id",serve.id);
        close();showToast("Service attempt logged.","success");await openDeliveryDetails(delivery.id);
      }catch(err){message.textContent=err.message||"Unable to save attempt.";btn.disabled=false;btn.textContent="Save Attempt";}
    };
  }

  async function openDeliveryDetails(deliveryId) {
    const requestToken = ++state.deliveryDetailsRequestToken;

    elements.deliveryDetailsTitle.textContent = "Delivery Details";
    elements.deliveryDetailsSubtitle.textContent = "Loading delivery...";
    elements.deliveryDetailsBody.innerHTML = `
      <section class="details-card">
        <h4>Delivery</h4>
        <div class="details-card-body">
          <div class="empty" style="min-height:120px;padding:0;place-items:start;text-align:left;">
            <div>
              <div class="empty-title">Loading delivery...</div>
            </div>
          </div>
        </div>
      </section>
    `;
    openModal(elements.deliveryDetailsModal);

    const result = await client
      .from("quotes")
      .select("*")
      .eq("id", deliveryId)
      .maybeSingle();

    if (requestToken !== state.deliveryDetailsRequestToken) {
      return;
    }

    if (result.error || !result.data) {
      renderDeliveryDetailsModal(null, "Delivery not found.");
      return;
    }

    state.selectedDelivery = result.data;
    renderDeliveryDetailsModal(result.data);
  }

  async function requireDispatchAccess() {
    const sessionResult = await client.auth.getSession();
    const session = sessionResult.data?.session || null;
    if (!session?.user) {
      window.location.href = "/index.html";
      return null;
    }

    state.session = session;
    if (elements.staffEmail) {
      elements.staffEmail.textContent = session.user.email || "";
    }

    try {
      const profileResult = await client
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .maybeSingle();

      if (!profileResult.error) {
        state.profile = profileResult.data || null;
      }
    } catch (_error) {
      state.profile = null;
    }

    const role = clean(state.profile?.role);
    if (role && !["admin", "staff", "dispatcher"].includes(role)) {
      window.location.href = "/index.html";
      return null;
    }

    return session;
  }

  async function loadDeliveries() {
    const result = await client
      .from("quotes")
      .select("*")
      .order("created_at", { ascending: false });

    if (result.error) {
      console.error("[Deliveries] query failed", result.error);
      throw result.error;
    }

    const deliveries = result.data || [];
    return deliveries;
  }

  async function loadDrivers() {
    const result = await client
      .from("drivers")
      .select("*")
      .order("full_name", { ascending: true });

    if (result.error) {
      throw result.error;
    }

    return result.data || [];
  }

  function driverCanBeAssigned(driver) {
    return Boolean(driver) && driver.active !== false && driver.is_active !== false && driver.enabled !== false &&
      !["inactive","disabled","deactivated"].includes(clean(driver.status)) &&
      !["inactive","disabled","deactivated"].includes(clean(driver.availability_status));
  }

  function driverSummary(driver) {
    const availability = getDriverAvailability(driver);
    const name = getDriverDisplayName(driver);
    const area = driver.current_area || driver.area || driver.city || "";
    const vehicle = driver.vehicle_type || driver.vehicle_make || driver.vehicle_model || "";
    return {
      id: String(driver.id || ""),
      name,
      availability,
      area,
      vehicle,
      driver
    };
  }

  function sortDrivers(drivers) {
    const order = { available: 0, busy: 1, off_duty: 2 };
    return drivers.slice().sort((left, right) => {
      const group = (order[left.availability] || 99) - (order[right.availability] || 99);
      if (group !== 0) {
        return group;
      }
      return left.name.localeCompare(right.name);
    });
  }

  function renderAssignModal() {
    if (!state.selectedDelivery) {
      return;
    }

    const summary = state.selectedDelivery;
    const activeDrivers = state.drivers.filter(driverCanBeAssigned).map(driverSummary);
    const drivers = sortDrivers(
      activeDrivers.filter(driver => {
        const search = state.assignSearch.trim().toLowerCase();
        const filter = state.assignFilter;
        if (filter !== "all" && driver.availability !== filter) {
          return false;
        }
        if (!search) {
          return true;
        }
        return [driver.name, driver.area, driver.vehicle].filter(Boolean).join(" ").toLowerCase().includes(search);
      })
    );

    elements.assignJobId.value = String(summary.id || "");
    elements.assignDriverSelect.value = state.assignDriverId;
    elements.assignDriverPay.value = state.assignDriverPay;

    elements.assignJobSummary.innerHTML = `
      <div class="assign-summary-grid">
        <div class="assign-summary-row"><strong>Job Number</strong><span class="assign-summary-value">${escapeHtml(summary.job_number || "-")}</span></div>
        <div class="assign-summary-row"><strong>Customer</strong><span class="assign-summary-value">${escapeHtml(summary.customer_name || summary.company_name || "-")}</span></div>
        <div class="assign-summary-row"><strong>Route</strong><span class="assign-summary-value">${escapeHtml([summary.pickup_address, summary.delivery_address].filter(Boolean).join(" → ") || "-")}</span></div>
        <div class="assign-summary-row"><strong>Customer Charge</strong><span class="assign-summary-value" id="assignCustomerCharge">${escapeHtml(formatMoney(getCustomerCharge(summary)))}</span></div>
        <div class="assign-summary-row"><strong>Driver Pay</strong><span class="assign-summary-value"><input id="assignDriverPayInput" type="text" inputmode="decimal" value="${escapeHtml(String(state.assignDriverPay || summary.driver_pay || ""))}" placeholder="0.00"></span></div>
        <div class="assign-summary-row"><strong>Driver %</strong><span class="assign-summary-value" id="assignDriverPercent">-</span></div>
        <div class="assign-summary-row"><strong>Suggested</strong><span class="assign-summary-value mg-assign-pay-presets" role="group" aria-label="Driver pay percentage">${DRIVER_PAY_PRESETS.map(percent => `<button class="action-btn secondary" data-assign-pay-percent="${percent}" type="button" aria-pressed="false" aria-label="${percent}% driver pay${percent === DEFAULT_DRIVER_PAY_PERCENT ? " (default)" : ""}">${percent}%</button>`).join("")}</span></div>
        <div class="assign-summary-row total"><strong>Estimated Margin</strong><span class="assign-summary-value" id="assignEstimatedMargin">-</span></div>
        <div class="assign-summary-row"><strong>Company %</strong><span class="assign-summary-value" id="assignMarginPercent">-</span></div>
        <p id="mgAssignPayWarning" role="status" hidden></p>
      </div>
    `;

    const recommended = activeDrivers.length >= 5 ? (drivers.find(driver => driver.id === String(summary.assigned_driver_id || "")) || drivers.find(driver => driver.availability === "available") || drivers[0] || null) : null;
    elements.assignRecommendedCard.hidden = !recommended;
    elements.assignRecommendedCard.closest(".assign-panel-body")?.classList.toggle("mg-no-recommendation", !recommended);
    const listTitle = elements.assignDriverCards.closest(".assign-list")?.querySelector(".assign-list-title");
    if (listTitle) listTitle.textContent = `Drivers (${drivers.length})`;

    if (recommended) {
      elements.assignRecommendedCard.innerHTML = `
        <div class="details-card">
          <h4>Recommended Driver</h4>
          <div class="details-card-body">
            <div class="details-kv"><strong>Name</strong><span>${escapeHtml(recommended.name)}</span></div>
            <div class="details-kv"><strong>Status</strong><span>${escapeHtml(recommended.availability)}</span></div>
            <div class="details-kv"><strong>Area</strong><span>${escapeHtml(recommended.area || "-")}</span></div>
            <div class="details-kv"><strong>Vehicle</strong><span>${escapeHtml(recommended.vehicle || "-")}</span></div>
            <div class="details-inline-actions">
              <button class="action-btn" type="button" data-pick-driver="${escapeHtml(recommended.id)}">Select Recommended</button>
            </div>
          </div>
        </div>
      `;
    } else {
      elements.assignRecommendedCard.innerHTML = "";
    }

    if (!drivers.length) {
      elements.assignDriverCards.innerHTML = '<div class="empty"><div><div class="empty-title">No drivers found.</div></div></div>';
    } else {
      elements.assignDriverCards.innerHTML = drivers.map(driver => {
      const badgeClass = driver.availability === "available" ? "" : driver.availability === "busy" ? "return" : "stat";
      return `
        <button class="card" type="button" data-pick-driver="${escapeHtml(driver.id)}">
          <div class="card-main">
            <div class="card-topline">
              <span class="badge ${badgeClass}">${escapeHtml(driver.availability.replace("_", " "))}</span>
            </div>
            <div class="customer">${escapeHtml(driver.name)}</div>
            <div class="route">${escapeHtml([driver.area, driver.vehicle].filter(Boolean).join(" • ") || "No extra details")}</div>
          </div>
          <div class="actions">
            <span class="badge">Select</span>
          </div>
        </button>
      `;
    }).join("");
    }

    updateAssignBillingPreview();

    const payInput = document.getElementById("assignDriverPayInput");
    if (payInput) {
      toCurrencyDisplayValue(payInput);

      payInput.addEventListener("focus", () => {
        toCurrencyEditValue(payInput);
      });

      payInput.addEventListener("input", () => {
        state.assignDriverPay = String(payInput.value || "");
        updateAssignBillingPreview();
      });

      payInput.addEventListener("blur", () => {
        const value = toCurrencyDisplayValue(payInput);
        state.assignDriverPay = value == null ? "" : String(value);
        updateAssignBillingPreview();
      });
    }

    elements.assignJobSummary.querySelectorAll("[data-assign-pay-percent]").forEach(button => {
      button.addEventListener("click", () => {
        const percent = Number(button.dataset.assignPayPercent);
        if (!DRIVER_PAY_PRESETS.includes(percent)) return;
        const customerCharge = getCustomerCharge(summary);
        if (customerCharge <= 0) return;
        const suggestedDriverPay = getSuggestedDriverPay(customerCharge, percent);
        state.assignDriverPay = String(suggestedDriverPay);
        elements.assignDriverPay.value = state.assignDriverPay;
        if (payInput) {
          payInput.value = String(suggestedDriverPay);
          toCurrencyDisplayValue(payInput);
        }
        updateAssignBillingPreview();
      });
    });
  }

  async function openAssignModal(delivery) {
    state.selectedDelivery = delivery;
    state.assignDriverId = String(delivery.assigned_driver_id || "");
    const savedDriverPay = Number(delivery.driver_pay ?? "");
    const customerCharge = getCustomerCharge(delivery);
    const suggestedDriverPay = getSuggestedDriverPay(customerCharge, DEFAULT_DRIVER_PAY_PERCENT, delivery.vehicle_type);
    const staleUnassignedPay = !delivery.assigned_driver_id && customerCharge > 0 && savedDriverPay > customerCharge;
    state.assignDriverPay = delivery.driver_pay != null && String(delivery.driver_pay).trim() !== "" && Number.isFinite(savedDriverPay) && savedDriverPay > 0 && !staleUnassignedPay
      ? String(roundMoney(savedDriverPay))
      : String(suggestedDriverPay);
    state.assignSearch = "";
    state.assignFilter = "all";

    if (elements.assignDriverSearch) {
      elements.assignDriverSearch.value = "";
    }
    if (elements.assignDriverFilter) {
      elements.assignDriverFilter.value = "all";
    }

    // Refresh the roster each time so the recommendation threshold follows current active drivers.
    try {
      state.drivers = await loadDrivers();
    } catch (error) {
      showToast(error.message || "Unable to load drivers", "error");
      return;
    }

    renderAssignModal();
    openModal(elements.assignModal);
  }

  async function saveAssignment() {
    const driverId = String(state.assignDriverId || elements.assignDriverSelect.value || "").trim();
    await assignDriverToDelivery(driverId, null);
  }

  function resolveSelectedDeliveryForAssignment() {
    const selectedId = String(state.selectedDelivery?.id || elements.assignJobId?.value || "").trim();
    if (!selectedId) {
      return null;
    }

    return state.deliveries.find(item => String(item.id || "") === selectedId)
      || state.selectedDelivery
      || null;
  }

  function setAssignButtonsState(assigning, triggerButton) {
    const assignButtons = elements.assignModal.querySelectorAll("[data-pick-driver]");
    assignButtons.forEach(button => {
      button.disabled = assigning;
    });

    if (elements.assignSubmitBtn) {
      elements.assignSubmitBtn.disabled = assigning;
      elements.assignSubmitBtn.textContent = assigning ? "Assigning..." : "Assign Driver";
    }

    if (elements.assignConfirmBtn) {
      elements.assignConfirmBtn.disabled = assigning;
      elements.assignConfirmBtn.textContent = assigning ? "Assigning..." : "Confirm Assignment";
    }

    if (triggerButton) {
      triggerButton.textContent = assigning ? "Assigning..." : (triggerButton.dataset.originalLabel || triggerButton.textContent);
    }
  }

  async function assignDriverToDelivery(driverId, triggerButton) {
    if (state.isAssigning) {
      return;
    }

    const delivery = resolveSelectedDeliveryForAssignment();
    const selectedDriverId = String(driverId || "").trim();
    const payInput = document.getElementById("assignDriverPayInput");
    const payValue = String(payInput?.value || state.assignDriverPay || elements.assignDriverPay.value || "").trim();

    console.log("[MG Assign] delivery id:", String(delivery?.id || ""));
    console.log("[MG Assign] driver clicked:", selectedDriverId);
    console.log("[MG Assign] driver pay:", payValue);

    if (!delivery?.id) {
      showToast("Unable to assign driver.", "error");
      return;
    }

    if (!selectedDriverId) {
      showToast("Select a driver first.", "error");
      return;
    }

    const driverPay = parseCurrencyAmount(payValue);
    if (payValue === "" || driverPay === null || driverPay < 0) {
      showToast("Enter a valid driver pay amount.", "error");
      return;
    }

    // Recheck the driver before assigning, including changes made in another dispatch tab.
    const currentDriver = await client.from("drivers").select("*").eq("id",selectedDriverId).maybeSingle();
    if(currentDriver.error || !driverCanBeAssigned(currentDriver.data)){
      showToast("Driver is inactive or unavailable for assignment. Refresh the driver list.","error");return;
    }
    if (state.isAssigning) return;
    const latest = await client.from("quotes").select("id,approved_price,customer_charge,driver_pay,assigned_driver_id,status,payment_status").eq("id",delivery.id).maybeSingle();
    if (latest.error || !latest.data || getCustomerCharge(latest.data) !== getCustomerCharge(delivery) || String(latest.data.assigned_driver_id||"") !== String(delivery.assigned_driver_id||"") || String(latest.data.status||"") !== String(delivery.status||"") || String(latest.data.payment_status||"") !== String(delivery.payment_status||"") || Number(latest.data.driver_pay??0) !== Number(delivery.driver_pay??0)) { showToast("Job changed. Reopen delivery before assigning.","error"); return; }
    if (state.isAssigning) return;
    const charge = getCustomerCharge(latest.data);
    const loss = driverPay > charge;
    const confirmed = window.confirm(loss ? `Driver pay ${formatMoney(driverPay)} exceeds customer charge ${formatMoney(charge)} by ${formatMoney(driverPay-charge)}. Assign this job at a loss?` : `Assign ${delivery.job_number || "this delivery"} to the selected driver at ${formatMoney(driverPay)}?`);
    if (!confirmed) {
      return;
    }

    state.isAssigning = true;
    state.assignDriverId = selectedDriverId;
    state.assignDriverPay = payValue;

    if (triggerButton) {
      triggerButton.dataset.originalLabel = triggerButton.dataset.originalLabel || triggerButton.textContent;
    }

    setAssignButtonsState(true, triggerButton);

    try {
      const result = await client
        .from("quotes")
        .update({
          assigned_driver_id: selectedDriverId,
          driver_pay: driverPay,
          status: "assigned",
          driver_acceptance_status: "pending",
          driver_workflow_status: "assigned",
          driver_accepted_at: null,
          driver_rejected_at: null
        })
        .eq("id", delivery.id)
        .select("*")
        .maybeSingle();

      if (result.error) {
        throw result.error;
      }

      closeModal(elements.assignModal);
      showToast("Driver assigned successfully.", "success");
      await refreshDeliveries({ keepSelection: delivery.id });
      await openDeliveryDetails(delivery.id);
    } catch (error) {
      console.error("[MG Assign] assignment update failed", error);
      showToast("Unable to assign driver.", "error");
    } finally {
      state.isAssigning = false;
      setAssignButtonsState(false, triggerButton);
    }
  }

  function openUnassignProblemDialog(delivery) {
    const assigned = Boolean(String(delivery.assigned_driver_id || "").trim());
    const started = isInTransit(delivery) || Boolean(delivery.picked_up_at);
    const completedOrCancelled = isComplete(delivery) || isCancelled(delivery);
    const dialog = document.createElement("div");
    dialog.className = "mg-job-action-backdrop";
    dialog.innerHTML = `
      <section class="mg-job-action-dialog" role="dialog" aria-modal="true" aria-labelledby="mgJobActionTitle">
        <button type="button" class="mg-job-action-close" aria-label="Close">×</button>
        <h3 id="mgJobActionTitle">Manage Job</h3>
        <p class="mg-job-action-summary"><strong>${escapeHtml(delivery.job_number || "This job")}</strong> · ${assigned ? "Assigned to a driver" : "Not currently assigned"}</p>
        ${started ? '<p class="mg-job-action-warning">Unassigning removes this driver from the driver portal. The job and its route history stay in dispatch so you can review or edit it.</p>' : ""}
        <div class="mg-job-action-options">
          ${(!assigned&&!started&&!completedOrCancelled&&!["paid","refunded","partially_refunded","account_billing","test","test_job"].includes(clean(delivery.payment_status))) ? '<button type="button" class="action-btn secondary" data-job-action="reschedule">Reschedule &amp; Send Offer</button>' : ""}
          ${assigned && !delivery.master_contractor_offer_id ? '<button type="button" class="action-btn secondary" data-job-action="unassign">Unassign Driver</button>' : ""}
          ${hasJobManagementOptions(delivery) ? '<button type="button" class="action-btn secondary" data-job-action="problem">Report a Problem</button>' : ""}
          ${canCancelDelivery(delivery) && !delivery.master_contractor_offer_id ? '<button type="button" class="action-btn danger-btn" data-job-action="cancel-notify">Cancel &amp; Notify Customer</button>' : ""}
          ${canRefundPayment(delivery) && (!delivery.master_contractor_offer_id || isCancelled(delivery) || isComplete(delivery)) ? '<button type="button" class="action-btn danger-btn" data-job-action="refund">Issue Refund</button>' : ""}
          ${canReconcileRefund(delivery) ? '<button type="button" class="action-btn secondary" data-job-action="reconcile-refund">Verify Existing Stripe Refund</button>' : ""}
          ${canRetryCancellationEmail(delivery) ? '<button type="button" class="action-btn danger-btn" data-job-action="retry-cancellation-email">Retry Cancellation Email</button>' : ""}
          ${hasJobManagementOptions(delivery) ? '<button type="button" class="action-btn danger-btn" data-job-action="delete-test">Remove Test Job</button>' : ""}
          <button type="button" class="action-btn secondary" data-job-action="back">Go Back</button>
        </div>
        <div class="mg-job-action-error" role="alert"></div>
      </section>`;
    const styleId = "mg-job-action-dialog-style";
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `
        .mg-job-action-backdrop{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;padding:18px;background:rgba(9,3,19,.78);backdrop-filter:blur(5px)}
        .mg-job-action-dialog{position:relative;width:min(520px,100%);max-height:90vh;overflow:auto;padding:28px;border:1px solid #f02aa7;border-radius:22px;background:linear-gradient(145deg,rgba(47,13,76,.98),rgba(22,7,39,.99));box-shadow:0 0 28px rgba(239,32,167,.28);color:#fff}
        .mg-job-action-dialog h3{margin:0 40px 10px 0;color:#fff;font-size:1.25rem}
        .mg-job-action-summary,.mg-job-action-warning{color:#fff;line-height:1.5}
        .mg-job-action-warning{padding:12px 14px;border:1px solid #f27d55;border-radius:12px;background:rgba(255,126,72,.12)}
        .mg-job-action-close{position:absolute;top:12px;right:12px;width:38px;height:38px;border:1px solid #ed39b5;border-radius:12px;background:rgba(217,22,161,.22);color:#fff;font-size:24px;cursor:pointer}
        .mg-job-action-options{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
        .mg-job-action-options .action-btn{min-height:44px}
        .mg-job-action-error{min-height:20px;margin-top:12px;color:#ffb6cf}
      `;
      document.head.appendChild(style);
    }
    document.body.appendChild(dialog);
    window.MGStopStatus?.mountOverrides(dialog, delivery);
    const close = () => dialog.remove();
    dialog.querySelector(".mg-job-action-close").addEventListener("click", close);
    dialog.addEventListener("click", event => { if (event.target === dialog) close(); });
    dialog.querySelector('[data-job-action="back"]').addEventListener("click", close);
    const err = dialog.querySelector(".mg-job-action-error");
    dialog.querySelector('[data-job-action="reschedule"]')?.addEventListener("click",()=>{if(!window.MGReschedule){err.textContent="Refresh to load the offer editor.";return;}close();window.MGReschedule.open(delivery);});
    dialog.querySelector('[data-job-action="cancel-notify"]')?.addEventListener("click", () => {
      // Open the existing reason-and-confirmation form, never cancel directly.
      if (!canCancelDelivery(delivery)) return;
      if (!String(delivery.customer_email || "").trim()) {
        err.textContent = "Add the verified customer email to the job before cancelling and notifying.";
        return;
      }
      close();
      openCancelNotificationModal(delivery);
    });
    dialog.querySelector('[data-job-action="refund"]')?.addEventListener("click", () => {
      if (!canRefundPayment(delivery)) return;
      close();
      issuePaymentRefund(delivery).catch(error => showToast(error.message || "Unable to issue refund.", "error"));
    });
    dialog.querySelector('[data-job-action="reconcile-refund"]')?.addEventListener("click", () => {
      close();
      issuePaymentRefund(delivery,true).catch(error => showToast(error.message || "Unable to reconcile refund.", "error"));
    });
    dialog.querySelector('[data-job-action="retry-cancellation-email"]')?.addEventListener("click", () => {
      if (!canRetryCancellationEmail(delivery)) return;
      if (!String(delivery.customer_email || "").trim()) {
        err.textContent = "Add the verified customer email before retrying.";
        return;
      }
      close();
      openCancelNotificationModal(delivery, true);
    });
    const problemButton = dialog.querySelector('[data-job-action="problem"]');
    problemButton?.addEventListener("click", () => {
      const form = document.createElement("form");
      form.innerHTML = `
        <label for="mgProblemType">What needs dispatch attention?</label>
        <select id="mgProblemType" required>
          <option value="">Choose an issue…</option>
          <option>Driver issue</option><option>Pickup problem</option><option>Delivery problem</option>
          <option>Customer unavailable</option><option>Delay or schedule issue</option><option>Other</option>
        </select>
        <label for="mgProblemNote">Notes for dispatch</label>
        <textarea id="mgProblemNote" rows="3" maxlength="1200" placeholder="Add details and what has happened so far…" required></textarea>
        <div class="mg-job-action-options">
          <button type="button" class="action-btn secondary" data-problem-back>Back</button>
          <button type="submit" class="action-btn secondary">Save Problem</button>
        </div>`;
      form.querySelectorAll("label").forEach(label => { label.style.cssText = "display:block;margin:12px 0 6px;color:#fff;font-weight:700"; });
      form.querySelectorAll("select,textarea").forEach(input => { input.style.cssText = "box-sizing:border-box;width:100%;padding:12px;border:1px solid #d93cbd;border-radius:10px;background:#210d38;color:#fff;font:inherit"; });
      dialog.querySelector(".mg-job-action-options").replaceWith(form);
      form.querySelector("[data-problem-back]").addEventListener("click", close);
      form.addEventListener("submit", async event => {
        event.preventDefault();
        err.textContent = "";
        const category = form.querySelector("#mgProblemType").value;
        const note = form.querySelector("#mgProblemNote").value.trim();
        if (!category || !note) { err.textContent = "Choose an issue and add a dispatch note."; return; }
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true; submit.textContent = "Saving…";
        try {
          const stamp = new Intl.DateTimeFormat("en-US", { dateStyle:"medium", timeStyle:"short" }).format(new Date());
          const entry = `[DISPATCH PROBLEM] ${stamp} · ${category}: ${note}`;
          const prior = String(delivery.internal_dispatch_notes || "").trim();
          const combined = [prior, entry].filter(Boolean).join("\n").slice(-6000);
          const result = await client.from("quotes").update({ internal_dispatch_notes: combined }).eq("id", delivery.id).select("*").maybeSingle();
          if (result.error) throw result.error;
          close();
          showToast("Problem flagged for dispatch. The job and driver assignment were left unchanged.", "success");
          await refreshDeliveries({ keepSelection: delivery.id });
        } catch (error) {
          err.textContent = error.message || "Unable to save the problem report.";
          submit.disabled = false; submit.textContent = "Save Problem";
        }
      });
      form.querySelector("#mgProblemType").focus();
    });
    const unassignButton = dialog.querySelector('[data-job-action="unassign"]');
    const deleteTestButton = dialog.querySelector('[data-job-action="delete-test"]');
    deleteTestButton?.addEventListener("click", async () => {
      const jobNumber = String(delivery.job_number || "").trim();
      if (!jobNumber) { err.textContent = "Missing job number."; return; }
      const typed = window.prompt("TEST JOB ONLY: Remove "+jobNumber+" from normal operations? Its original record will be retained. No refund or customer notification will be sent. Type YES to continue:");
      if (typed === null) return;
      if (typed.trim().toUpperCase() !== "YES") { err.textContent = "Type YES to confirm. Nothing was removed."; return; }
      deleteTestButton.disabled = true; deleteTestButton.textContent = "Removing…";
      try {
        const result = await client.rpc("archive_test_job",{p_job_id:delivery.id,p_confirmation:"YES"});
        if (result.error) throw result.error;
        if (!result.data?.ok) throw new Error("No job was archived.");
        close();
        closeModal(elements.deliveryDetailsModal);
        state.selectedDelivery = null;
        showToast("Test job "+jobNumber+" removed from operations.","success");
        await refreshDeliveries();
      } catch (error) {
        err.textContent = error.message || "Unable to remove test job.";
        deleteTestButton.disabled = false; deleteTestButton.textContent = "Remove Test Job";
      }
    });

    if (unassignButton) unassignButton.addEventListener("click", async () => {
      if (requiresUnpricedCustomReview(delivery)) {
        err.textContent = "Approve the final price and verify the route before returning this job to the ready pool.";
        return;
      }
      if (!window.confirm(`Unassign ${delivery.job_number || "this job"} from its driver? Dispatch will keep the job and its route history.`)) return;
      unassignButton.disabled = true; unassignButton.textContent = "Updating…";
      try {
        const keepOperationalStatus = started || completedOrCancelled;
        const audit = `[DISPATCH UNASSIGNED] ${new Intl.DateTimeFormat("en-US", { dateStyle:"medium", timeStyle:"short" }).format(new Date())} · Driver removed by dispatch; prior workflow: ${String(delivery.driver_workflow_status || "not recorded")}.`;
        const notes = [String(delivery.internal_dispatch_notes || "").trim(), audit].filter(Boolean).join("\\n").slice(-6000);
        const result = await client.from("quotes").update({
          status: keepOperationalStatus ? delivery.status : "ready",
          assigned_driver_id: null,
          driver_pay: null,
          driver_acceptance_status: "pending",
          driver_workflow_status: "unassigned",
          driver_accepted_at: null,
          driver_rejected_at: null,
          internal_dispatch_notes: notes
        }).eq("id", delivery.id).select("*").maybeSingle();
        if (result.error) throw result.error;
        close();
        showToast(keepOperationalStatus ? "Driver removed. Job and route status remain visible in dispatch." : "Driver removed. Job returned to Ready to Assign.", "success");
        await refreshDeliveries({ keepSelection: delivery.id });
      } catch (error) {
        err.textContent = error.message || "Unable to return this job to Ready.";
        unassignButton.disabled = false; unassignButton.textContent = "Return to Ready to Assign";
      }
    });
  }

  async function markReady(deliveryId) {
    const delivery = state.deliveries.find(item => String(item.id) === String(deliveryId));
    if (!delivery) {
      return;
    }

    if (requiresUnpricedCustomReview(delivery)) throw new Error("Dispatch must verify the route and explicitly approve the final price before releasing this job.");
    const confirmed = window.confirm(`Mark ${delivery.job_number || "this delivery"} as Ready to Dispatch?`);
    if (!confirmed) {
      return;
    }

    const result = await client
      .from("quotes")
      .update({ status: "ready" })
      .eq("id", deliveryId)
      .select("*")
      .maybeSingle();

    if (result.error) {
      throw result.error;
    }

    showToast("Delivery moved to Ready to Dispatch.", "success");
    await refreshDeliveries({ keepSelection: deliveryId });
  }

  async function markPaid(deliveryId) {
    const delivery = state.deliveries.find(item => String(item.id) === String(deliveryId));
    if (!delivery) {
      return;
    }

    if (requiresUnpricedCustomReview(delivery)) throw new Error("Dispatch must explicitly approve the final price before recording payment.");
    const confirmed = window.confirm(`Confirm payment has been received for ${delivery.job_number || "this delivery"}?`);
    if (!confirmed) {
      return;
    }

    const result = await client
      .from("quotes")
      .update({ payment_status: "paid", status: "ready" })
      .eq("id", deliveryId)
      .select("*")
      .maybeSingle();

    if (result.error) {
      throw result.error;
    }

    showToast("Payment marked as received.", "success");
    await refreshDeliveries({ keepSelection: deliveryId });
  }

  function openCancelNotificationModal(delivery, resendOnly = false) {
    if (!delivery) return;
    document.getElementById("mgCancelNotificationModal")?.remove();
    const customerEmail = String(delivery.customer_email || "").trim();
    if (!customerEmail) {
      showToast("Add the verified customer email to the job before cancelling and notifying.", "error");
      return;
    }
    if (!document.getElementById("mgCancelNotificationStyles")) {
      const styles = document.createElement("style");
      styles.id = "mgCancelNotificationStyles";
      styles.textContent = ".mg-cancel-backdrop{position:fixed;inset:0;z-index:6000;background:rgba(8,0,22,.82);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto}.mg-cancel-panel{background:linear-gradient(145deg,rgba(35,10,57,.99),rgba(20,5,38,.99));color:#fff8ff;width:min(520px,100%);max-height:calc(100vh - 32px);overflow-y:auto;border:1px solid rgba(255,67,179,.78);border-radius:18px;padding:25px;box-shadow:0 22px 60px rgba(4,0,18,.62),0 0 26px rgba(255,42,166,.18)}.mg-cancel-panel h3{font-size:1.45rem;margin:0 0 10px;color:#fff8ff}.mg-cancel-panel p{line-height:1.45;color:#fff8ff}.mg-cancel-panel label{display:block;font-size:.91rem;font-weight:700;margin:15px 0 5px;color:#fff8ff}.mg-cancel-panel input:not([type=checkbox]),.mg-cancel-panel select{width:100%;min-height:45px;padding:10px;border:1px solid rgba(196,119,231,.78);border-radius:9px;font-size:1rem;background:rgba(20,7,43,.98);color:#fff8ff}.mg-cancel-panel select option{background:#210b36;color:#fff8ff}.mg-cancel-panel .mg-cancel-verify{display:flex;gap:10px;align-items:flex-start;font-weight:500}.mg-cancel-panel .mg-cancel-verify input{margin-top:4px;flex:none}.mg-cancel-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:22px}.mg-cancel-actions button{flex:1;min-height:45px}.mg-cancel-error{color:#ff9caa;font-weight:700;margin-top:12px}.mg-cancel-target{background:rgba(64,20,91,.48);color:#fff8ff;border:1px solid rgba(190,89,224,.48);padding:12px;border-radius:12px;overflow-wrap:anywhere}.mg-cancel-panel .mg-cancel-note{font-size:.85rem;color:#d5c2e6}";
      document.head.appendChild(styles);
    }
    const jobNumber = String(delivery.job_number || "");
    const panel = document.createElement("div");
    panel.id = "mgCancelNotificationModal";
    panel.className = "mg-cancel-backdrop";
    panel.innerHTML = `
      <form class="mg-cancel-panel" role="dialog" aria-modal="true" aria-labelledby="mgCancelTitle">
        <h3 id="mgCancelTitle">${resendOnly ? "Retry cancellation email" : "Cancel delivery & notify customer"}</h3>
        <p class="mg-cancel-target"><strong>Job:</strong> ${escapeHtml(jobNumber)}<br><strong>Customer:</strong> ${escapeHtml(delivery.customer_name || "Not provided")}<br><strong>Phone:</strong> ${escapeHtml(delivery.customer_phone || "Not provided")}<br><strong>Email on file:</strong> ${escapeHtml(customerEmail)}</p>
        ${resendOnly ? '<p>Dispatch recorded this cancellation, but the email did not send. Verify the recipient before retrying.</p>' : `
        <label for="mgCancelReason">Why can't MG Express complete this delivery?</label>
        <select id="mgCancelReason" required>
          <option value="">Select a reason…</option>
          <option value="out_of_service_area">Outside our service area</option>
          <option value="no_driver_available">No driver available</option>
          <option value="schedule_unavailable">Cannot meet requested schedule</option>
          <option value="address_cannot_be_verified">Address could not be verified</option>
          <option value="vehicle_unavailable">Required vehicle unavailable</option>
          <option value="unable_to_accommodate">Unable to accommodate request</option>
        </select>`}
        <label class="mg-cancel-verify"><input id="mgCancelVerified" type="checkbox" required /><span>I reviewed this order and confirm I want to ${resendOnly ? "resend the cancellation email" : "cancel this delivery and email the customer"} at the address on file.</span></label>
        <p class="mg-cancel-note">This sends an email to the address saved on the job. It does not send a text. Paid or already-assigned jobs must be resolved before cancellation.</p>
        <div class="mg-cancel-actions">
          <button type="button" class="action-btn secondary" data-cancel-dismiss>Go Back</button>
          <button type="submit" class="action-btn danger-btn" id="mgCancelConfirm">${resendOnly ? "Resend Email" : "Cancel Job & Send Email"}</button>
        </div>
        <div class="mg-cancel-error" id="mgCancelError" role="alert"></div>
      </form>`;
    document.body.appendChild(panel);
    const form = panel.querySelector("form");
    const errorBox = panel.querySelector("#mgCancelError");
    const button = panel.querySelector("#mgCancelConfirm");
    const dismiss = () => panel.remove();
    panel.querySelector("[data-cancel-dismiss]").addEventListener("click", dismiss);
    panel.addEventListener("click", event => { if (event.target === panel) dismiss(); });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      errorBox.textContent = "";
      if (!panel.querySelector("#mgCancelVerified").checked) {
        errorBox.textContent = "Please check the confirmation box before continuing.";
        return;
      }
      if (!resendOnly && !panel.querySelector("#mgCancelReason").value) {
        errorBox.textContent = "Please select a cancellation reason.";
        return;
      }
      button.disabled = true;
      button.textContent = "Processing…";
      try {
        const response = await fetch("/api/cancel-delivery-notify", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + await dispatchAccessToken() },
          body: JSON.stringify({
            quote_id: delivery.id,
            confirm_customer_verified: panel.querySelector("#mgCancelVerified").checked,
            reason: resendOnly ? undefined : panel.querySelector("#mgCancelReason").value,
            resend_only: resendOnly
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Cancellation request failed.");
        dismiss();
        showToast(data.message || "Cancellation saved.", data.email_sent ? "success" : "error");
        await refreshDeliveries({ keepSelection: delivery.id });
        await openDeliveryDetails(delivery.id);
      } catch (error) {
        errorBox.textContent = error.message || "Unable to cancel delivery.";
      } finally {
        button.disabled = false;
        button.textContent = resendOnly ? "Resend Email" : "Cancel Job & Send Email";
      }
    });
    (panel.querySelector("#mgCancelReason") || panel.querySelector("#mgCancelVerified"))?.focus();
  }

  function openBol(deliveryId) {
    const id = String(deliveryId || "").trim();
    if (!id) {
      showToast("Unable to open BOL: missing delivery id.", "error");
      return;
    }

    window.open(`/bol.html?id=${encodeURIComponent(id)}`, "_blank");
  }

  function openInvoice(deliveryId) {
    const id = String(deliveryId || "").trim();
    if (!id) {
      showToast("Unable to open invoice: missing delivery id.", "error");
      return;
    }

    window.open(`/invoice.html?id=${encodeURIComponent(id)}`, "_blank");
  }

  async function dispatchAccessToken() {
    const result = await client.auth.getSession();
    const token = result?.data?.session?.access_token;
    if (!token) throw new Error("Please sign in again to continue.");
    return token;
  }

  function validStripeCheckoutUrl(value) {
    try { const url = new URL(String(value || "")); return url.protocol === "https:" && url.hostname === "checkout.stripe.com" ? url.toString() : ""; } catch (_error) { return ""; }
  }

  async function postPaymentLink(payload) {
    const response = await fetch("/api/send-payment-link", {
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+await dispatchAccessToken()},
      body:JSON.stringify(payload)
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok || !data.ok) throw new Error(data.error || "Unable to prepare the payment link.");
    return data;
  }

  async function approveSendPayment(delivery, button) {
    const action = quotePaymentAction(delivery);
    if (!action || state.readOnlyDetails) return;
    if (action === "approve") {
      const proposed = Number(delivery.preliminary_quote_amount);
      const value = window.prompt(
        "Review the pickup and delivery addresses, mileage and availability. Enter the FINAL approved customer price (USD):",
        Number.isFinite(proposed) && proposed > 0 ? proposed.toFixed(2) : ""
      );
      if (value === null) return;
      const amount = Number(String(value).trim().replace(/[$,]/g,""));
      if (!Number.isFinite(amount) || amount < 0.01 || amount > 100000 || Math.abs(amount*100-Math.round(amount*100))>0.00001) throw new Error("Enter a valid price from $0.01 to $100,000, with no more than two decimal places.");
      if (!window.confirm("Confirm route and approve " + formatMoney(amount) + " for " + (delivery.job_number || "this job") + "? Nothing is sent yet; choose how to deliver the Stripe link next.")) return;
      const original = button?.textContent;
      if (button) { button.disabled=true; button.textContent="Approving…"; }
      try {
        // Approve the price and prepare the Stripe Checkout without messaging anyone.
        await postPaymentLink({ quote_id: delivery.id, mode:"link", final_amount: amount });
        showToast("Price approved. Choose how to send the Stripe link.", "success");
        await refreshDeliveries({keepSelection:delivery.id});
      } catch (error) {
        await refreshDeliveries({keepSelection:delivery.id});
        throw error;
      } finally {
        if (button) { button.disabled=false; button.textContent=original; }
      }
      const fresh = (state.deliveries || []).find(row => String(row.id) === String(delivery.id)) || { ...delivery, approved_price: amount, customer_charge: amount, payment_status: "waiting_payment", status: "waiting_payment" };
      openPaymentPanel(fresh, true);
      return;
    }
    openPaymentPanel(delivery);
  }

  function openPaymentPanel(delivery, forceOpen = false) {
    const panel = elements.deliveryDetailsBody?.querySelector('[data-pay-panel="' + CSS.escape(String(delivery.id)) + '"]');
    if (!panel || state.readOnlyDetails) return;
    const toggle = elements.deliveryDetailsBody.querySelector(".mg-pay-toggle");
    if (panel.dataset.busy === "1") return;
    if (!panel.hidden) {
      if (!forceOpen) { panel.hidden = true; toggle?.setAttribute("aria-expanded", "false"); }
      return;
    }
    if (panel.dataset.initialized === "1") {
      panel.hidden = false;
      toggle?.setAttribute("aria-expanded", "true");
      return;
    }
    const email = String(delivery.customer_email || "").trim();
    const phone = String(delivery.customer_phone || "").trim();
    const amount = Number(delivery.approved_price);
    panel.innerHTML = `
      <div class="mg-pay-action-grid">
        <button class="action-btn secondary" type="button" data-pay-send="email" ${email ? "" : "disabled"}>Email customer</button>
        <button class="action-btn secondary" type="button" data-pay-send="text" ${phone ? "" : "disabled"}>Text customer</button>
        <button class="action-btn secondary" type="button" data-pay-reveal="email" aria-expanded="false" aria-controls="mgPayAlternateEmail">Alternate email</button>
        <button class="action-btn secondary" type="button" data-pay-reveal="phone" aria-expanded="false" aria-controls="mgPayAlternatePhone">Alternate mobile</button>
      </div>
      <div id="mgPayAlternateEmail" class="mg-pay-alternate" hidden>
        <label class="mg-pay-resend-label" for="mgPayAltEmail">Alternate email</label>
        <div class="mg-pay-resend-row"><input id="mgPayAltEmail" type="email" inputmode="email" autocomplete="off" placeholder="billing@company.com"><button class="action-btn secondary" type="button" data-pay-send="alt-email">Send</button></div>
      </div>
      <div id="mgPayAlternatePhone" class="mg-pay-alternate" hidden>
        <label class="mg-pay-resend-label" for="mgPayAltPhone">Alternate mobile (SMS)</label>
        <div class="mg-pay-resend-row"><input id="mgPayAltPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="(303) 555-0100"><button class="action-btn secondary" type="button" data-pay-send="alt-text">Text</button></div>
      </div>
      <div class="mg-pay-resend-row"><button class="action-btn secondary" type="button" data-pay-send="copy">Copy payment link</button></div>
      <div class="mg-pay-resend-url" hidden></div>`;
    panel.dataset.initialized = "1";
    panel.hidden = false;
    toggle?.setAttribute("aria-expanded", "true");
    panel.querySelectorAll(".mg-pay-alternate input").forEach(input => {
      // The shared legacy page theme uses important rules; scope the final override to these two inputs.
      const styles = {"background":"#111720","background-image":"none","border":"1px solid #34536b","color":"#f5faff","-webkit-text-fill-color":"#f5faff","box-shadow":"none","filter":"none","text-shadow":"none"};
      for (const [key,value] of Object.entries(styles)) input.style.setProperty(key,value,"important");
    });
    panel.querySelectorAll("[data-pay-reveal]").forEach(btn => btn.addEventListener("click", () => {
      if (panel.dataset.busy === "1") return;
      const target = panel.querySelector("#" + btn.getAttribute("aria-controls"));
      if (!target) return;
      const show = target.hidden;
      panel.querySelectorAll(".mg-pay-alternate").forEach(node => { node.hidden = true; });
      panel.querySelectorAll("[data-pay-reveal]").forEach(node => node.setAttribute("aria-expanded","false"));
      if (show) {
        target.hidden = false;
        btn.setAttribute("aria-expanded","true");
        target.querySelector("input")?.focus();
      }
    }));
    panel.querySelectorAll("[data-pay-send]").forEach(btn => btn.addEventListener("click", () => {
      runPaymentPanelAction(delivery, btn.getAttribute("data-pay-send"), btn, panel).catch(error => showToast(error.message || "Unable to send payment link.", "error"));
    }));
  }

  async function runPaymentPanelAction(delivery, kind, button, panel) {
    if (panel.dataset.busy === "1" || state.readOnlyDetails) return;
    const amount = Number(delivery.approved_price);
    if (!(amount > 0)) throw new Error("Approve a final price first.");
    const payload = { quote_id: delivery.id, final_amount: amount.toFixed(2), expected_approved_amount: amount.toFixed(2) };
    let target = "";
    if (kind === "email") { payload.mode = "email"; target = delivery.customer_email; }
    else if (kind === "text") { payload.mode = "text"; target = delivery.customer_phone; }
    else if (kind === "alt-email") {
      const value = String(panel.querySelector("#mgPayAltEmail")?.value || "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("Enter a valid alternate email.");
      payload.mode = "email"; payload.recipient_email = value; target = value;
    } else if (kind === "alt-text") {
      const value = String(panel.querySelector("#mgPayAltPhone")?.value || "").trim();
      if (value.replace(/\D/g,"").length < 10) throw new Error("Enter a valid alternate mobile number.");
      payload.mode = "text"; payload.recipient_phone = value; target = value;
    } else if (kind === "copy") { payload.mode = "link"; }
    else return;
    if (payload.mode !== "link" && !window.confirm("Send the " + formatMoney(amount) + " Stripe payment link for " + (delivery.job_number || "this job") + " by " + (payload.mode === "text" ? "text" : "email") + " to " + target + "?")) return;
    const buttons = panel.querySelectorAll("[data-pay-send], [data-pay-reveal]");
    panel.dataset.busy = "1";
    const toggle = elements.deliveryDetailsBody?.querySelector(".mg-pay-toggle");
    if (toggle) toggle.disabled = true;
    buttons.forEach(btn => { btn.disabled = true; });
    const original = button.textContent;
    button.textContent = payload.mode === "link" ? "Preparing…" : "Sending…";
    try {
      const data = await postPaymentLink(payload);
      const url = validStripeCheckoutUrl(data.checkout_url);
      if (payload.mode === "link") {
        if (!url) throw new Error(data.dry_run ? "Preview mode: no live Stripe link exists to copy." : "Stripe did not return a checkout link.");
        const urlBox = panel.querySelector(".mg-pay-resend-url");
        if (urlBox) { urlBox.textContent = url; urlBox.hidden = false; }
        try { await navigator.clipboard.writeText(url); showToast("Stripe checkout link copied" + (data.reused ? " (existing open link)." : "."), "success"); }
        catch (_error) { showToast("Copy blocked on this device. Select the Stripe link shown below.", "error"); }
        return;
      }
      if (data.sent) showToast("Stripe link sent by " + data.sent_via.join(" + ") + (data.reused ? " (same open link)." : ".") + " Waiting for customer payment.", "success");
      else showToast((data.errors || []).join(" ") || "Nothing was sent.", "error");
    } finally {
      delete panel.dataset.busy;
      if (toggle) toggle.disabled = false;
      buttons.forEach(btn => { btn.disabled = false; });
      button.textContent = original;
      // Restore missing-contact disabled states.
      if (!String(delivery.customer_email || "").trim()) panel.querySelector('[data-pay-send="email"]')?.setAttribute("disabled", "");
      if (!String(delivery.customer_phone || "").trim()) panel.querySelector('[data-pay-send="text"]')?.setAttribute("disabled", "");
    }
  }

  async function issuePaymentRefund(delivery, reconcileOnly=false) {
    const originalAmount = Number(delivery.customer_charge ?? delivery.approved_price ?? 0);
    const choice = reconcileOnly ? "RECONCILE" : window.prompt(
      `Refund ${delivery.job_number || "this job"}. Enter FULL for the remaining balance, a dollar amount for a partial refund, or RECONCILE to verify a previously attempted Stripe refund without sending money.\n\nOriginal customer amount: ${formatMoney(originalAmount)}`,
      "FULL"
    );
    if (choice === null) return;

    const normalized = String(choice).trim();
    if(normalized.toLowerCase()==="reconcile"){
      const id=window.prompt("Enter the existing Stripe refund ID (re_...). This verifies a refund; it does not send money.");
      if(!id?.trim())return;
      const response=await fetch("/api/refund-payment",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+await dispatchAccessToken()},body:JSON.stringify({quote_id:delivery.id,reconcile_only:true,stripe_refund_id:id.trim()})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(data.error||"Unable to reconcile the refund.");
      showToast(data.message||"Refund reconciliation recorded.","success");
      await refreshDeliveries({keepSelection:delivery.id});
      return;
    }
    const isFull = normalized.toLowerCase() === "full";
    const partialAmount = isFull ? null : Number(normalized.replace(/[$,]/g, ""));
    if (!isFull && (!Number.isFinite(partialAmount) || partialAmount <= 0)) {
      showToast("Enter FULL or a valid partial refund amount.", "error");
      return;
    }

    const reason = window.prompt("Enter the required reason for this refund:", "");
    if (reason === null) return;
    if (!String(reason).trim()) {
      showToast("A refund reason is required.", "error");
      return;
    }

    const amountDescription = isFull ? "the full remaining payment" : formatMoney(partialAmount);
    if (!window.confirm(`Issue a refund of ${amountDescription} for ${delivery.job_number || "this job"}?\n\nReason: ${String(reason).trim()}\n\nThis sends money back through Stripe and cannot be undone.`)) return;

    const response = await fetch("/api/refund-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + await dispatchAccessToken() },
      body: JSON.stringify({
        quote_id: delivery.id,
        refund_type: isFull ? "full" : "partial",
        amount: partialAmount,
        reason: String(reason).trim(),
        request_id: window.crypto?.randomUUID?.() || String(Date.now())
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Unable to issue refund.");
    showToast(`${data.amount_label || "Refund"} issued successfully${data.customer_email_sent ? " and the customer was emailed" : ""}.`, "success");
    await refreshDeliveries({ keepSelection: delivery.id });
  }

  async function viewPod(delivery) {
    if(!isComplete(delivery)||isCancelled(delivery))return;
    if(document.getElementById("mgPodDialog"))return;
    const dialog=document.createElement("dialog");dialog.id="mgPodDialog";
    dialog.setAttribute("aria-labelledby","mgPodHeading");
    const heading=document.createElement("h2");heading.id="mgPodHeading";heading.textContent="Proof of Delivery";
    const actions=document.createElement("div");actions.className="mg-pod-actions";
    const close=document.createElement("button");close.type="button";close.className="mg-pod-button mg-pod-close";close.textContent="Close";
    const download=document.createElement("a");download.textContent="Download POD";download.className="mg-pod-button";download.hidden=true;
    const open=document.createElement("a");open.textContent="Open PDF";open.className="mg-pod-button";open.hidden=true;open.target="_blank";open.rel="noopener noreferrer";
    const header=document.createElement("header");header.className="mg-pod-header";
    const host=document.createElement("div");host.className="mg-pod-host";host.textContent="Preparing proof of delivery…";host.setAttribute("aria-live","polite");
    actions.append(open,download,close);header.append(heading,actions);dialog.append(header,host);document.body.append(dialog);
    let url="";const previousFocus=document.activeElement;
    close.onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>{window.MGPdfPreview?.dispose(host);if(url)URL.revokeObjectURL(url);dialog.remove();if(previousFocus?.isConnected)previousFocus.focus();},{once:true});
    try{dialog.showModal();}catch(e){dialog.remove();throw e;}
    try{
      const response=await fetch("/api/send-document-package",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+await dispatchAccessToken()},body:JSON.stringify({quote_id:delivery.id,preview_document:"pod"})});
      const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||"Unable to load POD.");
      if(!dialog.open||!dialog.isConnected)return;
      const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));
      url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));download.href=url;download.download=data.filename||"MG-Express-POD.pdf";download.hidden=false;open.href=url;open.hidden=false;
      if(window.MGPdfPreview)window.MGPdfPreview.show(host,{url,title:"Proof of Delivery"});else{const frame=document.createElement("iframe");frame.src=url;frame.title="Proof of Delivery";frame.className="mg-review-pdf";host.replaceChildren(frame);}
    }catch(error){if(dialog.isConnected)host.textContent=error.message||"Unable to load POD.";}
  }
  async function emailPod(delivery,button) {
    if(!isComplete(delivery)||isCancelled(delivery)||button.disabled)return;
    button.disabled=true;
    try{
      const chosen=window.prompt("Email Proof of Delivery only. Edit or add recipients (separate with commas).",String(delivery.customer_email||"").trim());
      if(chosen===null)return;
      const recipient=chosen.trim();if(!recipient)throw Error("Enter at least one email address.");
      const token=await dispatchAccessToken();
      const copyDispatch=window.confirm("Include a copy to dispatch? OK = include a copy; Cancel = customer only. You will review before sending.");
      const review=await window.MGDocumentReview.review({quoteId:delivery.id,token,recipient,kind:"pod",copyDispatch});
      if(!review)return;
      const response=await fetch("/api/send-document-package",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({quote_id:delivery.id,pod_only:true,to_email:recipient,photo_ids:review.photoIds,copy_dispatch:copyDispatch,send_request_id:crypto.randomUUID()})});
      const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||"Unable to email POD.");
      showToast("POD accepted by email service for "+(data.sent_to||recipient)+".","success");
    }finally{button.disabled=false;}
  }

  const customerSendRequests=new Map();
  async function emailCustomer(delivery,button){
    if(!isComplete(delivery)||isCancelled(delivery)||button.disabled)return;
    button.disabled=true;
    try{
      const chosen=window.prompt("Email customer. Edit or add recipients separated by commas.",String(delivery.customer_email||"").trim());
      if(chosen===null)return;
      const recipient=chosen.trim();if(!recipient)throw Error("Enter at least one email address.");
      const token=await dispatchAccessToken();
      const copyDispatch=window.confirm("Include a copy to dispatch? OK = include a copy; Cancel = customer only. You will review before sending.");
      const review=await window.MGDocumentReview.review({quoteId:delivery.id,token,recipient,kind:"customer",copyDispatch});
      if(!review)return;
      const signature=JSON.stringify([delivery.id,recipient,copyDispatch,review.items,[...review.photoIds].sort()]);
      let requestId=customerSendRequests.get(signature);
      if(!requestId){requestId=crypto.randomUUID();customerSendRequests.set(signature,requestId);}
      const response=await fetch("/api/send-document-package",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({quote_id:delivery.id,to_email:recipient,copy_dispatch:copyDispatch,customer_items:review.items,photo_ids:review.photoIds,send_request_id:requestId})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw Error(data.error||"Unable to send customer email.");
      customerSendRequests.delete(signature);
      showToast("One customer email accepted for "+(data.sent_to||recipient)+". "+data.attachments+" PDF attachment(s).","success");
    }finally{button.disabled=false;}
  }

  async function emailDocumentPackage(delivery) {
    const chosen = window.prompt("Edit or add email recipients for the invoice, BOL and delivery label (separate with commas). Your saved customer record will not change.", String(delivery.customer_email || "").trim());
    if(chosen===null)return;
    const customerEmail=chosen.trim();
    if(!customerEmail)throw new Error("Enter at least one email address.");
    const token=await dispatchAccessToken();
    const copyDispatch=window.confirm("Optional: send a copy of these documents to dispatch? OK = include a copy; Cancel = customer only. You will review before sending.");
    const review=await window.MGDocumentReview.review({quoteId:delivery.id,token,recipient:customerEmail,kind:"package",copyDispatch});
    if(!review)return;

    const response = await fetch("/api/send-document-package", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ quote_id: delivery.id, to_email: customerEmail, photo_ids:review.photoIds,copy_dispatch:copyDispatch,send_request_id:crypto.randomUUID() })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Unable to email the document package.");
    showToast(`Documents accepted by email service for ${data.sent_to || customerEmail}.${data.cc?.length ? " CC: " + data.cc.join(", ") : ""}`, "success");
  }

  // Read-only gallery; no PDF generation, email, or storage writes.
  function openJobPhotos(delivery) {
    const existing=document.getElementById("mgJobPhotosDialog");
    if(existing?.open)return;
    if(existing)existing.remove();
    const previousFocus=document.activeElement;
    const dialog=document.createElement("dialog");
    dialog.id="mgJobPhotosDialog";
    dialog.setAttribute("aria-labelledby","mgJobPhotosTitle");
    const header=document.createElement("div");
    header.className="mg-job-photos-header";
    const title=document.createElement("h3");
    title.id="mgJobPhotosTitle";title.textContent="View Photos";
    const close=document.createElement("button");
    close.type="button";close.className="mg-job-photos-close";close.textContent="Close";
    header.append(title,close);
    const subtitle=document.createElement("p");
    subtitle.className="mg-job-photos-subtitle";
    subtitle.textContent="Job "+String(delivery.job_number||"")+" · Pickup and delivery photos";
    const host=document.createElement("div");
    host.className="mg-job-photos-content";
    host.setAttribute("aria-live","polite");
    dialog.append(header,subtitle,host);
    document.body.append(dialog);
    close.addEventListener("click",()=>dialog.close());
    dialog.addEventListener("close",()=>{dialog.remove();if(previousFocus?.isConnected)previousFocus.focus();},{once:true});
    async function load(){
      host.textContent="Loading photos…";
      try{
        const token=await dispatchAccessToken();
        const photos=await window.MGProofPhotos.list(delivery.id,token);
        if(!dialog.open||!dialog.isConnected)return;
        window.MGProofPhotos.mount(host,photos);
        if(photos.length){
          const hint=document.createElement("p");
          hint.className="mg-proof-caption";hint.textContent="Select a photo to view it full size.";
          host.append(hint);
        }
      }catch(error){
        if(!dialog.open||!dialog.isConnected)return;
        const note=document.createElement("p");note.textContent=error.message||"Unable to load photos.";
        const retry=document.createElement("button");retry.type="button";retry.className="mg-job-photos-close";retry.textContent="Try Again";retry.addEventListener("click",load,{once:true});
        host.replaceChildren(note,retry);
      }
    }
    try{dialog.showModal();}catch(error){dialog.remove();throw error;}
    load();
  }

  async function copyDeliveryLink(delivery) {
    const link = new URL(`bol.html?id=${encodeURIComponent(String(delivery.id || ""))}`, window.location.href).toString();
    try {
      await navigator.clipboard.writeText(link);
      showToast("Job link copied.", "success");
    } catch (_error) {
      showToast("Unable to copy link on this device.", "error");
    }
  }

  async function handleDeliveryListClick(event) {
    const target = event.target;

    const card = target.closest("[data-delivery-id]");
    if (card) {
      const deliveryId = String(card.getAttribute("data-delivery-id") || "").trim();
      if (deliveryId) {
        openDeliveryDetails(deliveryId).catch(error => {
          renderDeliveryDetailsModal(null, error.message || "Delivery not found.");
        });
      }
      return;
    }

    const pickDriver = target.closest("[data-pick-driver]");
    if (pickDriver) {
      const selectedDriverId = String(pickDriver.getAttribute("data-pick-driver") || "").trim();
      if (selectedDriverId) {
        state.assignDriverId = selectedDriverId;
        renderAssignModal();
      }
      return;
    }
  }

  function handleDeliveryDetailsAction(action, delivery) {
    if (!delivery) {
      return;
    }

    if (action === "assign") {
      closeModal(elements.deliveryDetailsModal);
      openAssignModal(delivery).catch(error => showToast(error.message || "Unable to open assign driver.", "error"));
      return;
    }

    if (["edit-held-offer","manage-held-offer"].includes(action) || (action==="edit" && clean(delivery.status)==="awaiting_reschedule")) {
      if(state.readOnlyDetails || isComplete(delivery) || isCancelled(delivery)) return;
      if(!window.MGReschedule){showToast("Refresh to load the offer editor.","error");return;}
      const edit=action!=="manage-held-offer";
      window.MGReschedule.open(delivery,{editAfterWithdraw:edit,onWithdraw:async()=>{
        const result=await client.from("quotes").select("*").eq("id",delivery.id).maybeSingle();
        if(result.error||!result.data)throw Error("Offer withdrawn. Reopen the job before editing.");
        const fresh=result.data;
        if(clean(fresh.status)!=="pending" || !["","pending","unpaid","waiting_payment","awaiting_payment"].includes(clean(fresh.payment_status)) || fresh.assigned_driver_id || fresh.picked_up_at || fresh.completed_at || String(fresh.internal_dispatch_notes||"").includes("[RESCHEDULE PAYMENT REVIEW]"))throw Error("Job status changed. Review the job before editing.");
        openEditJobModal(fresh);
      }});
      return;
    }

    if (action === "edit") {
      openEditJobModal(delivery);
      return;
    }

    if (action === "unassign-problem") {
      openUnassignProblemDialog(delivery);
      return;
    }

    if (action === "ready") {
      markReady(delivery.id).catch(error => showToast(error.message || "Unable to mark ready.", "error"));
      return;
    }

    if (action === "paid") {
      markPaid(delivery.id).catch(error => showToast(error.message || "Unable to mark paid.", "error"));
      return;
    }

    if (action === "cancel") {
      openCancelNotificationModal(delivery);
      return;
    }

    if (action === "retry-cancellation-email") {
      openCancelNotificationModal(delivery, true);
      return;
    }

    if (action === "refund") {
      issuePaymentRefund(delivery).catch(error => showToast(error.message || "Unable to issue refund.", "error"));
      return;
    }

    if (action === "bol") {
      openBol(delivery.id);
      return;
    }

    if (action === "invoice") {
      openInvoice(delivery.id);
      return;
    }

    if (action === "view-photos" || action === "bol-pdf") {
      try { openJobPhotos(delivery); } catch (error) { showToast(error.message || "Unable to open photos.", "error"); }
      return;
    }

    if (action === "email-documents") {
      emailDocumentPackage(delivery).catch(error => showToast(error.message || "Unable to email documents.", "error"));
    }
  }

  function handleDeliveryDetailsModalClick(event) {
    const actionButton = event.target.closest("[data-details-action]");
    if (actionButton) {
      const deliveryId = String(actionButton.getAttribute("data-delivery-id") || state.selectedDelivery?.id || "");
      const delivery = String(state.selectedDelivery?.id || "") === deliveryId ? state.selectedDelivery : state.deliveries.find(item => String(item.id || "") === deliveryId);
      const action = String(actionButton.getAttribute("data-details-action") || "");
      if (action === "contractor-offers") {
        if(delivery&&window.MGContractorOffers)window.MGContractorOffers.open(delivery);
        return;
      }
      if (action === "email-customer") {
        if(delivery&&!actionButton.disabled)emailCustomer(delivery,actionButton).catch(error=>showToast(error.message||"Unable to send customer email.","error"));
        return;
      }
      if (action === "view-pod" || action === "email-pod") {
        if (!delivery || !isComplete(delivery) || isCancelled(delivery) || actionButton.disabled) return;
        const task=action==="view-pod"?viewPod(delivery):emailPod(delivery,actionButton);
        task.catch(error=>showToast(error.message||"Unable to process POD.","error"));
        return;
      }
      if (action === "google-review") {
        if (!delivery || actionButton.disabled || !isComplete(delivery) || isCancelled(delivery)) return;
        const recipient = String(delivery.customer_email || "").trim();
        if (!recipient || !window.confirm("Send a Google review request to " + recipient + "?")) return;
        actionButton.disabled = true;
        (async () => {
          try {
            const response = await fetch("/.netlify/functions/send-google-review", {
              method:"POST",
              headers:{"Content-Type":"application/json", Authorization:"Bearer " + await dispatchAccessToken()},
              body:JSON.stringify({quote_id:delivery.id})
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.ok) throw new Error(data.error || "Unable to send review email.");
            showToast("Google review email accepted for sending to " + data.sent_to + ".", "success");
            actionButton.textContent = "Review Email Sent";
          } catch(error) {
            actionButton.disabled = false;
            showToast(error.message || "Unable to send review email.", "error");
          }
        })();
        return;
      }
      if (action === "approve-send-payment") {
        if (delivery && !actionButton.disabled) approveSendPayment(delivery, actionButton).catch(error => showToast(error.message || "Unable to send payment link.", "error"));
        return;
      }
      handleDeliveryDetailsAction(action, delivery);
      return;
    }

    if (event.target === elements.deliveryDetailsModal || event.target.closest("[data-close-delivery-details]")) {
      closeModal(elements.deliveryDetailsModal);
    }
  }

  async function refreshDeliveries(options = {}) {
    const keepSelection = options.keepSelection || null;
    elements.deliveryList.innerHTML = `
      <div class="empty"><div><div class="empty-title">Loading deliveries...</div></div></div>
    `;

    try {
      const deliveries = await loadDeliveries();
      try {
        state.drivers = await loadDrivers();
      } catch (driverError) {
        console.error("Unable to load drivers for delivery display", driverError);
      }
      state.deliveries = deliveries;
      state.loadError = "";
      renderCategories();
      renderDeliveries();

      if (keepSelection) {
        const selection = state.deliveries.find(item => String(item.id) === String(keepSelection));
        if (selection) {
          state.selectedDelivery = selection;
          if (elements.deliveryDetailsModal.classList.contains("open")) {
            renderDeliveryDetailsModal(selection);
          }
        }
      }
    } catch (error) {
      console.error("[Deliveries] refresh failed", error);
      state.deliveries = [];
      state.loadError = error.message || "Unable to load deliveries.";
      elements.deliveryList.innerHTML = `
        <div class="empty"><div><div class="empty-title">Unable to load deliveries.</div><div class="empty-copy">${escapeHtml(state.loadError)}</div></div></div>
      `;
      showToast(state.loadError, "error");
    }
  }

  function bindEvents() {
    elements.searchInput.addEventListener("input", () => {
      state.search = elements.searchInput.value || "";
      renderCategories();
      renderDeliveries();
    });

    if (elements.editApprovedPrice) {
      elements.editApprovedPrice.addEventListener("focus", () => {
        toCurrencyEditValue(elements.editApprovedPrice);
      });

      elements.editApprovedPrice.addEventListener("blur", () => {
        toCurrencyDisplayValue(elements.editApprovedPrice);
      });
    }

    if (elements.statusFilter) {
      elements.statusFilter.addEventListener("change", renderDeliveries);
    }

    elements.sortSelect.addEventListener("change", () => {
      state.sort = elements.sortSelect.value;
      renderDeliveries();
    });

    elements.refreshButton.addEventListener("click", () => {
      refreshDeliveries({ keepSelection: state.selectedDelivery?.id || null });
    });

    const mobileCards = document.getElementById("mgMobileOrdersCards");
    if (mobileCards && elements.statusFilter) {
      const phone = window.matchMedia("(max-width:720px)");
      const choices = [["mobile_pending","New / Pending Payment"],["mobile_live","Live Jobs"],["mobile_completed_today","Completed Today"]];
      function syncMobileChoices() {
        if (phone.matches) {
          choices.forEach(([value,label]) => {
            if (!Array.from(elements.statusFilter.options).some(option => option.value === value))
              elements.statusFilter.add(new Option(label,value));
          });
        } else {
          if (choices.some(([value]) => value === elements.statusFilter.value)) elements.statusFilter.value = "all_open";
          Array.from(elements.statusFilter.options).filter(option => choices.some(([value]) => value === option.value)).forEach(option => option.remove());
          renderDeliveries();
        }
      }
      if (phone.matches) syncMobileChoices();
      phone.addEventListener("change",syncMobileChoices);
      mobileCards.addEventListener("click",event => {
        const button = event.target.closest("button[data-order-filter]");
        if (!button) return;
        elements.statusFilter.value = button.dataset.orderFilter;
        renderDeliveries();
      });
      document.getElementById("mgOrdersCreateJob")?.addEventListener("click",() => elements.newDeliveryButton.click());
    }

    elements.newDeliveryButton.addEventListener("click", () => {
      window.location.href = "/dashboard.html#create-job";
    });

    elements.categoryFilters.addEventListener("click", event => {
      const button = event.target.closest("[data-category]");
      if (!button) {
        return;
      }
      state.activeCategory = button.getAttribute("data-category") || "all";
      renderCategories();
      renderDeliveries();
    });

    elements.deliveryList.removeEventListener("click", handleDeliveryListClick);
    elements.deliveryList.addEventListener("click", handleDeliveryListClick);
    elements.deliveryList.addEventListener("keydown", event => {
      const card = event.target.closest("[data-delivery-id]");
      if (!card) {
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openDeliveryDetails(card.getAttribute("data-delivery-id")).catch(error => {
          renderDeliveryDetailsModal(null, error.message || "Delivery not found.");
        });
      }
    });

    elements.deliveryDetailsModal.removeEventListener("click", handleDeliveryDetailsModalClick);
    elements.deliveryDetailsModal.addEventListener("click", handleDeliveryDetailsModalClick);

    elements.newDeliveryModal.addEventListener("click", event => {
      if (event.target === elements.newDeliveryModal || event.target.closest("[data-close-modal='newDeliveryModal']")) {
        closeModal(elements.newDeliveryModal);
      }
    });

    elements.assignModal.addEventListener("click", event => {
      if (event.target.closest("[data-assign-contractor]")) {
        const delivery=resolveSelectedDeliveryForAssignment();
        if(state.isAssigning || !delivery || !canAssignDriver(delivery)) return;
        if(!window.MGContractorOffers){showToast("Contractor offers unavailable. Refresh and try again.","error");return;}
        closeModal(elements.assignModal);
        window.MGContractorOffers.open(delivery,{onClose:()=>openDeliveryDetails(delivery.id).catch(error=>showToast(error.message||"Unable to reopen job.","error"))}).catch(error=>{showToast(error.message||"Unable to open contractor offers.","error");openDeliveryDetails(delivery.id).catch(()=>{});});
        return;
      }
      if (event.target === elements.assignModal || event.target.closest("[data-close-modal='assignModal']")) {
        closeModal(elements.assignModal);
        return;
      }

      const pickDriver = event.target.closest("[data-pick-driver]");
      if (pickDriver) {
        const selectedDriverId = String(pickDriver.getAttribute("data-pick-driver") || "").trim();
        const buttonLabel = clean(pickDriver.textContent || "");
        if (buttonLabel.includes("recommended")) {
          console.log("[MG Assign] recommended clicked");
        }

        state.assignDriverId = selectedDriverId;
        state.assignDriverPay = String(document.getElementById("assignDriverPayInput")?.value || state.assignDriverPay || "");
        assignDriverToDelivery(selectedDriverId, pickDriver).catch(error => {
          console.error("[MG Assign] assign click handler failed", error);
          showToast("Unable to assign driver.", "error");
        });
      }
    });

    elements.editJobModal.addEventListener("click", event => {
      if (event.target === elements.editJobModal || event.target.closest("[data-close-modal='editJobModal']")) {
        closeModal(elements.editJobModal);
      }
    });

    populateEditTimeOptions();

    if (elements.editCalculatePriceBtn) {
      elements.editCalculatePriceBtn.addEventListener("click", calculateEditRecommendedPrice);
    }

    elements.editJobForm.addEventListener("submit", saveEditedJob);

    if (elements.editReturnRequired) {
      elements.editReturnRequired.addEventListener("change", syncEditReturnFields);
    }

    if (elements.editReturnLocationType) {
      elements.editReturnLocationType.addEventListener("change", syncEditReturnFields);
    }

    elements.assignDriverSearch.addEventListener("input", () => {
      state.assignSearch = elements.assignDriverSearch.value || "";
      renderAssignModal();
    });

    elements.assignDriverFilter.addEventListener("change", () => {
      state.assignFilter = elements.assignDriverFilter.value || "all";
      renderAssignModal();
    });

    elements.assignForm.addEventListener("submit", event => {
      event.preventDefault();
      saveAssignment().catch(error => showToast(error.message || "Unable to assign driver.", "error"));
    });

    elements.assignConfirmBtn.addEventListener("click", () => {
      saveAssignment().catch(error => showToast(error.message || "Unable to assign driver.", "error"));
    });

    elements.rejectedReturnConfirmBtn.addEventListener("click", () => {
      closeModal(elements.rejectedReturnConfirmModal);
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        closeModal(elements.deliveryDetailsModal);
        closeModal(elements.editJobModal);
        closeModal(elements.assignModal);
        closeModal(elements.newDeliveryModal);
        closeModal(elements.assignConfirmModal);
        closeModal(elements.rejectedReturnConfirmModal);
      }
    });
  }

  // Narrow bridge used by multi-stop-route.js (no direct access to internal state).
  window.mgDeliveryBridge = Object.freeze({
    getDelivery: id => (state.deliveries || []).find(item => String(item.id) === String(id)) || null,
    // Read-only: the freshly loaded job shown in Delivery Details (used by delivery-route-preview.js).
    getDetailsDelivery: id => (state.selectedDelivery && String(state.selectedDelivery.id) === String(id)) ? state.selectedDelivery : null,
    accessToken: () => dispatchAccessToken(),
    refresh: id => refreshDeliveries({ keepSelection: id }),
    toast: (message, type) => showToast(message, type),
    geoapifyKey: () => String(window.MG_CONFIG?.geoapifyApiKey || window.MG_GEOAPIFY_API_KEY || "").trim()
  });

  async function boot() {
    const session = await requireDispatchAccess();
    if (!session) {
      return;
    }

    const initialLink = consumeInitialDeliveryLink();
    state.deepLinkDeliveryId = initialLink.id;
    state.readOnlyDetails = initialLink.readOnly;

    if (elements.statusFilter) {
      elements.statusFilter.value = readInitialTabFromUrl();
    }
    bindEvents();
    renderCategories();
    await refreshDeliveries();

    if (state.deepLinkDeliveryId) {
      const initialId = state.deepLinkDeliveryId;
      state.deepLinkDeliveryId = "";
      try {
        await openDeliveryDetails(initialId);
      } catch (error) {
        renderDeliveryDetailsModal(null, error.message || "Delivery not found.");
      }
    }
  }

  boot().catch(error => {
    console.error("[Deliveries] boot failed", error);
    showToast(error.message || "Unable to start Deliveries v2.", "error");
    elements.deliveryList.innerHTML = `
      <div class="empty"><div><div class="empty-title">Unable to start Deliveries v2.</div><div class="empty-copy">${escapeHtml(error.message || "Unknown error")}</div></div></div>
    `;
  });
})();

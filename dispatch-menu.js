(() => {
  "use strict";

  const PORTAL_BASE = "";

  const KNOWN_ROUTES = new Set([
    "/dashboard.html", "/deliveries.html", "/pending-approval.html", "/ready-to-dispatch.html",
    "/assigned.html", "/closed-today.html", "/customer.html", "/leads.html", "/driver.html",
    "/driver-onboarding.html", "/payroll.html", "/invoices.html", "/Reports.html", "/history.html",
    "/team.html", "/settings.html", "/inbound-calls.html", "/process-serves.html", "/index.html"
  ]);

  function routeUrl(path) {
    const cleanPath = String(path || "").trim();
    return KNOWN_ROUTES.has(cleanPath) ? PORTAL_BASE + cleanPath : "";
  }

  const pageGroups = [
    { label: "Dispatch", pages: [
      { href: routeUrl("/dashboard.html"), label: "Dashboard", icon: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>' },
      { href: routeUrl("/deliveries.html"), label: "Deliveries", icon: '<svg viewBox="0 0 24 24"><path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="18" cy="19" r="1.5"/></svg>' },
      { href: routeUrl("/inbound-calls.html"), label: "Incoming Calls", icon: '<svg viewBox="0 0 24 24"><path d="M5 4h3l2 5-2 2a15 15 0 0 0 5 5l2-2 5 2v3a2 2 0 0 1-2 2C10 20 4 14 3 6a2 2 0 0 1 2-2z"/></svg>' },
      { href: routeUrl("/process-serves.html"), label: "Process Serves", icon: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v5M15 3v5h5M6 3v18h7"/><path d="m15 16 4-4 2 2-4 4-3 1z"/></svg>' },
      { href: routeUrl("/history.html"), label: "Job History", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' }
    ]},
    { label: "People", pages: [
      { href: routeUrl("/customer.html"), label: "Customers", icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20v-1a6 6 0 0 1 12 0v1zM15 15a5 5 0 0 1 6 5"/></svg>' },
      { href: routeUrl("/driver.html"), label: "Drivers", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M5 7l4 3M19 7l-4 3M8 19l2-4M16 19l-2-4"/></svg>' },
      { href: routeUrl("/driver-onboarding.html"), label: "Driver Onboarding", icon: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="17" rx="2"/><circle cx="10" cy="10" r="2"/><path d="M7 16c.7-2 5.3-2 6 0M16 9h2M16 13h2M16 17h2"/></svg>' },
      { href: routeUrl("/team.html"), label: "Team Management", icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20v-1a6 6 0 0 1 12 0v1zM15 15a5 5 0 0 1 6 5M18 3v4M16 5h4"/></svg>' }
    ]},
    { label: "Finance", pages: [
      { href: routeUrl("/payroll.html"), label: "Payroll", icon: '<svg viewBox="0 0 24 24"><ellipse cx="8" cy="7" rx="5" ry="2.5"/><path d="M3 7v4c0 1.4 2.2 2.5 5 2.5M3 11v4c0 1.4 2.2 2.5 5 2.5M13 9.5c.8-.6 2-.9 3.5-.9 2.8 0 5 1.1 5 2.5s-2.2 2.5-5 2.5c-1.5 0-2.7-.3-3.5-.9zM13 13.5c.8.6 2 .9 3.5.9 2.8 0 5-1.1 5-2.5M13 17.5c.8.6 2 .9 3.5.9 2.8 0 5-1.1 5-2.5"/></svg>' },
      { href: routeUrl("/invoices.html"), label: "Invoices", icon: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6zM15 3v5h5M9 13h7M9 17h4"/></svg>' },
      { href: routeUrl("/Reports.html"), label: "Reports", icon: '<svg viewBox="0 0 24 24"><path d="M4 20V12h4v8zM10 20V7h4v13zM16 20V3h4v17z"/></svg>' }
    ]},
    { label: "Account", pages: [
      { href: routeUrl("/settings.html"), label: "Settings", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="m19 13.5 2 1.2-2 3.5-2.2-1a8 8 0 0 1-2 1.2L14.5 21h-4L10 18.4a8 8 0 0 1-2-1.2l-2.2 1-2-3.5 2-1.2a8 8 0 0 1 0-2.3l-2-1.2 2-3.5L8 7.5a8 8 0 0 1 2-1.2L10.5 4h4l.5 2.3a8 8 0 0 1 2 1.2l2.2-1 2 3.5-2 1.2a8 8 0 0 1 0 2.3z"/></svg>' }
    ]}
  ];

  const style = document.createElement("style");
  style.textContent = `
    body.dispatch-menu-open { overflow:hidden !important; }
    .dispatch-menu-overlay { position:fixed; inset:0; z-index:998; background:rgba(9,2,18,.7); opacity:0; visibility:hidden; transition:opacity .22s ease,visibility .22s ease; backdrop-filter:blur(3px); }
    .dispatch-menu-overlay.open { opacity:1; visibility:visible; }
    .dispatch-side-menu { position:fixed; top:0; right:0; z-index:999; width:min(88vw,440px); height:100dvh; display:flex; flex-direction:column; background:#190625; color:#fff8ff; box-shadow:-15px 0 45px rgba(0,0,0,.42); transform:translateX(105%); transition:transform .24s ease; overflow:hidden; border-left:1px solid #9c38b6; }
    .dispatch-side-menu.open { transform:translateX(0); }
    .dispatch-menu-header { position:relative; flex:0 0 auto; min-height:105px; display:flex; align-items:center; justify-content:center; padding:16px 70px 16px 16px; background:linear-gradient(90deg,rgba(20,4,33,.28),rgba(44,7,51,.3)),url("/assets/images/vice-city-dashboard-banner.png") center 48%/cover no-repeat; border-bottom:3px solid #ff35a5; color:#fff; }
    .dispatch-menu-brand { font-size:24px; font-weight:900; line-height:1.1; text-align:center; letter-spacing:.04em; }
    .dispatch-menu-close { position:absolute; top:50%; right:14px; transform:translateY(-50%); width:46px; height:46px; border:1px solid #ff59b9; border-radius:13px; background:rgba(36,7,51,.86); color:#fff; font-size:27px; font-weight:800; cursor:pointer; }
    .dispatch-menu-links { flex:1 1 auto; min-height:0; overflow-y:auto; padding:12px 14px 16px; background:linear-gradient(180deg,#1a0625,#17051f); overscroll-behavior:contain; -webkit-overflow-scrolling:touch; }
    .dispatch-menu-group { margin:2px 0 16px; }
    .dispatch-menu-group-title { display:flex; align-items:center; gap:9px; margin:0 2px 9px; color:#ff62bc; font-size:13px; line-height:1; font-weight:900; letter-spacing:.08em; text-transform:uppercase; }
    .dispatch-menu-group-title:after { content:""; height:1px; flex:1; background:linear-gradient(90deg,rgba(255,54,166,.9),rgba(255,150,63,.7)); }
    .dispatch-menu-group-links { display:grid; grid-template-columns:1fr; gap:7px; }
    .dispatch-menu-link { min-width:0; min-height:54px; display:flex; align-items:center; gap:11px; padding:9px 12px; border:1px solid rgba(200,89,219,.55); border-radius:13px; background:linear-gradient(145deg,#321044,#230a37); color:#fff8ff; text-decoration:none; font-size:15px; line-height:1.16; font-weight:800; overflow-wrap:anywhere; transition:filter .18s ease,transform .18s ease; }
    .dispatch-menu-link:nth-child(4n+2) { border-color:#ff963f; }
    .dispatch-menu-link:nth-child(4n+3) { border-color:#b653ef; }
    .dispatch-menu-link:nth-child(4n) { border-color:#ff6477; }
    .dispatch-menu-link:hover,.dispatch-menu-link:active { filter:brightness(1.17); transform:translateY(-1px); }
    .dispatch-menu-link.active { background:linear-gradient(145deg,#472053,#2b103e); box-shadow:inset 0 0 0 1px rgba(255,95,190,.22),0 5px 14px rgba(8,0,23,.22); }
    .dispatch-menu-icon { width:27px; height:27px; flex:0 0 27px; display:inline-flex; align-items:center; justify-content:center; color:#ff70c2; }
    .dispatch-menu-icon svg { display:block; width:25px; height:25px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
    .dispatch-menu-link:nth-child(4n+2) .dispatch-menu-icon { color:#ffad50; }
    .dispatch-menu-link:nth-child(4n+3) .dispatch-menu-icon { color:#c373ff; }
    .dispatch-menu-link:nth-child(4n) .dispatch-menu-icon { color:#ff6e9b; }
    .dispatch-menu-footer { flex:0 0 auto; padding:12px 14px max(13px,env(safe-area-inset-bottom)); border-top:1px solid rgba(239,74,205,.42); background:#190625; }
    .dispatch-menu-signout { width:100%; min-height:48px; border:1px solid rgba(200,89,219,.6); border-radius:13px; background:linear-gradient(145deg,#321044,#230a37); color:#fff8ff; font-size:15px; font-weight:800; cursor:pointer; }
    .dispatch-menu-button { width:62px; height:62px; display:inline-flex; align-items:center; justify-content:center; border:1px solid #ff79bd; border-radius:17px; background:rgba(32,8,47,.9); color:#fff; font-size:34px; cursor:pointer; box-shadow:0 4px 16px rgba(0,0,0,.2); }
    .dispatch-menu-floating { position:fixed !important; top:15px !important; right:15px !important; z-index:997 !important; }
    @media(max-width:720px){
      .dispatch-side-menu{width:min(94vw,430px);max-width:100vw;height:100dvh;border-radius:18px 0 0 18px}
      .dispatch-menu-header{min-height:91px;padding:12px 61px 12px 12px;background-position:center 44%}
      .dispatch-menu-brand{font-size:21px;letter-spacing:.045em}
      .dispatch-menu-links{padding:11px 12px 14px}
      .dispatch-menu-group{margin:2px 0 13px}
      .dispatch-menu-group-title{font-size:11px;margin-bottom:7px}
      .dispatch-menu-group-links{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
      .dispatch-menu-link{min-height:52px;padding:7px 8px;gap:7px;border-radius:12px;font-size:12px}
      .dispatch-menu-icon{width:22px;height:22px;flex-basis:22px}
      .dispatch-menu-icon svg{width:21px;height:21px}
      .dispatch-menu-footer{padding:9px 12px max(10px,env(safe-area-inset-bottom))}
      .dispatch-menu-signout{min-height:44px;font-size:14px}
    }
    @media(max-width:360px){
      .dispatch-menu-group-links{gap:5px}
      .dispatch-menu-link{min-height:49px;padding:6px;font-size:11px;gap:5px}
      .dispatch-menu-icon{width:20px;height:20px;flex-basis:20px}
      .dispatch-menu-icon svg{width:19px;height:19px}
    }
    @media(max-width:720px) and (max-height:600px){
      .dispatch-menu-header{min-height:64px;padding-top:8px;padding-bottom:8px}
      .dispatch-menu-link{min-height:45px}
      .dispatch-menu-footer{padding-top:7px;padding-bottom:max(7px,env(safe-area-inset-bottom))}
      .dispatch-menu-signout{min-height:40px}
    }
  `;
  document.head.appendChild(style);
  // Apply the shared, phone-only operations layout to the remaining workspaces.
  // Dashboard and Deliveries already have their own compact designs.
  const compactWorkspacePages = new Set([
    "process-serves", "customer", "driver", "driver-onboarding",
    "payroll", "invoices", "reports", "history", "team", "settings",
    "assigned", "pending-approval", "ready-to-dispatch", "closed-today",
    "driver-applications", "customer-details", "customer-record", "jobs"
  ]);
  const compactPage = window.location.pathname.split("/").pop().replace(/\.html$/i, "").toLowerCase();
  if (compactWorkspacePages.has(compactPage)) {
    document.body.classList.add("mg-compact-screen", "mg-compact-" + compactPage);
    const sharedStylesheet = document.createElement("link");
    sharedStylesheet.rel = "stylesheet";
    sharedStylesheet.href = "/assets/css/dispatch-compact-workspaces.css?v=20261113-compact-all-v2";
    document.head.appendChild(sharedStylesheet);
    if (compactPage === "team") {
      const invitePanel = document.querySelector("main#app > section.panel");
      const inviteHeader = invitePanel?.querySelector("h2");
      if (invitePanel && inviteHeader) {
        const toggleInvite = document.createElement("button");
        toggleInvite.type = "button";
        toggleInvite.className = "mg-team-toggle";
        toggleInvite.textContent = "Add";
        toggleInvite.setAttribute("aria-label", "Expand Add Team Member");
        toggleInvite.setAttribute("aria-expanded", "false");
        inviteHeader.appendChild(toggleInvite);
        toggleInvite.addEventListener("click", () => {
          const expanded = invitePanel.classList.toggle("mg-team-invite-open");
          toggleInvite.textContent = expanded ? "Close" : "Add";
          toggleInvite.setAttribute("aria-expanded", String(expanded));
          toggleInvite.setAttribute("aria-label", expanded ? "Collapse Add Team Member" : "Expand Add Team Member");
          if (expanded) invitePanel.querySelector("#fullName")?.focus({preventScroll:true});
        });
      }
    }
  }

  // Neon visual theme applies only to the internal dispatch workspace pages.
  // It changes presentation only; page structure and dispatch behavior stay untouched.
  const dispatchThemePage = window.location.pathname.split("/").pop().toLowerCase();
  if (dispatchThemePage !== "index.html") {
    document.body.classList.add("mg-dispatch-neon");
    const neonTheme = document.createElement("style");
    neonTheme.textContent = `
      @import url('https://fonts.googleapis.com/css2?family=Titan+One&display=swap');
      body.mg-dispatch-neon {
        --dark-green:#190625; --green:#ff279a; --light-green:#401145; --coral:#ff783f;
        --background:#17051f; --ink:#fff8ff; --muted:#f0d9ef; --line:rgba(242,84,204,.5);
        --blue:#bd56f2; --blue-bg:#351052; --danger-bg:#42112c;
        background:var(--background);
      }
      body.mg-dispatch-neon > .topbar {
        background:
          linear-gradient(90deg,rgba(20,4,33,.72),rgba(42,6,48,.3)),
          url("/assets/images/vice-city-sunset.svg") center 52% / cover no-repeat !important;
        border-bottom:3px solid #ff35a5;
        box-shadow:0 5px 24px rgba(255,39,154,.2);
      }
      /* The deliveries page uses one shared sunset banner behind the brand row.
         Keep the navigation content, but don't paint a second banner inside its header. */
      body.mg-dispatch-neon.mg-deliveries-page > .topbar {
        background:transparent !important;
        background-image:none !important;
        border:0 !important;
        border-image:none !important;
        box-shadow:none !important;
      }
      body.mg-dispatch-neon .brand,
      body.mg-dispatch-neon .dispatch-menu-brand {
        font-family:'Titan One','Arial Rounded MT Bold',Arial,sans-serif;
        letter-spacing:.015em;
        background:linear-gradient(100deg,#ff9b43 0%,#ff3b9f 52%,#a54cf0 100%);
        -webkit-background-clip:text; background-clip:text;
        color:transparent !important; -webkit-text-fill-color:transparent;
        text-shadow:0 0 13px rgba(255,55,166,.35);
      }
      body.mg-dispatch-neon .brand span,
      body.mg-dispatch-neon .dispatch-menu-brand > span:not(.dispatch-menu-desktop-title) {
        color:transparent !important; -webkit-text-fill-color:transparent;
      }
      body.mg-dispatch-neon .brand-subtitle,
      body.mg-dispatch-neon .staff-email {color:#f2eaff}
      body.mg-dispatch-neon .welcome-greeting,
      body.mg-dispatch-neon h2,
      body.mg-dispatch-neon h3 {color:#512276}
      body.mg-dispatch-neon .primary-button,
      body.mg-dispatch-neon .primary-cta,
      body.mg-dispatch-neon .create-job-button,
      body.mg-dispatch-neon .action-btn:not(.secondary),
      body.mg-dispatch-neon .btn.primary,
      body.mg-dispatch-neon .button.primary,
      body.mg-dispatch-neon .pricing-button,
      body.mg-dispatch-neon .primary-btn {
        background:linear-gradient(105deg,#ff963f 0%,#ff2998 54%,#9239e8 100%) !important;
        border-color:transparent !important; color:#fff !important;
        box-shadow:0 5px 16px rgba(255,39,154,.25);
      }
      body.mg-dispatch-neon .secondary-button,
      body.mg-dispatch-neon .action-btn.secondary,
      body.mg-dispatch-neon .back-link {
        color:#fff8ff; border-color:#ba56d8;
      }
      body.mg-dispatch-neon input:focus,
      body.mg-dispatch-neon select:focus,
      body.mg-dispatch-neon textarea:focus {
        outline:2px solid #ff963f; outline-offset:1px; border-color:#ff2998;
        box-shadow:0 0 0 3px rgba(255,41,152,.18);
      }
      body.mg-dispatch-neon .dispatch-side-menu {border-left:1px solid #9c38b6;background:#190625;color:#fff8ff}
      body.mg-dispatch-neon .dispatch-menu-header {
        background:
          linear-gradient(90deg,rgba(20,4,33,.56),rgba(44,7,51,.4)),
          url("/assets/images/vice-city-dashboard-banner.png") center 48% / cover no-repeat !important;
        border-bottom:3px solid #ff35a5;
      }
      body.mg-dispatch-neon .dispatch-menu-close,
      body.mg-dispatch-neon .dispatch-menu-button {color:#21103a;border-color:#ff79bd}
      body.mg-dispatch-neon .dispatch-menu-links,
      body.mg-dispatch-neon .dispatch-menu-footer {background:#190625 !important;border-color:rgba(239,74,205,.42) !important}
      body.mg-dispatch-neon .dispatch-menu-link {
        background:linear-gradient(145deg,#321044,#230a37) !important;
        border:1px solid rgba(200,89,219,.55) !important;color:#fff8ff !important;
      }
      body.mg-dispatch-neon .dispatch-menu-link:nth-child(4n + 2) {border-color:#ff963f !important}
      body.mg-dispatch-neon .dispatch-menu-link:nth-child(4n + 3) {border-color:#b653ef !important}
      body.mg-dispatch-neon .dispatch-menu-link:nth-child(4n + 4) {border-color:#ff6477 !important}
      body.mg-dispatch-neon .dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link.active,
      body.mg-dispatch-neon .dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link.active:visited {
        background:linear-gradient(145deg,#321044,#230a37) !important;
        border-color:rgba(200,89,219,.55) !important;
        color:#fff8ff !important;
        -webkit-text-fill-color:#fff8ff !important;
        box-shadow:0 8px 20px rgba(8,0,23,.24) !important;
      }
      body.mg-dispatch-neon .dispatch-menu-link:hover,
      body.mg-dispatch-neon .dispatch-menu-link:active {filter:brightness(1.15)}
      body.mg-dispatch-neon .dispatch-menu-signout {
        background:linear-gradient(145deg,#321044,#230a37) !important;
        color:#fff8ff !important;
        -webkit-text-fill-color:#fff8ff !important;
        border:1px solid rgba(200,89,219,.55) !important;
        box-shadow:0 8px 20px rgba(8,0,23,.24) !important;
      }
    `;
    document.head.appendChild(neonTheme);
    const menuPolish = document.createElement("style");
    menuPolish.textContent = `
      body.mg-dispatch-neon .dispatch-side-menu { background:#190625 !important; color:#fff8ff !important; border-left:1px solid #b642c1 !important; }
      body.mg-dispatch-neon .dispatch-menu-header { min-height:105px !important; display:flex !important; align-items:center !important; justify-content:center !important; padding:14px 66px 14px 14px !important; background:linear-gradient(90deg,rgba(20,4,33,.25),rgba(44,7,51,.25)),url("/assets/images/vice-city-dashboard-banner.png") center 45%/cover no-repeat !important; border-bottom:3px solid #ff35a5 !important; }
      body.mg-dispatch-neon .dispatch-menu-brand { display:block !important; color:#fff !important; -webkit-text-fill-color:#fff !important; font-size:24px !important; text-align:center !important; letter-spacing:.04em !important; text-shadow:0 2px 12px rgba(20,4,33,.9) !important; }
      body.mg-dispatch-neon .dispatch-menu-close { top:50% !important; right:13px !important; transform:translateY(-50%) !important; background:rgba(36,7,51,.9) !important; border:1px solid #ff59b9 !important; color:#fff !important; }
      body.mg-dispatch-neon .dispatch-menu-links { display:block !important; padding:12px 14px 15px !important; background:linear-gradient(180deg,#1a0625,#17051f) !important; }
      body.mg-dispatch-neon .dispatch-menu-group { margin:2px 0 14px !important; }
      body.mg-dispatch-neon .dispatch-menu-group-title { display:flex !important; color:#ff62bc !important; font-size:13px !important; margin:0 2px 8px !important; }
      body.mg-dispatch-neon .dispatch-menu-group-title:after { content:"" !important; display:block !important; height:1px !important; flex:1 !important; background:linear-gradient(90deg,#ff36a6,#ff963f) !important; }
      body.mg-dispatch-neon .dispatch-menu-group-links { display:grid !important; grid-template-columns:1fr !important; gap:7px !important; }
      body.mg-dispatch-neon .dispatch-menu-link { min-height:54px !important; display:flex !important; align-items:center !important; gap:11px !important; padding:9px 12px !important; border-radius:13px !important; background:linear-gradient(145deg,#321044,#230a37) !important; color:#fff8ff !important; font-size:15px !important; }
      body.mg-dispatch-neon .dispatch-menu-icon { width:27px !important; height:27px !important; flex-basis:27px !important; color:#ff70c2 !important; }
      body.mg-dispatch-neon .dispatch-menu-icon svg { width:25px !important; height:25px !important; fill:none !important; stroke:currentColor !important; stroke-width:1.8 !important; }
      body.mg-dispatch-neon .dispatch-menu-footer { padding:12px 14px max(13px,env(safe-area-inset-bottom)) !important; border-color:rgba(239,74,205,.42) !important; background:#190625 !important; }
      body.mg-dispatch-neon .dispatch-menu-signout { min-height:48px !important; border:1px solid rgba(200,89,219,.6) !important; border-radius:13px !important; background:linear-gradient(145deg,#321044,#230a37) !important; color:#fff8ff !important; }
      body.mg-dispatch-neon .dispatch-menu-button { background:rgba(32,8,47,.9) !important; color:#fff !important; }
      @media(max-width:720px) {
        body.mg-dispatch-neon .dispatch-menu-header { min-height:91px !important; padding:11px 60px 11px 12px !important; }
        body.mg-dispatch-neon .dispatch-menu-brand { font-size:21px !important; }
        body.mg-dispatch-neon .dispatch-menu-links { padding:11px 12px 14px !important; }
        body.mg-dispatch-neon .dispatch-menu-group { margin-bottom:13px !important; }
        body.mg-dispatch-neon .dispatch-menu-group-title { font-size:11px !important; margin-bottom:7px !important; }
        body.mg-dispatch-neon .dispatch-menu-group-links { grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:6px !important; }
        body.mg-dispatch-neon .dispatch-menu-link { min-height:52px !important; padding:7px 8px !important; gap:7px !important; border-radius:12px !important; font-size:12px !important; }
        body.mg-dispatch-neon .dispatch-menu-icon { width:22px !important; height:22px !important; flex-basis:22px !important; }
        body.mg-dispatch-neon .dispatch-menu-icon svg { width:21px !important; height:21px !important; }
        body.mg-dispatch-neon .dispatch-menu-footer { padding:9px 12px max(10px,env(safe-area-inset-bottom)) !important; }
        body.mg-dispatch-neon .dispatch-menu-signout { min-height:44px !important; font-size:14px !important; }
      }
      @media(max-width:360px) {
        body.mg-dispatch-neon .dispatch-menu-link { min-height:49px !important; padding:6px !important; font-size:11px !important; gap:5px !important; }
        body.mg-dispatch-neon .dispatch-menu-icon { width:20px !important; height:20px !important; flex-basis:20px !important; }
        body.mg-dispatch-neon .dispatch-menu-icon svg { width:19px !important; height:19px !important; }
      }
      @media(max-width:720px) and (max-height:600px) {
        body.mg-dispatch-neon .dispatch-menu-header { min-height:64px !important; padding-top:8px !important; padding-bottom:8px !important; }
        body.mg-dispatch-neon .dispatch-menu-link { min-height:45px !important; }
        body.mg-dispatch-neon .dispatch-menu-footer { padding-top:7px !important; }
        body.mg-dispatch-neon .dispatch-menu-signout { min-height:40px !important; }
      }
    `;
    document.head.appendChild(menuPolish);
    const paletteStyles = document.createElement("style");
    paletteStyles.textContent = `
      .dispatch-menu-theme-picker[hidden] { display:none !important; }
      .dispatch-menu-theme-picker { margin:0 0 7px; padding:10px; border:1px solid rgba(200,89,219,.55); border-radius:13px; background:linear-gradient(145deg,#281039,#1c092d); }
      .dispatch-menu-theme-picker-title { margin:0 0 8px; color:#fff8ff; font-size:12px; font-weight:900; }
      .dispatch-menu-theme-options { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; }
      .dispatch-menu-theme-option { min-width:0; min-height:54px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; padding:5px 3px; border:1px solid rgba(200,89,219,.55); border-radius:10px; background:#230a37; color:#fff8ff; font-size:10px; line-height:1.1; font-weight:800; cursor:pointer; }
      .dispatch-menu-theme-option[aria-pressed="true"] { box-shadow:inset 0 0 0 1px #fff8ff,0 0 12px rgba(255,75,185,.2); }
      .dispatch-theme-swatch { width:27px; height:10px; border-radius:9px; border:1px solid rgba(255,255,255,.45); }
      .dispatch-theme-swatch.sunset { background:linear-gradient(90deg,#ff963f,#ff2998,#9239e8); }
      .dispatch-theme-swatch.twilight { background:linear-gradient(90deg,#4387ff,#9b72ff,#4bd9e9); }
      .dispatch-theme-swatch.midnight { background:linear-gradient(90deg,#21cad8,#3978ff,#5860d8); }
      .dispatch-menu-theme-toggle { width:100%; min-height:42px; display:flex; align-items:center; justify-content:center; gap:8px; border:1px solid rgba(200,89,219,.6); border-radius:12px; background:linear-gradient(145deg,#321044,#230a37); color:#fff8ff; font-size:13px; font-weight:900; cursor:pointer; }
      .dispatch-menu-theme-toggle svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.8; }
      body.mg-dispatch-neon .dispatch-menu-theme-toggle { border-color:rgba(200,89,219,.6)!important; background:linear-gradient(145deg,#321044,#230a37)!important; color:#fff8ff!important; }
      html.mg-theme-twilight, body.mg-theme-twilight {
        --mg-palette-bg:#08142c; --mg-palette-surface:linear-gradient(145deg,rgba(20,43,85,.97),rgba(12,24,56,.98));
        --mg-palette-soft:rgba(15,34,70,.96); --mg-palette-text:#f5f8ff; --mg-palette-muted:#cedcf7;
        --mg-palette-line:rgba(111,157,255,.65); --mg-palette-primary:#5b8dff; --mg-palette-secondary:#44d3e6;
        background:linear-gradient(180deg,rgba(9,18,52,.5),rgba(8,20,44,.82) 280px,#08142c 560px),url("/assets/images/vice-city-sunset.svg") center top/100% auto no-repeat,linear-gradient(165deg,#121d48,#08142c 62%,#060d20)!important;
        background-attachment:fixed!important; color:var(--mg-palette-text)!important;
      }
      body.mg-dispatch-neon.mg-theme-twilight > .topbar { background:linear-gradient(90deg,rgba(7,16,42,.8),rgba(28,25,74,.52)),url("/assets/images/vice-city-sunset.svg") center 52%/cover no-repeat!important; border-color:#5b8dff!important; }
      body.mg-theme-twilight :is(.panel,.card,.stat-card,.summary-card,.job-card,.invoice-card,.driver-card,.customer-card,.form-group,.section,.table-wrap,.content-card,.modal-content,.dialog-content,.workspace,.list-card,.payment-panel,.lookup-confirm,.filter-panel,.settings-card,.filters,.toolbar,.period-panel,.week-selector,.history-list,.workflow-panel,.route-panel,.detail-panel,.data-card,.table-card,.driver-list,.customer-list,.team-list,.invoice-box,.empty) {
        background:var(--mg-palette-surface)!important; color:var(--mg-palette-text)!important; border-color:var(--mg-palette-line)!important; box-shadow:0 8px 24px rgba(0,8,30,.3),inset 0 1px rgba(255,255,255,.06)!important;
      }
      body.mg-theme-twilight :is(h1,h2,h3,h4,h5,h6,label,.page-title,.section-title,strong,th,.welcome-greeting,.eyebrow,.stat-label,.stat-number,.stat-value,.summary-value,.job-number,.customer,.driver-name,.invoice-value) { color:var(--mg-palette-text)!important; }
      body.mg-theme-twilight :is(p,small,.muted,.subtitle,.description,.help-text,.text-muted,.stat-subtitle,.summary-label,.meta-label,.customer-email,.report-period,.visible-count) { color:var(--mg-palette-muted)!important; }
      body.mg-theme-twilight :is(input,select,textarea,.field input,.field select,.field textarea) { background:var(--mg-palette-soft)!important; color:var(--mg-palette-text)!important; border-color:var(--mg-palette-line)!important; }
      body.mg-theme-twilight :is(input,textarea)::placeholder { color:#bdc9e8!important; opacity:.9; }
      body.mg-theme-twilight :is(button,.button,.btn,[role="button"]:not(.card):not(.job-card),input[type="button"],input[type="submit"],a.button,a.btn,.primary-button,.secondary-button,.navigation a) {
        background:linear-gradient(105deg,#347cff 0%,#8058ef 55%,#41cde2 100%)!important; color:#fff!important; border-color:rgba(148,190,255,.78)!important; box-shadow:0 4px 14px rgba(20,67,170,.28)!important;
      }
      body.mg-theme-twilight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+1) { border-color:#558aff!important; }
      body.mg-theme-twilight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+2) { border-color:#42d2e5!important; }
      body.mg-theme-twilight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+3) { border-color:#a17aff!important; }
      body.mg-theme-twilight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n) { border-color:#c0a6ff!important; }
      body.mg-theme-twilight :is(.stat-number,.stat-value,.metric-value,.kpi-value,.price-value) { color:#a9c4ff!important; }
      body.mg-theme-twilight a:not(.button):not(.btn) { color:#93c9ff!important; }
      body.mg-theme-twilight :is(.status-pill,.status-badge,.badge,.job-status,.status-label) { background:rgba(43,73,135,.82)!important; color:#f7faff!important; border-color:rgba(113,169,255,.74)!important; }
      body.mg-theme-twilight :is(.status-pill.delivered,.status-pill.paid,.status-pill.success,.status-badge.available,.badge.success,.status.success) { background:rgba(13,111,123,.72)!important; border-color:#54dbe6!important; }
      body.mg-theme-twilight :is(.status-pill.cancelled,.status-pill.denied,.status-badge.busy,.badge.danger,.status.danger) { background:rgba(117,42,98,.76)!important; border-color:#ed78c8!important; }
      body.mg-theme-twilight :is(.status-pill.pending,.status-pill.unpaid,.status-pill.warning,.badge.warning,.status.warning) { background:rgba(105,77,33,.78)!important; border-color:#f1bc64!important; }
      body.mg-theme-twilight .dispatch-menu-header { background:linear-gradient(90deg,rgba(7,16,42,.34),rgba(24,20,73,.26)),url("/assets/images/vice-city-dashboard-banner.png") center 45%/cover no-repeat!important; border-color:#5b8dff!important; }
      body.mg-theme-twilight .dispatch-menu-group-title { color:#9fc7ff!important; }
      body.mg-theme-twilight .dispatch-menu-group-title:after { background:linear-gradient(90deg,#4e8dff,#a17aff,#42d2e5)!important; }
      body.mg-theme-twilight .dispatch-menu-link, body.mg-theme-twilight .dispatch-menu-theme-toggle, body.mg-theme-twilight .dispatch-menu-signout { background:linear-gradient(145deg,#142b55,#0d1b3c)!important; border-color:rgba(103,150,255,.72)!important; color:#f5f8ff!important; }
      body.mg-theme-twilight .dispatch-menu-link:nth-child(4n+2) { border-color:#42d2e5!important; }
      body.mg-theme-twilight .dispatch-menu-link:nth-child(4n+3) { border-color:#a17aff!important; }
      body.mg-theme-twilight .dispatch-menu-icon { color:#9fc7ff!important; }
      body.mg-theme-twilight .dispatch-menu-footer, body.mg-theme-twilight .dispatch-menu-links { background:#08142c!important; border-color:rgba(111,157,255,.5)!important; }
      body.mg-theme-twilight .dispatch-menu-theme-picker { background:linear-gradient(145deg,#142b55,#0d1b3c)!important; border-color:rgba(111,157,255,.65)!important; }
      body.mg-theme-twilight .dispatch-menu-theme-option { background:#0d1b3c!important; color:#f5f8ff!important; border-color:rgba(111,157,255,.6)!important; }
      body.mg-theme-twilight .dispatch-menu-brand, body.mg-theme-twilight .brand, body.mg-theme-twilight .brand span { background:linear-gradient(100deg,#75c8ff,#bd9bff,#46d6e7)!important; -webkit-background-clip:text!important; background-clip:text!important; color:transparent!important; -webkit-text-fill-color:transparent!important; }
      body.mg-theme-twilight .dispatch-menu-close, body.mg-theme-twilight .dispatch-menu-button { background:rgba(12,25,57,.92)!important; color:#f5f8ff!important; border-color:#75a7ff!important; }
      html.mg-theme-midnight, body.mg-theme-midnight {
        --mg-palette-bg:#050b1b; --mg-palette-surface:linear-gradient(145deg,rgba(16,28,53,.98),rgba(7,14,31,.99));
        --mg-palette-soft:rgba(10,22,43,.98); --mg-palette-text:#f3fbff; --mg-palette-muted:#b9d2e2;
        --mg-palette-line:rgba(67,195,226,.56); --mg-palette-primary:#30c8dc; --mg-palette-secondary:#4c83ff;
        background:linear-gradient(180deg,rgba(4,12,31,.68),rgba(5,11,27,.86) 280px,#050b1b 560px),url("/assets/images/vice-city-sunset.svg") center top/100% auto no-repeat,linear-gradient(165deg,#101b35,#050b1b 65%,#030711)!important;
        background-attachment:fixed!important; color:var(--mg-palette-text)!important;
      }
      body.mg-dispatch-neon.mg-theme-midnight > .topbar { background:linear-gradient(90deg,rgba(4,12,31,.86),rgba(12,26,51,.7)),url("/assets/images/vice-city-sunset.svg") center 52%/cover no-repeat!important; border-color:#2dc4d9!important; }
      body.mg-theme-midnight :is(.panel,.card,.stat-card,.summary-card,.job-card,.invoice-card,.driver-card,.customer-card,.form-group,.section,.table-wrap,.content-card,.modal-content,.dialog-content,.workspace,.list-card,.payment-panel,.lookup-confirm,.filter-panel,.settings-card,.filters,.toolbar,.period-panel,.week-selector,.history-list,.workflow-panel,.route-panel,.detail-panel,.data-card,.table-card,.driver-list,.customer-list,.team-list,.invoice-box,.empty) {
        background:var(--mg-palette-surface)!important; color:var(--mg-palette-text)!important; border-color:var(--mg-palette-line)!important; box-shadow:0 8px 22px rgba(0,5,18,.42),inset 0 1px rgba(255,255,255,.04)!important;
      }
      body.mg-theme-midnight :is(h1,h2,h3,h4,h5,h6,label,.page-title,.section-title,strong,th,.welcome-greeting,.eyebrow,.stat-label,.stat-number,.stat-value,.summary-value,.job-number,.customer,.driver-name,.invoice-value) { color:var(--mg-palette-text)!important; }
      body.mg-theme-midnight :is(p,small,.muted,.subtitle,.description,.help-text,.text-muted,.stat-subtitle,.summary-label,.meta-label,.customer-email,.report-period,.visible-count) { color:var(--mg-palette-muted)!important; }
      body.mg-theme-midnight :is(input,select,textarea,.field input,.field select,.field textarea) { background:var(--mg-palette-soft)!important; color:var(--mg-palette-text)!important; border-color:var(--mg-palette-line)!important; }
      body.mg-theme-midnight :is(input,textarea)::placeholder { color:#9bb6c9!important; opacity:.9; }
      body.mg-theme-midnight :is(button,.button,.btn,[role="button"]:not(.card):not(.job-card),input[type="button"],input[type="submit"],a.button,a.btn,.primary-button,.secondary-button,.navigation a) {
        background:linear-gradient(105deg,#14bcca 0%,#3477f6 55%,#5759d6 100%)!important; color:#fff!important; border-color:rgba(85,211,232,.72)!important; box-shadow:0 4px 14px rgba(4,23,50,.42)!important;
      }
      body.mg-theme-midnight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+1) { border-color:#39cfe0!important; }
      body.mg-theme-midnight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+2) { border-color:#4c83ff!important; }
      body.mg-theme-midnight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n+3) { border-color:#7377ef!important; }
      body.mg-theme-midnight :is(.stats,.stats-grid,.summary-grid) > :nth-child(4n) { border-color:#71d9e4!important; }
      body.mg-theme-midnight :is(.stat-number,.stat-value,.metric-value,.kpi-value,.price-value) { color:#61d9e8!important; }
      body.mg-theme-midnight a:not(.button):not(.btn) { color:#85d7eb!important; }
      body.mg-theme-midnight :is(.status-pill,.status-badge,.badge,.job-status,.status-label) { background:rgba(29,65,93,.82)!important; color:#f3fbff!important; border-color:rgba(67,195,226,.68)!important; }
      body.mg-theme-midnight :is(.status-pill.delivered,.status-pill.paid,.status-pill.success,.status-badge.available,.badge.success,.status.success) { background:rgba(13,97,88,.72)!important; border-color:#37c9b6!important; }
      body.mg-theme-midnight :is(.status-pill.cancelled,.status-pill.denied,.status-badge.busy,.badge.danger,.status.danger) { background:rgba(103,35,71,.76)!important; border-color:#e565aa!important; }
      body.mg-theme-midnight :is(.status-pill.pending,.status-pill.unpaid,.status-pill.warning,.badge.warning,.status.warning) { background:rgba(91,69,29,.78)!important; border-color:#e4b858!important; }
      body.mg-theme-midnight .dispatch-menu-header { background:linear-gradient(90deg,rgba(4,12,31,.45),rgba(10,23,42,.4)),url("/assets/images/vice-city-dashboard-banner.png") center 45%/cover no-repeat!important; border-color:#2dc4d9!important; }
      body.mg-theme-midnight .dispatch-menu-group-title { color:#59d9e8!important; }
      body.mg-theme-midnight .dispatch-menu-group-title:after { background:linear-gradient(90deg,#20c4d7,#3f82ff,#5e68dd)!important; }
      body.mg-theme-midnight .dispatch-menu-link, body.mg-theme-midnight .dispatch-menu-theme-toggle, body.mg-theme-midnight .dispatch-menu-signout { background:linear-gradient(145deg,#101c34,#091225)!important; border-color:rgba(67,195,226,.62)!important; color:#f3fbff!important; }
      body.mg-theme-midnight .dispatch-menu-link:nth-child(4n+2) { border-color:#4c83ff!important; }
      body.mg-theme-midnight .dispatch-menu-link:nth-child(4n+3) { border-color:#686de2!important; }
      body.mg-theme-midnight .dispatch-menu-icon { color:#59d9e8!important; }
      body.mg-theme-midnight .dispatch-menu-footer, body.mg-theme-midnight .dispatch-menu-links { background:#050b1b!important; border-color:rgba(67,195,226,.4)!important; }
      body.mg-theme-midnight .dispatch-menu-theme-picker { background:linear-gradient(145deg,#101c34,#091225)!important; border-color:rgba(67,195,226,.55)!important; }
      body.mg-theme-midnight .dispatch-menu-theme-option { background:#091225!important; color:#f3fbff!important; border-color:rgba(67,195,226,.5)!important; }
      body.mg-theme-midnight .dispatch-menu-brand, body.mg-theme-midnight .brand, body.mg-theme-midnight .brand span { background:linear-gradient(100deg,#49d6e5,#6295ff,#7e86f4)!important; -webkit-background-clip:text!important; background-clip:text!important; color:transparent!important; -webkit-text-fill-color:transparent!important; }
      body.mg-theme-midnight .dispatch-menu-close, body.mg-theme-midnight .dispatch-menu-button { background:rgba(7,15,32,.94)!important; color:#f3fbff!important; border-color:#35c8dc!important; }
      body.mg-theme-twilight #dispatchPickupMap button, body.mg-theme-midnight #dispatchPickupMap button { background:#f6f8fd!important; color:#18396f!important; border:1px solid #92a7c9!important; box-shadow:0 2px 7px rgba(7,23,61,.24)!important; }
      body.mg-theme-twilight #dispatchPickupMap button:not(.gm-control-active), body.mg-theme-midnight #dispatchPickupMap button:not(.gm-control-active) { background:transparent!important; color:inherit!important; border:0!important; box-shadow:none!important; }
    `;
    document.head.appendChild(paletteStyles);
  }

  const currentPage = window.location.pathname.split("/").pop().toLowerCase();
  const themeStorageKey = "mg_dispatch_theme";
  const themeChoices = { sunset:"Sunset", twilight:"Twilight", midnight:"Midnight" };
  const themeExcludedPages = new Set(["driver-onboarding.html", "customer-portal.html", "index.html"]);
  const themeEnabled = !themeExcludedPages.has(currentPage);
  let selectedTheme = "sunset";
  if (themeEnabled) {
    try {
      const savedTheme = localStorage.getItem(themeStorageKey);
      if (savedTheme && themeChoices[savedTheme]) selectedTheme = savedTheme;
    } catch (error) { console.warn("Unable to read saved MG Express theme.", error); }
    document.documentElement.classList.add("mg-theme-" + selectedTheme);
    document.body.classList.add("mg-theme-" + selectedTheme);
  }
  function fileName(url) { return new URL(url, window.location.origin).pathname.split("/").pop().toLowerCase(); }

  const overlay = document.createElement("div");
  overlay.className = "dispatch-menu-overlay";
  const menu = document.createElement("aside");
  menu.className = "dispatch-side-menu";

  const links = pageGroups.map(group => {
    const groupLinks = group.pages.map(page => {
      const active = fileName(page.href) === currentPage ? " active" : "";
      return `<a class="dispatch-menu-link${active}" href="${page.href}"><span class="dispatch-menu-icon" aria-hidden="true">${page.icon}</span><span>${page.label}</span></a>`;
    }).join("");
    return `<section class="dispatch-menu-group"><h2 class="dispatch-menu-group-title">${group.label}</h2><div class="dispatch-menu-group-links">${groupLinks}</div></section>`;
  }).join("");

  const themeTools = themeEnabled ? `
    <div class="dispatch-menu-theme-picker" id="dispatchThemePicker" hidden>
      <div class="dispatch-menu-theme-picker-title">Choose a theme</div>
      <div class="dispatch-menu-theme-options" role="group" aria-label="Choose a color theme">
        <button type="button" class="dispatch-menu-theme-option" data-theme-choice="sunset" aria-pressed="false"><span class="dispatch-theme-swatch sunset"></span><span>Sunset</span></button>
        <button type="button" class="dispatch-menu-theme-option" data-theme-choice="twilight" aria-pressed="false"><span class="dispatch-theme-swatch twilight"></span><span>Twilight</span></button>
        <button type="button" class="dispatch-menu-theme-option" data-theme-choice="midnight" aria-pressed="false"><span class="dispatch-theme-swatch midnight"></span><span>Midnight</span></button>
      </div>
    </div>
    <button id="dispatchMenuThemeToggle" class="dispatch-menu-theme-toggle" type="button" aria-expanded="false" aria-controls="dispatchThemePicker"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M12 3a9 9 0 1 0 0 18"/></svg><span id="dispatchMenuThemeLabel">Theme: Sunset</span></button>` : "";
  menu.innerHTML = `<div class="dispatch-menu-header"><button class="dispatch-menu-close" id="dispatchMenuClose" type="button" aria-label="Close navigation menu">×</button><div class="dispatch-menu-brand">COMMAND CENTER</div></div><nav class="dispatch-menu-links" aria-label="Command center navigation">${links}</nav><div class="dispatch-menu-footer">${themeTools}<button id="dispatchMenuSignOut" class="dispatch-menu-signout">Sign Out</button></div>`;

  const openButton = document.querySelector(".dispatch-menu-button") || document.createElement("button");
  openButton.className = "dispatch-menu-button";
  openButton.type = "button";
  openButton.setAttribute("aria-label", "Open navigation menu");
  openButton.innerHTML = "☰";

  function openMenu(){ overlay.classList.add("open"); menu.classList.add("open"); document.body.classList.add("dispatch-menu-open"); }
  function closeMenu(){ overlay.classList.remove("open"); menu.classList.remove("open"); document.body.classList.remove("dispatch-menu-open"); }

  document.body.appendChild(overlay); document.body.appendChild(menu);
  const header = document.querySelector(".topbar-inner") || document.querySelector(".topbar");
  if (header) {
    header.style.display="flex";
    header.style.justifyContent="space-between";
    header.style.alignItems="center";
    if (!header.contains(openButton)) header.appendChild(openButton);
  } else if (!openButton.isConnected) {
    openButton.classList.add("dispatch-menu-floating");
    document.body.appendChild(openButton);
  }

  openButton.addEventListener("click", openMenu); overlay.addEventListener("click", closeMenu);
  const themeToggle = document.getElementById("dispatchMenuThemeToggle");
  const themeLabel = document.getElementById("dispatchMenuThemeLabel");
  const themePicker = document.getElementById("dispatchThemePicker");
  const themeOptionButtons = [...menu.querySelectorAll("[data-theme-choice]")];
  function applyTheme(themeName, save = true) {
    if (!themeEnabled || !themeChoices[themeName]) return;
    selectedTheme = themeName;
    ["sunset", "twilight", "midnight"].forEach(name => {
      document.documentElement.classList.remove("mg-theme-" + name);
      document.body.classList.remove("mg-theme-" + name);
    });
    document.documentElement.classList.add("mg-theme-" + themeName);
    document.body.classList.add("mg-theme-" + themeName);
    if (save) {
      try { localStorage.setItem(themeStorageKey, themeName); }
      catch (error) { console.warn("Unable to save MG Express theme.", error); }
    }
    if (themeLabel) themeLabel.textContent = "Theme: " + themeChoices[themeName];
    themeOptionButtons.forEach(option => option.setAttribute("aria-pressed", String(option.dataset.themeChoice === themeName)));
  }
  if (themeToggle && themePicker) {
    applyTheme(selectedTheme, false);
    themeToggle.addEventListener("click", () => {
      const opening = themePicker.hidden;
      themePicker.hidden = !opening;
      themeToggle.setAttribute("aria-expanded", String(opening));
    });
    themeOptionButtons.forEach(option => option.addEventListener("click", () => {
      applyTheme(option.dataset.themeChoice);
      themePicker.hidden = true;
      themeToggle.setAttribute("aria-expanded", "false");
    }));
  }
  document.getElementById("dispatchMenuClose").addEventListener("click", closeMenu);
  document.getElementById("dispatchMenuSignOut").addEventListener("click", async function(){
    this.disabled=true; this.textContent="Signing Out...";
    try { const client=window.mgDispatchClient||window.mgSupabaseClient||window.mgSupabase||window.client; if(client?.auth?.signOut) await client.auth.signOut({ scope: "local" }); }
    catch(error){ console.error("MG Express sign-out error:",error); }
    finally {
      let savedTheme = null;
      try { savedTheme = localStorage.getItem(themeStorageKey); localStorage.clear(); if (savedTheme && themeChoices[savedTheme]) localStorage.setItem(themeStorageKey, savedTheme); }
      catch (error) { console.warn("Unable to preserve theme on sign out.", error); }
      sessionStorage.clear();
      window.location.replace(routeUrl("/index.html")+"?loggedout=1");
    }
  });
  window.addEventListener("mg-dispatch-ready", event => { const d=event.detail||{}; const box=document.getElementById("dispatchMenuUser"); if(box) box.textContent=d.name||d.email||"MG Express Dispatch"; });
  document.addEventListener("keydown", event => { if(event.key==="Escape") closeMenu(); });
  const existingEmail=document.getElementById("staffEmail")?.textContent?.trim(); if(existingEmail) document.getElementById("dispatchMenuUser").textContent=existingEmail;
  // Compact pages scroll inside panels; restore Android swipe-to-refresh.
  if (!document.querySelector('script[data-mg-pull-refresh]')) {
    const refreshScript = document.createElement("script");
    refreshScript.src = "/assets/js/mobile-pull-refresh.js?v=20261113-pull-v1";
    refreshScript.dataset.mgPullRefresh = "true";
    document.body.appendChild(refreshScript);
  }
})();

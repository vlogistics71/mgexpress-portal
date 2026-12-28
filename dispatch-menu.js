(() => {
  "use strict";

  const PORTAL_BASE = "";

  const KNOWN_ROUTES = new Set([
    "/dashboard.html", "/deliveries.html", "/pending-approval.html", "/ready-to-dispatch.html",
    "/assigned.html", "/closed-today.html", "/customer.html", "/leads.html", "/driver.html",
    "/master-contractors.html", "/markets.html", "/driver-onboarding.html", "/finances.html", "/payroll.html", "/invoices.html", "/Reports.html", "/history.html",
    "/team.html", "/settings.html", "/inbound-calls.html", "/process-serves.html", "/index.html"
  ]);

  // Netlify may serve extensionless or trailing-slash versions of the same page.
  // Normalize route identity before matching tabs and setting up mobile navigation.
  function pageName(pathname) {
    const leaf = String(pathname || "").replace(/\/+$/, "").split("/").pop().toLowerCase();
    if (!leaf) return "index.html";
    return leaf.endsWith(".html") ? leaf : leaf + ".html";
  }
  const knownPageNames = new Set([...KNOWN_ROUTES].map(pageName));
  const currentPage = pageName(window.location.pathname);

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
      { href: routeUrl("/driver.html"), label: "Drivers", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M5 7l4 3M19 7l-4 3M8 19l2-4M16 19l-2-4"/></svg>' },
      { href: routeUrl("/driver-onboarding.html"), label: "Driver Onboarding", icon: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="17" rx="2"/><circle cx="10" cy="10" r="2"/><path d="M7 16c.7-2 5.3-2 6 0M16 9h2M16 13h2M16 17h2"/></svg>' },
      { href: routeUrl("/master-contractors.html"), label: "Master Contractors", icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="3"/><circle cx="18" cy="9" r="2.5"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 14a5 5 0 0 1 5 5v1"/></svg>' },
      { href: routeUrl("/team.html"), label: "Team Management", icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20v-1a6 6 0 0 1 12 0v1zM15 15a5 5 0 0 1 6 5M18 3v4M16 5h4"/></svg>' },
      { href: routeUrl("/customer.html"), label: "Customers", icon: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20v-1a6 6 0 0 1 12 0v1zM15 15a5 5 0 0 1 6 5"/></svg>' }
    ]},
    { label: "Finance", pages: [
      { href: routeUrl("/finances.html"), label: "Finances", icon: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="17" height="15" rx="3"/><path d="M3 9h17m-2 3h4v5h-4a2.5 2.5 0 0 1 0-5z"/></svg>' }
    ]},
    { label: "Account", pages: [
      { href: routeUrl("/markets.html"), label: "Market Management", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></svg>' },
      { href: routeUrl("/settings.html"), label: "Settings", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="m19 13.5 2 1.2-2 3.5-2.2-1a8 8 0 0 1-2 1.2L14.5 21h-4L10 18.4a8 8 0 0 1-2-1.2l-2.2 1-2-3.5 2-1.2a8 8 0 0 1 0-2.3l-2-1.2 2-3.5L8 7.5a8 8 0 0 1 2-1.2L10.5 4h4l.5 2.3a8 8 0 0 1 2 1.2l2.2-1 2 3.5-2 1.2a8 8 0 0 1 0 2.3z"/></svg>' }
    ]}
  ];

  const style = document.createElement("style");
  style.textContent = `
    .mg-driver-nav-desktop{display:none}
    @media(max-width:720px),(hover:none) and (pointer:coarse){html body .dispatch-menu-link.mg-market-desktop-only{display:none!important}}
    @media(min-width:721px){.dispatch-menu-link.mg-legacy-onboard-nav,.mg-driver-nav-mobile{display:none!important}.mg-driver-nav-desktop{display:inline!important}}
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
  const compactPage = currentPage.replace(/\.html$/, "");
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
  const dispatchThemePage = currentPage;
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
  }

  function fileName(url) { return pageName(new URL(url, window.location.origin).pathname); }

  const overlay = document.createElement("div");
  overlay.className = "dispatch-menu-overlay";
  const menu = document.createElement("aside");
  menu.className = "dispatch-side-menu";
  menu.id = "mgDispatchSideMenu";

  const links = pageGroups.map(group => {
    const groupLinks = group.pages.filter(page => !window.matchMedia("(min-width:721px)").matches || fileName(page.href) !== "driver-onboarding.html").map(page => {
      const file = fileName(page.href);
      const active = file === currentPage ? " active" : "";
      const legacy = file === "driver-onboarding.html" ? " mg-legacy-onboard-nav" : "";
      const desktopOnly = file === "markets.html" ? " mg-market-desktop-only" : "";
      const label = file === "driver.html" ? '<span class="mg-driver-nav-desktop">Driver Management</span><span class="mg-driver-nav-mobile">Drivers</span>' : page.label;
      return `<a class="dispatch-menu-link${active}${legacy}${desktopOnly}" href="${page.href}"${active ? ' aria-current="page"' : ""}><span class="dispatch-menu-icon" aria-hidden="true">${page.icon}</span><span>${label}</span></a>`;
    }).join("");
    return `<section class="dispatch-menu-group"><h2 class="dispatch-menu-group-title">${group.label}</h2><div class="dispatch-menu-group-links">${groupLinks}</div></section>`;
  }).join("");

  menu.innerHTML = `<div class="dispatch-menu-header"><button class="dispatch-menu-close" id="dispatchMenuClose" type="button" aria-label="Close navigation menu">×</button><div class="dispatch-menu-brand">COMMAND CENTER</div></div><nav class="dispatch-menu-links" aria-label="Command center navigation">${links}</nav><div class="dispatch-menu-footer"><button id="dispatchMenuSignOut" class="dispatch-menu-signout">Sign Out</button></div>`;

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
  document.getElementById("dispatchMenuClose").addEventListener("click", closeMenu);
  document.getElementById("dispatchMenuSignOut").addEventListener("click", async function(){
    this.disabled=true; this.textContent="Signing Out...";
    try { const client=window.mgDispatchClient||window.mgSupabaseClient||window.mgSupabase||window.client; if(client?.auth?.signOut) await client.auth.signOut({ scope: "local" }); }
    catch(error){ console.error("MG Express sign-out error:",error); }
    finally { localStorage.clear(); sessionStorage.clear(); window.location.replace(routeUrl("/index.html")+"?loggedout=1"); }
  });
  window.addEventListener("mg-dispatch-ready", event => { const d=event.detail||{}; const box=document.getElementById("dispatchMenuUser"); if(box) box.textContent=d.name||d.email||"MG Express Dispatch"; });
  document.addEventListener("keydown", event => { if(event.key==="Escape") closeMenu(); });

  // Mobile monitoring navigation. Desktop menu and all existing page routes stay intact.
  if (currentPage !== "index.html" && knownPageNames.has(currentPage)) {
    const mobileStyle = document.createElement("style");
    mobileStyle.id = "mg-mobile-navigation-style";
    mobileStyle.textContent = `
      #mgMobileNav { display:none; }
      #mgMobileRevenue {display:none!important}
      @media screen and (max-width:720px) {
        html body.mg-mobile-nav-enabled .dispatch-side-menu #mgMobileRevenue {
          display:grid!important;grid-template-columns:30px minmax(0,1fr) auto;
          align-items:center;gap:9px;min-height:54px;padding:9px 12px;
          margin:0 0 8px;border:2px solid #19c9ff;border-radius:12px;
          background:rgba(35,8,55,.48)!important;
          box-shadow:0 0 10px rgba(0,190,255,.34);
          color:#fff8ff!important;
        }
        #mgMobileRevenue svg {width:24px;height:24px;fill:none;stroke:#ff55ad;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        #mgMobileRevenue .mg-revenue-label {font-size:12px;font-weight:800;text-transform:uppercase}
        #mgMobileRevenue strong {font-size:clamp(16px,5vw,24px);line-height:1.1;text-align:right;overflow-wrap:anywhere}
      }
      html body.mg-main-dashboard .stats > #mgMobileCreateJobCard { display:none !important; }

      /* Mobile overview: greeting and date replace the branding and page title. */
      @media screen and (max-width:720px) {
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) > .topbar,
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .page-heading h1,
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .page-heading .eyebrow {
          display:none !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) main.container {
          padding-top:12px !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .page-heading {
          display:block !important;
          flex:0 0 auto !important;
          margin:0 0 8px !important;
          padding:0 !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .page-heading > div {
          display:block !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .welcome-stack {
          margin:0 !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #welcomeGreeting {
          font-size:clamp(20px,5.5vw,27px) !important;
          line-height:1.12 !important;
          white-space:normal !important;
          color:#fff8ff !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #welcomeDate {
          font-size:12px !important;
          margin-top:3px !important;
          line-height:1.2 !important;
          color:#f6dff2 !important;
        }
      }

      @media screen and (max-width:720px) {
        html body.mg-dispatch-neon.mg-mobile-nav-enabled #mgMobileNav > .mg-mobile-tab {
          background:transparent !important; background-image:none !important;
          color:#e9cbed !important; -webkit-text-fill-color:currentColor !important;
          border:1px solid transparent !important; box-shadow:none !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled #mgMobileNav > .mg-mobile-tab[aria-current="page"],
        html body.mg-dispatch-neon.mg-mobile-nav-enabled #mgMobileNav > .mg-mobile-tab[aria-expanded="true"] {
          background:rgba(255,67,173,.09) !important; background-image:none !important;
          border-color:rgba(255,100,200,.35) !important; color:#ff80ca !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #cardReadyDispatch,
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #newQuoteButton {
          display:none !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .stats > #mgMobileCreateJobCard {
          display:grid !important; grid-column:2; grid-row:2;
          --dash-accent:#ff963f;
          --dash-surface:linear-gradient(145deg,rgba(78,37,19,.32),rgba(31,8,43,.42));
          --dash-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2048%2048%22%20fill%3D%22none%22%20stroke%3D%22%23000%22%20stroke-width%3D%223%22%20stroke-linecap%3D%22round%22%3E%3Ccircle%20cx%3D%2224%22%20cy%3D%2224%22%20r%3D%2219%22%2F%3E%3Cpath%20d%3D%22M24%2014v20M14%2024h20%22%2F%3E%3C%2Fsvg%3E");
          background:var(--dash-surface) !important; border-color:var(--dash-accent) !important;
          cursor:pointer; touch-action:manipulation;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #mgMobileCreateJobCard::after {
          content:none !important;display:none !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #mgMobileCreateJobCard .stat-label {
          color:#fff8ff !important; -webkit-text-fill-color:#fff8ff !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #cardRevenueToday {
          grid-row:3;
        }
      }
      @media screen and (max-width:650px) {
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) .stats > #mgMobileCreateJobCard {
          grid-column:4 !important;grid-row:1 !important;
          grid-template-columns:minmax(0,1fr) !important;
          grid-template-rows:1fr 1fr !important;
          gap:3px !important; padding:5px 3px !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #mgMobileCreateJobCard::before {
          grid-row:1 !important;align-self:end !important;width:25px !important;height:25px !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #mgMobileCreateJobCard .stat-label {
          grid-row:2 !important;align-self:start !important;text-align:center !important;
        }
        html body.mg-main-dashboard.mg-mobile-nav-enabled:not(.mobile-create-expanded) #cardRevenueToday {
          grid-row:2 !important;
        }
      }
      @media screen and (max-width:720px) {
        html body.mg-dispatch-neon.mg-mobile-nav-enabled {
          --mg-mobile-nav-height:calc(62px + env(safe-area-inset-bottom, 0px));
          box-sizing:border-box !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled:not(.mobile-create-expanded):not(.dispatch-map-expanded) {
          padding-bottom:var(--mg-mobile-nav-height) !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-menu-button {
          display:none !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled #mgMobileNav {
          position:fixed; inset:auto 0 0; z-index:180;
          height:var(--mg-mobile-nav-height); box-sizing:border-box;
          display:grid; grid-template-columns:repeat(5,minmax(0,1fr));
          align-items:stretch; gap:2px;
          padding:4px 6px calc(4px + env(safe-area-inset-bottom, 0px));
          border-top:1px solid rgba(255,86,190,.7);
          background:rgba(25,6,42,.96); backdrop-filter:blur(14px);
          box-shadow:0 -5px 20px rgba(8,0,20,.35);
        }
        #mgMobileNav .mg-mobile-tab {
          min-width:0; min-height:44px; margin:0; padding:3px 0;
          display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px;
          font:700 11px/1.15 system-ui,sans-serif; white-space:nowrap;
          text-decoration:none; color:#e9cbed; -webkit-text-fill-color:currentColor;
          background:transparent; border:1px solid transparent; border-radius:11px;
          box-shadow:none; cursor:pointer; touch-action:manipulation;
        }
        #mgMobileNav .mg-mobile-tab svg {
          width:23px;height:23px;display:block;fill:none;stroke:currentColor;
          stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;
        }
        #mgMobileNav .mg-mobile-tab[aria-current="page"],
        #mgMobileNav .mg-mobile-tab[aria-expanded="true"] {
          color:#ff80ca; background:rgba(255,67,173,.09); border-color:rgba(255,100,200,.35);
        }
        #mgMobileNav .mg-mobile-tab:focus-visible {outline:2px solid #ffb471;outline-offset:-2px}
        html body.mg-dispatch-neon.mg-mobile-nav-enabled.mobile-create-expanded #mgMobileNav,
        html body.mg-dispatch-neon.mg-mobile-nav-enabled.dispatch-map-expanded #mgMobileNav {
          display:none !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-group:not(:last-child) {
          display:none !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu {
          z-index:1101 !important;
          top:auto !important;right:8px !important;
          bottom:calc(var(--mg-mobile-nav-height) + 7px) !important;
          width:calc(100% - 16px) !important;max-width:430px !important;
          height:auto !important;max-height:calc(100dvh - var(--mg-mobile-nav-height) - 20px) !important;
          border:1px solid rgba(255,85,190,.7) !important;border-radius:18px !important;
          background:linear-gradient(180deg,rgba(25,6,43,.45),rgba(25,6,43,.88)),url("/assets/images/vice-city-dashboard-banner.png") center top/cover no-repeat !important;
          box-shadow:0 10px 34px rgba(8,0,20,.55) !important;
          transform:translateY(calc(100% + var(--mg-mobile-nav-height) + 20px));
          visibility:hidden;transition:transform .2s ease,visibility .2s ease;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu.open {
          transform:translateY(0);visibility:visible;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-header {
          min-height:48px !important;padding:10px 48px 8px 14px !important;
          justify-content:flex-start !important;background:transparent !important;border-bottom:0 !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-brand {
          font-size:20px !important;text-align:left !important;letter-spacing:0 !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-close {
          width:32px !important;height:32px !important;min-height:32px !important;
          font-size:22px !important;padding:0 !important;right:10px !important;
          background:rgba(35,8,55,.4) !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-links {
          flex:0 1 auto !important;overflow:auto !important;padding:4px 12px 0 !important;background:transparent !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-group {
          margin:0 !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-group-title {
          display:none !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-footer {
          padding:7px 12px 12px !important;border:0 !important;background:transparent !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-link,
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-signout {
          min-height:48px !important;display:flex !important;align-items:center !important;
          justify-content:flex-start !important;gap:10px !important;padding:8px 12px !important;
          border-radius:11px !important;background:rgba(35,8,55,.48) !important;background-image:none !important;
          box-shadow:none !important;color:#fff8ff !important;-webkit-text-fill-color:#fff8ff !important;
          font-size:15px !important;border:1px solid rgba(231,106,218,.65) !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-signout {
          justify-content:center !important;border-color:rgba(255,150,90,.75) !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-menu-overlay {
          z-index:1100 !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled .dispatch-side-menu .dispatch-menu-group-links {
          grid-template-columns:1fr !important;
        }
        html body.mg-dispatch-neon.mg-mobile-nav-enabled.mg-deliveries-page .container {
          padding-top:12px !important;
        }
      }
    `;
    document.head.appendChild(mobileStyle);
    const nav = document.createElement("nav");
    nav.id = "mgMobileNav";
    nav.setAttribute("aria-label", "Mobile dispatch navigation");
    const tabs = [
      { label:"Home", href:routeUrl("/dashboard.html"), pages:["dashboard.html"], icon:'<svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/></svg>' },
      { label:"Orders", href:routeUrl("/deliveries.html"), pages:["deliveries.html","pending-approval.html","ready-to-dispatch.html","assigned.html","closed-today.html","history.html","process-serves.html"], icon:'<svg viewBox="0 0 24 24"><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M7.5 5l9 4"/></svg>' },
      { label:"Drivers", href:routeUrl("/driver.html"), pages:["driver.html","driver-onboarding.html"], icon:pageGroups[0].pages[1].icon },
      { label:"Calls", href:routeUrl("/inbound-calls.html"), pages:["inbound-calls.html"], icon:pageGroups[0].pages[2].icon }
    ];
    tabs.forEach(tab => {
      const link = document.createElement("a");
      link.className = "mg-mobile-tab";
      link.href = tab.label === "Home" ? tab.href + "?v=20261201-mobile-home-fix-v1" : tab.href;
      if (tab.pages.includes(currentPage)) link.setAttribute("aria-current","page");
      link.innerHTML = tab.icon + "<span>" + tab.label + "</span>";
      link.querySelector("svg").setAttribute("aria-hidden","true");
      nav.appendChild(link);
    });
    const more = document.createElement("button");
    more.type = "button";
    more.className = "mg-mobile-tab";
    more.setAttribute("aria-expanded","false");
    menu.id = "mgDispatchSideMenu";
    more.setAttribute("aria-controls",menu.id);
    if (["settings.html","master-contractors.html","finances.html","payroll.html"].includes(currentPage)) more.setAttribute("aria-current","page");
    more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>More</span>';
    const revenue = document.createElement("a");
    revenue.href = routeUrl("/finances.html");
    revenue.id = "mgMobileRevenue";
    revenue.setAttribute("aria-label","Today's revenue");
    revenue.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v5c0 4 16 4 16 0V5M4 10v5c0 4 16 4 16 0v-5M4 15v4c0 4 16 4 16 0v-4"/></svg><span class="mg-revenue-label">Today’s Revenue</span><strong aria-live="polite">—</strong>';
    const mobileLinks = document.createElement("div");
    mobileLinks.id = "mgMobileMoreLinks";
    for (const path of ["/master-contractors.html", "/settings.html"]) {
      const original = [...menu.querySelectorAll("a.dispatch-menu-link")].find(link => fileName(link.href) === fileName(path));
      if (original) {
        const link = original.cloneNode(true);
        link.classList.add("mg-mobile-more-link");
        mobileLinks.appendChild(link);
      }
    }
    menu.querySelector(".dispatch-menu-links").prepend(revenue, mobileLinks);
    let revenueLoading = false;
    async function refreshMobileRevenue() {
      if (revenueLoading || !window.matchMedia("(max-width:720px)").matches) return;
      const value = revenue.querySelector("strong");
      revenueLoading = true;
      value.textContent = "…";
      try {
        let db = window.mgDispatchClient || window.mgSupabaseClient || window.mgSupabase || window.client;
        if (!db?.auth && window.supabase) {
          await new Promise((resolve,reject) => {
            const script = document.createElement("script");
            script.src = "/assets/js/config.js";
            script.onload = resolve;script.onerror = reject;
            document.head.appendChild(script);
          });
          db = window.mgSupabase;
        }
        if (!db?.auth) throw new Error("Dispatch connection unavailable");
        const auth = await db.auth.getSession();
        const session = auth.data?.session;
        if (auth.error || !session) throw new Error("No dispatch session");
        const profile = await db.from("profiles").select("role").eq("id",session.user.id).maybeSingle();
        if (profile.error || !["admin","staff","dispatcher"].includes(String(profile.data?.role || "").toLowerCase())) throw new Error("Dispatch access required");
        const start = new Date();start.setHours(0,0,0,0);
        const end = new Date(start);end.setDate(end.getDate()+1);
        let total = 0;
        // Match the dashboard's paid-date and charge fallback rules.
        for (let offset=0;;offset+=500) {
          const result = await db.from("quotes").select("*").eq("payment_status","paid").order("id",{ascending:true}).range(offset,offset+499);
          if (result.error) throw result.error;
          const rows = result.data || [];
          for (const job of rows) {
            const paid = new Date(job.payment_received_at || job.paid_at || job.updated_at || job.created_at || "");
            if (!(paid >= start && paid < end)) continue;
            const charge = Number(job.customer_charge);
            const approved = Number(job.approved_price);
            total += Number.isFinite(charge) ? charge : Number.isFinite(approved) ? approved : 0;
          }
          if (rows.length < 500) break;
        }
        value.textContent = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(total);
      } catch (error) {
        value.textContent = "Unavailable";
        console.warn("MG Express mobile revenue:",error?.message || error);
      } finally {revenueLoading=false;}
    }
    more.addEventListener("click",() => {
      if(menu.classList.contains("open")) closeMenu();
      else {openMenu();refreshMobileRevenue();}
    });
    nav.appendChild(more);
    document.body.appendChild(nav);
    // Keep the original job form and Ready count wired up; change only the phone presentation.
    if (currentPage === "dashboard.html") {
      const originalCreate = document.getElementById("newQuoteButton");
      const stats = document.querySelector("body.mg-main-dashboard .stats");
      if (originalCreate && stats && document.getElementById("cardReadyDispatch") && !document.getElementById("mgMobileCreateJobCard")) {
        const createCard = document.createElement("button");
        createCard.type = "button";
        createCard.id = "mgMobileCreateJobCard";
        createCard.className = "stat-card stat-button";
        createCard.innerHTML = '<span class="stat-label">Create New Job</span>';
        createCard.addEventListener("click", () => originalCreate.click());
        stats.appendChild(createCard);
      }
    }
    document.body.classList.add("mg-mobile-nav-enabled");
    const phoneLayout = window.matchMedia("(max-width:720px)");
    const title = menu.querySelector(".dispatch-menu-brand");
    function syncMobileMenu() {
      if (title) title.textContent = phoneLayout.matches ? "More" : "Command Center";
      more.setAttribute("aria-expanded",String(phoneLayout.matches && menu.classList.contains("open")));
    }
    new MutationObserver(syncMobileMenu).observe(menu,{attributes:true,attributeFilter:["class"]});
    phoneLayout.addEventListener("change",() => { closeMenu(); syncMobileMenu(); });
    syncMobileMenu();
  }

  const existingEmail=document.getElementById("staffEmail")?.textContent?.trim(); const menuUser=document.getElementById("dispatchMenuUser"); if(existingEmail && menuUser) menuUser.textContent=existingEmail;
  // Let the browser own pull-to-refresh. Keep the compact body and inner panels
  // at their current dimensions; only allow the scroll chain to reach the viewport.
  if (dispatchThemePage !== "index.html") {
    document.documentElement.classList.add("mg-native-refresh");
    const nativeRefreshStyle = document.createElement("style");
    nativeRefreshStyle.id = "mg-native-refresh-style";
    nativeRefreshStyle.textContent = `
      @media screen and (max-width:720px) {
        html.mg-native-refresh {
          overflow-x:hidden !important;
          overflow-y:auto !important;
          overscroll-behavior-y:auto !important;
        }
        html.mg-native-refresh body {
          overscroll-behavior-y:auto !important;
        }
        /* Allow read-only data lists to chain vertically at their top edge.
           Keep horizontal containment and the existing panel sizes. */
        html.mg-native-refresh body.mg-compact-screen > main > :is(.customer-list,.invoice-list,.driver-list,#historyList),
        html.mg-native-refresh body.mg-compact-driver > main #driversGrid,
        html.mg-native-refresh body.mg-compact-reports > main > .section-grid,
        html.mg-native-refresh body.mg-compact-team > main .team-list,
        html.mg-native-refresh body.mg-compact-screen[data-workspace] > main > .panel .rows,
        html.mg-native-refresh body.mg-compact-driver-applications > main > #grid,
        html.mg-native-refresh body.mg-compact-jobs > main > .jobs-list,
        html.mg-native-refresh body.mg-compact-customer-details > main .page-grid,
        html.mg-native-refresh body.mg-compact-inbound-calls > main > #cards,
        html.mg-native-refresh body.mg-deliveries-page #deliveryList {
          overscroll-behavior-y:auto !important;
        }
        /* Do not start browser refresh while an editor, dialog or expanded map
           is active. No document touch listeners or synthetic reloads. */
        html.mg-native-refresh:has(
          body:is(.mobile-create-expanded,.desktop-create-expanded,.dispatch-map-expanded,.dispatch-menu-open,.mg-menu-open,.modal-open),
          .modal-backdrop:is(.open,.show,.active,[aria-hidden="false"]),
          dialog[open],
          .job-modal:not([hidden]),
          .route-modal:not([hidden]),
          .mg-team-invite-open,
          :is(input,textarea,select,[contenteditable="true"]):focus
        ),
        html.mg-native-refresh.mg-refresh-editor {
          overscroll-behavior-y:contain !important;
        }
      }
    `;
    document.head.appendChild(nativeRefreshStyle);
    if (compactPage === "job") document.documentElement.classList.add("mg-refresh-editor");
  }

  // The shared desktop menu uses an isolated palette; phone navigation and page backgrounds are untouched.
  const graphiteMenuStyle = document.createElement("style");
  graphiteMenuStyle.id = "mg-desktop-command-graphite";
  graphiteMenuStyle.textContent = `
@media screen and (min-width:721px){
html body #mgDispatchSideMenu.dispatch-side-menu{width:min(88vw,400px)!important;background:#101113!important;background-image:none!important;color:#f5faff!important;border-left:1px solid #345b7b!important;box-shadow:-16px 0 50px rgba(0,0,0,.42)!important;color-scheme:dark}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-header{min-height:80px!important;justify-content:flex-start!important;padding:12px 56px 12px 16px!important;background:#101113!important;background-image:none!important;border-bottom:1px solid #293c50!important;box-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-brand{font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:22px!important;font-weight:750!important;letter-spacing:-.02em!important;line-height:1.2!important;text-align:left!important;text-transform:none!important;background:none!important;color:#f5faff!important;-webkit-text-fill-color:#f5faff!important;text-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-brand::after{content:'MG EXPRESS • DISPATCH'!important;display:block!important;font-size:11px!important;line-height:1.4!important;font-weight:600!important;letter-spacing:.09em!important;color:#38bdf8!important;-webkit-text-fill-color:#38bdf8!important;margin-top:5px}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-close{right:14px!important;width:38px!important;height:38px!important;min-height:38px!important;border:1px solid #345b7b!important;border-radius:8px!important;background:#161b23!important;background-image:none!important;color:#b8c7d8!important;-webkit-text-fill-color:#b8c7d8!important;box-shadow:none!important;font-size:23px!important;line-height:1!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links{background:#101113!important;background-image:none!important;padding:12px 14px!important;scrollbar-width:thin;scrollbar-color:#345b7b #101113;overflow-y:auto!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group{margin:0 0 13px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group:last-child{margin-bottom:0!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group-title{font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:12px!important;line-height:1.2!important;letter-spacing:.08em!important;font-weight:650!important;color:#94a5b8!important;-webkit-text-fill-color:#94a5b8!important;text-shadow:none!important;margin:0 2px 6px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group-title::after{background:#293c50!important;background-image:none!important;height:1px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group-links{display:grid!important;grid-template-columns:1fr!important;gap:5px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link,html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link:visited{box-sizing:border-box!important;min-height:44px!important;height:auto!important;padding:8px 12px!important;gap:12px!important;border:1px solid #293c50!important;border-radius:8px!important;background:#161b23!important;background-image:none!important;color:#f5faff!important;-webkit-text-fill-color:#f5faff!important;box-shadow:none!important;backdrop-filter:none!important;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:15px!important;font-weight:600!important;line-height:1.2!important;text-shadow:none!important;transform:none!important;filter:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link .dispatch-menu-icon{color:#38bdf8!important;flex:0 0 22px!important;width:22px!important;height:22px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-icon svg{width:22px!important;height:22px!important;stroke:currentColor!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link::after{content:''!important;display:block!important;width:5px;height:5px;border-top:1.5px solid #64748b;border-right:1.5px solid #64748b;transform:rotate(45deg);margin-left:auto;flex:none}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link.active,html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link.active:visited{background:#142b39!important;background-image:none!important;border-color:#38bdf8!important;color:#38bdf8!important;-webkit-text-fill-color:#38bdf8!important;box-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link:hover{background:#1b2a37!important;background-image:none!important;border-color:#345b7b!important;filter:none!important;transform:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link.active:hover{border-color:#38bdf8!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-footer{padding:10px 12px!important;background:#101113!important;background-image:none!important;border-top:1px solid #293c50!important;box-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-signout{min-height:44px!important;padding:9px 12px!important;border:1px solid #76505a!important;border-radius:8px!important;background:#21191e!important;background-image:none!important;color:#ff9ba9!important;-webkit-text-fill-color:#ff9ba9!important;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:15px!important;font-weight:650!important;text-shadow:none!important;box-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-signout:hover{background:#302028!important;border-color:#ff9ba9!important}
html body #mgDispatchSideMenu.dispatch-side-menu :is(a,button):focus-visible{outline:2px solid #38bdf8!important;outline-offset:2px!important}
html body .dispatch-menu-overlay{background:rgba(5,8,12,.68)!important}
/* Keep the page's opener below the open drawer on every desktop workspace. */
html body.dispatch-menu-open .dispatch-menu-button,
html body.dispatch-menu-open #mgDesktopHomeShortcut{visibility:hidden!important;pointer-events:none!important;opacity:0!important}
html body.dispatch-menu-open > .dispatch-menu-overlay.open{z-index:12000!important}
html body.dispatch-menu-open > #mgDispatchSideMenu.dispatch-side-menu.open{z-index:12001!important}

html body .dispatch-menu-button.dispatch-menu-button{background:#161b23!important;background-image:none!important;border-color:#345b7b!important;color:#38bdf8!important;-webkit-text-fill-color:#38bdf8!important;box-shadow:none!important}
html body #mgDispatchSideMenu.dispatch-side-menu #mgMobileRevenue{display:none!important}
}
@media screen and (min-width:721px) and (max-height:800px){
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-header{min-height:66px!important;padding-top:9px!important;padding-bottom:9px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links{padding-top:9px!important;padding-bottom:9px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group{margin-bottom:10px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group-title{margin-bottom:5px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-group-links{gap:4px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links a.dispatch-menu-link{min-height:38px!important;padding:6px 12px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-footer{padding:8px 12px!important}
html body #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-signout{min-height:39px!important}
}
`;
  document.head.appendChild(graphiteMenuStyle);
  // The phone More sheet is intentionally independent of the full desktop menu.
  const mobileMoreStyle = document.createElement("style");
  mobileMoreStyle.id = "mg-mobile-more-graphite";
  mobileMoreStyle.textContent = `
    #mgMobileMoreLinks{display:none!important}
    @media screen and (max-width:720px){
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu{background:#15191f!important;background-image:none!important;border:1px solid #354657!important;box-shadow:0 12px 34px #0009!important;color:#f5faff!important;color-scheme:dark}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-header{background:#15191f!important;background-image:none!important;border:0!important;box-shadow:none!important;min-height:56px!important;padding:12px 56px 9px 14px!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-brand{font:750 21px/1.2 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;background:none!important;color:#f5faff!important;-webkit-text-fill-color:#f5faff!important;text-shadow:none!important;text-transform:none!important;letter-spacing:-.02em!important;text-align:left!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-close{width:36px!important;height:36px!important;min-height:36px!important;border:1px solid #435364!important;border-radius:9px!important;background:#20262e!important;background-image:none!important;color:#cbd5e1!important;-webkit-text-fill-color:#cbd5e1!important;box-shadow:none!important;text-shadow:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links{padding:5px 12px 0!important;background:none!important;overflow:auto!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-links > .dispatch-menu-group{display:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileMoreLinks{display:grid!important;grid-template-columns:1fr;gap:8px}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileRevenue{display:grid!important;grid-template-columns:26px minmax(0,1fr) auto 8px;align-items:center;gap:9px;min-height:62px;padding:11px 12px!important;margin:0 0 9px;border:1px solid #365267!important;border-radius:11px!important;background:#1c252e!important;background-image:none!important;box-shadow:none!important;text-decoration:none!important;color:#f5faff!important;-webkit-text-fill-color:#f5faff!important;text-shadow:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileRevenue svg{width:24px;height:24px;stroke:#38bdf8!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileRevenue .mg-revenue-label{font:650 11px/1.25 system-ui,sans-serif!important;color:#c2cfdb!important;-webkit-text-fill-color:#c2cfdb!important;letter-spacing:.03em}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileRevenue strong{font:750 clamp(16px,5vw,23px)/1.2 system-ui,sans-serif!important;color:#4ade80!important;-webkit-text-fill-color:#4ade80!important;text-shadow:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileMoreLinks a.dispatch-menu-link{display:flex!important;align-items:center!important;min-height:49px!important;padding:10px 12px!important;gap:10px!important;border:1px solid #35424e!important;border-radius:10px!important;background:#20262e!important;background-image:none!important;color:#f5faff!important;-webkit-text-fill-color:#f5faff!important;font:650 15px/1.2 system-ui,sans-serif!important;text-transform:none!important;text-shadow:none!important;box-shadow:none!important;filter:none!important;transform:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileMoreLinks a.dispatch-menu-link .dispatch-menu-icon{color:#38bdf8!important;width:23px!important;height:23px!important;flex:0 0 23px!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileMoreLinks a[href="/settings.html"] .dispatch-menu-icon{color:#a8b5c4!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu #mgMobileMoreLinks a.dispatch-menu-link.active{border-color:#38bdf8!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu :is(#mgMobileRevenue,#mgMobileMoreLinks a.dispatch-menu-link)::after{content:''!important;display:block!important;width:6px;height:6px;flex:none;margin-left:auto;border-right:1.5px solid #8797a8;border-top:1.5px solid #8797a8;transform:rotate(45deg)}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-footer{display:flex!important;justify-content:center!important;margin:9px 12px 0!important;padding:5px 0 10px!important;border-top:1px solid #303b46!important;background:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu .dispatch-menu-signout{width:auto!important;min-height:44px!important;min-width:100px!important;padding:7px 16px!important;border:0!important;background:none!important;background-image:none!important;box-shadow:none!important;color:#f87171!important;-webkit-text-fill-color:#f87171!important;font:650 14px/1.2 system-ui,sans-serif!important;text-shadow:none!important}
      html body.mg-mobile-nav-enabled #mgDispatchSideMenu.dispatch-side-menu :is(a,button):focus-visible{outline:2px solid #38bdf8!important;outline-offset:2px!important}
      html body.mg-mobile-nav-enabled .dispatch-menu-overlay{background:#05080cab!important}
    }
  `;
  document.head.appendChild(mobileMoreStyle);

  // One desktop Home shortcut per dispatch workspace, independent of the menu.
  const homePages = new Set([...compactWorkspacePages, "deliveries", "inbound-calls", "job"]);
  if (homePages.has(compactPage) && compactPage !== "dashboard") {
    const main = document.querySelector("main");
    if (main && !document.getElementById("mgDesktopHomeShortcut")) {
      const heading = main.querySelector(":scope > :is(.heading,.heading-row,.page-head,.page-heading,.head)");
      const existing = heading?.querySelector("a.home-link,a.dashboard-button");
      const home = document.createElement("a");
      home.id = "mgDesktopHomeShortcut";
      home.className = "mg-desktop-home-shortcut";
      home.href = routeUrl("/dashboard.html");
      home.title = "Back to dispatch dashboard";
      home.setAttribute("aria-label","Home — dispatch dashboard");
      home.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/></svg><span>Home</span>';
      if (heading) {
        heading.classList.add("mg-desktop-home-heading");
        if (existing) existing.classList.add("mg-desktop-home-replaced");
        heading.appendChild(home);
      } else {
        const title = main.querySelector(":scope > h1");
        if (title) {
          title.classList.add("mg-desktop-home-title");
          title.appendChild(home);
        } else {
          const bar = document.createElement("div");
          bar.className = "mg-desktop-home-bar";
          bar.appendChild(home);
          main.prepend(bar);
        }
      }
      const homeStyle = document.createElement("style");
      homeStyle.id = "mg-desktop-home-shortcut-style";
      homeStyle.textContent = `
        #mgDesktopHomeShortcut,.mg-desktop-home-bar{display:none!important}
        @media screen and (min-width:721px){
          html body main .mg-desktop-home-replaced{display:none!important}
          html body main .mg-desktop-home-heading{display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:10px!important;padding-right:58px!important}
          html body main .mg-desktop-home-heading > div:first-child{flex:1 1 200px!important;min-width:0!important}
          html body main .mg-desktop-home-title{display:flex!important;align-items:center!important;flex-wrap:wrap!important;gap:10px!important;padding-right:58px!important}
          html body main .mg-desktop-home-bar{display:flex!important;justify-content:flex-end!important;padding-right:58px!important;margin-bottom:8px!important}
          html body main #mgDesktopHomeShortcut{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 auto!important;gap:6px!important;width:auto!important;min-width:0!important;min-height:36px!important;height:auto!important;padding:7px 11px!important;margin:0 0 0 auto!important;border:1px solid #345b7b!important;border-radius:8px!important;background:#161b23!important;background-image:none!important;color:#38bdf8!important;-webkit-text-fill-color:#38bdf8!important;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:13px!important;font-weight:650!important;line-height:1.3!important;text-decoration:none!important;text-transform:none!important;letter-spacing:normal!important;white-space:nowrap!important;text-shadow:none!important;box-shadow:none!important;filter:none!important;transform:none!important}
          html body main #mgDesktopHomeShortcut svg{display:block!important;width:17px!important;height:17px!important;flex:none!important;fill:none!important;stroke:currentColor!important;stroke-width:1.7!important;stroke-linecap:round!important;stroke-linejoin:round!important}
          html body main #mgDesktopHomeShortcut span{color:inherit!important;-webkit-text-fill-color:currentColor!important;font:inherit!important}
          html body main #mgDesktopHomeShortcut:hover{background:#142b39!important;border-color:#38bdf8!important}
          html body main #mgDesktopHomeShortcut:focus-visible{outline:2px solid #38bdf8!important;outline-offset:2px!important}
        }
      `;
      document.head.appendChild(homeStyle);
    }
  }
})();

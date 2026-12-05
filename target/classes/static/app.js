const TOKEN_KEY = "tracegrid_java_token";

const state = {
  route: "landing",
  user: null,
  summary: null,
  reports: [],
  matches: [],
  notifications: [],
  activities: [],
  adminUsers: [],
  originFilter: "all",
  matchStatusFilter: "all",
  minMatchScore: 0,
  reportSearch: "",
  reportTypeFilter: "all",
  reportStatusFilter: "all",
  reportCategoryFilter: "all",
  notifFilter: "all",
  authMode: "login",
  banner: null,
  error: null,
  busy: false,
};

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderThumb(imageUrl, title) {
  if (imageUrl) {
    return `<img src="${esc(imageUrl)}" alt="${esc(title)}" class="item-thumb flex-shrink-0" onerror="this.outerHTML='<div class=\\'item-thumb-fallback flex-shrink-0\\'><i class=\\'bi bi-box-seam\\'></i></div>'" />`;
  }
  return `<div class="item-thumb-fallback flex-shrink-0"><i class="bi bi-box-seam"></i></div>`;
}

async function loadPublicSummary() {
  try {
    state.summary = await apiFetch("/api/public/summary");
  } catch {
    // ignore startup race
  }
}

async function loadWorkspaceData() {
  const [rep, mat, notif, act, sum] = await Promise.all([
    apiFetch("/api/reports"),
    apiFetch("/api/matches"),
    apiFetch("/api/notifications"),
    apiFetch("/api/activities"),
    apiFetch("/api/public/summary"),
  ]);
  state.reports = rep.reports || [];
  state.matches = mat.matches || [];
  state.notifications = notif.notifications || [];
  state.activities = act.activities || [];
  state.summary = sum;
  if (state.user && state.user.role === "admin") {
    const uRes = await apiFetch("/api/admin/users");
    state.adminUsers = uRes.users || [];
  }
}

function navigate(route) {
  if (route !== "landing" && route !== "auth" && !state.user) {
    state.route = "auth";
  } else {
    state.route = route;
  }
  state.banner = null;
  state.error = null;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function filterByOrigin(items) {
  if (state.originFilter === "user") return items.filter((i) => !i.isDemo);
  if (state.originFilter === "demo") return items.filter((i) => i.isDemo);
  return items;
}

function renderLanding() {
  const s = state.summary || {
    totalLost: 0,
    totalFound: 0,
    successfulMatches: 0,
    recoveryRate: 0,
    demoCount: 0,
    userRecordCount: 0,
  };
  return `
    <div class="min-vh-100 d-flex flex-column bg-white">
      <header class="sticky-top bg-white border-bottom">
        <div class="container py-3 d-flex align-items-center justify-content-between gap-4">
          <button class="btn btn-link text-decoration-none p-0 font-display fs-5 fw-bold text-dark" onclick="navigate('landing')">TraceGrid AI</button>
          <nav class="d-none d-md-flex align-items-center gap-4 small fw-medium text-secondary">
            <a href="#capabilities" class="text-decoration-none text-secondary">Capabilities</a>
            <a href="#workflow" class="text-decoration-none text-secondary">Matching Engine</a>
            <a href="#metrics" class="text-decoration-none text-secondary">Live Metrics</a>
            <button class="btn btn-link p-0 small fw-medium text-secondary text-decoration-none" onclick="navigate('${state.user ? "dashboard" : "auth"}')">Portal Access</button>
          </nav>
          <button class="btn btn-purple btn-sm px-3 py-2" onclick="navigate('${state.user ? "dashboard" : "auth"}')">
            ${state.user ? "Open Workspace" : "Sign In"}
          </button>
        </div>
      </header>

      <section class="bg-navy text-white py-5">
        <div class="container py-lg-4">
          <div class="row g-5 align-items-center">
            <div class="col-lg-6">
              <p class="small fw-semibold text-uppercase mb-2" style="color:#c4b5fd;">Smart Lost &amp; Found Matching System Using AI</p>
              <h1 class="display-5 fw-bold font-display mb-3">Reunite lost property faster with automated Java AI matching.</h1>
              <p class="text-light opacity-75 mb-4">
                Powered by Java 17, Spring Boot, Spring Data JPA, and MySQL, TraceGrid AI evaluates item names, descriptions, categories, locations, and dates to score potential matches transparently.
              </p>
              <div class="d-flex flex-wrap gap-3">
                <button class="btn btn-purple px-4 py-2" onclick="navigate('${state.user ? "dashboard" : "auth"}')">
                  ${state.user ? "Go to Dashboard" : "Launch Lost & Found Portal"} <i class="bi bi-arrow-right ms-1"></i>
                </button>
                <button class="btn btn-outline-light px-4 py-2" onclick="navigate('${state.user ? "ai-matching" : "auth"}')">
                  Explore AI Matcher
                </button>
              </div>
            </div>
            <div class="col-lg-6">
              <div class="bg-navy-card border border-secondary border-opacity-25 rounded-4 p-4">
                <h5 class="font-display fw-semibold mb-3">Live Similarity Scoring Architecture</h5>
                <div class="small text-light opacity-75 mb-2">1. Lexical Name &amp; Brand Match (Jaccard + Levenshtein)</div>
                <div class="progress mb-3" style="height:8px;"><div class="progress-bar" style="width:95%; background:#7c3aed;"></div></div>
                <div class="small text-light opacity-75 mb-2">2. Description &amp; Marks Overlap (Cosine Vector)</div>
                <div class="progress mb-3" style="height:8px;"><div class="progress-bar bg-info" style="width:91%;"></div></div>
                <div class="small text-light opacity-75 mb-2">3. Spatial Building &amp; Temporal Chronology</div>
                <div class="progress" style="height:8px;"><div class="progress-bar bg-success" style="width:94%;"></div></div>
              </div>
            </div>
          </div>

          <div id="metrics" class="row g-4 mt-4 pt-4 border-top border-secondary border-opacity-25">
            <div class="col-6 col-lg-3">
              <div class="small text-light opacity-75">Active Lost Reports</div>
              <div class="fs-2 fw-bold font-mono">${s.totalLost}</div>
              <div class="small text-light opacity-50">${s.demoCount} demo · ${s.userRecordCount} user</div>
            </div>
            <div class="col-6 col-lg-3">
              <div class="small text-light opacity-75">Found Custody Items</div>
              <div class="fs-2 fw-bold font-mono">${s.totalFound}</div>
            </div>
            <div class="col-6 col-lg-3">
              <div class="small text-light opacity-75">Confirmed Matches</div>
              <div class="fs-2 fw-bold font-mono" style="color:#c4b5fd;">${s.successfulMatches}</div>
            </div>
            <div class="col-6 col-lg-3">
              <div class="small text-light opacity-75">Recovery Rate</div>
              <div class="fs-2 fw-bold font-mono text-success">${s.recoveryRate}%</div>
            </div>
          </div>
        </div>
      </section>

      <section id="capabilities" class="container py-5">
        <div class="mb-4">
          <p class="small fw-semibold text-purple text-uppercase mb-1">Core Capabilities</p>
          <h2 class="font-display fw-bold">Enterprise Spring Boot &amp; MySQL Architecture</h2>
        </div>
        <div class="row g-4">
          <div class="col-md-6 col-lg-3">
            <div class="surface-card p-4 h-100">
              <i class="bi bi-cpu fs-3 text-purple mb-3 d-block"></i>
              <h5 class="font-display fw-semibold">01. Multi-Factor AI Match</h5>
              <p class="small text-secondary mb-0">Java NLP scoring across title, description, category, building, and incident date.</p>
            </div>
          </div>
          <div class="col-md-6 col-lg-3">
            <div class="surface-card p-4 h-100">
              <i class="bi bi-image fs-3 text-purple mb-3 d-block"></i>
              <h5 class="font-display fw-semibold">02. Multipart Image Upload</h5>
              <p class="small text-secondary mb-0">Attach item photographs directly through Spring MVC file storage endpoints.</p>
            </div>
          </div>
          <div class="col-md-6 col-lg-3">
            <div class="surface-card p-4 h-100">
              <i class="bi bi-bell fs-3 text-purple mb-3 d-block"></i>
              <h5 class="font-display fw-semibold">03. Smart Notifications</h5>
              <p class="small text-secondary mb-0">Automatic match alerts and status updates persisted in MySQL.</p>
            </div>
          </div>
          <div class="col-md-6 col-lg-3">
            <div class="surface-card p-4 h-100">
              <i class="bi bi-shield-check fs-3 text-purple mb-3 d-block"></i>
              <h5 class="font-display fw-semibold">04. Role-Based Admin</h5>
              <p class="small text-secondary mb-0">Full moderation queue, user role management, analytics charts, and CSV export.</p>
            </div>
          </div>
        </div>
      </section>

      <footer id="workflow" class="mt-auto border-top py-4 bg-light">
        <div class="container d-flex flex-wrap justify-content-between align-items-center small text-secondary">
          <span><strong class="text-dark">TraceGrid AI</strong> · Java Spring Boot + MySQL + Bootstrap 5</span>
          <span>Smart Lost &amp; Found Matching System</span>
        </div>
      </footer>
    </div>
  `;
}

function renderAuth() {
  const isLogin = state.authMode === "login";
  return `
    <div class="min-vh-100 row g-0">
      <div class="col-lg-5 bg-navy text-white p-4 p-lg-5 d-flex flex-column justify-content-between">
        <div>
          <button class="btn btn-link text-light text-decoration-none p-0 small" onclick="navigate('landing')">
            <i class="bi bi-arrow-left me-1"></i> Back to Overview
          </button>
          <div class="mt-5">
            <h2 class="font-display fw-bold">TraceGrid AI Portal</h2>
            <p class="text-light opacity-75 small mt-2">
              Sign in with your account or test the pre-seeded demonstration credentials stored in MySQL.
            </p>
          </div>
        </div>
        <div class="mt-4 pt-4 border-top border-secondary border-opacity-25">
          <p class="small fw-semibold text-uppercase mb-3" style="color:#c4b5fd;">Demo Credentials</p>
          <div class="d-grid gap-2">
            <button class="btn btn-outline-light text-start p-3" onclick="demoLogin('maya.lin@campus.edu', 'UserDemo2026!')">
              <div class="fw-semibold small">Standard User Demo (Maya Lin)</div>
              <div class="font-mono small opacity-75">maya.lin@campus.edu · Role: USER</div>
            </button>
            <button class="btn btn-outline-light text-start p-3" onclick="demoLogin('admin.vance@campus.edu', 'AdminDemo2026!')">
              <div class="fw-semibold small">Admin Officer Demo (Elena Vance)</div>
              <div class="font-mono small opacity-75">admin.vance@campus.edu · Role: ADMIN</div>
            </button>
          </div>
        </div>
      </div>

      <div class="col-lg-7 d-flex align-items-center justify-content-center p-4">
        <div class="surface-card p-4 p-md-5 w-100" style="max-width: 460px;">
          <div class="btn-group w-100 mb-4">
            <button class="btn btn-sm ${isLogin ? "btn-navy" : "btn-outline-secondary"}" onclick="setAuthMode('login')">Sign In</button>
            <button class="btn btn-sm ${!isLogin ? "btn-navy" : "btn-outline-secondary"}" onclick="setAuthMode('register')">Create Account</button>
          </div>
          <h3 class="font-display fw-bold mb-1">${isLogin ? "Sign in to your account" : "Create a new account"}</h3>
          <p class="small text-secondary mb-4">All new accounts create live MySQL user records.</p>
          ${state.error ? `<div class="alert alert-danger small py-2">${esc(state.error)}</div>` : ""}
          <form onsubmit="handleAuthSubmit(event)">
            ${!isLogin ? `
              <div class="mb-3">
                <label class="form-label small fw-semibold">Full Name</label>
                <input type="text" class="form-control" id="auth-name" required />
              </div>
            ` : ""}
            <div class="mb-3">
              <label class="form-label small fw-semibold">Email Address</label>
              <input type="email" class="form-control" id="auth-email" required />
            </div>
            ${!isLogin ? `
              <div class="row g-2 mb-3">
                <div class="col-7">
                  <label class="form-label small fw-semibold">Department</label>
                  <input type="text" class="form-control" id="auth-dept" value="Computer Science" />
                </div>
                <div class="col-5">
                  <label class="form-label small fw-semibold">Role</label>
                  <select class="form-select" id="auth-role">
                    <option value="user">Standard User</option>
                    <option value="admin">Admin Officer</option>
                  </select>
                </div>
              </div>
            ` : ""}
            <div class="mb-4">
              <label class="form-label small fw-semibold">Password</label>
              <input type="password" class="form-control" id="auth-password" minlength="6" required />
            </div>
            <button type="submit" class="btn btn-purple w-100 py-2">
              ${isLogin ? "Sign In" : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  `;
}

function renderWorkspace(innerHtml) {
  const unread = state.notifications.filter((n) => !n.read).length;
  const nav = [
    ["dashboard", "User Dashboard", "bi-speedometer2"],
    ["report-lost", "Report Lost Item", "bi-search"],
    ["report-found", "Report Found Item", "bi-box-seam"],
    ["ai-matching", "AI Smart Matching", "bi-cpu"],
    ["my-reports", "My Reports", "bi-folder2-open"],
    ["notifications", "Notifications", "bi-bell", unread],
    ["analytics", "Analytics & Reports", "bi-bar-chart"],
    ["admin", "Admin Dashboard", "bi-shield-check"],
  ];

  return `
    <div class="workspace-shell">
      <aside class="sidebar-nav p-3">
        <div class="d-flex align-items-center gap-2 px-2 pb-3 mb-3 border-bottom border-secondary border-opacity-25">
          <div class="rounded bg-purple text-white fw-bold px-2 py-1 font-display small">TG</div>
          <span class="font-display fw-bold text-white">TraceGrid AI</span>
        </div>
        <div class="flex-grow-1 d-grid gap-1 align-content-start">
          ${nav.map(([r, label, icon, badge]) => `
            <button class="sidebar-link ${state.route === r ? "active" : ""}" onclick="navigate('${r}')">
              <span><i class="bi ${icon} me-2"></i>${label}</span>
              ${badge ? `<span class="font-mono small px-1.5 rounded bg-white bg-opacity-25">${badge}</span>` : ""}
            </button>
          `).join("")}
        </div>
        <div class="pt-3 border-top border-secondary border-opacity-25 mt-3">
          <div class="small fw-semibold text-white text-truncate">${esc(state.user.name)}</div>
          <div class="small text-secondary mb-2">${esc(state.user.role.toUpperCase())} · ${state.user.isDemo ? "Demo" : "Live"}</div>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-outline-light flex-grow-1" onclick="navigate('landing')">Public</button>
            <button class="btn btn-sm btn-outline-light" onclick="logout()">Sign Out</button>
          </div>
        </div>
      </aside>

      <div class="flex-grow-1 d-flex flex-column min-w-0">
        <header class="bg-white border-bottom px-4 py-3 d-flex align-items-center justify-content-between sticky-top">
          <div class="d-flex align-items-center gap-2">
            <span class="font-display fw-semibold fs-5 text-capitalize">${state.route.replace("-", " ")}</span>
          </div>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-outline-secondary" onclick="navigate('ai-matching')">AI Matcher</button>
            <button class="btn btn-sm btn-purple" onclick="navigate('report-lost')">Report Lost Item</button>
          </div>
        </header>
        <main class="p-4 container-fluid" style="max-width: 1280px;">
          ${state.error ? `<div class="alert alert-danger small">${esc(state.error)}</div>` : ""}
          ${state.banner ? `<div class="alert alert-success small">${esc(state.banner)}</div>` : ""}
          ${innerHtml}
        </main>
      </div>
    </div>
  `;
}

function renderOriginSwitch() {
  return `
    <div class="btn-group btn-group-sm">
      ${[
        ["all", "All Records"],
        ["user", "User Records"],
        ["demo", "Demo Data"],
      ].map(([id, label]) => `
        <button class="btn ${state.originFilter === id ? "btn-navy" : "btn-outline-secondary"}" onclick="setOriginFilter('${id}')">${label}</button>
      `).join("")}
    </div>
  `;
}

function renderDashboard() {
  const reps = filterByOrigin(state.reports);
  const mats = filterByOrigin(state.matches);
  const totalLost = reps.filter((r) => r.type === "lost").length;
  const totalFound = reps.filter((r) => r.type === "found").length;
  const matched = mats.filter((m) => m.status === "confirmed" || m.status === "resolved").length;
  const pending = reps.filter((r) => r.status === "pending").length;
  const repMap = new Map(state.reports.map((r) => [r.id, r]));

  return `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
      <div>
        <h2 class="font-display fw-bold mb-0">Welcome back, ${esc(state.user.name)}</h2>
        <div class="small text-secondary">${esc(state.user.department)}</div>
      </div>
      ${renderOriginSwitch()}
    </div>

    <div class="row g-3 mb-4">
      <div class="col-6 col-xl-3"><div class="surface-card p-4"><div class="small text-secondary">Total Lost Items</div><div class="fs-2 fw-bold font-mono mt-1">${totalLost}</div></div></div>
      <div class="col-6 col-xl-3"><div class="surface-card p-4"><div class="small text-secondary">Total Found Items</div><div class="fs-2 fw-bold font-mono mt-1">${totalFound}</div></div></div>
      <div class="col-6 col-xl-3"><div class="surface-card p-4"><div class="small text-secondary">Successful Matches</div><div class="fs-2 fw-bold font-mono text-success mt-1">${matched}</div></div></div>
      <div class="col-6 col-xl-3"><div class="surface-card p-4"><div class="small text-secondary">Pending Reports</div><div class="fs-2 fw-bold font-mono text-purple mt-1">${pending}</div></div></div>
    </div>

    <div class="row g-4">
      <div class="col-lg-7">
        <div class="surface-card p-4 h-100">
          <div class="d-flex justify-content-between align-items-center mb-3">
            <h5 class="font-display fw-semibold mb-0">Top AI Candidate Matches</h5>
            <button class="btn btn-link btn-sm text-purple text-decoration-none" onclick="navigate('ai-matching')">View All →</button>
          </div>
          ${mats.slice(0, 4).map((m) => {
            const l = repMap.get(m.lostReportId);
            if (!l) return "";
            return `
              <div class="d-flex align-items-center gap-3 py-2 border-bottom">
                ${renderThumb(l.imageUrl, l.title)}
                <div class="flex-grow-1 min-w-0">
                  <div class="fw-semibold text-truncate">${esc(l.title)}</div>
                  <div class="small text-secondary">${esc(l.building)} · ${esc(l.dateOccurred)} · ${m.isDemo ? "Demo Data" : "User Record"}</div>
                </div>
                <div class="text-end font-mono fw-bold text-purple">${m.similarityScore}%</div>
              </div>
            `;
          }).join("") || `<p class="small text-secondary mb-0">No matches available for this filter.</p>`}
        </div>
      </div>
      <div class="col-lg-5">
        <div class="surface-card p-4 h-100">
          <h5 class="font-display fw-semibold mb-3">Recent Activities</h5>
          ${filterByOrigin(state.activities).slice(0, 6).map((a) => `
            <div class="py-2 border-bottom small">
              <div class="d-flex justify-content-between"><strong>${esc(a.actorName)}</strong><span class="font-mono text-secondary">${esc(String(a.createdAt).slice(0, 10))}</span></div>
              <div class="text-secondary">${esc(a.action)}: <span class="text-dark">${esc(a.targetTitle)}</span></div>
            </div>
          `).join("") || `<p class="small text-secondary mb-0">No recent activities.</p>`}
        </div>
      </div>
    </div>
  `;
}

function renderReportForm(type) {
  const isLost = type === "lost";
  return `
    <div class="surface-card p-4 p-md-5 mx-auto" style="max-width: 820px;">
      <h2 class="font-display fw-bold mb-1">${isLost ? "Report a Lost Item" : "Report a Found Item"}</h2>
      <p class="small text-secondary mb-4">Submitted records persist in MySQL and are immediately evaluated by the Java Smart Matching algorithm.</p>
      <form onsubmit="handleCreateReport(event, '${type}')">
        <div class="row g-3">
          <div class="col-12">
            <label class="form-label small fw-semibold">Item Name / Title *</label>
            <input type="text" class="form-control" id="rep-title" required />
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">Category *</label>
            <select class="form-select" id="rep-category">
              <option>Electronics</option>
              <option>Bags &amp; Luggage</option>
              <option>Keys &amp; Wallets</option>
              <option>Documents &amp; IDs</option>
              <option>Wearables &amp; Jewelry</option>
              <option>Academic Gear</option>
              <option>Other</option>
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">${isLost ? "Date Lost *" : "Date Found *"}</label>
            <input type="date" class="form-control font-mono" id="rep-date" value="${new Date().toISOString().slice(0, 10)}" required />
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">Building *</label>
            <select class="form-select" id="rep-building">
              <option>Central Library</option>
              <option>Engineering Complex</option>
              <option>Innovation Hub</option>
              <option>Student Union</option>
              <option>Science Pavilion</option>
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">Specific Spot *</label>
            <input type="text" class="form-control" id="rep-location" placeholder="e.g., Floor 2 Desk 4" required />
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">Color &amp; Brand</label>
            <input type="text" class="form-control" id="rep-color" />
          </div>
          <div class="col-md-6">
            <label class="form-label small fw-semibold">Identifying Marks</label>
            <input type="text" class="form-control" id="rep-marks" />
          </div>
          <div class="col-12">
            <label class="form-label small fw-semibold">Detailed Description *</label>
            <textarea class="form-control" id="rep-description" rows="3" required></textarea>
          </div>
          <div class="col-12">
            <label class="form-label small fw-semibold">Upload Item Photo (Multipart Upload)</label>
            <input type="file" class="form-control" id="rep-image" accept="image/*" />
          </div>
          <div class="col-12 pt-2 d-flex justify-content-between align-items-center">
            <div class="form-check">
              <input class="form-check-input" type="checkbox" id="rep-autorun" checked />
              <label class="form-check-label small" for="rep-autorun">Run AI Smart Matching immediately</label>
            </div>
            <button type="submit" class="btn btn-purple px-4">${isLost ? "Submit Lost Report" : "Submit Found Report"}</button>
          </div>
        </div>
      </form>
    </div>
  `;
}

function renderAiMatching() {
  const repMap = new Map(state.reports.map((r) => [r.id, r]));
  const mats = filterByOrigin(state.matches)
    .filter((m) => (state.matchStatusFilter === "all" || m.status === state.matchStatusFilter) && m.similarityScore >= state.minMatchScore);

  return `
    <div class="surface-card p-4 mb-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
        <div>
          <h3 class="font-display fw-bold mb-0">AI Smart Matching Workbench</h3>
          <div class="small text-secondary">Java Multi-Factor NLP Engine scoring name, description, category, building proximity, and date chronology.</div>
        </div>
        <button class="btn btn-purple btn-sm px-3 py-2" onclick="runGlobalAiMatch()">
          <i class="bi bi-cpu me-1"></i> Run Java AI Cross-Match
        </button>
      </div>
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-3 pt-3 border-top">
        <div class="d-flex flex-wrap gap-2">
          ${renderOriginSwitch()}
          <select class="form-select form-select-sm w-auto" onchange="setMatchStatusFilter(this.value)">
            <option value="all" ${state.matchStatusFilter === "all" ? "selected" : ""}>All Statuses</option>
            <option value="potential" ${state.matchStatusFilter === "potential" ? "selected" : ""}>Potential</option>
            <option value="confirmed" ${state.matchStatusFilter === "confirmed" ? "selected" : ""}>Confirmed</option>
            <option value="resolved" ${state.matchStatusFilter === "resolved" ? "selected" : ""}>Resolved</option>
          </select>
        </div>
        <div class="d-flex align-items-center gap-2 small">
          <span>Min Similarity: <strong class="font-mono">${state.minMatchScore}%</strong></span>
          <input type="range" min="0" max="90" step="5" value="${state.minMatchScore}" onchange="setMinScore(this.value)" />
        </div>
      </div>
    </div>

    <div class="d-grid gap-4">
      ${mats.map((m) => {
        const lost = repMap.get(m.lostReportId);
        const found = repMap.get(m.foundReportId);
        if (!lost || !found) return "";
        return `
          <div class="surface-card p-4">
            <div class="d-flex flex-wrap justify-content-between align-items-center pb-3 mb-3 border-bottom gap-2">
              <div>
                <div class="small text-secondary font-mono">#${m.id} · ${esc(m.engineSource)} · ${m.isDemo ? "Demo Data" : "User Record"} · Status: <strong class="text-dark text-uppercase">${esc(m.status)}</strong></div>
                <div class="fw-semibold mt-1">${esc(m.aiSummary)}</div>
              </div>
              <div class="text-end">
                <div class="fs-2 fw-bold font-mono text-purple">${m.similarityScore}%</div>
                <div class="small text-secondary">Similarity</div>
              </div>
            </div>
            <div class="row g-4 mb-3">
              <div class="col-md-6 d-flex gap-3">
                ${renderThumb(lost.imageUrl, lost.title)}
                <div>
                  <div class="small fw-bold text-danger text-uppercase">Lost Item</div>
                  <div class="fw-semibold">${esc(lost.title)}</div>
                  <div class="small text-secondary">${esc(lost.category)} · ${esc(lost.location)} · ${esc(lost.dateOccurred)}</div>
                  <div class="small mt-1">${esc(lost.description)}</div>
                </div>
              </div>
              <div class="col-md-6 d-flex gap-3 border-start-md">
                ${renderThumb(found.imageUrl, found.title)}
                <div>
                  <div class="small fw-bold text-success text-uppercase">Found Item</div>
                  <div class="fw-semibold">${esc(found.title)}</div>
                  <div class="small text-secondary">${esc(found.category)} · ${esc(found.location)} · ${esc(found.dateOccurred)}</div>
                  <div class="small mt-1">${esc(found.description)}</div>
                </div>
              </div>
            </div>
            <div class="row g-4 pt-3 border-top">
              <div class="col-md-5">
                ${[
                  ["Name & Brand", m.breakdown.nameScore],
                  ["Description & Marks", m.breakdown.descriptionScore],
                  ["Category", m.breakdown.categoryScore],
                  ["Location", m.breakdown.locationScore],
                  ["Date", m.breakdown.dateScore],
                ].map(([label, val]) => `
                  <div class="d-flex align-items-center gap-2 small mb-2">
                    <span style="width:130px;">${label}</span>
                    <div class="progress-slim flex-grow-1"><div class="progress-slim-fill" style="width:${val}%"></div></div>
                    <span class="font-mono" style="width:38px; text-align:right;">${val}%</span>
                  </div>
                `).join("")}
              </div>
              <div class="col-md-7 d-flex flex-column justify-content-between">
                <div>
                  <div class="small fw-semibold mb-1">Matching Reasons</div>
                  <ul class="small text-secondary mb-3">
                    ${m.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}
                  </ul>
                </div>
                <div class="d-flex flex-wrap gap-2">
                  ${m.status === "potential" ? `
                    <button class="btn btn-purple btn-sm" onclick="updateMatchStatus(${m.id}, 'confirmed')">Confirm Match</button>
                    <button class="btn btn-outline-secondary btn-sm" onclick="updateMatchStatus(${m.id}, 'rejected')">Dismiss</button>
                  ` : ""}
                  ${m.status === "confirmed" ? `
                    <button class="btn btn-success btn-sm" onclick="updateMatchStatus(${m.id}, 'resolved')">Mark Handover Resolved</button>
                  ` : ""}
                </div>
              </div>
            </div>
          </div>
        `;
      }).join("") || `<div class="surface-card p-5 text-center small text-secondary">No matching pairs found for the current filters.</div>`}
    </div>
  `;
}

function renderMyReports() {
  const reps = filterByOrigin(state.reports).filter((r) => {
    if (state.reportTypeFilter !== "all" && r.type !== state.reportTypeFilter) return false;
    if (state.reportStatusFilter !== "all" && r.status !== state.reportStatusFilter) return false;
    if (state.reportSearch && !`${r.title} ${r.description} ${r.location}`.toLowerCase().includes(state.reportSearch.toLowerCase())) return false;
    return true;
  });

  return `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
      <h2 class="font-display fw-bold mb-0">Reports Directory</h2>
      ${renderOriginSwitch()}
    </div>
    <div class="surface-card p-3 mb-4">
      <div class="row g-2">
        <div class="col-md-6"><input type="text" class="form-control form-control-sm" placeholder="Search reports..." value="${esc(state.reportSearch)}" oninput="setReportSearch(this.value)" /></div>
        <div class="col-md-3">
          <select class="form-select form-select-sm" onchange="setReportTypeFilter(this.value)">
            <option value="all">All Types</option>
            <option value="lost" ${state.reportTypeFilter === "lost" ? "selected" : ""}>Lost</option>
            <option value="found" ${state.reportTypeFilter === "found" ? "selected" : ""}>Found</option>
          </select>
        </div>
        <div class="col-md-3">
          <select class="form-select form-select-sm" onchange="setReportStatusFilter(this.value)">
            <option value="all">All Statuses</option>
            <option value="pending" ${state.reportStatusFilter === "pending" ? "selected" : ""}>Pending</option>
            <option value="matched" ${state.reportStatusFilter === "matched" ? "selected" : ""}>Matched</option>
            <option value="resolved" ${state.reportStatusFilter === "resolved" ? "selected" : ""}>Resolved</option>
          </select>
        </div>
      </div>
    </div>

    <div class="row g-3">
      ${reps.map((r) => `
        <div class="col-md-6">
          <div class="surface-card p-3 h-100 d-flex gap-3">
            ${renderThumb(r.imageUrl, r.title)}
            <div class="flex-grow-1 min-w-0 d-flex flex-column justify-content-between">
              <div>
                <div class="d-flex justify-content-between small">
                  <span class="fw-bold text-uppercase ${r.type === "lost" ? "text-danger" : "text-success"}">${esc(r.type)} · ${r.isDemo ? "Demo" : "User"}</span>
                  <span class="font-mono text-secondary text-uppercase">${esc(r.status)}</span>
                </div>
                <div class="fw-semibold text-truncate mt-1">${esc(r.title)}</div>
                <div class="small text-secondary">${esc(r.category)} · ${esc(r.location)} · ${esc(r.dateOccurred)}</div>
              </div>
              <div class="d-flex justify-content-end gap-2 mt-2 pt-2 border-top">
                <button class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="openEditModal(${r.id})">Edit</button>
                <button class="btn btn-outline-danger btn-sm py-0 px-2" onclick="deleteReport(${r.id})">Delete</button>
              </div>
            </div>
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderNotifications() {
  const list = state.notifications.filter((n) => state.notifFilter === "all" || !n.read);
  return `
    <div class="d-flex justify-content-between align-items-center mb-4">
      <h2 class="font-display fw-bold mb-0">Notifications</h2>
      <button class="btn btn-outline-secondary btn-sm" onclick="markAllRead()">Mark All Read</button>
    </div>
    <div class="surface-card divide-y">
      ${list.map((n) => `
        <div class="p-3 border-bottom d-flex justify-content-between align-items-center gap-3 ${n.read ? "" : "bg-light"}">
          <div>
            <div class="small text-secondary font-mono">${n.read ? "READ" : "UNREAD"} · ${n.isDemo ? "Demo" : "Live"}</div>
            <div class="fw-semibold">${esc(n.title)}</div>
            <div class="small text-secondary">${esc(n.message)}</div>
          </div>
          <div class="d-flex gap-2">
            ${!n.read ? `<button class="btn btn-outline-secondary btn-sm" onclick="markRead(${n.id})">Mark Read</button>` : ""}
            <button class="btn btn-outline-danger btn-sm" onclick="deleteNotif(${n.id})"><i class="bi bi-trash"></i></button>
          </div>
        </div>
      `).join("") || `<div class="p-5 text-center small text-secondary">No notifications.</div>`}
    </div>
  `;
}

function renderAdmin() {
  if (state.user.role !== "admin") {
    return `<div class="surface-card p-5 text-center"><h4 class="font-display fw-bold">Administrator Role Required</h4><p class="small text-secondary">Sign in with the Admin Officer account to manage global moderation and demo datasets.</p></div>`;
  }
  return `
    <div class="bg-navy text-white rounded-4 p-4 mb-4 d-flex flex-wrap justify-content-between align-items-center gap-3">
      <div>
        <h3 class="font-display fw-bold mb-1">Admin Operations Console</h3>
        <div class="small text-light opacity-75">Moderate reports, manage user roles, and clear or restore demo records.</div>
      </div>
      <div class="d-flex gap-2">
        <button class="btn btn-outline-light btn-sm" onclick="clearDemoData()">Clear Demo Data</button>
        <button class="btn btn-purple btn-sm" onclick="restoreDemoData()">Restore Demo Dataset</button>
      </div>
    </div>

    <div class="surface-card p-4 mb-4">
      <h5 class="font-display fw-semibold mb-3">Reports Moderation</h5>
      <div class="table-responsive">
        <table class="table table-sm align-middle small mb-0">
          <thead><tr><th>Title</th><th>Type</th><th>Origin</th><th>Location</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${state.reports.map((r) => `
              <tr>
                <td class="fw-semibold">${esc(r.title)}</td>
                <td class="text-uppercase">${esc(r.type)}</td>
                <td>${r.isDemo ? "Demo" : "User"}</td>
                <td>${esc(r.building)}</td>
                <td class="text-uppercase font-mono">${esc(r.status)}</td>
                <td class="text-end"><button class="btn btn-outline-danger btn-sm py-0" onclick="deleteReport(${r.id})">Delete</button></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="surface-card p-4">
      <h5 class="font-display fw-semibold mb-3">Registered Users</h5>
      <div class="table-responsive">
        <table class="table table-sm align-middle small mb-0">
          <thead><tr><th>Name</th><th>Email</th><th>Department</th><th>Role</th><th></th></tr></thead>
          <tbody>
            ${state.adminUsers.map((u) => `
              <tr>
                <td class="fw-semibold">${esc(u.name)}</td>
                <td class="font-mono">${esc(u.email)}</td>
                <td>${esc(u.department)}</td>
                <td class="text-uppercase fw-bold">${esc(u.role)}</td>
                <td class="text-end">
                  ${u.id === state.user.id ? `<span class="text-success">Current</span>` : `<button class="btn btn-outline-secondary btn-sm py-0" onclick="toggleUserRole(${u.id}, '${u.role === "admin" ? "user" : "admin"}')">Switch Role</button>`}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderAnalytics() {
  const reps = filterByOrigin(state.reports);
  const mats = filterByOrigin(state.matches);
  const avgSim = mats.length ? Math.round(mats.reduce((a, b) => a + b.similarityScore, 0) / mats.length) : 0;
  const resolved = reps.filter((r) => r.status === "matched" || r.status === "resolved").length;
  const rate = reps.length ? Math.round((resolved * 100) / reps.length) : 0;

  return `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
      <h2 class="font-display fw-bold mb-0">Analytics &amp; Reports</h2>
      <div class="d-flex gap-2">
        ${renderOriginSwitch()}
        <button class="btn btn-navy btn-sm" onclick="exportCsv()"><i class="bi bi-download me-1"></i> Export CSV</button>
      </div>
    </div>
    <div class="row g-3 mb-4">
      <div class="col-md-4"><div class="surface-card p-4"><div class="small text-secondary">Recovery Rate</div><div class="fs-2 fw-bold font-mono text-success">${rate}%</div></div></div>
      <div class="col-md-4"><div class="surface-card p-4"><div class="small text-secondary">Average AI Similarity</div><div class="fs-2 fw-bold font-mono text-purple">${avgSim}%</div></div></div>
      <div class="col-md-4"><div class="surface-card p-4"><div class="small text-secondary">Evaluated Reports</div><div class="fs-2 fw-bold font-mono">${reps.length}</div></div></div>
    </div>
  `;
}

function render() {
  const root = document.getElementById("app-root");
  if (state.route === "landing") {
    root.innerHTML = renderLanding();
    return;
  }
  if (state.route === "auth" || !state.user) {
    root.innerHTML = renderAuth();
    return;
  }
  let view = "";
  if (state.route === "dashboard") view = renderDashboard();
  else if (state.route === "report-lost") view = renderReportForm("lost");
  else if (state.route === "report-found") view = renderReportForm("found");
  else if (state.route === "ai-matching") view = renderAiMatching();
  else if (state.route === "my-reports") view = renderMyReports();
  else if (state.route === "notifications") view = renderNotifications();
  else if (state.route === "admin") view = renderAdmin();
  else if (state.route === "analytics") view = renderAnalytics();
  root.innerHTML = renderWorkspace(view);
}

// Global Action Handlers
window.navigate = navigate;
window.setAuthMode = (m) => { state.authMode = m; state.error = null; render(); };
window.setOriginFilter = (f) => { state.originFilter = f; render(); };
window.setMatchStatusFilter = (v) => { state.matchStatusFilter = v; render(); };
window.setMinScore = (v) => { state.minMatchScore = Number(v); render(); };
window.setReportSearch = (v) => { state.reportSearch = v; render(); };
window.setReportTypeFilter = (v) => { state.reportTypeFilter = v; render(); };
window.setReportStatusFilter = (v) => { state.reportStatusFilter = v; render(); };

window.demoLogin = async (email, password) => {
  try {
    const res = await apiFetch("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    setToken(res.token);
    state.user = res.user;
    await loadWorkspaceData();
    navigate("dashboard");
  } catch (err) {
    state.error = err.message;
    render();
  }
};

window.handleAuthSubmit = async (e) => {
  e.preventDefault();
  state.error = null;
  try {
    const email = document.getElementById("auth-email").value;
    const password = document.getElementById("auth-password").value;
    const payload = state.authMode === "login"
      ? { email, password }
      : {
          name: document.getElementById("auth-name").value,
          email,
          password,
          department: document.getElementById("auth-dept").value,
          role: document.getElementById("auth-role").value,
        };
    const res = await apiFetch(`/api/auth/${state.authMode}`, { method: "POST", body: JSON.stringify(payload) });
    setToken(res.token);
    state.user = res.user;
    await loadWorkspaceData();
    navigate("dashboard");
  } catch (err) {
    state.error = err.message;
    render();
  }
};

window.logout = async () => {
  try { await apiFetch("/api/auth/logout", { method: "POST" }); } catch {}
  setToken(null);
  state.user = null;
  navigate("landing");
};

window.handleCreateReport = async (e, type) => {
  e.preventDefault();
  state.error = null;
  try {
    let imageUrl = null;
    const fileInput = document.getElementById("rep-image");
    if (fileInput.files && fileInput.files[0]) {
      const fd = new FormData();
      fd.append("file", fileInput.files[0]);
      const up = await apiFetch("/api/reports/upload-image", { method: "POST", body: fd });
      imageUrl = up.imageUrl;
    }

    const building = document.getElementById("rep-building").value;
    const loc = document.getElementById("rep-location").value;
    const created = await apiFetch("/api/reports", {
      method: "POST",
      body: JSON.stringify({
        type,
        title: document.getElementById("rep-title").value,
        category: document.getElementById("rep-category").value,
        dateOccurred: document.getElementById("rep-date").value,
        building,
        location: `${building} · ${loc}`,
        colorBrand: document.getElementById("rep-color").value,
        identifyingMarks: document.getElementById("rep-marks").value,
        description: document.getElementById("rep-description").value,
        imageUrl,
      }),
    });

    if (document.getElementById("rep-autorun").checked) {
      await apiFetch("/api/matches/run", { method: "POST", body: JSON.stringify({ reportId: created.report.id }) });
    }
    await loadWorkspaceData();
    state.route = "ai-matching";
    state.banner = "Report persisted in MySQL and evaluated by the AI Matching Engine.";
    render();
  } catch (err) {
    state.error = err.message;
    render();
  }
};

window.runGlobalAiMatch = async () => {
  try {
    const res = await apiFetch("/api/matches/run", { method: "POST", body: JSON.stringify({}) });
    await loadWorkspaceData();
    state.banner = `Java AI Smart Matching evaluated ${(res.newlyEvaluated || []).length} candidate pairs.`;
    render();
  } catch (err) {
    state.error = err.message;
    render();
  }
};

window.updateMatchStatus = async (id, status) => {
  await apiFetch(`/api/matches/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
  await loadWorkspaceData();
  render();
};

window.openEditModal = (id) => {
  const rep = state.reports.find((r) => r.id === id);
  if (!rep) return;
  document.getElementById("edit-id").value = rep.id;
  document.getElementById("edit-title").value = rep.title;
  document.getElementById("edit-category").value = rep.category;
  document.getElementById("edit-status").value = rep.status;
  document.getElementById("edit-location").value = rep.location;
  document.getElementById("edit-date").value = rep.dateOccurred;
  document.getElementById("edit-description").value = rep.description;
  new bootstrap.Modal(document.getElementById("editReportModal")).show();
};

document.getElementById("editReportForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("edit-id").value;
  await apiFetch(`/api/reports/${id}`, {
    method: "PUT",
    body: JSON.stringify({
      title: document.getElementById("edit-title").value,
      category: document.getElementById("edit-category").value,
      status: document.getElementById("edit-status").value,
      location: document.getElementById("edit-location").value,
      dateOccurred: document.getElementById("edit-date").value,
      description: document.getElementById("edit-description").value,
    }),
  });
  bootstrap.Modal.getInstance(document.getElementById("editReportModal")).hide();
  await loadWorkspaceData();
  render();
});

window.deleteReport = async (id) => {
  await apiFetch(`/api/reports/${id}`, { method: "DELETE" });
  await loadWorkspaceData();
  render();
};

window.markRead = async (id) => {
  await apiFetch(`/api/notifications/${id}/read`, { method: "PATCH" });
  await loadWorkspaceData();
  render();
};

window.markAllRead = async () => {
  await apiFetch("/api/notifications/read-all", { method: "POST" });
  await loadWorkspaceData();
  render();
};

window.deleteNotif = async (id) => {
  await apiFetch(`/api/notifications/${id}`, { method: "DELETE" });
  await loadWorkspaceData();
  render();
};

window.clearDemoData = async () => {
  await apiFetch("/api/admin/demo/clear", { method: "POST" });
  await loadWorkspaceData();
  state.banner = "Demo records cleared.";
  render();
};

window.restoreDemoData = async () => {
  await apiFetch("/api/admin/demo/restore", { method: "POST" });
  await loadWorkspaceData();
  state.banner = "Demo dataset restored.";
  render();
};

window.toggleUserRole = async (id, role) => {
  await apiFetch(`/api/admin/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role }) });
  await loadWorkspaceData();
  render();
};

window.exportCsv = () => {
  const reps = filterByOrigin(state.reports);
  const rows = ["ID,Type,Title,Category,Building,Date,Status,Origin"];
  reps.forEach((r) => {
    rows.push(`${r.id},${r.type},"${r.title.replace(/"/g, '""')}","${r.category}","${r.building}",${r.dateOccurred},${r.status},${r.isDemo ? "Demo" : "User"}`);
  });
  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "tracegrid-mysql-report.csv";
  link.click();
};

(async function init() {
  await loadPublicSummary();
  const token = getToken();
  if (token) {
    try {
      const res = await apiFetch("/api/auth/me");
      state.user = res.user;
      await loadWorkspaceData();
    } catch {
      setToken(null);
    }
  }
  render();
})();

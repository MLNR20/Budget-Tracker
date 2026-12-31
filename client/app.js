// In development the client is previewed on :3000 or :5173 and the API runs on :8000. Anywhere else
// the API serves these files itself, so requests stay on the same origin. Hosting the client
// separately? Put the API address in the "api-url" meta tag in index.html.
const API_URL =
  document.querySelector('meta[name="api-url"]')?.content.replace(/\/+$/, "") ||
  (["localhost", "127.0.0.1"].includes(location.hostname) && ["3000", "5173"].includes(location.port)
    ? "http://localhost:8000"
    : "");
const SIDEBAR_KEY = "budget-tracker-sidebar-collapsed";
const VIEW_KEY = "budget-tracker-view";

// Bootstrap Icons names (without "bi-") that a card can use.
const CARD_ICONS = [
  "wallet2", "cart", "house", "car-front", "lightning-charge", "cup-hot", "heart-pulse",
  "controller", "airplane", "mortarboard", "gift", "phone", "bag", "piggy-bank",
  // food
  "basket", "egg-fried", "cup-straw", "shop",
  // home and bills
  "droplet", "building", "key", "tools", "wifi", "tv", "receipt",
  // getting around
  "fuel-pump", "bus-front", "train-front", "bicycle", "suitcase2",
  // health and personal care
  "hospital", "capsule", "heart", "scissors", "shield-check",
  // fun and learning
  "film", "book", "palette", "camera", "balloon", "trophy", "tree", "laptop", "umbrella",
  // money and work
  "briefcase", "cash-coin", "cash-stack", "credit-card", "bank", "graph-up-arrow", "tag",
];
// Extra words the icon search matches besides the icon's own name.
const CARD_ICON_KEYWORDS = {
  wallet2: "money cash", cart: "groceries shopping", house: "home rent", "car-front": "transport",
  "lightning-charge": "electricity power", "cup-hot": "coffee drink", "heart-pulse": "health medical",
  controller: "games fun", airplane: "travel flight", mortarboard: "school education", gift: "present",
  phone: "mobile load", bag: "shopping", "piggy-bank": "savings", basket: "food groceries",
  "egg-fried": "food breakfast meal", "cup-straw": "food drink", shop: "store", droplet: "water",
  building: "condo office", key: "rent", tools: "repair maintenance", wifi: "internet",
  tv: "television subscription", receipt: "bills", "fuel-pump": "gas transport",
  "bus-front": "transport commute", "train-front": "transport commute", bicycle: "bike transport",
  suitcase2: "travel luggage", hospital: "health medical", capsule: "medicine pharmacy",
  heart: "love health", scissors: "haircut salon", "shield-check": "insurance", film: "movie",
  palette: "art hobby", balloon: "party", tree: "nature", laptop: "computer", umbrella: "emergency",
  briefcase: "work job", "cash-coin": "money", "cash-stack": "money", "credit-card": "debt payment",
  "graph-up-arrow": "investment", tag: "other",
};
const DEFAULT_ICON = CARD_ICONS[0];
const safeIcon = (icon) => (CARD_ICONS.includes(icon) ? icon : DEFAULT_ICON);

const $ = (id) => document.getElementById(id);

const money = (n) =>
  Number(n).toLocaleString("en-PH", { style: "currency", currency: "PHP" });

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/* ------------------------------------------------------------------ */
/* API + session                                                       */
/* ------------------------------------------------------------------ */

// The access token lives in memory only (never localStorage), so a script injected into the
// page can't read a long-lived credential. The refresh token is an HttpOnly cookie that
// JavaScript can't read at all; it is only used by refreshSession() below.
let token = null;
let currentUser = null;

// The server's complaints by request field, e.g. { name: "..." }, for forms to show.
function errorFields(data) {
  if (!Array.isArray(data?.detail)) return data?.errors || {};
  const fields = {};
  for (const { loc = [], msg } of data.detail) {
    if (loc[1] !== undefined) fields[loc[1]] ??= msg.replace(/^Value error, /, "");
  }
  return fields;
}

function errorMessage(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((d) => `${(d.loc || []).slice(1).join(".")}: ${d.msg}`).join("; ");
  }
  return "Something went wrong.";
}

// Ask the API for a new access token using the refresh cookie.
// Resolves to "ok", "denied" (no/expired/revoked refresh token) or "offline" (API unreachable).
// Concurrent callers share one request, because each refresh token can only be used once.
let refreshInFlight = null;

function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, { method: "POST", credentials: "include" });
        if (!res.ok) return "denied";
        const data = await res.json();
        token = data.access_token;
        return "ok";
      } catch {
        return "offline";
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

async function api(path, opts = {}, retried = false) {
  const { method = "GET", json, form, auth = true, blob = false } = opts;
  const headers = {};
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = new URLSearchParams(form);
  }
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    // credentials: "include" lets the browser send/store the refresh cookie across origins.
    res = await fetch(API_URL + path, { method, headers, body, credentials: "include" });
  } catch {
    throw new Error("Can't reach the server. Is the API running?");
  }

  if (res.status === 401 && auth) {
    // The access token probably expired: get a new one and retry this request once.
    if (!retried && (await refreshSession()) === "ok") return api(path, opts, true);
    // Refresh failed too, so the session is really over.
    logout("Your session expired. Please log in again.", false);
    throw new Error("Unauthorized");
  }
  // Every change made through the API is confirmed here, so no page has to remember to.
  const confirmChange = () => {
    const message = changeMessage(method, path);
    if (message) showSuccess(message);
  };
  if (res.status === 204) {
    confirmChange();
    return null;
  }
  if (blob && res.ok) return res.blob(); // a file download; errors are still JSON

  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(errorMessage(data && data.detail)), { fields: errorFields(data) });
  confirmChange();
  return data;
}

/* ------------------------------------------------------------------ */
/* Login / register                                                    */
/* ------------------------------------------------------------------ */

let authMode = "login"; // "login" | "register" | "forgot" | "reset"
let resetToken = null; // from the emailed link (#reset-password=...), only ever kept in memory

const AUTH_HEADINGS = {
  register: ["Create account", "Sign up to start tracking your budget."],
  forgot: ["Forgot your password?", "Enter your email and we'll send you a link to reset it."],
  reset: ["Choose a new password", "Pick a new password for your account."],
};
// Log in and sign up share one form; the password screens each have their own.
const AUTH_FORMS = { login: "auth-form", register: "auth-form", forgot: "forgot-form", reset: "reset-form" };

function setAuthMode(mode) {
  authMode = mode;
  const login = mode === "login";
  const register = mode === "register";
  const signing = login || register; // the screens with the shared form

  $("auth-extras").classList.toggle("hidden", !signing);
  $("to-register").classList.toggle("hidden", !login);
  $("to-login").classList.toggle("hidden", !register);
  $("google-label").textContent = register ? "Sign up with Google" : "Sign in with Google";
  $("auth-heading").classList.toggle("hidden", login);
  if (!login) {
    [$("auth-heading-title").textContent, $("auth-heading-text").textContent] = AUTH_HEADINGS[mode];
  }

  for (const id of new Set(Object.values(AUTH_FORMS))) {
    $(id).classList.toggle("hidden", id !== AUTH_FORMS[mode]);
  }
  $(AUTH_FORMS[mode]).querySelector('[type="submit"]').before($("auth-error"), $("auth-info"));

  $("register-fields").classList.toggle("hidden", !register);
  $("register-fields").classList.toggle("grid", register);
  $("forgot-link").classList.toggle("hidden", !login);
  $("password-hint").classList.toggle("hidden", !register);
  $("auth-submit").textContent = register ? "Create account" : "Log in";
  $("password").autocomplete = login ? "current-password" : "new-password";

  showAuthError("");
  showAuthInfo("");
}

function showAuthError(message) {
  $("auth-error").textContent = message;
  $("auth-error").classList.toggle("hidden", !message);
}

function showAuthInfo(message) {
  $("auth-info").textContent = message;
  $("auth-info").classList.toggle("hidden", !message);
}

function showAuthScreen(message = "") {
  $("app-view").classList.add("hidden");
  $("auth-view").classList.remove("hidden");
  clearPasswordFields();
  showAuthError(message);
}

function clearPasswordFields() {
  for (const id of ["password", "new-password", "confirm-password", "reset-code"]) {
    $(id).value = "";
    setPasswordVisible($(id), false);
  }
}

// Drop "#reset-password=..." from the address bar so the token doesn't linger in the URL/history.
function clearResetFromUrl() {
  history.replaceState(null, "", location.pathname + location.search);
}

// notifyServer: also revoke the refresh token server-side (skipped when the server already
// rejected it). The access token can't be revoked; it simply expires within minutes.
function logout(message = "", notifyServer = true) {
  if (notifyServer) {
    fetch(`${API_URL}/auth/logout`, { method: "POST", credentials: "include" }).catch(() => {});
  }
  token = null;
  currentUser = null;
  applyAccess(NO_ACCESS);
  resetPages(); // don't leave this user's data (or search and page numbers) behind
  setAuthMode("login");
  showAuthScreen(message);
}

document.querySelectorAll('#auth-view input[type="password"]').forEach(addPasswordToggle);
$("tab-login").addEventListener("click", () => setAuthMode("login"));
$("tab-register").addEventListener("click", () => setAuthMode("register"));
$("logout").addEventListener("click", () => logout());
$("forgot-link").addEventListener("click", () => {
  $("forgot-email").value = $("email").value;
  setAuthMode("forgot");
  showResetCodeField();
});

// Ask for the reset code, and word the screen to match, if the server is set up with one.
async function showResetCodeField() {
  let required = false;
  try {
    required = (await Services.auth.resetOptions()).code_required;
  } catch {
    // Unreachable server: submitting the form will say so.
  }
  $("reset-code-field").classList.toggle("hidden", !required);
  $("forgot-form").querySelector('[type="submit"]').textContent = required ? "Continue" : "Send reset link";
  if (required && authMode === "forgot") {
    $("auth-heading-text").textContent = "Enter your email and the reset code.";
  }
}
for (const button of document.querySelectorAll(".back-to-login")) {
  button.addEventListener("click", () => {
    resetToken = null;
    clearResetFromUrl();
    clearPasswordFields();
    setAuthMode("login");
  });
}

// Run a form's request with its button disabled, showing any failure on the form.
async function submitAuthForm(form, request) {
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    await request();
  } catch (err) {
    showAuthError(err.message);
  } finally {
    submit.disabled = false;
  }
}

// "Forgot password": shows the server's answer. When no email is needed (the right reset code, or
// development without SMTP) it carries a token for an existing account, and we go straight to the
// new-password screen.
$("forgot-form").addEventListener("submit", (e) => {
  e.preventDefault();
  showAuthError("");
  showAuthInfo("");
  const email = $("forgot-email").value.trim();
  if (!email) return showAuthError("Enter your email.");
  const data = { email };
  if (!$("reset-code-field").classList.contains("hidden")) {
    data.reset_code = $("reset-code").value.trim();
    if (!data.reset_code) return showAuthError("Enter the reset code.");
  }
  submitAuthForm(e.target, async () => {
    const result = await Services.auth.forgotPassword(data);
    $("reset-code").value = "";
    // The same redirect the emailed link makes; openResetLink() picks it up.
    if (result.reset_token) location.hash = `reset-password=${encodeURIComponent(result.reset_token)}`;
    else showAuthInfo(result.detail);
  });
});

// New password: uses the reset token; success signs out every session.
$("reset-form").addEventListener("submit", (e) => {
  e.preventDefault();
  showAuthError("");
  const password = $("new-password").value;
  if (password.length < 8) return showAuthError("Password must be at least 8 characters.");
  if (password !== $("confirm-password").value) return showAuthError("The passwords don't match.");
  submitAuthForm(e.target, async () => {
    await Services.auth.resetPassword({ token: resetToken, new_password: password });
    resetToken = null;
    token = null;
    clearPasswordFields();
    setAuthMode("login");
    showAuthInfo("Password updated. Log in with your new password.");
  });
});

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  const register = authMode === "register";

  showAuthError("");
  showAuthInfo("");

  if (!email || !password) return showAuthError("Enter your email and password.");
  if (register) {
    if (!$("first-name").value.trim() || !$("last-name").value.trim()) {
      return showAuthError("Enter your first and last name.");
    }
    if (password.length < 8) return showAuthError("Password must be at least 8 characters.");
  }

  const submit = $("auth-submit");
  submit.disabled = true;
  showAuthError("");
  try {
    if (register) {
      await api("/users", {
        method: "POST",
        auth: false,
        json: {
          first_name: $("first-name").value.trim(),
          last_name: $("last-name").value.trim(),
          email,
          password,
        },
      });
    }
    const result = await api("/auth/login", {
      method: "POST",
      auth: false,
      form: { username: email, password },
    });
    token = result.access_token; // the refresh token arrived as an HttpOnly cookie
    if (register) trackSignUp("password");
    await enterApp();
  } catch (err) {
    showAuthError(err.message);
  } finally {
    submit.disabled = false;
  }
});

/* ------------------------------------------------------------------ */
/* Sign in with Google (Firebase)                                      */
/* ------------------------------------------------------------------ */

const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.5.1";
let firebase = null; // { app, auth, sdk, config } once loaded

// Shows the Google button if the server has Firebase settings. Loaded ahead of the click, because
// browsers only allow a popup opened directly by one.
async function setUpGoogleSignIn() {
  try {
    const { config } = await Services.google.config();
    if (!config) return;
    const [{ initializeApp }, sdk] = await Promise.all([
      import(`${FIREBASE_SDK}/firebase-app.js`),
      import(`${FIREBASE_SDK}/firebase-auth.js`),
    ]);
    const app = initializeApp(config);
    // Firebase only proves who this is; our own server keeps the session, so Firebase keeps none.
    const auth = sdk.initializeAuth(app, {
      persistence: sdk.inMemoryPersistence,
      popupRedirectResolver: sdk.browserPopupRedirectResolver,
    });
    firebase = { app, auth, sdk, config };
    $("google-signin").classList.remove("hidden");
  } catch {
    // Firebase blocked or unreachable: email and password still work.
  }
}

// Recorded in Firebase Analytics. Loaded only now, so it never sees a password-reset link's address.
async function trackSignUp(method) {
  if (!firebase?.config.measurementId) return;
  try {
    const { getAnalytics, isSupported, logEvent } = await import(`${FIREBASE_SDK}/firebase-analytics.js`);
    if (await isSupported()) logEvent(getAnalytics(firebase.app), "sign_up", { method });
  } catch {
    // Analytics is often blocked; signing up doesn't depend on it.
  }
}

// Opens Google's popup and returns Firebase's proof of who signed in. Call it straight from a click.
async function googleIdToken() {
  const { auth, sdk } = firebase;
  const { user } = await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
  const idToken = await user.getIdToken();
  await sdk.signOut(auth);
  return idToken;
}

// What to show for a failed Google step: nothing if the popup was simply closed.
function googleErrorMessage(err) {
  if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code)) return "";
  return err.code ? `Google sign-in failed (${err.code}).` : err.message;
}

$("google-button").addEventListener("click", async () => {
  const button = $("google-button");
  button.disabled = true;
  showAuthError("");
  showAuthInfo("");
  try {
    const result = await Services.google.signIn(await googleIdToken());
    token = result.access_token;
    if (result.created) trackSignUp("google");
    await enterApp();
  } catch (err) {
    showAuthError(googleErrorMessage(err));
  } finally {
    button.disabled = false;
  }
});

setUpGoogleSignIn();

/* ------------------------------------------------------------------ */
/* Sidebar + views                                                     */
/* ------------------------------------------------------------------ */

const sidebar = $("sidebar");

// The top bar's clock: today's date and the time, kept current.
function showNow() {
  const now = new Date();
  $("now").dateTime = now.toISOString();
  $("now").textContent = now.toLocaleString([], {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}
showNow();
setInterval(showNow, 1000);

// A click elsewhere closes the notifications.
document.addEventListener("click", (e) => {
  if (!$("notifications").contains(e.target)) $("notifications").open = false;
});

// Phones: the sidebar is hidden until opened, then floats over the page.
const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

function setSidebarCollapsed(collapsed) {
  sidebar.dataset.collapsed = String(collapsed);
  $("sidebar-toggle").setAttribute("aria-expanded", String(!collapsed));
  $("sidebar-open").setAttribute("aria-expanded", String(!collapsed));
  if (!isPhone()) localStorage.setItem(SIDEBAR_KEY, String(collapsed)); // opening it on a phone is not a preference
}

$("sidebar-toggle").addEventListener("click", () => {
  setSidebarCollapsed(sidebar.dataset.collapsed !== "true");
});

// On a phone the opened sidebar closes again after a choice or a tap outside.
$("sidebar-open").addEventListener("click", () => setSidebarCollapsed(false));
$("sidebar-close").addEventListener("click", () => setSidebarCollapsed(true));
$("sidebar-backdrop").addEventListener("click", () => setSidebarCollapsed(true));

const NAV_ACTIVE = ["bg-blue-50", "text-blue-600"];
const NAV_INACTIVE = ["text-slate-600", "hover:bg-slate-100"];

/* ---- permissions ---- */

const PAGE_ACTIONS = ["view", "create", "edit", "delete"];
const NO_ACCESS = { is_admin: false, role: null, permissions: {} };
let access = NO_ACCESS; // what the signed-in user may do; the server enforces it

const can = (page, action = "view") => Boolean(access.permissions[page]?.includes(action));

// Anything marked data-needs="page:action" is hidden without that permission, including buttons
// drawn after this runs.
const permissionStyle = document.head.appendChild(document.createElement("style"));
const navButtons = () => [...document.querySelectorAll("[data-view]")];
const firstAllowedView = () => navButtons().map((b) => b.dataset.view).find((v) => can(v)) || "profile";

function applyAccess(next) {
  access = next;
  const denied = navButtons().flatMap(({ dataset }) =>
    PAGE_ACTIONS.filter((a) => !can(dataset.view, a)).map((a) => `[data-needs="${dataset.view}:${a}"]`)
  );
  permissionStyle.textContent = denied.length ? `${denied.join(",")}{display:none!important}` : "";

  navButtons().forEach((button) => button.classList.toggle("hidden", !can(button.dataset.view)));
  $("admin-nav").classList.toggle("hidden", !access.is_admin);
  // A heading with nothing left under it goes too.
  for (const label of document.querySelectorAll("#sidebar nav > .nav-label")) {
    let node = label.nextElementSibling;
    let any = false;
    while (node?.matches("[data-view]")) {
      any ||= !node.classList.contains("hidden");
      node = node.nextElementSibling;
    }
    label.classList.toggle("hidden", !any);
  }
}

/* ---- the page listener: every page change goes through here ---- */

let currentView = null;

// Report the page to the server, which records it and answers with the current permissions, so a
// change an administrator made applies here without signing in again.
async function reportView(name) {
  try {
    const next = await Services.pages.visit(name);
    if (!currentUser) return; // signed out meanwhile
    applyAccess(next);
    if (!can(currentView)) showView(firstAllowedView());
  } catch {
    // Not worth an error on screen: the server checks permissions on every request anyway.
  }
}

function showView(name) {
  if (!can(name)) name = firstAllowedView();
  currentView = name;
  localStorage.setItem(VIEW_KEY, name);
  navButtons().forEach((btn) => {
    const active = btn.dataset.view === name;
    btn.classList.add(...(active ? NAV_ACTIVE : NAV_INACTIVE));
    btn.classList.remove(...(active ? NAV_INACTIVE : NAV_ACTIVE));
    $("view-" + btn.dataset.view).classList.toggle("hidden", !active);
  });
  reportView(name);
  if (name === "budgets") loadBudgets();
  if (name === "transactions") transactionPage.load();
  if (name === "profile") loadProfile();
  if (name === "roles") rolesPage.load();
  if (name === "accounts") accountsPage.load();
  if (name === "pages") pagesPage.load();
  if (name === "audit") auditPage.load();
  if (name === "expenses") loadExpenses();
  if (name === "dashboard") {
    loadDashboard();
    // Opening the dashboard also creates anything that has come due; refresh if it did.
    catchUpRecurring().then((created) => { if (created) refreshTransactions(); });
  }
  if (name === "cards") loadCardsView();
  if (name === "banks") banksPage.load();
  if (name === "recurring") loadRecurring();
  if (name === "goals") {
    goalsState.openId = null; // always land on the list
    loadGoals();
  }
}

document.querySelectorAll("[data-view]").forEach((btn) =>
  btn.addEventListener("click", () => {
    showView(btn.dataset.view);
    if (isPhone()) setSidebarCollapsed(true);
  })
);

async function enterApp() {
  currentUser = await api("/users/me");
  $("user-name").textContent = `${currentUser.first_name} ${currentUser.last_name}`;
  applyAccess(await Services.users.access()); // set afresh: the last user may differ
  await catchUpRecurring(); // create anything that came due since the last visit, before loading
  refreshNumbers(); // fire and forget: each renders when the API responds

  // Phones always start collapsed; elsewhere the last choice is kept.
  setSidebarCollapsed(isPhone() || localStorage.getItem(SIDEBAR_KEY) === "true");

  $("auth-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  showView(localStorage.getItem(VIEW_KEY) || "dashboard");
}

// The totals and charts, for those who may see transactions at all.
function refreshNumbers() {
  if (!can("dashboard") && !can("transactions")) return;
  loadSummary();
  loadCharts();
}

/* ------------------------------------------------------------------ */
/* Charts (pie, bar, line). Numbers come from GET /analytics, which    */
/* aggregates and filters on the server.                               */
/* ------------------------------------------------------------------ */

const CHART_COLORS = [
  "#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#64748b",
];

const charts = { pie: null, bar: null, line: null };
let chartsRequestId = 0; // so a slow, older response can't overwrite a newer one

function showChartsError(message) {
  $("charts-error").textContent = message;
  $("charts-error").classList.toggle("hidden", !message);
}

function chartFilterParams() {
  const params = new URLSearchParams({
    type: $("filter-type").value,
    group_by: $("filter-group").value,
    // Minutes east of UTC, so "today" on the server means today for this user.
    tz_offset_minutes: String(-new Date().getTimezoneOffset()),
  });
  if ($("filter-category").value) params.set("category", $("filter-category").value);
  if ($("filter-from").value) params.set("date_from", $("filter-from").value);
  if ($("filter-to").value) params.set("date_to", $("filter-to").value);
  return params;
}

// Keep the category dropdown in sync with the categories the user has actually used.
function fillCategoryFilter(categories) {
  const select = $("filter-category");
  const selected = select.value;
  select.innerHTML =
    `<option value="">All categories</option>` +
    categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  select.value = categories.includes(selected) ? selected : "";
}

function formatPeriod(period) {
  const [y, m, d] = period.split("-").map(Number);
  return d
    ? new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// Create the chart on first use, then just swap its data.
function upsertChart(key, canvasId, config) {
  if (!window.Chart) return; // CDN blocked/offline: the rest of the dashboard still works
  if (charts[key]) {
    charts[key].data = config.data;
    charts[key].options = config.options;
    charts[key].update();
  } else {
    charts[key] = new Chart($(canvasId), config);
  }
}

function renderCharts(data) {
  const hasData = data.count > 0;
  $("charts-empty").classList.toggle("hidden", hasData);
  for (const id of ["chart-pie", "chart-bar", "chart-line"]) {
    $(id).parentElement.classList.toggle("invisible", !hasData);
  }

  const typeLabel = { expense: "Expenses", income: "Income", all: "Transactions" }[$("filter-type").value];
  $("line-title").textContent = `${typeLabel} over time (${$("filter-group").value === "month" ? "monthly" : "daily"})`;

  const labels = data.by_category.map((c) => c.category);
  const totals = data.by_category.map((c) => Number(c.total));
  const colors = labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]);
  const moneyTick = (v) => money(v);

  upsertChart("pie", "chart-pie", {
    type: "pie",
    data: { labels, datasets: [{ data: totals, backgroundColor: colors }] },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "right" },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.label}: ${money(ctx.parsed)} (${data.by_category[ctx.dataIndex].percent}%)`,
          },
        },
      },
    },
  });

  upsertChart("bar", "chart-bar", {
    type: "bar",
    data: { labels, datasets: [{ label: typeLabel, data: totals, backgroundColor: colors }] },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.parsed.y)}` } },
      },
      scales: { y: { beginAtZero: true, ticks: { callback: moneyTick } } },
    },
  });

  upsertChart("line", "chart-line", {
    type: "line",
    data: {
      labels: data.over_time.map((p) => formatPeriod(p.period)),
      datasets: [
        {
          label: typeLabel,
          data: data.over_time.map((p) => Number(p.total)),
          borderColor: CHART_COLORS[0],
          backgroundColor: "rgba(37, 99, 235, 0.12)",
          fill: true,
          tension: 0.25,
          pointRadius: data.over_time.length > 45 ? 0 : 3,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.parsed.y)}` } },
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: moneyTick } },
        x: { ticks: { maxTicksLimit: 12, maxRotation: 0 } },
      },
    },
  });
}

async function loadCharts() {
  const requestId = ++chartsRequestId;
  try {
    const data = await api(`/analytics?${chartFilterParams()}`);
    if (requestId !== chartsRequestId) return;
    showChartsError("");
    fillCategoryFilter(data.categories);
    renderCharts(data);
  } catch (err) {
    if (requestId === chartsRequestId && err.message !== "Unauthorized") showChartsError(err.message);
  }
}

$("chart-filters").addEventListener("change", loadCharts);
$("chart-filters").addEventListener("submit", (e) => e.preventDefault());
$("filter-reset").addEventListener("click", () => {
  $("chart-filters").reset();
  loadCharts();
});

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

// Opened from a password-reset email: show the new-password form instead of signing in.
// Returns false if the URL isn't a reset link.
function openResetLink() {
  const resetLink = location.hash.match(/^#reset-password=(.+)$/);
  if (!resetLink) return false;
  resetToken = decodeURIComponent(resetLink[1]);
  clearResetFromUrl();
  setAuthMode("reset");
  showAuthScreen();
  return true;
}

// Pasting the link into a tab that already has the app open changes only the fragment (no reload).
window.addEventListener("hashchange", openResetLink);

async function boot() {
  setAuthMode("login");
  // Tokens used to live in localStorage; drop any leftover from the older version.
  localStorage.removeItem("budget-tracker-token");

  if (openResetLink()) return;

  // No access token survives a page reload (it's memory-only), so try the refresh cookie:
  // if it is still valid the user is silently signed back in.
  const result = await refreshSession();
  if (result === "offline") return showAuthScreen("Can't reach the server. Is the API running?");
  if (result !== "ok") return showAuthScreen();
  try {
    await enterApp();
  } catch (err) {
    // A 401 already went through logout(); anything else (e.g. API down) lands here.
    if (err.message !== "Unauthorized") showAuthScreen(err.message);
  }
}

// boot() is called by pages/start.js, once every page has been set up.

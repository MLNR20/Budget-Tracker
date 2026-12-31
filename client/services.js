/* ------------------------------------------------------------------ */
/* Services: one object per resource, so pages never build URLs.       */
/* Every `page(query)` returns { items, total, page, page_size, pages }. */
/* `api()` comes from app.js and handles auth, refresh and errors.     */
/* ------------------------------------------------------------------ */

// { page: 2, search: "", type: null } -> "?page=2" (empty values are left out)
function toQueryString(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

function resourceService(path) {
  return {
    page: (query) => api(`${path}/paged${toQueryString(query)}`),
    create: (data) => api(path, { method: "POST", json: data }),
    update: (id, data) => api(`${path}/${id}`, { method: "PATCH", json: data }),
    remove: (id) => api(`${path}/${id}`, { method: "DELETE" }),
  };
}

// What to say after a request that changed something. Requests not listed here (sign-in, session
// renewal, page visits, the recurring catch-up) stay quiet, as do the password screens, which
// show their own message.
const RECORD_NAMES = {
  accounts: "User",
  banks: "Bank",
  budgets: "Budget",
  cards: "Card",
  goals: "Goal",
  pages: "Page",
  recurring: "Recurring transaction",
  roles: "Role",
  transactions: "Transaction",
};
const RECORDS = Object.keys(RECORD_NAMES).join("|");
const CHANGE_MESSAGES = [
  ["POST", new RegExp(`^/(${RECORDS})$`), "added"],
  ["PATCH", new RegExp(`^/(${RECORDS})/\\d+$`), "updated"],
  ["DELETE", new RegExp(`^/(${RECORDS})/\\d+$`), "deleted"],
  ["POST", new RegExp(`^/(${RECORDS})/\\d+/restore$`), "restored"],
];
const OTHER_CHANGES = [
  ["POST", /^\/users$/, "Account created"],
  ["PATCH", /^\/users\/me$/, "Profile updated"],
  ["POST", /^\/users\/me\/google$/, "Google connected"],
  ["DELETE", /^\/transactions$/, "All transactions deleted"],
  ["PUT", /^\/roles\/\d+\/permissions$/, "Permissions saved"],
  ["POST", /^\/goals\/\d+\/budgets$/, "Budget assigned to the goal"],
  ["DELETE", /^\/goals\/\d+\/budgets\/\d+$/, "Budget removed from the goal"],
  ["POST", /^\/goals\/\d+\/expenses$/, "Planned expense added"],
  ["PATCH", /^\/goals\/\d+\/expenses\/\d+$/, "Planned expense updated"],
  ["DELETE", /^\/goals\/\d+\/expenses\/\d+$/, "Planned expense removed"],
];

// The success message for a request, or null when it shouldn't have one.
function changeMessage(method, path) {
  for (const [verb, pattern, done] of CHANGE_MESSAGES) {
    const match = verb === method && path.match(pattern);
    if (match) return `${RECORD_NAMES[match[1]]} ${done}`;
  }
  const other = OTHER_CHANGES.find(([verb, pattern]) => verb === method && pattern.test(path));
  return other ? other[2] : null;
}

const Services = {
  // Forgot / reset password, for someone who is not signed in.
  auth: {
    resetOptions: () => api("/auth/reset-options", { auth: false }), // { code_required }
    // { email, reset_code? } -> { detail }, plus reset_token when no email is needed.
    forgotPassword: (data) => api("/auth/forgot-password", { method: "POST", auth: false, json: data }),
    resetPassword: (data) => api("/auth/reset-password", { method: "POST", auth: false, json: data }),
  },
  users: {
    me: () => api("/users/me"),
    access: () => api("/users/me/access"), // { is_admin, role, permissions }
    updateMe: (data) => api("/users/me", { method: "PATCH", json: data }),
    // Signs out every session when it succeeds.
    changePassword: (data) => api("/users/me/password", { method: "POST", json: data }),
    connectGoogle: (data) => api("/users/me/google", { method: "POST", json: data }),
  },
  transactions: {
    ...resourceService("/transactions"),
    summary: () => api("/transactions/summary"),
    clear: () => api("/transactions", { method: "DELETE" }),
  },
  google: {
    config: () => api("/auth/firebase-config", { auth: false }), // { config: {...} | null }
    signIn: (idToken) => api("/auth/google", { method: "POST", auth: false, json: { id_token: idToken } }),
  },
  reports: {
    // Resolves to the file; format is "pdf" or "csv". query: { report, category, date_from, date_to, tz_offset_minutes }
    expenses: (format, query) => api(`/reports/expenses/${format}${toQueryString(query)}`, { blob: true }),
    // list: "accounts" | "roles". query: { search, sort_by, sort_dir, tz_offset_minutes }
    list: (list, format, query) => api(`/${list}/${format}${toQueryString(query)}`, { blob: true }),
  },
  budgets: {
    ...resourceService("/budgets"),
    options: () => api("/budgets/options"), // every budget in brief, for dropdowns
  },
  cards: resourceService("/cards"),
  banks: {
    ...resourceService("/banks"),
    options: () => api("/banks?limit=500"), // every bank by name, for dropdowns
  },
  // Administrators only. `remove` is a soft delete, `restore` undoes it.
  roles: {
    ...resourceService("/roles"),
    restore: (id) => api(`/roles/${id}/restore`, { method: "POST" }),
    options: () => api("/roles/options"), // the roles that can be assigned
    permissions: (id) => api(`/roles/${id}/permissions`),
    setPermissions: (id, permissions) =>
      api(`/roles/${id}/permissions`, { method: "PUT", json: { permissions } }),
  },
  accounts: {
    ...resourceService("/accounts"),
    restore: (id) => api(`/accounts/${id}/restore`, { method: "POST" }),
  },
  pages: {
    ...resourceService("/pages"),
    restore: (id) => api(`/pages/${id}/restore`, { method: "POST" }),
    // Tells the server's page listener; resolves to what the user may do now.
    visit: (key) => api(`/pages/${key}/visit`, { method: "POST" }),
  },
  // Administrators only, and read-only: every user's expenses.
  expenses: {
    page: (query) => api(`/expenses/paged${toQueryString(query)}`),
    summary: () => api("/expenses/summary"),
  },
  // Administrators only, and read-only.
  auditLogs: { page: (query) => api(`/audit-logs/paged${toQueryString(query)}`) },
  recurring: resourceService("/recurring"),
  goals: {
    ...resourceService("/goals"),
    get: (id) => api(`/goals/${id}`),
    // These all return the refreshed goal.
    assignBudget: (id, budgetId) =>
      api(`/goals/${id}/budgets`, { method: "POST", json: { budget_id: budgetId } }),
    unassignBudget: (id, budgetId) => api(`/goals/${id}/budgets/${budgetId}`, { method: "DELETE" }),
    addExpense: (id, data) => api(`/goals/${id}/expenses`, { method: "POST", json: data }),
    updateExpense: (id, expenseId, data) =>
      api(`/goals/${id}/expenses/${expenseId}`, { method: "PATCH", json: data }),
    removeExpense: (id, expenseId) =>
      api(`/goals/${id}/expenses/${expenseId}`, { method: "DELETE" }),
  },
};

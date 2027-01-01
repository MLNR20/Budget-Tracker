import { api } from "./http.js";

/* ------------------------------------------------------------------ */
/* Services: one object per resource, so pages never build URLs.       */
/* `api()` comes from http.js and handles auth, caching and errors.    */
/* ------------------------------------------------------------------ */

// What a pager asks for -> the query string every `/paged` endpoint takes.
// (http.js leaves out anything blank.)
function pageParams({ search, ...input } = {}) {
  return { ...input, search: search?.trim() };
}

// Works for any kind of record: createPagedService("/banks")(input)
// -> { items, total, page, page_size, pages }
const createPagedService = (path) => (input) => api(`${path}/paged`, { params: pageParams(input) });

function resourceService(path) {
  return {
    page: createPagedService(path),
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
  categories: "Category",
  debtors: "Debtor",
  debts: "Debt",
  goals: "Goal",
  pages: "Page",
  recurring: "Recurring transaction",
  roles: "Role",
  transactions: "Transaction",
};
const RECORDS = Object.keys(RECORD_NAMES).join("|");
const ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"; // every id is a GUID
const route = (path) => new RegExp(`^${path.replaceAll(":id", ID)}$`);
const CHANGE_MESSAGES = [
  ["POST", route(`/(${RECORDS})`), "added"],
  ["PATCH", route(`/(${RECORDS})/:id`), "updated"],
  ["DELETE", route(`/(${RECORDS})/:id`), "deleted"],
  ["POST", route(`/(${RECORDS})/:id/restore`), "restored"],
];
const OTHER_CHANGES = [
  ["POST", /^\/users$/, "Account created"],
  ["PATCH", /^\/users\/me$/, "Profile updated"],
  ["POST", /^\/users\/me\/google$/, "Google connected"],
  ["DELETE", /^\/transactions$/, "All transactions deleted"],
  ["PUT", route("/roles/:id/permissions"), "Permissions saved"],
  ["PUT", route("/budgets/:id/limits/:id"), "Limit saved"],
  ["DELETE", route("/budgets/:id/limits/:id"), "Limit removed"],
  ["POST", route("/goals/:id/budgets"), "Budget assigned to the goal"],
  ["DELETE", route("/goals/:id/budgets/:id"), "Budget removed from the goal"],
  ["POST", route("/goals/:id/expenses"), "Planned expense added"],
  ["PATCH", route("/goals/:id/expenses/:id"), "Planned expense updated"],
  ["DELETE", route("/goals/:id/expenses/:id"), "Planned expense removed"],
];

// The success message for a request, or null when it shouldn't have one.
export function changeMessage(method, path) {
  for (const [verb, pattern, done] of CHANGE_MESSAGES) {
    const match = verb === method && path.match(pattern);
    if (match) return `${RECORD_NAMES[match[1]]} ${done}`;
  }
  const other = OTHER_CHANGES.find(([verb, pattern]) => verb === method && pattern.test(path));
  return other ? other[2] : null;
}

export const Services = {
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
    sources: () => api("/transactions/sources"), // { cards, banks } to pay with, and what's left
    clear: () => api("/transactions", { method: "DELETE" }),
  },
  google: {
    config: () => api("/auth/firebase-config", { auth: false }), // { config: {...} | null }
    signIn: (idToken) => api("/auth/google", { method: "POST", auth: false, json: { id_token: idToken } }),
  },
  reports: {
    // Resolves to the file; format is "pdf" or "csv". query: { report, category, date_from, date_to, tz_offset_minutes }
    expenses: (format, query) => api(`/reports/expenses/${format}`, { params: query, blob: true }),
    // list: "accounts" | "roles" | "expenses". query: { search, sort_by, sort_dir, tz_offset_minutes }
    list: (list, format, query) => api(`/${list}/${format}`, { params: pageParams(query), blob: true }),
  },
  budgets: {
    ...resourceService("/budgets"),
    options: () => api("/budgets/options"), // every budget in brief, for dropdowns
    // The most to spend on a category out of a budget in a month.
    limits: (id) => api(`/budgets/${id}/limits`), // each with what this month has used
    setLimit: (id, categoryId, data) => api(`/budgets/${id}/limits/${categoryId}`, { method: "PUT", json: data }),
    removeLimit: (id, categoryId) => api(`/budgets/${id}/limits/${categoryId}`, { method: "DELETE" }),
  },
  cards: resourceService("/cards"),
  debtors: {
    ...resourceService("/debtors"),
    options: () => api("/debtors/options"), // every debtor by name, for dropdowns
  },
  debts: resourceService("/debts"),
  categories: {
    ...resourceService("/categories"),
    options: () => api("/categories/options"), // the user's categories by name, for dropdowns
  },
  banks: {
    ...resourceService("/banks"),
    options: () => api("/banks", { params: { limit: 500 } }), // every bank by name, for dropdowns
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
    page: createPagedService("/expenses"),
    summary: () => api("/expenses/summary"),
  },
  // Administrators only, and read-only.
  auditLogs: { page: createPagedService("/audit-logs") },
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

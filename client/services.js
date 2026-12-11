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

const Services = {
  users: {
    me: () => api("/users/me"),
    access: () => api("/users/me/access"), // { is_admin }
    updateMe: (data) => api("/users/me", { method: "PATCH", json: data }),
    // Signs out every session when it succeeds.
    changePassword: (data) => api("/users/me/password", { method: "POST", json: data }),
  },
  transactions: {
    ...resourceService("/transactions"),
    summary: () => api("/transactions/summary"),
    clear: () => api("/transactions", { method: "DELETE" }),
  },
  reports: {
    // Resolves to the PDF file. query: { report, category, date_from, date_to, tz_offset_minutes }
    expensesPdf: (query) => api(`/reports/expenses/pdf${toQueryString(query)}`, { blob: true }),
    // list: "accounts" | "roles". query: { search, sort_by, sort_dir, tz_offset_minutes }
    listPdf: (list, query) => api(`/${list}/pdf${toQueryString(query)}`, { blob: true }),
  },
  budgets: {
    ...resourceService("/budgets"),
    options: () => api("/budgets/options"), // every budget in brief, for dropdowns
  },
  cards: resourceService("/cards"),
  // Administrators only. `remove` is a soft delete.
  roles: resourceService("/roles"),
  accounts: resourceService("/accounts"),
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

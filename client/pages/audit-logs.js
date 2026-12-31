import { Services } from "../api/services.js";
import { createReadOnlyTable } from "../components/read-only-table.js";
import { $, escapeHtml } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { badge, searchControl, utcDate } from "./shared.js";

/* The Audit logs page. */

/* --------------------------- audit logs --------------------------- */

// What a request did, in words. Sign-in routes are named; the rest go by their HTTP method.
const AUDIT_ROUTES = {
  "/auth/login": "Log in",
  "/auth/logout": "Log out",
  "/auth/refresh": "Session renewed",
  "/auth/forgot-password": "Forgot password",
  "/auth/reset-password": "Reset password",
  "/users/me/password": "Change password",
};
const AUDIT_METHODS = { GET: "View", POST: "Create", PUT: "Update", PATCH: "Update", DELETE: "Delete" };

function auditAction({ method, path }) {
  if (AUDIT_ROUTES[path]) return AUDIT_ROUTES[path];
  return path.endsWith("/restore") ? "Restore" : AUDIT_METHODS[method] || method;
}

// The query and body that were sent, on one line; hover for all of it. Secrets arrive redacted.
function auditDetails({ query, body }) {
  const sent = { ...query, ...(body && typeof body === "object" ? body : {}) };
  const text = Object.keys(sent).length ? JSON.stringify(sent) : typeof body === "string" ? body : "";
  return `<span class="block max-w-32 truncate text-slate-500" title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
}

const auditPage = createReadOnlyTable($("view-audit"), {
  title: "Audit logs",
  description: "Who viewed and changed what, newest first.",
  fetchPage: Services.auditLogs.page,
  defaultDir: "desc", // newest first
  columns: [
    {
      label: "When",
      sortKey: "date",
      render: (log) => `<span class="whitespace-nowrap text-slate-500">${utcDate(log.date_created).toLocaleString()}</span>`,
    },
    {
      label: "User",
      sortKey: "user",
      render: (log) =>
        log.sent_by_email ? escapeHtml(log.sent_by_email) : '<span class="text-slate-400">Not signed in</span>',
    },
    { label: "Action", sortKey: "action", render: (log) => `<span class="whitespace-nowrap font-medium">${escapeHtml(auditAction(log.payload))}</span>` },
    { label: "Request", sortKey: "request", render: (log) => `<code class="text-xs">${escapeHtml(`${log.payload.method} ${log.payload.path}`)}</code>` },
    { label: "Details", render: (log) => auditDetails(log.payload) },
    {
      label: "Result",
      sortKey: "result",
      render: (log) => badge(`${log.success ? "OK" : "Failed"} ${log.payload.status_code}`, log.success ? "green" : "gray"),
    },
  ],
  controls: [searchControl("Search requests")],
  emptyText: "Nothing has been recorded yet.",
});

onShow("audit", () => auditPage.load());
onSignOut(() => auditPage.reset());

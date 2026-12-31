import { Services } from "../api/services.js";
import { createPage } from "../components/page.js";
import { createStatCard } from "../components/stat-card.js";
import { createDataTable } from "../components/table/data-table.js";
import { $, element, escapeHtml, money } from "../core/dom.js";
import { session } from "../core/session.js";
import { onShow, onSignOut } from "../core/views.js";
import { badge, exportActions, searchControl, utcDate } from "./shared.js";

/* The admin's Expenses page: what every user spends. Read-only. */

/* ---------------------------- expenses ---------------------------- */

const expensePage = createPage($("view-expenses"), {
  title: "Expenses",
  description: "Every user's expenses, newest first.",
});
expensePage.body.innerHTML = `
  <p data-part="error" class="mb-4 hidden rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert"></p>
  <div data-part="table"></div>`;
// The totals sit above the table's card, not in it.
const expenseTotals = element("div", { className: "mb-4 grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4" });
expensePage.panel.before(expenseTotals);

const expensePart = (name) => expensePage.body.querySelector(`[data-part="${name}"]`);

const expenseCards = {
  total: createStatCard(expenseTotals, { label: "Total spent", icon: "cash-stack", tone: "red" }),
  month: createStatCard(expenseTotals, { label: "Spent this month", icon: "calendar3" }),
  count: createStatCard(expenseTotals, { label: "Expenses recorded", icon: "receipt" }),
};

const expenseTable = createDataTable(expensePart("table"), {
  fetchPage: Services.expenses.page,
  defaultDir: "desc", // newest first
  onError: showExpensesError,
  columns: [
    {
      label: "Date",
      sortKey: "date",
      render: (e) => `<span class="whitespace-nowrap text-slate-500">${utcDate(e.transaction_date).toLocaleDateString()}</span>`,
    },
    {
      label: "User",
      sortKey: "user",
      render: (e) =>
        `<span class="font-medium">${escapeHtml(e.user_name)}</span><span class="block text-xs text-slate-500">${escapeHtml(e.user_email)}</span>`,
    },
    { label: "Description", sortKey: "description", render: (e) => escapeHtml(e.description) },
    { label: "Category", sortKey: "category", render: (e) => badge(e.category) },
    {
      label: "Amount",
      sortKey: "amount",
      align: "right",
      render: (e) => `<span class="whitespace-nowrap font-medium text-red-600">${money(e.amount)}</span>`,
    },
  ],
  controls: [searchControl("Search description or category")],
  emptyText: "No expenses have been recorded yet.",
});

// The same Export dropdown as Users and Roles, over what the table's search, date and sort match.
for (const action of exportActions("expenses")) {
  expensePage.header.addMenu({
    ...action,
    items: action.items.map((item) => ({
      ...item,
      onClick: async () => {
        showExpensesError("");
        try {
          await item.onClick({ table: expenseTable });
        } catch (err) {
          if (err.message !== "Unauthorized") showExpensesError(err.message);
        }
      },
    })),
  });
}

function showExpensesError(message) {
  expensePart("error").textContent = message;
  expensePart("error").classList.toggle("hidden", !message);
}

async function loadExpenses() {
  expenseTable.load();
  try {
    const summary = await Services.expenses.summary();
    if (!session.user) return; // signed out meanwhile
    expenseCards.total.set(money(summary.total));
    expenseCards.month.set(money(summary.this_month));
    expenseCards.count.set(String(summary.count));
  } catch (err) {
    if (err.message !== "Unauthorized") showExpensesError(err.message);
  }
}

function resetExpenses() {
  showExpensesError("");
  expenseTable.reset();
  for (const card of Object.values(expenseCards)) card.set("");
}

onShow("expenses", loadExpenses);
onSignOut(resetExpenses);

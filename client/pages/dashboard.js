import { Services } from "../api/services.js";
import { createPagedList } from "../components/paged-list.js";
import { createStatCard } from "../components/stat-card.js";
import { createDataTable } from "../components/table/data-table.js";
import { $, escapeHtml, money } from "../core/dom.js";
import { safeIcon } from "../core/icons.js";
import { can } from "../core/permissions.js";
import { onEnter, onShow, onSignOut } from "../core/views.js";
import { loadCharts } from "./dashboard-charts.js";
import { catchUpRecurring } from "./recurring.js";
import { TYPE_FILTER, searchControl } from "./shared.js";
import {
  categoryFilter,
  confirmTransactionDelete,
  transactionColumns,
} from "./transaction-columns.js";
import { transactionPage } from "./transactions.js";

/* The dashboard: stat cards, recent transactions and card tiles. */

/* --------------------------- dashboard ---------------------------- */

let transactionCount = 0;
export let usedCategories = []; // for the filter dropdowns
let summaryRequestId = 0;

const statCards = {
  balance: createStatCard($("stat-cards"), { label: "Balance", icon: "wallet2", tone: "blue" }),
  income: createStatCard($("stat-cards"), { label: "Income", icon: "arrow-up-circle", tone: "green" }),
  expenses: createStatCard($("stat-cards"), { label: "Expenses", icon: "arrow-down-circle", tone: "red" }),
};
for (const card of Object.values(statCards)) card.set(money(0));

function showTransactionsError(message) {
  $("transactions-error").textContent = message;
  $("transactions-error").classList.toggle("hidden", !message);
}

const dashboardTable = createDataTable($("dashboard-table"), {
  fetchPage: Services.transactions.page,
  defaultDir: "desc", // newest first
  columns: ["description", "category", "date", "amount"].map((key) => transactionColumns[key]),
  controls: [searchControl("Search transactions"), TYPE_FILTER],
  emptyText: "No transactions yet.",
  onError: showTransactionsError,
  actions: [
    {
      name: "delete",
      label: "Delete",
      icon: "x-lg",
      needs: "dashboard:delete",
      onClick: async (t) => {
        if (!confirm(confirmTransactionDelete(t))) return;
        try {
          await Services.transactions.remove(t.id);
          refreshTransactions();
        } catch (err) {
          if (err.message !== "Unauthorized") showTransactionsError(err.message);
        }
      },
    },
  ],
});

// A read-only icon tile for one card.
function cardTileHtml(card) {
  const total = Number(card.budget_amount);
  const share = total > 0 ? Math.round((Number(card.amount) / total) * 100) : 0;
  return `
    <li class="rounded-2xl border border-slate-200 bg-white p-4">
      <span class="mb-3 flex size-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
        <i class="bi bi-${safeIcon(card.icon)} text-3xl"></i>
      </span>
      <p class="truncate font-medium">${escapeHtml(card.name)}</p>
      <p class="text-lg font-semibold">${money(card.amount)}</p>
      <p class="truncate text-xs text-slate-500">${escapeHtml(card.budget_name)} &middot; ${share}%</p>
    </li>`;
}

const dashboardCards = createPagedList({
  fetchPage: Services.cards.page,
  pageSizes: [8, 16, 32],
  compact: true,
  pagerHost: $("dashboard-cards-pager"),
  onError: (message) => {
    $("dashboard-cards-error").textContent = message;
    $("dashboard-cards-error").classList.toggle("hidden", !message);
  },
  render: ({ items, total }) => {
    $("dashboard-cards").innerHTML = items.map(cardTileHtml).join("");
    $("dashboard-cards-empty").classList.toggle("hidden", total > 0);
  },
});

// Totals come from the server: they cover every transaction, not just the page on screen.
async function loadSummary() {
  const requestId = ++summaryRequestId;
  try {
    const summary = await Services.transactions.summary();
    if (requestId !== summaryRequestId) return;
    transactionCount = summary.count;
    usedCategories = summary.categories;
    statCards.income.set(money(summary.income));
    statCards.expenses.set(money(summary.expenses));
    statCards.balance.set(money(summary.balance), { alert: Number(summary.balance) < 0 });
    transactionPage.table.setOptions("category", [
      ...categoryFilter.options,
      ...summary.categories,
    ]);
  } catch (err) {
    if (requestId === summaryRequestId && err.message !== "Unauthorized") {
      showTransactionsError(err.message);
    }
  }
}

// Everything on the dashboard that depends on the transactions.
export function refreshDashboardNumbers() {
  refreshNumbers();
  if (can("dashboard")) dashboardTable.load();
}

// Transactions changed somewhere other than the Transactions view itself.
export function refreshTransactions() {
  refreshDashboardNumbers();
  if (can("transactions")) transactionPage.load();
}

function loadDashboard() {
  dashboardCards.load();
  dashboardTable.load();
}

$("clear-all").addEventListener("click", async () => {
  if (!transactionCount || !confirm(`Delete all ${transactionCount} transactions?`)) return;
  try {
    await Services.transactions.clear();
    transactionPage.closeForm();
    refreshTransactions();
  } catch (err) {
    if (err.message !== "Unauthorized") showTransactionsError(err.message);
  }
});

// The totals and charts, for those who may see transactions at all.
function refreshNumbers() {
  if (!can("dashboard") && !can("transactions")) return;
  loadSummary();
  loadCharts();
}

onShow("dashboard", () => {
  loadDashboard();
  // Opening the dashboard also creates anything that has come due; refresh if it did.
  catchUpRecurring().then((created) => { if (created) refreshTransactions(); });
});
onEnter(refreshNumbers);
onSignOut(() => {
  dashboardTable.reset();
  dashboardCards.reset();
  $("dashboard-cards").replaceChildren();
  summaryRequestId += 1;
  transactionCount = 0;
  for (const card of Object.values(statCards)) card.set(money(0));
  showTransactionsError("");
});

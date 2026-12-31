import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, saveFile } from "../core/dom.js";
import { onShow, onSignOut } from "../core/views.js";
import { refreshDashboardNumbers, usedCategories } from "./dashboard.js";
import {
  TYPE_FILTER,
  amountField,
  categoryField,
  descriptionField,
  searchControl,
  toIsoDay,
  todayIso,
  typeField,
  utcDate,
} from "./shared.js";
import {
  categoryFilter,
  confirmTransactionDelete,
  transactionColumns,
} from "./transaction-columns.js";

/* The Transactions page and the expense export. */

/* ------------------------- transactions --------------------------- */



function openExpenseExport(page) {
  page.closeForm();
  page.showError("");
  page.showInfo("");
  page.showForm({
    title: "Export expenses",
    submitLabel: "Download",
    submitIcon: "download",
    fields: [
      {
        name: "format",
        label: "File type",
        type: "select",
        options: [
          { value: "pdf", label: "PDF" },
          { value: "csv", label: "CSV (spreadsheet)" },
        ],
      },
      {
        name: "report",
        label: "Report",
        type: "select",
        options: [
          { value: "detailed", label: "Every expense" },
          { value: "category", label: "Totals by category" },
        ],
      },
      {
        name: "category",
        label: "Category",
        type: "select",
        options: [{ value: "", label: "All categories" }, ...usedCategories],
      },
      { name: "date_from", label: "From", type: "date", optional: true },
      {
        name: "date_to",
        label: "To",
        type: "date",
        optional: true,
        validate: (to, values) =>
          to && values.date_from && to < values.date_from ? "The end date can't be before the start date." : "",
      },
    ],
    onSubmit: async ({ format, ...values }) => {
      const file = await Services.reports.expenses(format, {
        ...values,
        // Minutes east of UTC, so the dates match what this user sees.
        tz_offset_minutes: -new Date().getTimezoneOffset(),
      });
      saveFile(file, `expenses-${values.report}-${todayIso()}.${format}`);
      page.closeForm();
    },
  });
}

const dayOf = (iso) => toIsoDay(utcDate(iso));

async function transactionForm(row) {
  const [category, budgets] = await Promise.all([
    categoryField(row?.category, "Food"),
    Services.budgets.options(),
  ]);
  const day = row ? dayOf(row.transaction_date) : todayIso();
  return {
    title: row ? "Edit Transaction" : "Add Transaction",
    submitLabel: row ? "Save changes" : "Add",
    submitIcon: row ? "check-lg" : "plus-lg",
    fields: [
      descriptionField(row?.description, "e.g. Groceries"),
      amountField(row?.amount),
      typeField(row?.type),
      category,
      {
        name: "transaction_date",
        label: "Date",
        type: "date",
        max: todayIso(),
        required: true,
        requiredMessage: "Pick a date.",
        value: day,
      },
      {
        name: "budget_id",
        label: "Take from budget",
        type: "select",
        options: [{ value: "", label: "No budget" }, ...budgets.map((b) => ({ value: String(b.id), label: b.name }))],
        value: String(row?.budget_id ?? ""),
      },
    ],
    // Only spending comes out of a budget.
    onChange: (values, form) => form.setHidden("budget_id", values.type === "income"),
    toPayload: ({ transaction_date, budget_id, ...values }) => ({
      ...values,
      budget_id: values.type === "expense" && budget_id ? Number(budget_id) : null,
      // An untouched date is left to the server: "now" for a new row, unchanged for an old one.
      transaction_date: transaction_date === day ? undefined : transaction_date,
    }),
  };
}

// The Transactions view.
export const transactionPage = createCrudPage($("view-transactions"), {
  title: "Transactions",
  description: "Add, edit and delete your income and expenses.",
  addLabel: "New transaction",
  permission: "transactions",
  service: Services.transactions,
  showNew: "first", // newest first
  headerActions: [
    { label: "Export expenses", icon: "download", className: "btn-secondary", onClick: openExpenseExport },
  ],
  table: {
    defaultDir: "desc", // newest first
    columns: Object.values(transactionColumns),
    controls: [searchControl("Search transactions"), TYPE_FILTER, categoryFilter],
    emptyText: "No transactions yet.",
  },
  form: transactionForm,
  confirmDelete: confirmTransactionDelete,
  onChanged: () => refreshDashboardNumbers(),
});

onShow("transactions", () => transactionPage.load());
onSignOut(() => transactionPage.reset());

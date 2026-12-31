import { Services } from "../api/services.js";
import { createCrudPage } from "../components/crud-page.js";
import { $, money, saveFile } from "../core/dom.js";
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
  const [category, budgets, sources] = await Promise.all([
    categoryField(row?.category, "Food"),
    Services.budgets.options(),
    Services.transactions.sources(),
  ]);
  const day = row ? dayOf(row.transaction_date) : todayIso();
  // One choice for "which card or bank", as "card:<id>" or "bank:<id>".
  const paidWith = row?.card_id ? `card:${row.card_id}` : row?.bank_id ? `bank:${row.bank_id}` : "";
  const cardOf = (source) => sources.cards.find((c) => source === `card:${c.id}`);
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
        name: "source",
        label: "Card or bank",
        type: "select",
        options: [
          { value: "", label: "Not linked" },
          ...sources.cards.map((c) => ({
            value: `card:${c.id}`,
            label: `Card: ${c.name}${c.bank_name ? ` (${c.bank_name})` : ""} · ${money(c.available)}`,
          })),
          ...sources.banks.map((b) => ({ value: `bank:${b.id}`, label: `Bank: ${b.name} · ${money(b.available)}` })),
        ],
        value: paidWith,
      },
      {
        name: "budget_id",
        label: "Take from budget",
        type: "select",
        options: [{ value: "", label: "No budget" }, ...budgets.map((b) => ({ value: b.id, label: b.name }))],
        value: row?.budget_id ?? "",
      },
    ],
    // Only spending comes out of a budget, and a card is already part of one.
    onChange: (values, form) => {
      const income = values.type === "income";
      const card = income ? null : cardOf(values.source);
      form.setHidden("budget_id", income);
      if (card) form.set({ budget_id: card.budget_id });
      if (!income) form.setDisabled("budget_id", Boolean(card));
      form.setHint("budget_id", card ? "A card spends from its own budget." : "");
    },
    toPayload: ({ transaction_date, budget_id, source, ...values }) => ({
      ...values,
      budget_id: values.type === "expense" && budget_id ? budget_id : null,
      // Left out when unchanged, so an old entry keeps what it recorded.
      ...(row && source === paidWith
        ? {}
        : {
            card_id: source.startsWith("card:") ? source.slice(5) : null,
            bank_id: source.startsWith("bank:") ? source.slice(5) : null,
          }),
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

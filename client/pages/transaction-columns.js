import { escapeHtml } from "../core/dom.js";
import { badge, signedAmount, utcDate } from "./shared.js";

// What the Dashboard and Transactions tables share.

export const transactionColumns = {
  date: {
    label: "Date",
    sortKey: "date",
    render: (t) => `<span class="whitespace-nowrap text-slate-500">${utcDate(t.transaction_date).toLocaleDateString()}</span>`,
  },
  description: { label: "Description", sortKey: "description", render: (t) => escapeHtml(t.description) },
  category: { label: "Category", sortKey: "category", render: (t) => badge(t.category) },
  paidWith: {
    label: "Card or bank",
    render: (t) => {
      const name = t.card_name ?? t.bank_name;
      if (!name) return `<span class="text-slate-400">&ndash;</span>`;
      return `<span class="whitespace-nowrap"><i class="bi bi-${t.card_name ? "credit-card" : "bank"} mr-1 text-slate-400"></i>${escapeHtml(name)}</span>`;
    },
  },
  budget: { label: "Budget", render: (t) => (t.budget_name ? escapeHtml(t.budget_name) : `<span class="text-slate-400">&ndash;</span>`) },
  type: {
    label: "Type",
    sortKey: "type",
    render: (t) => badge(t.type === "income" ? "Income" : "Expense", t.type === "income" ? "green" : "gray"),
  },
  amount: { label: "Amount", sortKey: "amount", align: "right", render: signedAmount },
};

export const categoryFilter = {
  name: "category",
  type: "select",
  label: "Category",
  options: [{ value: "", label: "All categories" }],
};

export const confirmTransactionDelete = (t) => `Delete the transaction "${t.description}"?`;
